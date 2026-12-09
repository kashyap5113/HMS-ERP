import frappe
from frappe.model.document import Document
from frappe.utils import get_url


class HotelChannexSettings(Document):
    def validate(self):
        # Auto-compute webhook URL
        base_url = get_url().rstrip("/")
        self.webhook_url = f"{base_url}/api/method/hospitality_core.api.channex.handle_webhook"

