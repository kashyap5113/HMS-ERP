import json
import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, getdate
from hospitality_core.integrations.channex.sync import process_booking_revision
from hospitality_core.api.channex import accept_ota_reservation, reject_ota_reservation


class TestChannexIntegration(FrappeTestCase):
    def setUp(self):
        # Create a sample room type if not exists
        if not frappe.db.exists("Hotel Room Type", "Deluxe Test"):
            rt = frappe.new_doc("Hotel Room Type")
            rt.room_type_name = "Deluxe Test"
            rt.standard_rate = 3000
            rt.max_adults = 3
            rt.max_children = 2
            rt.insert(ignore_permissions=True)

        # Create mapping in settings
        settings = frappe.get_single("Hotel Channex Settings")
        settings.enabled = 1
        settings.environment = "Staging"
        settings.api_key = "test_dummy_key"
        settings.channex_property_id = "prop_12345"

        # Check existing mapping
        exists = False
        for m in settings.room_type_mappings:
            if m.channex_room_type_id == "chan_deluxe_1":
                exists = True
                break
        if not exists:
            settings.append("room_type_mappings", {
                "channex_room_type_id": "chan_deluxe_1",
                "channex_room_type_name": "OTA Deluxe Room",
                "hotel_room_type": "Deluxe Test"
            })
        settings.save(ignore_permissions=True)

    def test_inbound_staging_and_idempotency(self):
        """Test that incoming booking revisions are saved to staging and never auto-create hotel reservations."""
        sample_payload = {
            "id": "rev_test_001",
            "type": "booking_revision",
            "attributes": {
                "booking_id": "ota_book_9999",
                "status": "new",
                "channel_name": "Booking.com",
                "customer": {
                    "first_name": "Alice",
                    "last_name": "Smith",
                    "email": "alice.test@example.com",
                    "phone": "+919876543210"
                },
                "arrival_date": str(add_days(getdate(), 10)),
                "departure_date": str(add_days(getdate(), 12)),
                "rooms": [
                    {
                        "room_type_id": "chan_deluxe_1",
                        "adults": 2,
                        "children": 0
                    }
                ],
                "total_amount": 6000.0,
                "currency": "INR",
                "payment_collect": "hotel",
                "notes": "Non-smoking room please"
            }
        }

        # 1. Process revision
        doc = process_booking_revision(sample_payload, ack_after_save=False)
        self.assertIsNotNone(doc)
        self.assertEqual(doc.channex_booking_id, "ota_book_9999")
        self.assertEqual(doc.import_status, "Pending")
        self.assertEqual(doc.booking_status, "New")
        self.assertEqual(doc.guest_name, "Alice Smith")
        self.assertEqual(doc.hotel_room_type, "Deluxe Test")
        self.assertIsNone(doc.hotel_reservation)  # MUST NOT auto-create Hotel Reservation

        # 2. Test Idempotency: re-processing the same booking ID updates the record without creating duplicate
        sample_payload["attributes"]["notes"] = "Updated note: Late check-in"
        doc2 = process_booking_revision(sample_payload, ack_after_save=False)
        self.assertEqual(doc.name, doc2.name)
        self.assertEqual(doc2.special_requests, "Updated note: Late check-in")

    def test_accept_workflow(self):
        """Test accepting an OTA reservation creates a valid Hotel Reservation."""
        sample_payload = {
            "id": "rev_test_002",
            "type": "booking_revision",
            "attributes": {
                "booking_id": "ota_book_8888",
                "status": "new",
                "channel_name": "Expedia",
                "customer": {
                    "first_name": "Bob",
                    "last_name": "Jones",
                    "email": "bob.test@example.com",
                    "phone": "+919876543211"
                },
                "arrival_date": str(add_days(getdate(), 15)),
                "departure_date": str(add_days(getdate(), 17)),
                "rooms": [
                    {
                        "room_type_id": "chan_deluxe_1",
                        "adults": 2,
                        "children": 0
                    }
                ],
                "total_amount": 7500.0,
                "currency": "INR",
                "payment_collect": "channel",
                "notes": "High floor request"
            }
        }

        doc = process_booking_revision(sample_payload, ack_after_save=False)
        self.assertEqual(doc.import_status, "Pending")

        # Accept
        result = accept_ota_reservation(doc.name)
        self.assertTrue(result.get("success"))
        res_name = result.get("reservation")
        self.assertTrue(bool(res_name))

        # Check doc state
        doc.reload()
        self.assertEqual(doc.import_status, "Accepted")
        self.assertEqual(doc.hotel_reservation, res_name)

        # Check Hotel Reservation doc
        res_doc = frappe.get_doc("Hotel Reservation", res_name)
        self.assertEqual(res_doc.room_type, "Deluxe Test")
        self.assertEqual(res_doc.status, "Reserved")
        self.assertEqual(res_doc.adults, 2)
        self.assertIn("Expedia", res_doc.remarks)

    def test_reject_workflow(self):
        """Test rejecting an OTA reservation does not create a Hotel Reservation."""
        sample_payload = {
            "id": "rev_test_003",
            "type": "booking_revision",
            "attributes": {
                "booking_id": "ota_book_7777",
                "status": "new",
                "channel_name": "Airbnb",
                "customer": {
                    "first_name": "Charlie",
                    "last_name": "Brown",
                    "email": "charlie.test@example.com"
                },
                "arrival_date": str(add_days(getdate(), 20)),
                "departure_date": str(add_days(getdate(), 22)),
                "rooms": [{"room_type_id": "chan_deluxe_1"}],
                "total_amount": 5000.0
            }
        }

        doc = process_booking_revision(sample_payload, ack_after_save=False)
        result = reject_ota_reservation(doc.name, reason="Overbooking conflict")
        self.assertTrue(result.get("success"))

        doc.reload()
        self.assertEqual(doc.import_status, "Rejected")
        self.assertEqual(doc.rejection_reason, "Overbooking conflict")
        self.assertIsNone(doc.hotel_reservation)


def run_manual_test():
    print("Starting Channex integration verification...")
    # 1. Setup Room Type & mapping
    rt_name = frappe.db.get_value("Hotel Room Type", {}, "name") or "Standard"
    settings = frappe.get_single("Hotel Channex Settings")
    settings.enabled = 1
    settings.environment = "Staging"
    settings.api_key = "test_key_sample"
    settings.channex_property_id = "prop_abc_123"

    exists = False
    for m in settings.room_type_mappings:
        if m.channex_room_type_id == "chan_test_rt":
            exists = True
            m.hotel_room_type = rt_name
            break
    if not exists:
        settings.append("room_type_mappings", {
            "channex_room_type_id": "chan_test_rt",
            "channex_room_type_name": "OTA Room Standard",
            "hotel_room_type": rt_name
        })
    settings.save(ignore_permissions=True)
    frappe.db.commit()

    # 2. Test Inbound Feed Staging
    payload = {
        "id": "rev_verify_001",
        "type": "booking_revision",
        "attributes": {
            "booking_id": "ota_channex_verify_99",
            "status": "new",
            "channel_name": "Booking.com",
            "customer": {
                "first_name": "John",
                "last_name": "Doe",
                "email": "johndoe.ota@example.com",
                "phone": "+919800011122"
            },
            "arrival_date": str(add_days(getdate(), 12)),
            "departure_date": str(add_days(getdate(), 14)),
            "rooms": [{"room_type_id": "chan_test_rt", "adults": 2}],
            "total_amount": 5500.0,
            "currency": "INR",
            "payment_collect": "hotel",
            "notes": "Late check-in requested"
        }
    }
    doc = process_booking_revision(payload, ack_after_save=False)
    assert doc.import_status == "Pending", "Expected Pending status on staging"
    assert not doc.hotel_reservation, "Hotel reservation must NOT be created on staging"
    print(f"✓ Inbound revision successfully staged as: {doc.name} (Pending)")

    # 3. Test Accept Workflow
    acc_res = accept_ota_reservation(doc.name)
    assert acc_res.get("success"), f"Accept failed: {acc_res}"
    hotel_res = acc_res.get("reservation")
    doc.reload()
    assert doc.import_status == "Accepted", "Expected Accepted import status"
    assert doc.hotel_reservation == hotel_res, "Hotel reservation link missing"
    print(f"✓ Accepted successfully! Created Hotel Reservation: {hotel_res}")

    # 4. Test Reject Workflow with another revision
    payload_rej = {
        "id": "rev_verify_002",
        "type": "booking_revision",
        "attributes": {
            "booking_id": "ota_channex_verify_88",
            "status": "new",
            "channel_name": "Airbnb",
            "customer": {"first_name": "Jane", "last_name": "Doe"},
            "arrival_date": str(add_days(getdate(), 18)),
            "departure_date": str(add_days(getdate(), 20)),
            "rooms": [{"room_type_id": "chan_test_rt"}],
            "total_amount": 4200.0
        }
    }
    doc_rej = process_booking_revision(payload_rej, ack_after_save=False)
    rej_res = reject_ota_reservation(doc_rej.name, reason="Testing rejection flow")
    assert rej_res.get("success"), f"Reject failed: {rej_res}"
    doc_rej.reload()
    assert doc_rej.import_status == "Rejected"
    assert doc_rej.rejection_reason == "Testing rejection flow"
    assert not doc_rej.hotel_reservation
    print(f"✓ Rejected successfully: {doc_rej.name}")

    print("ALL CHANNEX INTEGRATION CHECKS PASSED SUCCESSFULLY!")
