# Sky Hotel Management System (Hospitality Core)

Lean, standard-ERPNext-first hotel front-desk management, online guest booking, and channel management application for Frappe / ERPNext.

---

## 1. Architecture Overview

Hospitality Core unifies hotel front-desk operations, online guest bookings, and channel manager integrations directly with **standard ERPNext native workflows**:

- **Hotel Inventory & Stays**: Custom DocTypes: `Hotel Room Type`, `Hotel Room`, `Room Rate Plan`, and `Hotel Reservation` (with `Hotel Reservation Stay` child table for room moves and rate tracking).
- **Guest Profiles**: Standard ERPNext **Customer** with custom fields (`is_hotel_guest`, `guest_id_type`, `guest_id_number`).
- **Billing & Folio**: Standard ERPNext **Payment Entry** (for advance or direct receipts) and **Sales Invoice** (automatically created & submitted at check-out, with advances automatically allocated).
- **Maintenance**: Standard ERPNext **Issue** with custom fields `hotel_room` and `hotel_reservation`. Rooms automatically transition to `Out of Order` upon opening issues and back to Available/Dirty upon resolution.
- **Housekeeping**: Handled directly on `Hotel Room` via statuses (`Available`, `Occupied`, `Dirty`, `Out of Order`) and Mark Dirty / Mark Clean actions with bulk list view support.
- **Front Desk Console**: Real-time visual console featuring Room Board, Arrival/Departure grids, Tape Chart, Housekeeping, and OTA Channel management.
- **Online Booking Portal**: Fully self-contained, responsive guest booking web application built into the app (`/home`, `/my-profile`, `/my-bookings`).
- **Payment Gateway**: Centralized Razorpay integration supporting Card, UPI, and scannable QR payments with webhook reconciliation.
- **Channel Manager (OTA)**: Inbound reservation feed integration with Channex.io for multi-OTA booking ingestion and staged acceptance.
- **Zero Hardcoding**: All configurations (Company, Default Room Item, Taxes, Cost Center, Balances, Policies) live in the `Hotel Settings` single doctype.

---

## 2. Setup & Configuration Guide

### Step 1: Configure Hotel Settings
Navigate to **Hotel Settings** from the Hotel Workspace or Awesome Bar:
1. **Company**: Select your hotel company.
2. **Default Room Item**: Select the non-stock service Item representing room rent.
3. **Status After Maintenance**: Select whether rooms become `Available` or `Dirty` after maintenance issues are resolved.
4. **Billing & Controls**: Set `Block Check-out if Balance Remaining` and tolerance as needed.
5. **Hotel Branding**: Configure Hotel Name, Star Rating, Contact info, Logo, and HD Cover Image.

### Step 2: Hotel Rooms & Types
1. Create **Hotel Room Type** records with default rates, occupancy rules, amenities, and room gallery photos.
2. Create **Hotel Room** records assigned to room types and floors.
3. (Optional) Set up **Room Rate Plan** records for date-range, customer-specific, or customer-group-specific discounted rates.

### Step 3: Razorpay Payment Integration (Optional)
Navigate to **Razorpay Integration Settings**:
1. Enter your **Key ID** and **Key Secret**.
2. Set mode to **Test** or **Live**.
3. Enable online bookings and configure the checkout expiry window (default 15 minutes).

### Step 4: Channex OTA Integration (Optional)
Navigate to **Hotel Channex Settings**:
1. Select Environment (**Staging** or **Production**).
2. Enter your **Channex API Key** and **Property ID**.
3. Map your ERPNext Room Types to Channex Room Types in **Hotel Channex Room Mapping**.
4. Set up the webhook URL or rely on the automated 15-minute polling scheduler.

---

## 3. Operations Workflow

1. **New Reservation**: Create a `Hotel Reservation` manually or accept an incoming OTA booking. Select guest (Customer), Room Type, Room, and dates. Rates are resolved automatically via the centralized pricing engine.
2. **Check In**: Click **Check In** on arrival date. The room becomes `Occupied` and the reservation is marked `Checked In`.
3. **Move Room**: If a guest needs a room change, click **Move Room**. Old room becomes `Dirty` (or `Out of Order` if an issue is logged), and new room becomes `Occupied`.
4. **Receive Payment**: Click **Receive Payment** or generate a Razorpay payment link. Supports standard `Payment Entry` tied to the reservation.
5. **Check Out**: Click **Check Out**. System validates outstanding balance, generates and submits a standard `Sales Invoice`, auto-allocates payments, and sets the room to `Dirty`.
6. **Housekeeping**: Mark rooms clean individually or using the **Mark Clean** action in the Hotel Room list.

---

## 4. Built-in Web Pages & Portal

The custom app includes self-contained guest-facing web pages located under `hospitality_core/www/` and `hospitality_core/public/`:

- **`/home`**: Complete hotel website with live date availability search, guest counter, room gallery, rate plan selection, custom partial/full payment amount selection, and direct checkout redirect.
- **`/my-profile`**: Guest account profile manager for updating name, contact info, and credentials.
- **`/my-bookings`**: Self-service booking history and live stay status dashboard for guests.
- **`/hotel-pay`**: Guest checkout portal supporting Card, simulated UPI ID, and scannable QR test payments.

All assets (HTML, CSS, JS) reside directly in the custom app repository. Installing the app on any bench immediately deploys and serves these pages without any manual copying or configuration.

---

## 5. Running Acceptance & Integration Tests

Execute the comprehensive test suites via bench:

```bash
# Run core hospitality lifecycle & audit tests
bench --site <site-name> execute hospitality_core.tests.test_audit.run_all

# Run Razorpay payment methods test (Card, UPI, QR)
bench --site <site-name> execute hospitality_core.tests.test_payment_options.run_test_payment_options

# Run Channex OTA integration test
bench --site <site-name> execute hospitality_core.tests.test_channex.run_test_channex
```

---

## 6. License

GNU General Public License v2.0 (GPL-2.0)
