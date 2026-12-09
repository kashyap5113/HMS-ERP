import frappe
from frappe.utils import add_days, getdate, flt
from hospitality_core.integrations.razorpay import orders, payments, client
from hospitality_core.api import razorpay as rzp_api


def run_test_payment_options():
    print("=================================================================")
    print("RUNNING RAZORPAY TEST PAYMENT METHODS VERIFICATION (CARD, UPI, QR)")
    print("=================================================================")

    today = getdate()
    company = frappe.db.get_single_value("Hotel Settings", "company") or frappe.db.get_value("Company", {}, "name")
    cust = frappe.db.get_value("Customer", {"is_hotel_guest": 1}, "name") or frappe.db.get_value("Customer", {}, "name")
    room_type = "Standard"

    # Ensure Gateway Settings has test credentials and enabled
    settings = frappe.get_doc(client.SETTINGS)
    settings.enabled = 1
    settings.environment = "Test"
    if not settings.test_key_id:
        settings.test_key_id = "rzp_test_sample123"
        settings.test_key_secret = "sample_secret_key"
    settings.allow_website_advance = 1
    settings.save(ignore_permissions=True)
    frappe.db.commit()

    # -----------------------------------------------------------------
    # TEST 1: Card Payment Option (Existing Razorpay Test Checkout)
    # -----------------------------------------------------------------
    print("\n[Test 1] Verifying Existing Card Payment Flow...")
    res1 = frappe.get_doc({
        "doctype": "Hotel Reservation",
        "company": company,
        "customer": cust,
        "room_type": room_type,
        "check_in_date": add_days(today, 5),
        "check_out_date": add_days(today, 7),
        "status": "Reserved",
        "adults": 1,
        "estimated_total": 5000.0,
    }).insert(ignore_permissions=True)

    txn1_info = orders.website_advance_request(res1.name, amount=2500.0)
    token1 = txn1_info["url"].split("token=")[1]
    txn1 = orders.get_txn_by_token(token1)
    print(f"  ✓ Created test transaction {txn1.name} (Amount: {txn1.amount}) for Card payment")

    # Verify context view exposes card checkout parameters
    ctx1 = rzp_api.get_payment_context(token1)
    assert ctx1["status"] == "pending"
    assert ctx1["test_mode"] is True
    assert ctx1["amount"] == 2500.0
    print("  ✓ Payment context successfully loaded for token")

    # -----------------------------------------------------------------
    # TEST 2: UPI Payment Option (Simulated Test Mode)
    # -----------------------------------------------------------------
    print("\n[Test 2] Verifying UPI Payment Option (Simulated Test Mode)...")
    res2 = frappe.get_doc({
        "doctype": "Hotel Reservation",
        "company": company,
        "customer": cust,
        "room_type": room_type,
        "check_in_date": add_days(today, 10),
        "check_out_date": add_days(today, 12),
        "status": "Reserved",
        "adults": 1,
        "estimated_total": 6000.0,
    }).insert(ignore_permissions=True)

    txn2_info = orders.website_advance_request(res2.name, amount=3000.0)
    token2 = txn2_info["url"].split("token=")[1]

    # Process UPI payment with test VPA
    upi_result = rzp_api.process_test_payment(token2, method="upi", vpa="guest@okaxis")
    assert upi_result["status"] == "paid", f"Expected paid, got {upi_result['status']}"
    assert upi_result["payment_id"] is not None
    print(f"  ✓ UPI Payment succeeded! Payment ID: {upi_result['payment_id']}")

    # Check transaction state and payment entry
    txn2_doc = frappe.get_doc("Hotel Payment Transaction", {"access_token_hash": orders.hash_token(token2)})
    assert txn2_doc.status in ("Captured", "Reconciled")
    assert txn2_doc.payment_method == "upi"
    assert txn2_doc.payment_entry is not None
    print(f"  ✓ Payment Entry created and linked: {txn2_doc.payment_entry}")

    # Check reservation updated
    res2.reload()
    assert res2.total_paid == 3000.0
    print(f"  ✓ Reservation updated: Total Paid = {res2.total_paid}, Balance = {res2.balance}")

    # -----------------------------------------------------------------
    # TEST 3: QR Code / Scanner Payment Option (Simulated Test Mode)
    # -----------------------------------------------------------------
    print("\n[Test 3] Verifying QR Code / Scanner Payment Option...")
    res3 = frappe.get_doc({
        "doctype": "Hotel Reservation",
        "company": company,
        "customer": cust,
        "room_type": room_type,
        "check_in_date": add_days(today, 15),
        "check_out_date": add_days(today, 17),
        "status": "Reserved",
        "adults": 1,
        "estimated_total": 7000.0,
    }).insert(ignore_permissions=True)

    txn3_info = orders.website_advance_request(res3.name, amount=3500.0)
    token3 = txn3_info["url"].split("token=")[1]

    # 3a. Test QR SVG generation
    qr_data = rzp_api.get_test_qr_code(token3)
    assert qr_data.get("qr_svg") is not None, "QR SVG not generated"
    assert "svg" in qr_data["qr_svg"]
    assert "upi://pay" in qr_data["upi_intent"]
    print("  ✓ Scannable UPI QR Code generated successfully")

    # 3b. Test QR simulated scan payment
    qr_result = rzp_api.process_test_payment(token3, method="qr")
    assert qr_result["status"] == "paid"
    assert qr_result["payment_id"] is not None
    print(f"  ✓ QR Payment succeeded! Payment ID: {qr_result['payment_id']}")

    txn3_doc = frappe.get_doc("Hotel Payment Transaction", {"access_token_hash": orders.hash_token(token3)})
    assert txn3_doc.status in ("Captured", "Reconciled")
    assert txn3_doc.payment_method == "upi"
    assert txn3_doc.payment_entry is not None
    print(f"  ✓ Payment Entry created and linked for QR: {txn3_doc.payment_entry}")

    res3.reload()
    assert res3.total_paid == 3500.0
    print(f"  ✓ Reservation updated: Total Paid = {res3.total_paid}, Balance = {res3.balance}")

    print("\n=================================================================")
    print("ALL THREE PAYMENT OPTIONS (CARD, UPI, QR) VERIFIED SUCCESSFULLY!")
    print("=================================================================\n")
