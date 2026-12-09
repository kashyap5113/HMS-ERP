from decimal import Decimal, ROUND_HALF_UP
import frappe
from frappe import _
from frappe.utils import cint, flt, getdate, date_diff, add_days
from hospitality_core.utils import get_settings, get_company, get_room_item


TWOPLACES = Decimal("0.01")


def to_decimal(val, places=2):
    """Safely converts numeric, float, or string to Decimal rounded to specified places."""
    if val is None or val == "":
        d = Decimal("0.00")
    elif isinstance(val, Decimal):
        d = val
    else:
        try:
            d = Decimal(str(val))
        except Exception:
            d = Decimal("0.00")
    
    if places == 2:
        return d.quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    fmt = Decimal("10") ** -places
    return d.quantize(fmt, rounding=ROUND_HALF_UP)


def to_flt(dec_val):
    """Converts Decimal to standard Python float for serialization or ERPNext fields."""
    return float(to_decimal(dec_val))


def resolve_rate_plan(room_type, date=None, customer=None, rate_plan=None):
    """
    Finds the active Room Rate Plan for a room type and date, or falls back to default.
    Checks:
      1. Specific rate_plan by name (if provided)
      2. Specific customer rate plan
      3. Customer group rate plan
      4. General public active rate plan covering date
      5. Room type default rate
    """
    date = getdate(date) if date else getdate()

    if rate_plan:
        plan_doc = frappe.db.get_value(
            "Room Rate Plan",
            {"name": rate_plan, "room_type": room_type, "active": 1},
            ["name", "plan_name", "rate", "discount_percentage", "extra_adult_charge",
             "extra_child_charge", "included_adults", "included_children", "rate_includes_tax",
             "taxes_and_charges", "meal_plan", "is_refundable", "free_cancellation", "free_cancellation_hours"],
            as_dict=True
        )
        if plan_doc:
            return plan_doc

    customer_group = None
    if customer:
        customer_group = frappe.db.get_value("Customer", customer, "customer_group")

    if customer:
        plan = frappe.db.get_value(
            "Room Rate Plan",
            {
                "room_type": room_type,
                "customer": customer,
                "active": 1,
                "valid_from": ["<=", date],
                "valid_to": [">=", date]
            },
            ["name", "plan_name", "rate", "discount_percentage", "extra_adult_charge",
             "extra_child_charge", "included_adults", "included_children", "rate_includes_tax",
             "taxes_and_charges", "meal_plan", "is_refundable", "free_cancellation", "free_cancellation_hours"],
            as_dict=True
        )
        if plan:
            return plan

    if customer_group:
        plan = frappe.db.get_value(
            "Room Rate Plan",
            {
                "room_type": room_type,
                "customer_group": customer_group,
                "active": 1,
                "valid_from": ["<=", date],
                "valid_to": [">=", date]
            },
            ["name", "plan_name", "rate", "discount_percentage", "extra_adult_charge",
             "extra_child_charge", "included_adults", "included_children", "rate_includes_tax",
             "taxes_and_charges", "meal_plan", "is_refundable", "free_cancellation", "free_cancellation_hours"],
            as_dict=True
        )
        if plan:
            return plan

    # Public active plan covering date
    public_plan = frappe.db.sql("""
        SELECT name, plan_name, rate, discount_percentage, extra_adult_charge,
               extra_child_charge, included_adults, included_children, rate_includes_tax,
               taxes_and_charges, meal_plan, is_refundable, free_cancellation, free_cancellation_hours
        FROM `tabRoom Rate Plan`
        WHERE room_type = %s
        AND active = 1
        AND (customer IS NULL OR customer = '')
        AND (customer_group IS NULL OR customer_group = '')
        AND valid_from <= %s AND valid_to >= %s
        ORDER BY rate ASC LIMIT 1
    """, (room_type, date, date), as_dict=True)

    if public_plan:
        return public_plan[0]

    # Any active public rate plan as fallback if dates do not match
    any_plan = frappe.db.sql("""
        SELECT name, plan_name, rate, discount_percentage, extra_adult_charge,
               extra_child_charge, included_adults, included_children, rate_includes_tax,
               taxes_and_charges, meal_plan, is_refundable, free_cancellation, free_cancellation_hours
        FROM `tabRoom Rate Plan`
        WHERE room_type = %s AND active = 1
        AND (customer IS NULL OR customer = '')
        AND (customer_group IS NULL OR customer_group = '')
        ORDER BY rate ASC LIMIT 1
    """, room_type, as_dict=True)
    if any_plan:
        return any_plan[0]

    # Default rate from Room Type
    rt_default = frappe.db.get_value("Hotel Room Type", room_type, "default_rate") or 0.0
    return {
        "name": None,
        "plan_name": "Standard Rate",
        "rate": flt(rt_default),
        "discount_percentage": 0.0,
        "extra_adult_charge": 0.0,
        "extra_child_charge": 0.0,
        "included_adults": 0,
        "included_children": 0,
        "rate_includes_tax": 0,
        "taxes_and_charges": None,
        "meal_plan": "Room Only",
        "is_refundable": 1,
        "free_cancellation": 0,
        "free_cancellation_hours": 0
    }


def calculate_room_nightly_price(room_type, date=None, customer=None, rate_plan=None, adults=1, children=0):
    """
    Central calculation for single-room nightly rate:
    base_rate = plan_rate * (1 - discount/100)
    extra_charges = extra_adults * extra_adult_charge + extra_children * extra_child_charge
    total_nightly_rate = base_rate + extra_charges (in Decimal)
    """
    plan = resolve_rate_plan(room_type, date=date, customer=customer, rate_plan=rate_plan)
    
    plan_rate = to_decimal(plan.get("rate") or 0.0)
    disc_pct = to_decimal(plan.get("discount_percentage") or 0.0)
    if disc_pct < Decimal("0"):
        disc_pct = Decimal("0")
    if disc_pct > Decimal("100"):
        disc_pct = Decimal("100")
        
    base_rate = (plan_rate * (Decimal("1") - (disc_pct / Decimal("100")))).quantize(TWOPLACES, rounding=ROUND_HALF_UP)

    adults_cnt = cint(adults) or 1
    children_cnt = cint(children) or 0
    
    inc_adults = cint(plan.get("included_adults"))
    inc_children = cint(plan.get("included_children"))
    
    extra_a = max(0, adults_cnt - inc_adults) if inc_adults else 0
    extra_c = max(0, children_cnt - inc_children) if inc_children else 0
    
    extra_a_charge = to_decimal(plan.get("extra_adult_charge") or 0.0)
    extra_c_charge = to_decimal(plan.get("extra_child_charge") or 0.0)
    
    extra_total = (Decimal(str(extra_a)) * extra_a_charge + Decimal(str(extra_c)) * extra_c_charge).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    total_nightly = (base_rate + extra_total).quantize(TWOPLACES, rounding=ROUND_HALF_UP)

    return {
        "plan": plan,
        "base_rate": base_rate,
        "extra_charges": extra_total,
        "nightly_rate": total_nightly,
        "rate_float": float(total_nightly),
    }


def calculate_stay_quote(room_type, check_in_date, check_out_date, adults=1, children=0, rooms=1,
                         rate_plan=None, customer=None, settings=None):
    """
    Central, high-precision pricing quotation for a complete booking / reservation.
    Used identically across Room Search, Booking, Front Desk, and Razorpay calculations.
    Returns Decimal objects & float summaries.
    """
    if not settings:
        settings = get_settings()

    ci = getdate(check_in_date)
    co = getdate(check_out_date)
    nights = max(date_diff(co, ci), 1)
    min_nights = cint(settings.min_billable_nights) or 1
    billable_nights = max(nights, min_nights)
    rooms_count = max(cint(rooms), 1)

    # Distribute adults and children across rooms
    adults_per_room = _split_guests(cint(adults) or 1, rooms_count)
    children_per_room = list(reversed(_split_guests(cint(children) or 0, rooms_count)))

    room_lines = []
    total_room_charges = Decimal("0.00")
    total_extra_charges = Decimal("0.00")
    total_net = Decimal("0.00")

    plan_info = None

    for r_idx in range(rooms_count):
        r_adults = adults_per_room[r_idx]
        r_children = children_per_room[r_idx]
        pricing = calculate_room_nightly_price(
            room_type=room_type,
            date=ci,
            customer=customer,
            rate_plan=rate_plan,
            adults=r_adults,
            children=r_children
        )
        if not plan_info:
            plan_info = pricing["plan"]

        r_base = pricing["base_rate"]
        r_extras = pricing["extra_charges"]
        r_nightly = pricing["nightly_rate"]

        r_room_charges = (r_base * Decimal(str(billable_nights))).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
        r_extra_charges = (r_extras * Decimal(str(billable_nights))).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
        r_net = r_room_charges + r_extra_charges

        total_room_charges += r_room_charges
        total_extra_charges += r_extra_charges
        total_net += r_net

        room_lines.append({
            "room_index": r_idx + 1,
            "adults": r_adults,
            "children": r_children,
            "base_rate": float(r_base),
            "extra_charges": float(r_extras),
            "nightly_rate": float(r_nightly),
            "net_total": float(r_net),
            "qty": billable_nights,
        })

    # Taxes calculation using ERPNext engine or template
    taxes, grand_total, tax_breakdown = _compute_quote_taxes(room_type, room_lines, settings)

    return {
        "room_type": room_type,
        "rate_plan": plan_info.get("name"),
        "plan_name": plan_info.get("plan_name") or "Standard Rate",
        "meal_plan": plan_info.get("meal_plan") or "Room Only",
        "is_refundable": cint(plan_info.get("is_refundable")),
        "free_cancellation": cint(plan_info.get("free_cancellation")),
        "free_cancellation_hours": cint(plan_info.get("free_cancellation_hours")),
        "nights": nights,
        "billable_nights": billable_nights,
        "rooms_count": rooms_count,
        "room_charges": float(total_room_charges),
        "extra_guest_charges": float(total_extra_charges),
        "net_total": float(total_net),
        "taxes": float(taxes),
        "tax_breakdown": tax_breakdown,
        "total": float(grand_total),
        "rooms": room_lines,
        "currency": getattr(settings, "currency", None) or frappe.db.get_default("currency") or "INR",
        # Decimals for internal strict calculations
        "_decimal": {
            "room_charges": total_room_charges,
            "extra_guest_charges": total_extra_charges,
            "net_total": total_net,
            "taxes": taxes,
            "grand_total": grand_total,
        }
    }


def _split_guests(total, buckets):
    base, rem = divmod(total, buckets)
    return [base + (1 if i < rem else 0) for i in range(buckets)]


def _compute_quote_taxes(room_type, room_lines, settings):
    """Computes exact taxes via ERPNext Sales Invoice template."""
    net_sum = sum(Decimal(str(r["net_total"])) for r in room_lines).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    
    if not getattr(settings, "sales_taxes_template", None):
        return Decimal("0.00"), net_sum, []

    try:
        inv = frappe.new_doc("Sales Invoice")
        inv.company = getattr(settings, "company", None) or get_company()
        inv.currency = getattr(settings, "currency", None) or frappe.db.get_default("currency") or "INR"
        inv.conversion_rate = 1
        inv.plc_conversion_rate = 1
        inv.taxes_and_charges = settings.sales_taxes_template
        item_code = get_room_item(room_type)
        
        for r in room_lines:
            inv.append("items", {
                "item_code": item_code,
                "qty": r["qty"],
                "rate": r["nightly_rate"],
                "price_list_rate": r["nightly_rate"],
                "conversion_factor": 1,
                "item_tax_rate": "{}"
            })
            
        template = frappe.get_doc("Sales Taxes and Charges Template", settings.sales_taxes_template)
        for t in template.taxes:
            inv.append("taxes", {f: t.get(f) for f in ("charge_type", "account_head", "description", "rate", "row_id",
                                                       "included_in_print_rate", "cost_center", "tax_amount")})
        inv.calculate_taxes_and_totals()
        
        taxes = to_decimal(inv.total_taxes_and_charges)
        grand_total = to_decimal(inv.grand_total)
        breakdown = [
            {"description": t.description or t.account_head, "amount": float(to_decimal(t.base_tax_amount_after_discount_amount or t.tax_amount))}
            for t in inv.taxes if flt(t.tax_amount)
        ]
        return taxes, grand_total, breakdown
    except Exception as e:
        frappe.log_error(title="Tax calculation fallback", message=str(e))
        return Decimal("0.00"), net_sum, []
