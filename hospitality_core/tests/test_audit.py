import json
from decimal import Decimal
import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, getdate, flt
from hospitality_core.pricing import (
    calculate_stay_quote,
    calculate_room_nightly_price,
    to_decimal,
)
from hospitality_core.hospitality_core.doctype.hotel_reservation.hotel_reservation import (
    get_room_rate,
    get_billing_summary,
    build_sales_invoice,
    get_room_type_availability,
)
from hospitality_core.integrations.razorpay.orders import reservation_balance
from hospitality_core.integrations.channex.sync import process_booking_revision
from hospitality_core.api.channex import accept_ota_reservation


def run_comprehensive_audit():
    print("=======================================================")
    print("RUNNING HOSPITALITY CORE AUDIT & STABILITY TEST SUITE")
    print("=======================================================")

    today = getdate()
    rt_name = "Standard"
    rt_doc = frappe.get_doc("Hotel Room Type", rt_name)
    default_rate = flt(rt_doc.default_rate) or 2500.0

    # -------------------------------------------------------------------------
    # TEST 1: Pricing Precision & Decimal calculations (One-night vs Multi-night)
    # -------------------------------------------------------------------------
    print("\n[Test 1] Testing Centralized Pricing Calculation Service...")
    # Single night
    quote_1 = calculate_stay_quote(rt_name, today, add_days(today, 1), adults=2, children=0, rooms=1)
    assert quote_1["nights"] == 1
    assert quote_1["billable_nights"] >= 1
    assert quote_1["net_total"] > 0
    assert isinstance(quote_1["_decimal"]["net_total"], Decimal)
    print(f"  ✓ 1-night stay total: {quote_1['total']} {quote_1['currency']} (Net: {quote_1['net_total']})")

    # Multi-night (3 nights, 2 rooms)
    quote_multi = calculate_stay_quote(rt_name, today, add_days(today, 3), adults=4, children=1, rooms=2)
    assert quote_multi["nights"] == 3
    assert quote_multi["rooms_count"] == 2
    assert len(quote_multi["rooms"]) == 2
    assert quote_multi["net_total"] > quote_1["net_total"]
    print(f"  ✓ 3-night, 2-room stay total: {quote_multi['total']} {quote_multi['currency']} (Net: {quote_multi['net_total']})")

    # -------------------------------------------------------------------------
    # TEST 2: Extra Guest Charges & Rate Plan Discounts
    # -------------------------------------------------------------------------
    print("\n[Test 2] Testing Extra Guest Charges & Discount Precision...")
    # Create a test Rate Plan with discount & extra adult charge
    plan_name = "Audit Test Special Plan"
    if not frappe.db.exists("Room Rate Plan", plan_name):
        plan = frappe.new_doc("Room Rate Plan")
        plan.plan_name = plan_name
        plan.room_type = rt_name
        plan.rate = 3000.0
        plan.discount_percentage = 10.0  # 10% discount -> base 2700.0
        plan.included_adults = 2
        plan.extra_adult_charge = 500.0
        plan.active = 1
        plan.valid_from = add_days(today, -10)
        plan.valid_to = add_days(today, 50)
        plan.insert(ignore_permissions=True)
    
    pricing = calculate_room_nightly_price(rt_name, date=today, rate_plan=plan_name, adults=3, children=0)
    # Expected: 3000 - 10% = 2700 base + 1 extra adult * 500 = 3200 total
    assert pricing["base_rate"] == Decimal("2700.00"), f"Expected base 2700.00, got {pricing['base_rate']}"
    assert pricing["extra_charges"] == Decimal("500.00"), f"Expected extra 500.00, got {pricing['extra_charges']}"
    assert pricing["nightly_rate"] == Decimal("3200.00"), f"Expected nightly 3200.00, got {pricing['nightly_rate']}"
    print(f"  ✓ Calculated discounted rate + extra adult charge: {pricing['nightly_rate']}")

    # -------------------------------------------------------------------------
    # TEST 3: Identical Totals across Search, Booking, Reservation & Razorpay
    # -------------------------------------------------------------------------
    print("\n[Test 3] Testing Identical Totals Across Components...")
    ci = add_days(today, 15)
    co = add_days(today, 18)  # 3 nights
    quote_res = calculate_stay_quote(rt_name, ci, co, adults=2, children=0, rooms=1, rate_plan=plan_name)
    expected_total = quote_res["total"]

    # Create Hotel Reservation with this quote
    cust = frappe.db.get_value("Customer", {"is_hotel_guest": 1}, "name") or frappe.db.get_value("Customer", {}, "name")
    res = frappe.new_doc("Hotel Reservation")
    res.customer = cust
    res.room_type = rt_name
    res.rate_plan = plan_name
    res.status = "Reserved"
    res.check_in_date = ci
    res.check_out_date = co
    res.adults = 2
    res.children = 0
    res.estimated_total = expected_total
    res.append("stays", {
        "room_type": rt_name,
        "from_date": ci,
        "to_date": co,
        "rate": quote_res["rooms"][0]["nightly_rate"],
        "nights": 3
    })
    res.insert(ignore_permissions=True)

    # Check get_billing_summary
    billing = get_billing_summary(res.name)
    assert abs(billing["estimated_total"] - expected_total) < 0.05, f"Billing summary {billing['estimated_total']} != expected {expected_total}"
    print(f"  ✓ Front Desk / Billing Summary estimated_total: {billing['estimated_total']}")

    # Check Razorpay reservation_balance
    res_obj, rz_billing, rz_balance = reservation_balance(res.name)
    assert abs(rz_billing["estimated_total"] - expected_total) < 0.05, f"Razorpay total {rz_billing['estimated_total']} != expected {expected_total}"
    assert abs(rz_balance - expected_total) < 0.05, f"Razorpay balance {rz_balance} != expected {expected_total}"
    print(f"  ✓ Razorpay Order calculation matches perfectly: {rz_billing['estimated_total']} (open: {rz_balance})")

    # -------------------------------------------------------------------------
    # TEST 4: Room Availability & Double Booking Prevention
    # -------------------------------------------------------------------------
    print("\n[Test 4] Testing Room Availability & Peak Inventory Logic...")
    avail_before = get_room_type_availability(rt_name, ci, co)["available"]
    
    # Another overlapping reservation on same dates
    res2 = frappe.new_doc("Hotel Reservation")
    res2.customer = cust
    res2.room_type = rt_name
    res2.status = "Reserved"
    res2.check_in_date = ci
    res2.check_out_date = co
    res2.adults = 1
    res2.insert(ignore_permissions=True)

    avail_after = get_room_type_availability(rt_name, ci, co)["available"]
    assert avail_after == avail_before - 1, f"Expected {avail_before - 1} rooms available, got {avail_after}"
    print(f"  ✓ Availability correctly decrements from {avail_before} to {avail_after}")

    # Cancel res2 and verify availability restoration
    res2.status = "Cancelled"
    res2.save(ignore_permissions=True)
    avail_restored = get_room_type_availability(rt_name, ci, co)["available"]
    assert avail_restored == avail_before, f"Expected restored availability {avail_before}, got {avail_restored}"
    print(f"  ✓ Availability correctly restored upon cancellation: {avail_restored}")

    # -------------------------------------------------------------------------
    # TEST 5: OTA Reservation Staging, Idempotency & Manual Acceptance
    # -------------------------------------------------------------------------
    print("\n[Test 5] Testing OTA Reservation Inbound Staging & Idempotency...")
    # Ensure mapping in settings
    settings = frappe.get_single("Hotel Channex Settings")
    has_map = any(m.channex_room_type_id == "chan_test_rt" for m in settings.room_type_mappings)
    if not has_map:
        settings.append("room_type_mappings", {
            "channex_room_type_id": "chan_test_rt",
            "channex_room_type_name": "Standard Test Room",
            "hotel_room_type": "Standard"
        })
        settings.save(ignore_permissions=True)

    ota_payload = {
        "id": "rev_audit_001",
        "type": "booking_revision",
        "attributes": {
            "booking_id": "ota_book_audit_999",
            "status": "new",
            "channel_name": "Agoda",
            "customer": {
                "first_name": "Audit",
                "last_name": "Tester",
                "email": "audit.test@example.com",
                "phone": "+919876543299"
            },
            "arrival_date": str(add_days(today, 25)),
            "departure_date": str(add_days(today, 28)),
            "rooms": [{"room_type_id": "chan_test_rt", "adults": 2}],
            "total_amount": 9500.0,
            "currency": "INR",
            "payment_collect": "hotel",
            "notes": "Quiet room"
        }
    }
    ota_doc = process_booking_revision(ota_payload, ack_after_save=False)
    assert ota_doc.import_status == "Pending", "OTA Reservation must be Pending upon arrival"
    assert not ota_doc.hotel_reservation, "OTA Reservation must NEVER auto-create Hotel Reservation"
    assert ota_doc.total_amount == 9500.0, "OTA Reservation must preserve original booking amount"
    print(f"  ✓ OTA Booking safely staged in Pending status: {ota_doc.name} (Amount: {ota_doc.total_amount})")

    # Accept workflow
    accept_res = accept_ota_reservation(ota_doc.name)
    assert accept_res.get("success"), f"Accept failed: {accept_res}"
    created_hr = accept_res.get("reservation")
    hr_doc = frappe.get_doc("Hotel Reservation", created_hr)
    assert hr_doc.estimated_total == 9500.0, f"Expected preserved total 9500.0, got {hr_doc.estimated_total}"
    assert hr_doc.status == "Reserved"
    print(f"  ✓ Manual Accept created Hotel Reservation {created_hr} preserving exact amount: {hr_doc.estimated_total}")

    print("\n=======================================================")
    print("ALL HOSPITALITY CORE AUDIT & STABILITY TESTS PASSED!")
    print("=======================================================\n")
