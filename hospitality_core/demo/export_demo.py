"""Developer helper: snapshot this site's RJ Hotel demo into demo_data.json + demo_files/.

    bench --site <site> execute hospitality_core.demo.export_demo.export

Dates are stored as day offsets from the day the demo was seeded, so the loader can
replay them relative to "today" on any site.
"""
import json
import os
import re
import shutil

import frappe
from frappe.utils import getdate

HERE = os.path.dirname(__file__)
BASE_DATE = "2026-12-14"  # day the original demo was seeded
SKIP = {"name", "owner", "creation", "modified", "modified_by", "docstatus", "idx", "parent",
        "parentfield", "parenttype", "doctype", "_user_tags", "_comments", "_assign", "_liked_by",
        "_seen", "lft", "rgt", "old_parent"}
# accounting / site-specific links that must come from the target site, not from here
SETTINGS_SKIP = {"company", "default_room_item", "guest_customer_group", "guest_territory",
                 "sales_taxes_template", "cost_center", "restaurant_pos_profile", "room_pos_profile",
                 "default_advance_mode"}


def clean(d, extra_skip=()):
    out = {}
    for k, v in d.items():
        if k in SKIP or k in extra_skip or v in (None, ""):
            continue
        if isinstance(v, list):
            v = [clean(dict(r)) for r in v]
        elif hasattr(v, "isoformat"):
            v = str(v)
        out[k] = v
    return out


def offset(d):
    return (getdate(d) - getdate(BASE_DATE)).days if d else None


def export():
    data = {"base_date": BASE_DATE}
    s = frappe.get_single("Hotel Settings")
    data["settings"] = clean(s.as_dict(), SETTINGS_SKIP)

    data["amenities"] = [clean(frappe.get_doc("Hotel Amenity", n).as_dict()) | {"name": n}
                         for n in frappe.get_all("Hotel Amenity", pluck="name", order_by="creation")]
    data["room_types"] = [clean(frappe.get_doc("Hotel Room Type", n).as_dict(), {"item"}) | {"name": n}
                          for n in frappe.get_all("Hotel Room Type", pluck="name", order_by="creation")]
    data["rooms"] = [clean(frappe.get_doc("Hotel Room", n).as_dict(), {"status", "current_reservation"}) | {"name": n}
                     for n in frappe.get_all("Hotel Room", pluck="name", order_by="name")]
    data["rate_plans"] = [clean(frappe.get_doc("Room Rate Plan", n).as_dict(), {"company"}) | {"name": n}
                          for n in frappe.get_all("Room Rate Plan", pluck="name", order_by="creation")]

    reservations = frappe.get_all("Hotel Reservation", fields=["*"], order_by="creation")
    customers = sorted({r.customer for r in reservations})
    data["guests"] = []
    for c in customers:
        cd = frappe.db.get_value("Customer", c, ["customer_name", "mobile_no", "email_id"], as_dict=True)
        data["guests"].append({k: v for k, v in cd.items() if v})

    data["reservations"] = []
    for r in reservations:
        pays = frappe.get_all("Payment Entry", filters={"hotel_reservation": r.name, "docstatus": 1},
                              fields=["mode_of_payment", "paid_amount", "reference_no"], order_by="creation")
        stay = frappe.get_all("Hotel Reservation Stay", filters={"parent": r.name}, fields=["room"], limit=1)
        data["reservations"].append({
            "guest": frappe.db.get_value("Customer", r.customer, "customer_name"),
            "status": r.status, "room_type": r.room_type,
            "room": r.room or (stay[0].room if stay else None),
            "rate_plan": r.rate_plan, "guest_id_type": r.guest_id_type, "guest_id_number": r.guest_id_number, "adults": r.adults, "children": r.children, "remarks": r.remarks,
            "check_in": offset(r.check_in_date), "check_out": offset(r.check_out_date),
            "website_user": r.owner if r.owner.endswith("@rjhotels.example") else None,
            "payments": [dict(mode=p.mode_of_payment, amount=p.paid_amount, reference=p.reference_no) for p in pays],
        })

    data["ota_reservations"] = []
    for o in frappe.get_all("OTA Reservation", fields=["*"], order_by="creation"):
        row = clean(o, {"company", "hotel_reservation", "accepted_by", "rejected_by", "accepted_on", "rejected_on"})
        row["check_in_date"], row["check_out_date"] = offset(o.check_in_date), offset(o.check_out_date)
        data["ota_reservations"].append(row)

    data["issues"] = [dict(i) for i in frappe.get_all(
        "Issue", filters={"subject": ["in", ["AC not cooling", "Bathroom tap leaking"]]},
        fields=["subject", "hotel_room", "status", "priority", "description"])]

    data["users"] = []
    for u in frappe.get_all("User", filters={"name": ["like", "%@rjhotels.example"]},
                            fields=["name", "first_name", "last_name", "user_type"]):
        roles = [x for x in frappe.get_roles(u.name) if x not in ("All", "Guest", "Desk User")]
        cust = frappe.db.get_value("Contact", {"user": u.name}, "name")
        data["users"].append({"email": u.name, "first_name": u.first_name, "last_name": u.last_name,
                              "user_type": u.user_type, "roles": roles})

    files_dir = os.path.join(HERE, "demo_files")
    shutil.rmtree(files_dir, ignore_errors=True)
    os.makedirs(files_dir)
    text = json.dumps(data, indent=1, default=str)
    for url in sorted(set(re.findall(r'/files/[A-Za-z0-9._-]+', text))):
        src = frappe.get_site_path("public", url.lstrip("/"))
        if os.path.exists(src):
            shutil.copy(src, files_dir)
    with open(os.path.join(HERE, "demo_data.json"), "w") as f:
        f.write(text)
    print("exported", {k: len(v) for k, v in data.items() if isinstance(v, list)}, "files:", len(os.listdir(files_dir)))
