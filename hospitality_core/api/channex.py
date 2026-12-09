import json
import frappe
from frappe import _
from frappe.utils import getdate, now_datetime, date_diff, flt
from hospitality_core.integrations.channex.client import ChannexClient
from hospitality_core.integrations.channex.sync import (
    poll_revisions_feed,
    process_booking_revision,
)
from hospitality_core.hospitality_core.doctype.hotel_reservation.hotel_reservation import (
    get_room_type_availability,
    get_room_rate,
)
from hospitality_core.utils import get_settings, get_company


@frappe.whitelist(allow_guest=True)
def handle_webhook():
    """
    Webhook endpoint for Channex notifications.
    POST /api/method/hospitality_core.api.channex.handle_webhook

    Accepts webhook events (e.g. booking revision notifications),
    validates configuration, processes revision payload or enqueues feed polling.
    """
    settings = frappe.get_single("Hotel Channex Settings")
    if not settings.enabled:
        return {"status": "ignored", "reason": "Channex integration disabled"}

    try:
        data = frappe.request.get_data()
        payload = json.loads(data) if data else frappe.form_dict
    except Exception:
        payload = frappe.form_dict

    event = payload.get("event") or payload.get("type") or "booking_revision"
    frappe.logger("channex").info(f"Webhook received event: {event}")

    # If payload contains booking revision directly, process it
    if "booking_revision" in payload or payload.get("data", {}).get("type") in ("booking_revision", "booking"):
        try:
            rev_data = payload.get("booking_revision") or payload
            process_booking_revision(rev_data, ack_after_save=True)
        except Exception as e:
            frappe.log_error(title="Channex Webhook Processing Error", message=str(e))
    else:
        # Otherwise enqueue or trigger revision feed fetch to pull latest
        frappe.enqueue(
            "hospitality_core.integrations.channex.sync.poll_revisions_feed",
            queue="short",
            now=frappe.flags.in_test or False,
        )

    return {"status": "ok"}


@frappe.whitelist()
def test_connection():
    """Admin endpoint to verify Channex API key and property connectivity"""
    if frappe.session.user == "Guest":
        frappe.throw(_("Authentication required"), frappe.PermissionError)

    client = ChannexClient()
    return client.test_connection()


@frappe.whitelist()
def manual_poll_revisions():
    """Trigger manual polling of Channex revisions feed"""
    if frappe.session.user == "Guest":
        frappe.throw(_("Authentication required"), frappe.PermissionError)

    return poll_revisions_feed()


@frappe.whitelist()
def get_ota_reservations(status="Pending", channel=None, limit=100):
    """
    Returns list of OTA reservations for Front Desk Console.
    Includes counters for Pending, Accepted, Rejected, Error.
    """
    if frappe.session.user == "Guest":
        frappe.throw(_("Authentication required"), frappe.PermissionError)

    filters = {}
    if status and status != "All":
        filters["import_status"] = status
    if channel:
        filters["channel_name"] = channel

    records = frappe.get_all(
        "OTA Reservation",
        filters=filters,
        fields=[
            "name",
            "channex_booking_id",
            "revision_id",
            "channel_name",
            "guest_name",
            "guest_email",
            "guest_phone",
            "check_in_date",
            "check_out_date",
            "nights",
            "channex_room_type_id",
            "hotel_room_type",
            "rooms",
            "adults",
            "children",
            "total_amount",
            "currency",
            "payment_collection_type",
            "booking_status",
            "import_status",
            "special_requests",
            "hotel_reservation",
            "error_message",
            "accepted_by",
            "accepted_on",
            "modified",
        ],
        order_by="creation desc",
        limit_page_length=int(limit),
    )

    counts = {
        "pending": frappe.db.count("OTA Reservation", {"import_status": "Pending"}),
        "accepted": frappe.db.count("OTA Reservation", {"import_status": "Accepted"}),
        "rejected": frappe.db.count("OTA Reservation", {"import_status": "Rejected"}),
        "error": frappe.db.count("OTA Reservation", {"import_status": "Error"}),
    }

    return {"reservations": records, "counts": counts}


@frappe.whitelist()
def accept_ota_reservation(ota_reservation_name):
    """
    Validates mapping, checks availability, creates a standard Hotel Reservation,
    links the OTA Reservation, and sets import_status to Accepted.
    Does NOT modify the OTA listing or confirm Airbnb requests externally.
    """
    if frappe.session.user == "Guest":
        frappe.throw(_("Authentication required"), frappe.PermissionError)

    ota_res = frappe.get_doc("OTA Reservation", ota_reservation_name)

    if ota_res.import_status == "Accepted" and ota_res.hotel_reservation:
        return {
            "success": True,
            "reservation": ota_res.hotel_reservation,
            "message": _("Reservation already accepted."),
        }

    # 1. Validate Room Type Mapping
    if not ota_res.hotel_room_type:
        # Try auto-mapping again
        if ota_res.channex_room_type_id:
            mapped = frappe.db.get_value(
                "Hotel Channex Room Mapping",
                {"channex_room_type_id": ota_res.channex_room_type_id},
                "hotel_room_type",
            )
            if mapped:
                ota_res.hotel_room_type = mapped
                ota_res.save()

        if not ota_res.hotel_room_type:
            frappe.throw(
                _("Room type mapping missing for Channex Room Type '{0}'. Please map it in Hotel Channex Settings before accepting.").format(
                    ota_res.channex_room_type_id or "Unknown"
                )
            )

    if not frappe.db.exists("Hotel Room Type", ota_res.hotel_room_type):
        frappe.throw(_("Mapped Hotel Room Type '{0}' does not exist.").format(ota_res.hotel_room_type))

    # 2. Validate Dates
    if getdate(ota_res.check_in_date) >= getdate(ota_res.check_out_date):
        frappe.throw(_("Check-out date must be after check-in date."))

    # 3. Check Room Availability using Hospitality Core logic
    avail = get_room_type_availability(
        ota_res.hotel_room_type,
        ota_res.check_in_date,
        ota_res.check_out_date,
        for_update=True,
    )
    if avail["available"] < cint(ota_res.rooms or 1):
        frappe.throw(
            _("Insufficient rooms available! Only {0} {1} room(s) available between {2} and {3}.").format(
                avail["available"],
                ota_res.hotel_room_type,
                ota_res.check_in_date,
                ota_res.check_out_date,
            )
        )

    # 4. Resolve or create Customer
    customer = _get_or_create_customer(ota_res.guest_name, ota_res.guest_email, ota_res.guest_phone)

    # 5. Create Hotel Reservation
    company = ota_res.company or frappe.db.get_single_value("Hotel Channex Settings", "default_company") or get_company()

    rate = get_room_rate(ota_res.hotel_room_type, ota_res.check_in_date, customer)
    nights = max(date_diff(ota_res.check_out_date, ota_res.check_in_date), 1)

    reservation = frappe.new_doc("Hotel Reservation")
    reservation.company = company
    reservation.customer = customer
    reservation.room_type = ota_res.hotel_room_type
    reservation.check_in_date = ota_res.check_in_date
    reservation.check_out_date = ota_res.check_out_date
    reservation.adults = ota_res.adults or 1
    reservation.children = ota_res.children or 0
    reservation.status = "Reserved"
    reservation.remarks = (
        f"OTA Booking from {ota_res.channel_name} (Channex ID: {ota_res.channex_booking_id})\n"
        f"Collection: {ota_res.payment_collection_type}\n"
        f"{ota_res.special_requests or ''}"
    ).strip()

    reservation.append("stays", {
        "room_type": ota_res.hotel_room_type,
        "from_date": ota_res.check_in_date,
        "to_date": ota_res.check_out_date,
        "rate": rate if rate > 0 else (ota_res.total_amount / nights if nights > 0 else 0),
        "nights": nights,
    })

    if ota_res.total_amount > 0:
        reservation.estimated_total = ota_res.total_amount

    reservation.flags.ignore_permissions = True
    reservation.insert()

    # 6. Link and Update OTA Reservation
    ota_res.hotel_reservation = reservation.name
    ota_res.import_status = "Accepted"
    ota_res.accepted_by = frappe.session.user
    ota_res.accepted_on = now_datetime()
    ota_res.error_message = ""
    ota_res.flags.ignore_permissions = True
    ota_res.save()

    return {
        "success": True,
        "reservation": reservation.name,
        "message": _("Reservation {0} created successfully.").format(reservation.name),
    }


@frappe.whitelist()
def reject_ota_reservation(ota_reservation_name, reason=None):
    """Marks the OTA reservation as Rejected without creating an ERPNext reservation."""
    if frappe.session.user == "Guest":
        frappe.throw(_("Authentication required"), frappe.PermissionError)

    ota_res = frappe.get_doc("OTA Reservation", ota_reservation_name)
    ota_res.import_status = "Rejected"
    ota_res.rejected_by = frappe.session.user
    ota_res.rejected_on = now_datetime()
    ota_res.rejection_reason = reason or "Rejected by staff"
    ota_res.flags.ignore_permissions = True
    ota_res.save()

    return {"success": True, "message": _("Reservation rejected.")}


def cint(val, default=0):
    try:
        return int(val)
    except Exception:
        return default


def _get_or_create_customer(guest_name, email, phone):
    """Finds existing Customer or creates a new one cleanly."""
    settings = get_settings()
    customer_group = getattr(settings, "guest_customer_group", None) or "Individual"
    territory = getattr(settings, "guest_territory", None) or "All Territories"

    # Search existing customer
    if email:
        existing = frappe.db.sql(
            """
            SELECT c.name FROM `tabCustomer` c
            LEFT JOIN `tabContact Phone` cp ON cp.parent = c.name
            LEFT JOIN `tabContact Email` ce ON ce.parent = c.name
            WHERE ce.email_id = %s OR c.customer_name = %s
            LIMIT 1
            """,
            (email, guest_name),
            as_dict=True,
        )
        if existing:
            return existing[0].name

    existing_by_name = frappe.db.get_value("Customer", {"customer_name": guest_name}, "name")
    if existing_by_name:
        return existing_by_name

    cust = frappe.new_doc("Customer")
    cust.customer_name = guest_name or "Guest Customer"
    cust.customer_type = "Individual"
    cust.customer_group = customer_group
    cust.territory = territory
    cust.flags.ignore_permissions = True
    cust.flags.ignore_mandatory = True
    cust.insert()
    return cust.name

