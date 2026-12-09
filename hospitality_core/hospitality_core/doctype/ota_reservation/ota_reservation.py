import frappe
from frappe.model.document import Document
from frappe.utils import date_diff, getdate


class OTAReservation(Document):
    def validate(self):
        if self.check_in_date and self.check_out_date:
            self.nights = max(date_diff(self.check_out_date, self.check_in_date), 1)

        # Attempt to auto-map room type if blank
        if not self.hotel_room_type and self.channex_room_type_id:
            mapped = frappe.db.get_value(
                "Hotel Channex Room Mapping",
                {"channex_room_type_id": self.channex_room_type_id},
                "hotel_room_type"
            )
            if mapped:
                self.hotel_room_type = mapped

