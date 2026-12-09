import requests
import frappe
from frappe import _


class ChannexAPIError(frappe.ValidationError):
    pass


class ChannexClient:
    """
    HTTP client for Channex.io API v1.
    Handles authentication, environment endpoints, and revision feeds.
    Strictly read-only / inbound for reservations.
    """

    STAGING_BASE_URL = "https://staging.channex.io/api/v1"
    PRODUCTION_BASE_URL = "https://app.channex.io/api/v1"

    def __init__(self, api_key=None, environment=None, property_id=None):
        settings = frappe.get_single("Hotel Channex Settings")
        self.api_key = api_key or (settings.get_password("api_key") if hasattr(settings, "get_password") else settings.api_key)
        self.environment = environment or settings.environment or "Staging"
        self.property_id = property_id or settings.channex_property_id

        if not self.api_key:
            frappe.throw(_("Channex API Key is not configured in Hotel Channex Settings."), ChannexAPIError)

        self.base_url = self.PRODUCTION_BASE_URL if self.environment == "Production" else self.STAGING_BASE_URL

    def _headers(self):
        return {
            "user-api-key": self.api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    def _request(self, method, endpoint, params=None, json_data=None):
        url = f"{self.base_url.rstrip('/')}/{endpoint.lstrip('/')}"
        try:
            response = requests.request(
                method=method,
                url=url,
                headers=self._headers(),
                params=params,
                json=json_data,
                timeout=25,
            )
            response.raise_for_status()
            return response.json() if response.content else {}
        except requests.exceptions.HTTPError as e:
            msg = f"Channex API error {response.status_code}: {response.text}"
            frappe.log_error(title="Channex API Error", message=msg)
            raise ChannexAPIError(msg) from e
        except Exception as e:
            msg = f"Failed to communicate with Channex: {str(e)}"
            frappe.log_error(title="Channex Connection Error", message=msg)
            raise ChannexAPIError(msg) from e

    def test_connection(self):
        """Test API credentials against user or property endpoint"""
        try:
            if self.property_id:
                res = self._request("GET", f"properties/{self.property_id}")
                title = res.get("data", {}).get("attributes", {}).get("title", "")
                return {"success": True, "details": f"Connected to Property '{title}'"}
            else:
                res = self._request("GET", "user/me")
                email = res.get("data", {}).get("attributes", {}).get("email", "")
                return {"success": True, "details": f"Connected as User '{email}'"}
        except Exception as e:
            return {"success": False, "error": str(e)}

    def get_booking_revisions_feed(self, limit=50):
        """
        Fetch unacknowledged booking revisions from the feed.
        GET /api/v1/booking_revisions/feed
        """
        params = {"limit": limit}
        if self.property_id:
            params["property_id"] = self.property_id
        return self._request("GET", "booking_revisions/feed", params=params)

    def acknowledge_booking_revision(self, revision_id):
        """
        Acknowledge a booking revision once stored safely.
        POST /api/v1/booking_revisions/{id}/ack
        """
        if not revision_id:
            return {}
        return self._request("POST", f"booking_revisions/{revision_id}/ack")

    def get_booking(self, booking_id):
        """Fetch full booking details by booking ID"""
        return self._request("GET", f"bookings/{booking_id}")

