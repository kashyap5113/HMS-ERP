import frappe

no_cache = 1

def get_context(context):
    hotel = frappe.get_cached_doc("Hotel Settings")
    context.no_breadcrumbs = 1
    context.no_header = 1
    context.title = f"My Bookings · {hotel.hotel_name}" if hotel.hotel_name else "My Bookings"
    return context

