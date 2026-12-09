import json
import frappe
from frappe import _
from frappe.utils import flt, getdate, now_datetime
from hospitality_core.integrations.channex.client import ChannexClient, ChannexAPIError


def process_booking_revision(revision_payload, ack_after_save=True, client=None):
    """
    Parses a single booking revision item from Channex feed or webhook.
    Creates or updates an OTA Reservation doc in Pending / Modified / Cancelled state.
    NEVER automatically creates an ERPNext Hotel Reservation.
    """
    data = revision_payload.get("data", revision_payload)
    attributes = data.get("attributes", {})
    relationships = data.get("relationships", {})

    revision_id = data.get("id") or revision_payload.get("id")
    booking_id = (
        attributes.get("booking_id")
        or relationships.get("booking", {}).get("data", {}).get("id")
        or revision_id
    )

    if not booking_id:
        frappe.log_error(title="Channex Sync", message=f"Revision missing booking ID: {json.dumps(revision_payload)}")
        return None

    # Status in Channex: 'new', 'modified', 'cancelled'
    raw_status = (attributes.get("status") or attributes.get("state") or "new").lower()
    if "cancel" in raw_status:
        booking_status = "Cancelled"
    elif "modif" in raw_status:
        booking_status = "Modified"
    else:
        booking_status = "New"

    channel = attributes.get("channel_name") or attributes.get("ota_name") or "OTA"
    property_id = (
        attributes.get("property_id")
        or relationships.get("property", {}).get("data", {}).get("id")
        or frappe.db.get_single_value("Hotel Channex Settings", "channex_property_id")
    )

    # Guest details
    customer_info = attributes.get("customer") or {}
    first_name = customer_info.get("name") or customer_info.get("first_name") or ""
    last_name = customer_info.get("surname") or customer_info.get("last_name") or ""
    guest_name = f"{first_name} {last_name}".strip() or attributes.get("guest_name") or "OTA Guest"
    guest_email = customer_info.get("email") or attributes.get("guest_email") or ""
    guest_phone = customer_info.get("phone") or attributes.get("guest_phone") or ""

    check_in = attributes.get("arrival_date") or attributes.get("check_in_date")
    check_out = attributes.get("departure_date") or attributes.get("check_out_date")

    # Rooms & Guests
    rooms_data = attributes.get("rooms") or []
    room_count = len(rooms_data) if rooms_data else int(attributes.get("rooms_count") or 1)
    channex_room_type_id = ""
    adults = int(attributes.get("adults") or 1)
    children = int(attributes.get("children") or 0)

    if rooms_data:
        first_room = rooms_data[0]
        channex_room_type_id = first_room.get("room_type_id") or first_room.get("id") or ""
        if "adults" in first_room:
            adults = int(first_room.get("adults") or 1)
        if "children" in first_room:
            children = int(first_room.get("children") or 0)
    else:
        channex_room_type_id = attributes.get("room_type_id") or ""

    # Financials
    total_amount = flt(attributes.get("total_amount") or attributes.get("amount") or 0.0)
    currency = attributes.get("currency") or "INR"
    if not frappe.db.exists("Currency", currency):
        currency = frappe.db.get_default("currency") or "INR"

    payment_type = attributes.get("payment_collect") or attributes.get("payment_collection_type") or "hotel"
    notes = attributes.get("notes") or attributes.get("special_requests") or ""

    # Resolve Room Type Mapping
    mapped_room_type = None
    if channex_room_type_id:
        mapped_room_type = frappe.db.get_value(
            "Hotel Channex Room Mapping",
            {"channex_room_type_id": channex_room_type_id},
            "hotel_room_type",
        )

    # Resolve Default Company
    settings_company = frappe.db.get_single_value("Hotel Channex Settings", "default_company")
    if not settings_company:
        from hospitality_core.utils import get_company
        settings_company = get_company()

    # Idempotent find or create
    existing_name = frappe.db.get_value("OTA Reservation", {"channex_booking_id": booking_id}, "name")
    if existing_name:
        doc = frappe.get_doc("OTA Reservation", existing_name)
    else:
        doc = frappe.new_doc("OTA Reservation")
        doc.channex_booking_id = booking_id
        doc.import_status = "Pending"

    doc.revision_id = revision_id
    doc.booking_status = booking_status
    doc.channel_name = channel
    doc.channex_property_id = property_id
    doc.company = settings_company
    doc.guest_name = guest_name
    doc.guest_email = guest_email
    doc.guest_phone = guest_phone
    doc.check_in_date = check_in
    doc.check_out_date = check_out
    doc.channex_room_type_id = channex_room_type_id
    if mapped_room_type:
        doc.hotel_room_type = mapped_room_type
    doc.rooms = room_count
    doc.adults = adults
    doc.children = children
    doc.total_amount = total_amount
    doc.currency = currency
    doc.payment_collection_type = payment_type
    doc.special_requests = notes
    doc.raw_payload = json.dumps(revision_payload, indent=2)

    # If it was cancelled by OTA and already imported, reflect that
    if booking_status == "Cancelled" and doc.hotel_reservation:
        # Note: Do not auto-cancel hotel reservation, but flag status and error
        doc.error_message = _("Booking was cancelled in OTA ({0})").format(channel)

    doc.flags.ignore_permissions = True
    doc.save()

    # Acknowledge revision to Channex only AFTER safe database commit
    if ack_after_save and revision_id:
        try:
            if not client:
                client = ChannexClient()
            client.acknowledge_booking_revision(revision_id)
        except Exception as e:
            frappe.log_error(title="Channex Ack Error", message=f"Failed to ack revision {revision_id}: {str(e)}")

    return doc


def poll_revisions_feed():
    """
    Scheduled backup job and manual sync method.
    Fetches unacknowledged booking revisions, processes them, and acknowledges them.
    """
    settings = frappe.get_single("Hotel Channex Settings")
    if not settings.enabled:
        return {"processed": 0, "message": "Channex integration is disabled"}

    frappe.db.set_single_value("Hotel Channex Settings", "sync_status", "Polling...")
    try:
        client = ChannexClient()
        feed_response = client.get_booking_revisions_feed(limit=50)
        revisions = feed_response.get("data") or []

        processed_count = 0
        for item in revisions:
            process_booking_revision(item, ack_after_save=True, client=client)
            processed_count += 1

        frappe.db.set_single_value("Hotel Channex Settings", "last_sync_on", now_datetime())
        frappe.db.set_single_value("Hotel Channex Settings", "sync_status", "Idle")
        frappe.db.set_single_value("Hotel Channex Settings", "last_error", "")
        frappe.db.commit()

        return {"processed": processed_count, "created_or_updated": processed_count}
    except Exception as e:
        err = str(e)
        frappe.db.set_single_value("Hotel Channex Settings", "sync_status", "Error")
        frappe.db.set_single_value("Hotel Channex Settings", "last_error", err)
        frappe.db.commit()
        frappe.log_error(title="Channex Polling Failed", message=err)
        return {"processed": 0, "error": err}

