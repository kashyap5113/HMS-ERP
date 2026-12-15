"""Load the RJ Hotel & Resorts demo (Hotel Settings → "Load Demo Data" button).

Master data (property details, amenities, room types, rooms, rate plans, guests, users) is
copied as-is from demo_data.json. Reservations are replayed through the app's own booking,
payment, check-in, check-out and cancel logic, with dates shifted so the demo day is "today";
invoices and payments are therefore created in this site's own company and accounts.
"""
import json
import os
import shutil

import frappe
from frappe import _
from frappe.utils import add_days, flt, getdate, nowdate

HERE = os.path.dirname(__file__)
DEMO_PASSWORD = "Demo@2026"
MARKER_USER = "frontdesk@rjhotels.example"


@frappe.whitelist(methods=["POST"])
def load_demo_data():
    frappe.only_for("System Manager")
    if frappe.db.exists("User", MARKER_USER):
        frappe.throw(_("Demo data is already loaded on this site."))
    frappe.enqueue("hospitality_core.demo.loader.run", queue="long", timeout=1800,
                   user=frappe.session.user, enqueue_after_commit=True)
    return {"queued": 1}


def run(user=None):
    original_user = frappe.session.user
    frappe.set_user("Administrator")
    try:
        _load()
        frappe.db.commit()
        msg, indicator = _("Demo data loaded. Demo logins use the password {0}.").format(DEMO_PASSWORD), "green"
    except Exception:
        frappe.db.rollback()
        print(frappe.get_traceback())
        frappe.log_error(title="Hospitality demo data load failed")
        msg, indicator = _("Loading demo data failed. See Error Log for details."), "red"
    finally:
        frappe.set_user(original_user)
    print(msg)
    if user:
        frappe.publish_realtime("hospitality_demo_loaded", {"message": msg, "indicator": indicator}, user=user)


def _load():
    with open(os.path.join(HERE, "demo_data.json")) as f:
        data = json.load(f)
    today = getdate(nowdate())
    day = lambda offset: add_days(today, offset)

    _copy_files()
    settings = _settings(data["settings"])
    company = settings.company

    for row in data["amenities"]:
        _upsert("Hotel Amenity", row)
    for row in data["room_types"]:
        _upsert("Hotel Room Type", dict(row, item=settings.default_room_item))
    for row in data["rooms"]:
        _upsert("Hotel Room", dict(row, status="Available"))
    for row in data["rate_plans"]:
        _upsert("Room Rate Plan", dict(row, company=company))

    guests = {g["customer_name"]: _guest(g, settings) for g in data["guests"]}
    _users(data["users"])
    _reservations(data["reservations"], guests, day)
    _issues(data["issues"])
    _ota(data["ota_reservations"], company, day)


def _copy_files():
    src_dir = os.path.join(HERE, "demo_files")
    dest_dir = frappe.get_site_path("public", "files")
    os.makedirs(dest_dir, exist_ok=True)
    for fname in sorted(os.listdir(src_dir)):
        shutil.copy(os.path.join(src_dir, fname), os.path.join(dest_dir, fname))
        url = "/files/" + fname
        if not frappe.db.exists("File", {"file_url": url}):
            frappe.get_doc({"doctype": "File", "file_name": fname, "file_url": url,
                            "is_private": 0, "folder": "Home"}).insert(ignore_permissions=True)


def _first(doctype, filters=None):
    return frappe.db.get_value(doctype, filters or {}, "name", order_by="creation asc")


def _settings(values):
    s = frappe.get_single("Hotel Settings")
    for field in ("property_images", "property_amenities", "property_highlights", "feature_sections",
                  "offers", "attractions", "directions", "faqs", "social_links"):
        s.set(field, [])
    s.update(values)
    s.company = s.company or frappe.defaults.get_global_default("company") or _first("Company")
    if not s.company:
        frappe.throw(_("Create a Company before loading demo data."))
    s.guest_customer_group = s.guest_customer_group or (
        "Individual" if frappe.db.exists("Customer Group", "Individual") else _first("Customer Group", {"is_group": 0}))
    s.guest_territory = s.guest_territory or (
        "India" if frappe.db.exists("Territory", "India") else _first("Territory", {"is_group": 0}))
    if not s.default_advance_mode and frappe.db.exists("Mode of Payment", "Cash"):
        s.default_advance_mode = "Cash"
    if not s.default_room_item:
        item = "ROOM-CHARGES"
        if not frappe.db.exists("Item", item):
            frappe.get_doc({"doctype": "Item", "item_code": item, "item_name": "Room Charges",
                            "item_group": _first("Item Group", {"is_group": 0}) or "All Item Groups",
                            "stock_uom": "Nos", "is_stock_item": 0, "is_sales_item": 1}).insert(ignore_permissions=True)
        s.default_room_item = item
    s.save(ignore_permissions=True)
    return s


def _upsert(doctype, row):
    row = dict(row)
    name = row.pop("name", None)
    if name and frappe.db.exists(doctype, name):
        doc = frappe.get_doc(doctype, name)
        doc.update(row)
        doc.save(ignore_permissions=True)
    else:
        doc = frappe.get_doc(dict(row, doctype=doctype))
        if name:
            doc.name = name
            doc.flags.name_set = True
        doc.insert(ignore_permissions=True)
    return doc.name


def _guest(g, settings):
    existing = frappe.db.get_value("Customer", {"customer_name": g["customer_name"], "is_hotel_guest": 1}, "name")
    if existing:
        return existing
    return frappe.get_doc({
        "doctype": "Customer", "customer_type": "Individual", "is_hotel_guest": 1,
        "customer_group": settings.guest_customer_group, "territory": settings.guest_territory, **g,
    }).insert(ignore_permissions=True).name


def _users(users):
    from hospitality_core.api.account import get_customer_for_user
    for u in users:
        if frappe.db.exists("User", u["email"]):
            continue
        doc = frappe.get_doc({"doctype": "User", "email": u["email"], "first_name": u["first_name"],
                              "last_name": u.get("last_name"), "user_type": u["user_type"],
                              "send_welcome_email": 0, "new_password": DEMO_PASSWORD})
        doc.flags.no_welcome_mail = True
        doc.insert(ignore_permissions=True)
        doc.add_roles(*[r for r in u["roles"] if frappe.db.exists("Role", r)])
        if u["user_type"] == "Website User":
            get_customer_for_user(u["email"], create=True)


def _mode(mode):
    # The Razorpay gateway's Mode of Payment only accepts verified online payments,
    # so demo counter payments in that mode are recorded as Cash instead.
    from hospitality_core.integrations.razorpay.guards import gateway_mode_of_payment
    if mode == gateway_mode_of_payment():
        mode = "Cash"
    if frappe.db.exists("Mode of Payment", mode):
        return mode
    return frappe.get_doc({"doctype": "Mode of Payment", "mode_of_payment": mode,
                           "type": "Cash" if mode == "Cash" else "Bank"}).insert(ignore_permissions=True).name


def _reservations(rows, guests, day):
    from hospitality_core.api.console import receive_payment
    from hospitality_core.hospitality_core.doctype.hotel_reservation.hotel_reservation import (
        cancel_reservation, check_in, check_out, get_billing_summary)

    for r in rows:
        res = frappe.get_doc({
            "doctype": "Hotel Reservation", "customer": guests[r["guest"]], "status": "Reserved",
            "room_type": r["room_type"], "rate_plan": r.get("rate_plan"),
            "check_in_date": day(r["check_in"]), "check_out_date": day(r["check_out"]),
            "adults": r.get("adults") or 1, "children": r.get("children") or 0, "remarks": r.get("remarks"),
        }).insert(ignore_permissions=True)
        if r.get("website_user"):
            frappe.db.set_value("Hotel Reservation", res.name, "owner", r["website_user"], update_modified=False)

        for p in r["payments"]:
            receive_payment(res.name, _mode(p["mode"]), p["amount"], p.get("reference"))

        if r["status"] in ("Checked In", "Checked Out"):
            check_in(res.name, room=r["room"], guest_id_type=r.get("guest_id_type") or "Passport",
                     guest_id_number=r.get("guest_id_number") or "DEMO1234")
        if r["status"] == "Checked Out":
            # Taxes on this site (e.g. GST) can make the bill larger than the demo payment: settle the rest.
            balance = flt(get_billing_summary(res.name).get("balance"))
            if balance > 0:
                last_mode = r["payments"][-1]["mode"] if r["payments"] else "Cash"
                receive_payment(res.name, _mode(last_mode), balance, "DEMO-SETTLE")
            check_out(res.name)
        elif r["status"] == "Cancelled":
            cancel_reservation(res.name)


def _issues(issues):
    for i in issues:
        doc = frappe.get_doc({"doctype": "Issue", "subject": i["subject"], "hotel_room": i["hotel_room"],
                              "priority": i.get("priority") if frappe.db.exists("Issue Priority", i.get("priority")) else None,
                              "description": i.get("description") or i["subject"], "status": "Open"})
        doc.insert(ignore_permissions=True)
        if i["status"] != "Open":
            doc.status = i["status"]
            doc.save(ignore_permissions=True)


def _ota(rows, company, day):
    for o in rows:
        o = dict(o, doctype="OTA Reservation", company=company,
                 check_in_date=day(o["check_in_date"]), check_out_date=day(o["check_out_date"]))
        if o.get("import_status") == "Rejected":
            o["rejected_by"] = "Administrator"
        frappe.get_doc(o).insert(ignore_permissions=True)
