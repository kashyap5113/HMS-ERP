(function () {
  "use strict";

  /* =====================================================================
   * 1. CONFIGURATION
   * ===================================================================== */
  const HOTEL_CONFIG = {
    apiBaseUrl: "/api/method/",
    apiModule: "hospitality_core.api.website.",
    accountModule: "hospitality_core.api.account.",
    locale: "en-IN",
    fallbackImage:
      "data:image/svg+xml;charset=UTF-8," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#e9eef5"/>' +
        '<path d="M330 360l60-80 50 60 30-40 70 60z" fill="#c3ccd9"/><circle cx="340" cy="250" r="26" fill="#c3ccd9"/></svg>'
      )
  };

  /* =====================================================================
   * 2. API LAYER
   * ===================================================================== */
  function csrfToken() {
    const app = document.getElementById("hotel-booking-app");
    const fromPage = app && app.dataset.csrf;
    if (fromPage && fromPage !== "None") return fromPage;
    return (window.frappe && window.frappe.csrf_token && window.frappe.csrf_token !== "None") ? window.frappe.csrf_token : "";
  }

  class ApiError extends Error {
    constructor(message, status, type) { super(message); this.status = status; this.type = type; }
  }

  async function callApi(method, params, httpMethod, moduleName) {
    const verb = httpMethod || "GET";
    let url = HOTEL_CONFIG.apiBaseUrl + (moduleName || HOTEL_CONFIG.apiModule) + method;
    const opts = { method: verb, credentials: "same-origin", headers: { Accept: "application/json" } };
    if (verb === "GET") {
      const qs = new URLSearchParams();
      Object.keys(params || {}).forEach(function (k) {
        if (params[k] !== undefined && params[k] !== null && params[k] !== "") qs.append(k, params[k]);
      });
      if (qs.toString()) url += "?" + qs.toString();
    } else {
      opts.headers["Content-Type"] = "application/json";
      const token = csrfToken();
      if (token) opts.headers["X-Frappe-CSRF-Token"] = token;
      opts.body = JSON.stringify(params || {});
    }
    let res;
    try {
      res = await fetch(url, opts);
    } catch (e) {
      throw new ApiError("We could not reach the hotel server. Please check your connection and try again.", 0, "NetworkError");
    }
    let body = null;
    try { body = await res.json(); } catch (e) { body = null; }
    if (!res.ok) {
      let msg = "";
      if (body && body._server_messages) {
        try {
          msg = JSON.parse(JSON.parse(body._server_messages)[0]).message || "";
          msg = new DOMParser().parseFromString(msg, "text/html").body.textContent || msg;
        } catch (e) { msg = ""; }
      }
      if (!msg) {
        msg = res.status === 429 ? "Too many requests. Please wait a moment and try again."
          : res.status === 404 ? "This information is not available right now."
          : "Something went wrong. Please try again.";
      }
      throw new ApiError(msg, res.status, body && body.exc_type);
    }
    return body ? body.message : null;
  }

  const HotelAPI = {
    getSiteData: function () { return callApi("get_site_data"); },
    getRoomType: function (roomType) { return callApi("get_room_type", { room_type: roomType }); },
    searchAvailability: function (s, roomType) {
      return callApi("search_availability", { check_in: s.checkIn, check_out: s.checkOut, adults: s.adults,
        children: s.children, rooms: s.rooms, room_type: roomType || "" });
    },
    getQuote: function (roomType, ratePlan, s) {
      return callApi("get_quote", { room_type: roomType, rate_plan: ratePlan || "", check_in: s.checkIn,
        check_out: s.checkOut, adults: s.adults, children: s.children, rooms: s.rooms });
    },
    createBooking: function (payload) { return callApi("create_booking", payload, "POST"); },
    getSession: function () { return callApi("get_session", {}, "GET", HOTEL_CONFIG.accountModule); }
  };

  /* Map API payloads to the shapes used by the renderers. */
  function mapImages(list) {
    return (list || []).map(function (i, idx) {
      return { image: i.url, image_caption: i.caption || "", is_primary_image: i.is_primary ? 1 : 0, display_order: idx + 1 };
    });
  }
  function mapAmenities(list) {
    return (list || []).map(function (a) {
      return { amenity: a.name, icon_name: a.icon, is_available: a.available ? 1 : 0, additional_information: a.info || "" };
    });
  }
  function mapHotel(h) {
    return {
      hotel_name: h.name, property_short_description: h.short_description, property_description: h.description,
      hotel_logo: h.logo, cover_image: h.cover_image, star_rating: h.star_rating, contact_number: h.contact_number,
      email_address: h.email, website: h.website, address_line: h.address_line, city: h.city, state: h.state,
      country: h.country, postal_code: h.postal_code, google_maps_url: h.google_maps_url,
      details: h.details || {}
    };
  }
  function mapRoom(r) {
    const p = r.policies || {};
    return {
      name: r.name, room_type_name: r.title || r.name, description: r.description, detailed_description: r.detailed_description,
      room_highlights: (r.highlights || []).join("\n"), occupancy_information: r.occupancy_information,
      additional_information: r.additional_information, room_area: r.room_area, max_adults: r.max_adults,
      max_children: r.max_children, max_occupancy: r.max_occupancy, bed_configuration: r.bed_configuration,
      room_view: r.room_view, primary_image: r.primary_image, images: mapImages(r.images), amenities: mapAmenities(r.amenities),
      smoking_policy: p.smoking_policy, pets_allowed: p.pets_allowed, children_allowed: p.children_allowed,
      extra_bed_allowed: p.extra_bed_allowed, max_extra_beds: p.max_extra_beds, check_in_instructions: p.check_in_instructions,
      check_out_instructions: p.check_out_instructions, room_restrictions: p.room_restrictions,
      starting_price: r.starting_price
    };
  }

  /* =====================================================================
   * 3. HELPERS
   * ===================================================================== */
  const ICONS = {
    wifi: "M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01",
    waves: "M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1",
    utensils: "M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7",
    car: "M5 17H3v-5l2-5h14l2 5v5h-2M7 17h10M5 12h14M7.5 17a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM19.5 17a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z",
    dumbbell: "M6 5v14M18 5v14M3 8v8M21 8v8M6 12h12",
    flower: "M12 3c2 2 2 5 0 7-2-2-2-5 0-7zM12 21c-2-2-2-5 0-7 2 2 2 5 0 7zM3 12c2-2 5-2 7 0-2 2-5 2-7 0zM21 12c-2 2-5 2-7 0 2-2 5-2 7 0z",
    "concierge-bell": "M3 20h18M4 16a8 8 0 0 1 16 0zM12 4v4M10 4h4",
    "washing-machine": "M3 2h18v20H3zM3 6h18M7 4h.01M12 18a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z",
    presentation: "M2 3h20M3 3v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V3M7 21l5-5 5 5",
    plane: "M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z",
    tv: "M2 7h20v13H2zM17 2l-5 5-5-5",
    "air-vent": "M4 3h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM6 8h12M8 15v3M12 15v5M16 15v3",
    refrigerator: "M5 2h14v20H5zM5 10h14M15 5v2M15 13v3",
    coffee: "M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2",
    "cup-soda": "M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2",
    bath: "M9 6 6.5 3.5a1.5 1.5 0 0 0-1-.5C4.7 3 4 3.7 4 4.5V17a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5M2 12h20M7 19v2M17 19v2",
    droplet: "M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7z",
    wind: "M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2M9.6 4.6A2 2 0 1 1 11 8H2M12.6 19.4A2 2 0 1 0 14 16H2",
    shirt: "M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z",
    "lamp-desk": "M3 21h18M5 21V10h14v11M9 14h6",
    fence: "M4 3 2 5v15h4V5zM12 3l-2 2v15h4V5zM20 3l-2 2v15h4V5zM6 8h4M6 16h4M14 8h4M14 16h4",
    phone: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z",
    lock: "M5 11h14v11H5zM7 11V7a5 5 0 0 1 10 0v4",
    check: "M20 6 9 17l-5-5",
    x: "M18 6 6 18M6 6l12 12",
    users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
    bed: "M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9",
    area: "M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3",
    eye: "M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
    bus: "M8 6v6M15 6v6M2 12h19.6M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3M7 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0zM15 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0z",
    train: "M4 3h16v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 11h16M12 3v8M8 22l2-4M16 22l-2-4M8 15h.01M16 15h.01",
    landmark: "M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l8 5H4z",
    tree: "M12 22v-7M17 8A5 5 0 0 0 7 8a4 4 0 0 0-1 7.9h12A4 4 0 0 0 17 8z",
    shopping: "M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0",
    pin: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
    mail: "M2 4h20v16H2zM22 6l-10 7L2 6",
    globe: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z",
    meal: "M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7",
    smoke: "M2 16h15v4H2zM20 16v4M22 16v4M18 12c0-2-2-2-2-4s2-2 2-4",
    paw: "M11 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM17 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM21 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM7 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM8.5 15.5C9.5 13 11 12 12 12s2.5 1 3.5 3.5c1 2.5-1 4.5-3.5 4s-4.5 1.5-3.5-4z",
    default: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3"
  };
  const STAR = "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z";
  const MEAL_PLANS = ["Room Only", "Breakfast Included", "Breakfast + Lunch", "Breakfast + Dinner", "Full Board"];
  const STD_PLAN_KEY = "_standard";

  function icon(name) {
    return '<svg class="hotel-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + (ICONS[name] || ICONS.default) + '"/></svg>';
  }
  function stars(n) {
    const count = Math.max(0, Math.min(5, parseInt(n, 10) || 0));
    let s = "";
    for (let i = 0; i < count; i++) s += '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + STAR + '"/></svg>';
    return s;
  }
  function esc(v) {
    return String(v === undefined || v === null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function sanitizeHtml(html) {
    const allowed = { P: 1, BR: 1, STRONG: 1, B: 1, EM: 1, I: 1, U: 1, UL: 1, OL: 1, LI: 1, H3: 1, H4: 1, SPAN: 1, DIV: 1 };
    const doc = new DOMParser().parseFromString("<div>" + (html || "") + "</div>", "text/html");
    function clean(node) {
      Array.from(node.childNodes).forEach(function (child) {
        if (child.nodeType === 1) {
          if (!allowed[child.tagName]) {
            if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED)$/.test(child.tagName)) { child.remove(); return; }
            clean(child);
            child.replaceWith.apply(child, Array.from(child.childNodes));
            return;
          }
          Array.from(child.attributes).forEach(function (a) { child.removeAttribute(a.name); });
          clean(child);
        } else if (child.nodeType !== 3) {
          child.remove();
        }
      });
    }
    const root = doc.body.firstChild;
    clean(root);
    return root.innerHTML;
  }
  let moneyFmt = null;
  function money(v) {
    if (!moneyFmt) return String(Math.round(Number(v) || 0));
    return moneyFmt.format(Number(v) || 0);
  }
  function toISO(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function parseISO(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(d.getTime()) ? null : d;
  }
  function addDays(iso, n) {
    const d = parseISO(iso);
    d.setDate(d.getDate() + n);
    return toISO(d);
  }
  function nightsBetween(a, b) {
    const da = parseISO(a), db = parseISO(b);
    if (!da || !db) return 0;
    return Math.round((db - da) / 86400000);
  }
  function fmtDate(iso) {
    const d = parseISO(iso);
    return d ? d.toLocaleDateString(HOTEL_CONFIG.locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";
  }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  function childText(n) { return n + (n === 1 ? " child" : " children"); }
  function imageUrl(src) { return src || HOTEL_CONFIG.fallbackImage; }
  function img(src, alt, sizes, eager) {
    return '<img src="' + esc(imageUrl(src)) + '" alt="' + esc(alt || "") + '" loading="' + (eager ? "eager" : "lazy") + '" decoding="async"' +
      (sizes ? ' sizes="' + esc(sizes) + '"' : "") + ">";
  }
  function sortImages(list) {
    return (list || []).filter(function (i) { return i && i.image; })
      .sort(function (a, b) { return (b.is_primary_image || 0) - (a.is_primary_image || 0) || (a.display_order || 0) - (b.display_order || 0); });
  }
  function cancellationTag(o) {
    if (!o.is_refundable) return { cls: "no", label: "Non-refundable", key: "nonref" };
    if (o.free_cancellation) return { cls: "ok", label: "Free cancellation", key: "free" };
    return { cls: "", label: "Refundable", key: "refundable" };
  }
  function planKey(o) { return o.rate_plan || STD_PLAN_KEY; }
  function newToken() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    const a = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.from(a, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u) || /^\//.test(u) ? u : "https://" + u; }

  /* =====================================================================
   * 4. APPLICATION
   * ===================================================================== */
  function init() {
    const root = document.getElementById("hotel-booking-app");
    if (!root || root.dataset.hbInit === "1") return;
    root.dataset.hbInit = "1";

    const $ = function (id) { return document.getElementById(id); };
    const state = {
      profile: null, propertyImages: [], propertyAmenities: [], rooms: [], limits: { max_nights: 30, max_rooms: 5, max_advance_days: 365 },
      search: null, availability: null, availabilityKey: null,
      filters: { maxPrice: null, meals: [], cancel: [], amenities: [] },
      sort: "price_asc",
      galleries: {}, lightbox: { items: [], index: 0, lastFocus: null },
      booking: null, unavailable: false, session: { logged_in: 0 }, restored: null
    };

    function setLoading(on) { $("hb-loading").hidden = !on; }
    function notice(msg) { const b = $("hb-demo-banner"); b.textContent = msg || ""; b.hidden = !msg; }

    const today = toISO(new Date());
    state.search = { checkIn: today, checkOut: addDays(today, 1), rooms: 1, adults: 2, children: 0 };

    root.addEventListener("error", function (e) {
      const t = e.target;
      if (t && t.tagName === "IMG" && t.dataset.hbFallback !== "1") {
        t.dataset.hbFallback = "1";
        t.src = HOTEL_CONFIG.fallbackImage;
      }
    }, true);

    /* ---------- router ---------- */
    const VIEWS = ["home", "rooms", "room", "book"];
    function parseRoute() {
      const h = (window.location.hash || "#home").slice(1);
      const parts = h.split("/").map(function (p) { try { return decodeURIComponent(p); } catch (e) { return p; } });
      const view = VIEWS.indexOf(parts[0]) >= 0 ? parts[0] : "home";
      return { view: view, args: parts.slice(1) };
    }
    function go(hash) {
      if (window.location.hash === hash) renderRoute();
      else window.location.hash = hash;
    }
    function showView(view) {
      root.querySelectorAll("[data-hb-view]").forEach(function (v) { v.hidden = v.dataset.hbView !== view; });
      root.dataset.view = view;
      root.querySelectorAll(".hotel-nav__link[data-hb-route]").forEach(function (a) {
        a.classList.toggle("is-active", a.dataset.hbRoute === view || (view === "room" && a.dataset.hbRoute === "rooms"));
      });
      if (view !== "room") $("hb-room-sticky").hidden = true;
    }
    function scrollToEl(el) {
      if (!el) return;
      const header = $("hb-header");
      const offset = (header ? header.offsetHeight : 0) + 12;
      window.scrollTo({ top: el.getBoundingClientRect().top + window.pageYOffset - offset, behavior: "smooth" });
    }
    function renderRoute() {
      const r = parseRoute();
      if (state.unavailable && r.view !== "home") { go("#home"); return; }
      showView(r.view);
      closeNav();
      if (r.view === "rooms") renderResults();
      else if (r.view === "room") renderRoomDetail(r.args[0]);
      else if (r.view === "book") renderBooking(r.args[0], r.args[1]);
      if (state.pendingScroll) {
        const target = $(state.pendingScroll);
        state.pendingScroll = null;
        setTimeout(function () { scrollToEl(target); }, 30);
      } else if (r.view !== "home" || state.routed) {
        window.scrollTo(0, Math.max(0, root.getBoundingClientRect().top + window.pageYOffset));
      }
      state.routed = true;
    }

    /* ---------- navigation ---------- */
    const navToggle = $("hb-nav-toggle"), nav = $("hb-nav");
    function closeNav() {
      nav.classList.remove("is-open");
      navToggle.setAttribute("aria-expanded", "false");
      navToggle.setAttribute("aria-label", "Open menu");
    }
    navToggle.addEventListener("click", function () {
      const open = !nav.classList.contains("is-open");
      nav.classList.toggle("is-open", open);
      navToggle.setAttribute("aria-expanded", String(open));
      navToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    });

    /* ---------- delegated clicks ---------- */
    root.addEventListener("click", function (e) {
      const scrollLink = e.target.closest("[data-hb-scroll]");
      if (scrollLink) {
        e.preventDefault();
        closeNav();
        const targetId = scrollLink.dataset.hbScroll;
        const target = $(targetId);
        const inHome = target && target.closest("[data-hb-view='home']");
        if (inHome && parseRoute().view !== "home") {
          state.pendingScroll = targetId;
          go("#home");
        } else {
          scrollToEl(target);
        }
        if (targetId === "hb-search") setTimeout(function () { $("hb-checkin").focus({ preventScroll: true }); }, 400);
        return;
      }
      const routeLink = e.target.closest("[data-hb-route]");
      if (routeLink) {
        e.preventDefault();
        closeNav();
        go("#" + routeLink.dataset.hbRoute);
        return;
      }
      const viewBtn = e.target.closest("[data-hb-room]");
      if (viewBtn) {
        e.preventDefault();
        go("#room/" + encodeURIComponent(viewBtn.dataset.hbRoom));
        return;
      }
      const selectBtn = e.target.closest("[data-hb-select-plan]");
      if (selectBtn) {
        e.preventDefault();
        if (selectBtn.disabled) return;
        go("#book/" + encodeURIComponent(selectBtn.dataset.hbRoomType) + "/" + encodeURIComponent(selectBtn.dataset.hbSelectPlan));
        return;
      }
      const thumb = e.target.closest("[data-hb-thumb]");
      if (thumb) {
        setGalleryIndex(thumb.closest("[data-hb-gallery]"), parseInt(thumb.dataset.hbThumb, 10));
        return;
      }
      const open = e.target.closest("[data-hb-open]");
      if (open) {
        openLightbox(state.galleries[open.dataset.hbOpen] || [], parseInt(open.dataset.hbIndex || "0", 10), open);
        return;
      }
      const lb = e.target.closest("[data-hb-lb]");
      if (lb) {
        if (lb.dataset.hbLb === "close") closeLightbox();
        else stepLightbox(lb.dataset.hbLb === "next" ? 1 : -1);
        return;
      }
      if (e.target === $("hb-lightbox")) closeLightbox();
      const pop = $("hb-guests-pop");
      if (!pop.hidden && !e.target.closest(".hotel-search__field--guests")) toggleGuests(false);
    });

    document.addEventListener("keydown", function (e) {
      if ($("hb-lightbox").hidden) {
        if (e.key === "Escape") { toggleGuests(false); closeNav(); }
        return;
      }
      if (e.key === "Escape") closeLightbox();
      else if (e.key === "ArrowRight") stepLightbox(1);
      else if (e.key === "ArrowLeft") stepLightbox(-1);
      else if (e.key === "Tab") {
        const f = Array.from($("hb-lightbox").querySelectorAll("button:not([hidden])"));
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    });

    /* ---------- gallery ---------- */
    function renderGallery(container, key, images, altPrefix) {
      const items = sortImages(images).map(function (i) { return { src: i.image, caption: i.image_caption || "" }; });
      state.galleries[key] = items;
      container.dataset.hbKey = key;
      if (!items.length) {
        container.innerHTML = "";
        return false;
      }
      let thumbs = "";
      if (items.length > 1) {
        thumbs = '<div class="hotel-gallery__thumbs" role="tablist" aria-label="Photos">' + items.map(function (it, i) {
          return '<button type="button" class="hotel-gallery__thumb' + (i === 0 ? " is-active" : "") + '" data-hb-thumb="' + i + '" role="tab" aria-selected="' + (i === 0) + '" aria-label="Show photo ' + (i + 1) + (it.caption ? ": " + esc(it.caption) : "") + '">' +
            img(it.src, "", "120px") + "</button>";
        }).join("") + "</div>";
      }
      container.innerHTML =
        '<button type="button" class="hotel-gallery__main" data-hb-open="' + esc(key) + '" data-hb-index="0" aria-label="Open photo viewer">' +
        img(items[0].src, (altPrefix || "") + (items[0].caption || ""), null, key === "room") +
        '<span class="hotel-gallery__count">1 / ' + items.length + "</span>" +
        '<span class="hotel-gallery__cap">' + esc(items[0].caption) + "</span></button>" + thumbs;
      return true;
    }
    function setGalleryIndex(container, index) {
      const items = state.galleries[container.dataset.hbKey] || [];
      if (!items[index]) return;
      const main = container.querySelector(".hotel-gallery__main");
      const im = main.querySelector("img");
      im.dataset.hbFallback = "";
      im.src = imageUrl(items[index].src);
      im.alt = items[index].caption || "";
      main.dataset.hbIndex = index;
      main.querySelector(".hotel-gallery__count").textContent = (index + 1) + " / " + items.length;
      main.querySelector(".hotel-gallery__cap").textContent = items[index].caption || "";
      container.querySelectorAll("[data-hb-thumb]").forEach(function (t) {
        const on = parseInt(t.dataset.hbThumb, 10) === index;
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-selected", String(on));
        if (on && t.scrollIntoView) t.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      });
    }

    /* ---------- lightbox ---------- */
    function openLightbox(items, index, opener) {
      if (!items.length) return;
      state.lightbox = { items: items, index: index || 0, lastFocus: opener || document.activeElement };
      $("hb-lightbox").hidden = false;
      document.documentElement.style.overflow = "hidden";
      showLightboxItem();
      root.querySelector("[data-hb-lb='close']").focus();
    }
    function showLightboxItem() {
      const lb = state.lightbox, it = lb.items[lb.index], im = $("hb-lb-img");
      im.dataset.hbFallback = "";
      im.src = imageUrl(it.src);
      im.alt = it.caption || "Photo " + (lb.index + 1);
      $("hb-lb-cap").textContent = (it.caption ? it.caption + " · " : "") + (lb.index + 1) + " of " + lb.items.length;
      const multi = lb.items.length > 1;
      root.querySelectorAll(".hotel-lightbox__nav").forEach(function (b) { b.hidden = !multi; });
    }
    function stepLightbox(d) {
      const lb = state.lightbox;
      lb.index = (lb.index + d + lb.items.length) % lb.items.length;
      showLightboxItem();
    }
    function closeLightbox() {
      $("hb-lightbox").hidden = true;
      document.documentElement.style.overflow = "";
      if (state.lightbox.lastFocus && state.lightbox.lastFocus.focus) state.lightbox.lastFocus.focus();
    }

    /* ---------- search widget ---------- */
    const checkin = $("hb-checkin"), checkout = $("hb-checkout");
    function maxCheckIn() { return addDays(today, state.limits.max_advance_days || 365); }
    function syncDateInputs() {
      checkin.min = today;
      checkin.max = maxCheckIn();
      checkin.value = state.search.checkIn;
      checkout.min = addDays(state.search.checkIn, 1);
      checkout.max = addDays(state.search.checkIn, state.limits.max_nights || 30);
      checkout.value = state.search.checkOut;
    }
    checkin.addEventListener("change", function () {
      if (!parseISO(checkin.value) || checkin.value < today) checkin.value = today;
      state.search.checkIn = checkin.value;
      if (!parseISO(state.search.checkOut) || state.search.checkOut <= state.search.checkIn) state.search.checkOut = addDays(state.search.checkIn, 1);
      syncDateInputs();
      hideSearchError();
    });
    checkout.addEventListener("change", function () { state.search.checkOut = checkout.value; hideSearchError(); });

    function limits() {
      return { rooms: [1, state.limits.max_rooms || 5], adults: [1, 30], children: [0, 20] };
    }
    function renderCounters() {
      const s = state.search, L = limits();
      if (s.adults < s.rooms) s.adults = s.rooms;
      root.querySelectorAll("[data-hb-counter]").forEach(function (c) {
        const k = c.dataset.hbCounter, v = s[k];
        const min = k === "adults" ? Math.max(L.adults[0], s.rooms) : L[k][0];
        c.querySelector("[data-hb-value]").textContent = v;
        c.querySelector("[data-hb-step='-1']").disabled = v <= min;
        c.querySelector("[data-hb-step='1']").disabled = v >= L[k][1];
      });
      $("hb-guests-btn").textContent = plural(s.rooms, "Room") + ", " + plural(s.adults, "Adult") + (s.children ? ", " + childText(s.children) : "");
    }
    $("hb-guests-pop").addEventListener("click", function (e) {
      const b = e.target.closest("[data-hb-step]");
      if (!b || b.disabled) return;
      const k = b.closest("[data-hb-counter]").dataset.hbCounter, L = limits();
      state.search[k] = Math.max(L[k][0], Math.min(L[k][1], state.search[k] + parseInt(b.dataset.hbStep, 10)));
      renderCounters();
    });
    function toggleGuests(open) {
      const pop = $("hb-guests-pop"), btn = $("hb-guests-btn");
      const show = open === undefined ? pop.hidden : open;
      pop.hidden = !show;
      btn.setAttribute("aria-expanded", String(show));
    }
    $("hb-guests-btn").addEventListener("click", function () { toggleGuests(); });
    $("hb-guests-done").addEventListener("click", function () { toggleGuests(false); $("hb-guests-btn").focus(); });

    function showSearchError(msg) { const el = $("hb-search-error"); el.textContent = msg; el.hidden = false; }
    function hideSearchError() { $("hb-search-error").hidden = true; }
    function validateSearch(s) {
      if (!parseISO(s.checkIn) || !parseISO(s.checkOut)) return "Please choose check-in and check-out dates.";
      if (s.checkIn < today) return "Check-in cannot be in the past.";
      if (s.checkOut <= s.checkIn) return "Check-out must be after check-in.";
      if (nightsBetween(s.checkIn, s.checkOut) > state.limits.max_nights) return "Online stays are limited to " + state.limits.max_nights + " nights. Please contact the hotel for longer stays.";
      if (s.checkIn > maxCheckIn()) return "Bookings can be made up to " + state.limits.max_advance_days + " days in advance.";
      if (s.adults < 1) return "At least one adult is required.";
      if (s.adults < s.rooms) return "Each room needs at least one adult.";
      return null;
    }
    $("hb-search").addEventListener("submit", function (e) {
      e.preventDefault();
      state.search.checkIn = checkin.value;
      state.search.checkOut = checkout.value;
      const err = validateSearch(state.search);
      if (err) { showSearchError(err); return; }
      hideSearchError();
      toggleGuests(false);
      state.availability = null;
      go("#rooms");
    });

    /* ---------- home rendering ---------- */
    function contactItems(p) {
      const address = [p.address_line, p.city, p.state, p.postal_code, p.country].filter(Boolean).join(", ");
      const items = [];
      if (address) items.push({ kind: "address", html: icon("pin") + "<span>" + esc(address) + (p.google_maps_url ? ' · <a class="hotel-link" href="' + esc(safeUrl(p.google_maps_url)) + '" target="_blank" rel="noopener">View map</a>' : "") + "</span>" });
      if (p.contact_number) items.push({ kind: "phone", html: icon("phone") + '<a href="tel:' + esc(p.contact_number.replace(/[^\d+]/g, "")) + '">' + esc(p.contact_number) + "</a>" });
      if (p.email_address) items.push({ kind: "email", html: icon("mail") + '<a href="mailto:' + esc(p.email_address) + '">' + esc(p.email_address) + "</a>" });
      if (p.website) items.push({ kind: "web", html: icon("globe") + '<a href="' + esc(safeUrl(p.website)) + '" target="_blank" rel="noopener">' + esc(p.website) + "</a>" });
      return { address: address, items: items };
    }
    function renderHome() {
      const p = state.profile || {};
      const d = p.details || {};
      const name = p.hotel_name || "";
      const loc = [p.city, p.state, p.country].filter(Boolean).join(", ");
      const contact = contactItems(p);
      const photos = sortImages(state.propertyImages);
      const allPhotos = photos.map(function (i) { return { src: i.image, caption: i.image_caption || "" }; });
      const cover = p.cover_image || (photos[0] && photos[0].image);
      if (cover && !allPhotos.some(function (x) { return x.src === cover; })) allPhotos.unshift({ src: cover, caption: name });
      state.galleries.about = allPhotos;
      const ctaLink = function (label, link, cls) {
        if (!label) return "";
        link = link || "#home";
        if (/^#hb-|^#section-/.test(link)) return '<a href="#home" data-hb-scroll="' + esc(link.slice(1)) + '" class="' + cls + '">' + esc(label) + "</a>";
        if (/^#/.test(link)) return '<a href="' + esc(link) + '" class="' + cls + '">' + esc(label) + "</a>";
        return '<a href="' + esc(safeUrl(link)) + '" class="' + cls + '" target="_blank" rel="noopener">' + esc(label) + "</a>";
      };
      const show = function (id, on) { $(id).hidden = !on; };

      /* header + title */
      $("hb-brand-name").textContent = name;
      if (name) document.title = name;
      if (p.hotel_logo) {
        ["hb-logo"].forEach(function (id) { $(id).src = p.hotel_logo; $(id).alt = name + " logo"; $(id).hidden = false; });
      }
      $("hb-crumbs").innerHTML = ['<a href="#home" data-hb-route="home">Home</a>'].concat(
        [p.country, p.state, p.city].filter(Boolean).map(function (x) { return "<span>" + esc(x) + "</span>"; }),
        name ? ["<strong>" + esc(name) + "</strong>"] : []).join('<span class="hx-crumbs__sep">›</span>');
      $("hb-hero-title").textContent = name;
      $("hb-hero-stars").innerHTML = stars(p.star_rating);
      $("hb-hero-stars").setAttribute("aria-label", p.star_rating ? p.star_rating + " star hotel" : "");

      /* hero mosaic */
      const side = allPhotos.slice(1, 3);
      $("hb-hero-main").innerHTML = cover
        ? '<button type="button" class="hx-hero__img" data-hb-open="about" data-hb-index="0" aria-label="Open gallery">' + img(cover, name, "60vw", true) + "</button>" +
          (allPhotos.length > 1 ? '<button type="button" class="hx-gallery-btn" data-hb-open="about" data-hb-index="0">' + icon("eye") + "See the gallery (" + allPhotos.length + ")</button>" : "")
        : "";
      $("hb-hero-side").innerHTML = side.map(function (ph, i) {
        return '<button type="button" class="hx-hero__img" data-hb-open="about" data-hb-index="' + (i + 1) + '" aria-label="Open photo">' + img(ph.src, ph.caption, "25vw") + "</button>";
      }).join("");
      $("hb-hero-side").hidden = !side.length;
      $("hb-hero").classList.toggle("hx-hero--noside", !side.length);
      $("hb-hero-desc").textContent = p.property_short_description || "";
      $("hb-hero-loc").innerHTML = contact.address ? icon("pin") + "<span>" + esc(contact.address) + "</span>" : "";
      const available = state.propertyAmenities.filter(function (a) { return a.is_available; });
      $("hb-hero-tags").innerHTML = available.slice(0, 3).map(function (a) { return '<span class="hx-tag">' + icon(a.icon_name) + esc(a.amenity) + "</span>"; }).join("");
      const qf = d.quick_facts || {};
      $("hb-hero-times").innerHTML = [qf.check_in_time ? "<span><strong>Check-in:</strong> " + esc(qf.check_in_time) + "</span>" : "",
        qf.check_out_time ? "<span><strong>Check-out:</strong> " + esc(qf.check_out_time) + "</span>" : ""].join("");
      $("hb-dest").value = loc || name;

      /* overview */
      $("hb-about-title").textContent = d.overview_title || name;
      const overview = sanitizeHtml(d.overview_text) || sanitizeHtml(p.property_description);
      $("hb-about-desc").innerHTML = overview || (p.property_short_description ? "<p>" + esc(p.property_short_description) + "</p>" : "");
      $("hb-highlights").innerHTML = (d.highlights || []).map(function (h) {
        return '<div class="hx-highlight"><span class="hx-highlight__icon">' + icon(h.icon) + "</span><p>" + esc(h.title) + "</p>" +
          ctaLink(h.button_label, h.button_link, "hx-pill hx-pill--sm") + "</div>";
      }).join("");
      $("hb-services-title").textContent = d.featured_services_title || "Featured services";
      const SERVICE_LIMIT = 5;
      const renderServices = function (all) {
        $("hb-amenity-grid").innerHTML = (all ? available : available.slice(0, SERVICE_LIMIT)).map(function (a) {
          return '<li title="' + esc(a.additional_information) + '">' + icon("check") + "<span>" + esc(a.amenity) + "</span></li>";
        }).join("");
        $("hb-services-more").hidden = all || available.length <= SERVICE_LIMIT;
      };
      renderServices(false);
      $("hb-services-more").onclick = function () { renderServices(true); };
      show("hb-amenities", available.length);

      /* rooms */
      $("hb-featured-grid").innerHTML = state.rooms.map(function (r) {
        const facts = [r.bed_configuration, r.room_area ? r.room_area + " sq. ft." : "", r.max_occupancy ? "Up to " + plural(r.max_occupancy, "guest") : ""].filter(Boolean);
        return '<article class="hx-room">' + img(coverOf(r), r.room_type_name, "(max-width: 640px) 100vw, 300px") +
          '<div class="hx-room__body"><h3>' + esc(r.room_type_name) + "</h3>" +
          (facts.length ? "<small>" + esc(facts.join(" | ")) + "</small>" : "") +
          (r.starting_price ? '<small class="hx-room__price">From ' + money(r.starting_price) + " / night</small>" : "") +
          '<button type="button" class="hotel-btn hotel-btn--primary hotel-btn--sm hotel-btn--block" data-hb-room="' + esc(r.name) + '">Book room</button></div></article>';
      }).join("") || '<div class="hotel-empty"><strong>Rooms coming soon</strong>Please check back later.</div>';

      /* quick facts */
      const timeCell = [qf.check_in_time ? "Check-in: " + qf.check_in_time : "", qf.check_out_time ? "Check-out: " + qf.check_out_time : ""].filter(Boolean);
      const facts = [
        ["Check-in and check-out", timeCell.map(esc).join("<br>")],
        ["Rooms", esc(qf.rooms)],
        ["Meeting spaces", esc(qf.meeting_spaces)],
        ["Parking details", esc(qf.parking)],
        ["Location", esc(qf.location)]
      ].filter(function (f) { return f[1]; });
      $("hb-facts-sub").textContent = "Essential information for your upcoming stay at " + name + ".";
      $("hb-facts-table").innerHTML = facts.map(function (f) { return '<div class="hx-facts__col"><div class="hx-facts__head">' + esc(f[0]) + '</div><div class="hx-facts__cell">' + f[1] + "</div></div>"; }).join("");
      show("hb-facts", facts.length);

      /* feature sections with offers after the second one */
      const sections = d.sections || [];
      const featureHtml = function (s, i) {
        return '<div class="hx-section" id="section-' + i + '"><div class="hotel-container hx-feature' + (i % 2 ? " hx-feature--rev" : "") + '">' +
          (s.image ? '<div class="hx-feature__media">' + img(s.image, s.title, "(max-width: 900px) 100vw, 50vw") + "</div>" : "") +
          '<div class="hx-feature__text"><h2 class="hx-h2">' + esc(s.title) + '</h2><div class="hotel-rich">' + sanitizeHtml(s.description) + "</div>" +
          ctaLink(s.button_label, s.button_link, "hotel-btn hotel-btn--primary hotel-btn--sm") + "</div></div></div>";
      };
      const offers = d.offers || [];
      const offersHtml = offers.length ? '<div class="hx-section hx-section--grey" id="hb-offers"><div class="hotel-container">' +
        '<div class="hx-head"><h2 class="hx-h2">Offers and packages</h2></div><div class="hx-offers">' +
        offers.map(function (o) {
          return '<article class="hx-offer"><div class="hx-offer__text"><h3>' + esc(o.title) + "</h3>" +
            (o.description ? "<p>" + esc(o.description) + "</p>" : "") +
            (o.price ? '<p class="hx-offer__price"><small>From</small> <strong>' + money(o.price) + "</strong>" + (o.price_suffix ? " <small>/" + esc(o.price_suffix) + "</small>" : "") + "</p>" : "") +
            "</div>" + '<div class="hx-offer__media">' + (o.image ? img(o.image, o.title, "200px") : "") +
            ctaLink(o.button_label || "Book now", o.button_link || "#hb-search", "hotel-btn hotel-btn--primary hotel-btn--sm") + "</div></article>";
        }).join("") + "</div></div></div>" : "";
      $("hb-features").innerHTML = sections.slice(0, 2).map(featureHtml).join("") + offersHtml +
        sections.slice(2).map(function (s, i) { return featureHtml(s, i + 2); }).join("");

      /* attractions */
      const attractions = d.attractions || [];
      $("hb-attractions-title").textContent = "Attractions close to " + name;
      $("hb-attractions-grid").innerHTML = attractions.map(function (a) {
        const title = a.map_url ? '<a href="' + esc(safeUrl(a.map_url)) + '" target="_blank" rel="noopener">' + esc(a.name) + "</a>" : esc(a.name);
        return '<article class="hx-attraction"><span class="hx-attraction__icon">' + icon(a.icon || "pin") + "</span><h3>" + title + "</h3>" +
          (a.distance ? '<span class="hx-attraction__dist">' + esc(a.distance) + "</span>" : "") +
          (a.description ? "<p>" + esc(a.description) + "</p>" : "") + "</article>";
      }).join("");
      const mapUrl = d.attractions_map_url || p.google_maps_url;
      $("hb-attractions-map").innerHTML = mapUrl ? '<a class="hotel-btn hotel-btn--primary hotel-btn--sm" href="' + esc(safeUrl(mapUrl)) + '" target="_blank" rel="noopener">' + icon("pin") + "See all attractions on a map</a>" : "";
      show("hb-attractions", attractions.length);
      $("hb-nav-attractions").hidden = !attractions.length;

      /* directions */
      const dirs = d.directions || [];
      $("hb-directions-title").textContent = "How to get to " + name;
      $("hb-directions-list").innerHTML = dirs.map(function (r) {
        const modes = [["By car/taxi", r.by_car], ["On foot", r.on_foot], ["By public transport", r.by_public_transport]].filter(function (m) { return m[1]; });
        return '<div class="hx-direction"><div class="hx-direction__from">' + icon(r.icon || "car") + "<strong>From " + esc(r.from) + "</strong></div>" +
          '<div class="hx-direction__how">' + modes.map(function (m) { return "<p><strong>" + m[0] + ":</strong><br>" + esc(m[1]) + "</p>"; }).join("") + "</div></div>";
      }).join("");
      show("hb-directions", dirs.length);

      /* faq */
      const faqs = d.faqs || [];
      const cats = faqs.reduce(function (acc, f) { if (acc.indexOf(f.category) < 0) acc.push(f.category); return acc; }, []);
      const renderFaq = function (cat) {
        $("hb-faq-tabs").innerHTML = cats.length > 1 ? cats.map(function (c) {
          return '<button type="button" role="tab" class="hx-faq-tab' + (c === cat ? " is-active" : "") + '" aria-selected="' + (c === cat) + '" data-hb-faq="' + esc(c) + '">' + esc(c) + "</button>";
        }).join("") : "";
        $("hb-faq-list").innerHTML = '<h3 class="hx-faq-cat">' + esc(cat) + "</h3>" + faqs.filter(function (f) { return f.category === cat; }).map(function (f, i) {
          return '<details class="hx-faq"' + (i === 0 ? " open" : "") + "><summary>" + esc(f.question) + "</summary><p>" + esc(f.answer) + "</p></details>";
        }).join("");
      };
      if (cats.length) renderFaq(cats[0]);
      $("hb-faq-tabs").onclick = function (e) { const b = e.target.closest("[data-hb-faq]"); if (b) renderFaq(b.dataset.hbFaq); };
      show("hb-faq", faqs.length);

      /* promo */
      const pr = d.promo || {};
      $("hb-promo").innerHTML = (pr.title || pr.text) ? (pr.image ? img(pr.image, pr.title, "100vw") : "") +
        '<div class="hotel-container hx-promo__inner"><div class="hx-promo__box">' + (pr.title ? "<h2>" + esc(pr.title) + "</h2>" : "") +
        (pr.text ? "<p>" + esc(pr.text) + "</p>" : "") + ctaLink(pr.button_label, pr.button_link, "hotel-btn hotel-btn--primary hotel-btn--sm") + "</div></div>" : "";
      $("hb-promo").classList.toggle("hx-promo--noimg", !pr.image);
      show("hb-promo", pr.title || pr.text);

      /* section tabs (only for sections that are shown) */
      const tabs = [["hb-about", "Overview"], ["hb-featured", "Rooms"], ["hb-amenities", "Services"]]
        .concat(sections.map(function (s, i) { return ["section-" + i, s.menu_label || s.title]; }))
        .concat([["hb-offers", "Offers"], ["hb-attractions", "Nearby Attractions"], ["hb-faq", "FAQ"], ["hb-footer", "Contact"]])
        .filter(function (t) { const el = $(t[0]); return el && !el.hidden; })
        .sort(function (a, b) { return $(a[0]).compareDocumentPosition($(b[0])) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1; });
      $("hb-section-tabs").innerHTML = tabs.map(function (t, i) {
        return '<a href="#home" data-hb-scroll="' + t[0] + '" class="hx-tab' + (i === 0 ? " is-active" : "") + '">' + esc(t[1]) + "</a>";
      }).join("");
      setupScrollSpy();

      /* footer */
      $("hb-foot-name").textContent = name;
      $("hb-foot-name2").textContent = name;
      $("hb-foot-year").textContent = new Date().getFullYear();
      $("hb-foot-address").textContent = contact.address;
      $("hb-foot-note").textContent = d.footer_note || "";
      $("hb-foot-contact").innerHTML = contact.items.filter(function (c) { return c.kind !== "address"; })
        .map(function (c) { return "<li>" + c.html.replace(/<svg[\s\S]*?<\/svg>/, "") + "</li>"; }).join("");
      const social = d.social_links || [];
      $("hb-foot-social").innerHTML = social.map(function (s) {
        return '<li><a href="' + esc(safeUrl(s.url)) + '" target="_blank" rel="noopener">' + esc(s.platform) + "</a></li>";
      }).join("");
      $("hb-foot-social-wrap").hidden = !social.length;
    }

    /* Highlight the section tab (and header link) of the section currently on screen. */
    let spyTicking = false;
    function updateScrollSpy() {
      spyTicking = false;
      if (parseRoute().view !== "home") return;
      const tabs = Array.from(root.querySelectorAll("#hb-section-tabs [data-hb-scroll]"));
      if (!tabs.length) return;
      const header = $("hb-header"), bar = root.querySelector(".hx-tabs");
      const line = (header ? header.offsetHeight : 0) + (bar ? bar.offsetHeight : 0) + 40;
      const atBottom = window.innerHeight + window.pageYOffset >= document.documentElement.scrollHeight - 4;
      let current = null, best = -Infinity;
      tabs.forEach(function (t) {
        const el = $(t.dataset.hbScroll);
        if (!el || el.hidden) return;
        const top = el.getBoundingClientRect().top;
        if (top <= line && top > best) { best = top; current = t.dataset.hbScroll; }
      });
      if (atBottom) current = tabs[tabs.length - 1].dataset.hbScroll;
      if (!current) current = tabs[0].dataset.hbScroll;
      tabs.forEach(function (t) {
        const on = t.dataset.hbScroll === current;
        if (on && !t.classList.contains("is-active")) {
          const box = t.parentElement;
          box.scrollTo({ left: t.offsetLeft - box.clientWidth / 2 + t.offsetWidth / 2, behavior: "smooth" });
        }
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-current", on ? "true" : "false");
      });
      // header menu: Home at the top, Overview / Attractions / Contact while those sections are on screen
      const headerLinks = root.querySelectorAll(".hotel-nav__link");
      let headerMatch = false;
      headerLinks.forEach(function (a) {
        const on = !!a.dataset.hbScroll && a.dataset.hbScroll === current;
        if (on) headerMatch = true;
        a.classList.toggle("is-active", on);
      });
      if (!headerMatch) headerLinks.forEach(function (a) { if (a.dataset.hbRoute === "home") a.classList.add("is-active"); });
    }
    function setupScrollSpy() {
      if (!state.spyBound) {
        state.spyBound = true;
        window.addEventListener("scroll", function () {
          if (!spyTicking) { spyTicking = true; window.requestAnimationFrame(updateScrollSpy); }
        }, { passive: true });
        window.addEventListener("resize", updateScrollSpy);
      }
      updateScrollSpy();
    }

    function roomFacts(r) {
      const f = [];
      if (r.bed_configuration) f.push("<span>" + icon("bed") + esc(r.bed_configuration) + "</span>");
      if (r.room_area) f.push("<span>" + icon("area") + esc(r.room_area) + " sq. ft.</span>");
      if (r.max_occupancy) f.push("<span>" + icon("users") + "Up to " + plural(r.max_occupancy, "guest") + "</span>");
      if (r.room_view) f.push("<span>" + icon("eye") + esc(r.room_view) + "</span>");
      return '<div class="hotel-facts">' + f.join("") + "</div>";
    }
    function amenityChips(r, limit) {
      const list = (r.amenities || []).filter(function (a) { return a.is_available; });
      if (!list.length) return "";
      return '<div class="hotel-chips">' + list.slice(0, limit).map(function (a) { return '<span class="hotel-chip">' + icon(a.icon_name) + esc(a.amenity) + "</span>"; }).join("") +
        (list.length > limit ? '<span class="hotel-chip">+' + (list.length - limit) + " more</span>" : "") + "</div>";
    }
    function priceBlock(r) {
      if (!r.starting_price) return '<div class="hotel-price hotel-price--na">Price on request</div>';
      return '<div class="hotel-price"><small>Starting from</small><strong>' + money(r.starting_price) + "</strong> <span>/ night</span></div>";
    }
    function coverOf(r) { return r.primary_image || (sortImages(r.images)[0] || {}).image; }
    function roomCard(r) {
      return '<article class="hotel-room-card">' +
        '<div class="hotel-room-card__media">' + img(coverOf(r), r.room_type_name, "(max-width: 640px) 100vw, (max-width: 1100px) 50vw, 400px") +
        (r.room_view ? '<span class="hotel-room-card__badge">' + esc(r.room_view) + "</span>" : "") + "</div>" +
        '<div class="hotel-room-card__body"><h3 class="hotel-room-card__title">' + esc(r.room_type_name) + "</h3>" +
        (r.description ? '<p class="hotel-room-card__desc">' + esc(r.description) + "</p>" : "") + roomFacts(r) + amenityChips(r, 4) +
        '<div class="hotel-room-card__foot">' + priceBlock(r) +
        '<button type="button" class="hotel-btn hotel-btn--ghost hotel-btn--sm" data-hb-room="' + esc(r.name) + '">View Details</button></div></div></article>';
    }

    /* ---------- offers ---------- */
    function offerCard(o, roomName, unavailable) {
      const c = cancellationTag(o);
      const stayLine = money(o.total) + " total for " + plural(o.nights, "night") + (o.taxes_configured ? ", incl. taxes" : "");
      return '<div class="hotel-rate">' +
        '<div class="hotel-rate__name">' + esc(o.plan_name) + "</div>" +
        '<div class="hotel-rate__meta"><span class="hotel-chip">' + icon("meal") + esc(o.meal_plan) + "</span>" +
        '<span class="hotel-chip hotel-chip--' + c.cls + '">' + icon(c.key === "nonref" ? "x" : "check") + c.label + "</span></div>" +
        '<div class="hotel-rate__price"><div>' + (o.discount_percentage ? "<s>" + money(o.list_rate) + "</s> " : "") +
        "<strong>" + money(o.nightly_rate) + "</strong><small>per room / night</small><small>" + esc(stayLine) + "</small></div>" +
        '<button type="button" class="hotel-btn hotel-btn--primary hotel-btn--sm" data-hb-room-type="' + esc(roomName) + '" data-hb-select-plan="' + esc(planKey(o)) + '"' +
        (unavailable ? " disabled" : "") + ">" + (unavailable ? "Unavailable" : "Book Now") + "</button></div>" +
        (o.cancellation_policy || o.description ? '<p class="hotel-rate__policy">' + esc([o.description, o.cancellation_policy].filter(Boolean).join(" · ")) + "</p>" : "") +
        "</div>";
    }

    /* ---------- availability ---------- */
    function searchKey(s, roomType) { return [s.checkIn, s.checkOut, s.adults, s.children, s.rooms, roomType || ""].join("|"); }
    async function loadAvailability(roomType) {
      const key = searchKey(state.search, roomType);
      if (state.availability && (state.availabilityKey === key || (roomType && state.availabilityKey === searchKey(state.search)))) {
        return state.availability;
      }
      setLoading(true);
      try {
        const res = await HotelAPI.searchAvailability(state.search, roomType);
        const map = {};
        (res.results || []).forEach(function (r) { map[r.room_type] = r; });
        state.availability = { byRoom: map, nights: res.nights };
        state.availabilityKey = key;
      } catch (err) {
        state.availability = { error: err.message };
        state.availabilityKey = null;
      } finally {
        setLoading(false);
      }
      return state.availability;
    }

    function renderFilterOptions(offers) {
      const prices = offers.map(function (o) { return o.nightly_rate; });
      const range = $("hb-filter-price");
      const max = prices.length ? Math.ceil(Math.max.apply(null, prices) / 100) * 100 : 0;
      range.max = max;
      range.min = prices.length ? Math.floor(Math.min.apply(null, prices) / 100) * 100 : 0;
      if (state.filters.maxPrice === null || state.filters.maxPrice > max) state.filters.maxPrice = max;
      range.value = state.filters.maxPrice;
      range.disabled = !prices.length;
      $("hb-filter-price-out").textContent = prices.length ? "Up to " + money(state.filters.maxPrice) : "—";

      const meals = MEAL_PLANS.filter(function (m) { return offers.some(function (o) { return o.meal_plan === m; }); });
      $("hb-filter-meal").innerHTML = meals.map(function (m) {
        return '<label class="hotel-check"><input type="checkbox" name="hb-meal" value="' + esc(m) + '"' + (state.filters.meals.indexOf(m) >= 0 ? " checked" : "") + "> " + esc(m) + "</label>";
      }).join("") || '<span class="hotel-muted">—</span>';

      const am = {};
      state.rooms.forEach(function (r) { (r.amenities || []).forEach(function (a) { if (a.is_available) am[a.amenity] = 1; }); });
      $("hb-filter-amenities").innerHTML = Object.keys(am).sort().map(function (k) {
        return '<label class="hotel-check"><input type="checkbox" name="hb-amenity" value="' + esc(k) + '"' + (state.filters.amenities.indexOf(k) >= 0 ? " checked" : "") + "> " + esc(k) + "</label>";
      }).join("") || '<span class="hotel-muted">—</span>';
      root.querySelectorAll("input[name='hb-cancel']").forEach(function (i) { i.checked = state.filters.cancel.indexOf(i.value) >= 0; });
      $("hb-sort").value = state.sort;
    }
    function offerMatches(o) {
      const f = state.filters;
      if (f.maxPrice !== null && o.nightly_rate > f.maxPrice) return false;
      if (f.meals.length && f.meals.indexOf(o.meal_plan) < 0) return false;
      if (f.cancel.length && !f.cancel.some(function (c) { return c === "refundable" ? !!o.is_refundable : c === cancellationTag(o).key; })) return false;
      return true;
    }
    function stayText(s) {
      return plural(nightsBetween(s.checkIn, s.checkOut), "night") + " · " + plural(s.rooms, "room") + " · " + plural(s.adults, "adult") +
        (s.children ? " · " + childText(s.children) : "");
    }
    async function renderResults() {
      const s = state.search;
      $("hb-results-dates").textContent = fmtDate(s.checkIn) + " → " + fmtDate(s.checkOut);
      $("hb-results-guests").textContent = stayText(s);
      const list = $("hb-results-list");
      list.innerHTML = '<p class="hotel-muted">Checking availability…</p>';
      $("hb-results-count").textContent = "";
      const avail = await loadAvailability();
      if (parseRoute().view !== "rooms") return;
      if (avail.error) {
        list.innerHTML = '<div class="hotel-empty"><strong>We could not check availability</strong>' + esc(avail.error) + "</div>";
        renderFilterOptions([]);
        return;
      }
      const available = state.rooms.map(function (r) { return { room: r, a: avail.byRoom[r.name] }; })
        .filter(function (x) { return x.a && x.a.available && x.a.offers.length; });
      renderFilterOptions([].concat.apply([], available.map(function (x) { return x.a.offers; })));
      const f = state.filters;
      const results = available.map(function (x) {
        return { room: x.room, a: x.a, offers: x.a.offers.filter(offerMatches).sort(function (p, q) { return p.nightly_rate - q.nightly_rate; }) };
      }).filter(function (x) {
        if (f.amenities.length) {
          const names = (x.room.amenities || []).filter(function (a) { return a.is_available; }).map(function (a) { return a.amenity; });
          if (!f.amenities.every(function (n) { return names.indexOf(n) >= 0; })) return false;
        }
        return x.offers.length > 0;
      });
      const minPrice = function (x) { return x.offers[0].nightly_rate; };
      results.sort(function (a, b) {
        if (state.sort === "price_desc") return minPrice(b) - minPrice(a);
        if (state.sort === "occupancy") return (b.room.max_occupancy || 0) - (a.room.max_occupancy || 0);
        if (state.sort === "area") return (b.room.room_area || 0) - (a.room.room_area || 0);
        return minPrice(a) - minPrice(b);
      });
      $("hb-results-count").textContent = results.length ? plural(results.length, "room type") + " available" : "";
      if (!available.length) {
        list.innerHTML = '<div class="hotel-empty"><strong>No rooms available</strong>No room type can host your group on these dates. Try other dates, fewer guests per room, or more rooms.</div>';
        return;
      }
      if (!results.length) {
        list.innerHTML = '<div class="hotel-empty"><strong>No rooms match your filters</strong>Try removing some filters.</div>';
        return;
      }
      list.innerHTML = results.map(function (x) {
        const r = x.room;
        return '<article class="hotel-result">' +
          '<button type="button" class="hotel-result__media" data-hb-room="' + esc(r.name) + '" aria-label="View ' + esc(r.room_type_name) + '">' + img(coverOf(r), r.room_type_name, "(max-width: 640px) 100vw, 300px") + "</button>" +
          '<div class="hotel-result__body"><div class="hotel-result__head"><div><h3 class="hotel-room-card__title">' + esc(r.room_type_name) + "</h3>" +
          (r.description ? '<p class="hotel-room-card__desc">' + esc(r.description) + "</p>" : "") + "</div>" +
          '<button type="button" class="hotel-link" data-hb-room="' + esc(r.name) + '">View details →</button></div>' +
          roomFacts(r) + amenityChips(r, 5) +
          (x.a.rooms_left ? '<p><span class="hotel-chip hotel-chip--no">Only ' + plural(x.a.rooms_left, "room") + " left</span></p>" : "") +
          '<div class="hotel-result__rates">' + x.offers.slice(0, 3).map(function (o) { return offerCard(o, r.name, false); }).join("") +
          (x.offers.length > 3 ? '<button type="button" class="hotel-link" data-hb-room="' + esc(r.name) + '">See all ' + x.offers.length + " rates</button>" : "") +
          "</div></div></article>";
      }).join("");
    }

    $("hb-filters").addEventListener("input", function (e) {
      if (e.target.id === "hb-filter-price") {
        state.filters.maxPrice = Number(e.target.value);
        $("hb-filter-price-out").textContent = "Up to " + money(state.filters.maxPrice);
      }
    });
    $("hb-filters").addEventListener("change", function (e) {
      const t = e.target;
      const collect = function (name) { return Array.from(root.querySelectorAll("input[name='" + name + "']:checked")).map(function (i) { return i.value; }); };
      if (t.name === "hb-meal") state.filters.meals = collect("hb-meal");
      if (t.name === "hb-cancel") state.filters.cancel = collect("hb-cancel");
      if (t.name === "hb-amenity") state.filters.amenities = collect("hb-amenity");
      renderResults();
    });
    $("hb-filter-reset").addEventListener("click", function () {
      state.filters = { maxPrice: null, meals: [], cancel: [], amenities: [] };
      renderResults();
    });
    $("hb-sort").addEventListener("change", function (e) { state.sort = e.target.value; renderResults(); });
    $("hb-filter-toggle").addEventListener("click", function () {
      const open = !$("hb-filters").classList.contains("is-open");
      $("hb-filters").classList.toggle("is-open", open);
      this.setAttribute("aria-expanded", String(open));
    });

    /* ---------- room details ---------- */
    async function getRoom(roomName) {
      const r = state.rooms.find(function (x) { return x.name === roomName; });
      if (r) return r;
      try { return mapRoom(await HotelAPI.getRoomType(roomName)); } catch (e) { return null; }
    }
    async function renderRoomDetail(roomName) {
      const main = $("hb-room-main");
      const r = await getRoom(roomName);
      if (parseRoute().view !== "room") return;
      if (!r) {
        $("hb-room-gallery").innerHTML = "";
        main.innerHTML = '<div class="hotel-empty"><strong>Room not found</strong>This room type is not available online.</div>';
        $("hb-room-rates").innerHTML = "";
        return;
      }
      renderGallery($("hb-room-gallery"), "room", r.images, r.room_type_name + ": ");
      const specs = [
        ["bed", "Bed", r.bed_configuration], ["area", "Room size", r.room_area ? r.room_area + " sq. ft." : ""],
        ["users", "Occupancy", r.max_occupancy ? "Up to " + r.max_occupancy + " guests" : ""],
        ["users", "Adults / Children", (r.max_adults || 0) + " / " + (r.max_children || 0)],
        ["eye", "View", r.room_view]
      ].filter(function (s) { return s[2]; });
      const highlights = String(r.room_highlights || "").split("\n").map(function (h) { return h.trim(); }).filter(Boolean);
      const amenities = r.amenities || [];
      const yesNo = function (flag, yes, no, ic) {
        return '<li><span class="hotel-chip hotel-chip--' + (flag ? "ok" : "no") + '">' + icon(flag ? "check" : "x") + "</span>" + icon(ic) + esc(flag ? yes : no) + "</li>";
      };
      const policies = [
        yesNo(r.smoking_policy && r.smoking_policy !== "Non-Smoking", r.smoking_policy, "Non-smoking room", "smoke"),
        yesNo(!!r.pets_allowed, "Pets allowed", "Pets not allowed", "paw"),
        yesNo(!!r.children_allowed, "Children welcome", "Children not allowed", "users"),
        yesNo(!!r.extra_bed_allowed, "Extra bed available" + (r.max_extra_beds ? " (up to " + r.max_extra_beds + ")" : ""), "No extra beds", "bed")
      ];
      const note = function (title, text) { return text ? '<div class="hotel-note"><strong>' + esc(title) + "</strong>" + esc(text) + "</div>" : ""; };
      const detail = sanitizeHtml(r.detailed_description);
      main.innerHTML =
        '<div class="hotel-block"><h1>' + esc(r.room_type_name) + "</h1>" + (r.description ? '<p class="hotel-muted">' + esc(r.description) + "</p>" : "") + "</div>" +
        (specs.length ? '<div class="hotel-block"><div class="hotel-spec-grid">' + specs.map(function (s) {
          return '<div class="hotel-spec">' + icon(s[0]) + "<div><small>" + esc(s[1]) + "</small><strong>" + esc(s[2]) + "</strong></div></div>";
        }).join("") + "</div></div>" : "") +
        (detail || highlights.length || r.occupancy_information ? '<div class="hotel-block"><h3 class="hotel-h3">About this room</h3><div class="hotel-rich">' + detail + "</div>" +
          (highlights.length ? '<ul class="hotel-highlights" style="margin-top:14px">' + highlights.map(function (h) { return "<li>" + esc(h) + "</li>"; }).join("") + "</ul>" : "") +
          (r.occupancy_information ? '<p class="hotel-muted" style="margin-top:10px">' + esc(r.occupancy_information) + "</p>" : "") + "</div>" : "") +
        (amenities.length ? '<div class="hotel-block"><h3 class="hotel-h3">Room amenities</h3><ul class="hotel-list-check">' + amenities.map(function (a) {
          return '<li class="' + (a.is_available ? "" : "is-off") + '">' + icon(a.icon_name) + "<span>" + esc(a.amenity) +
            (a.additional_information ? ' <small class="hotel-muted">(' + esc(a.additional_information) + ")</small>" : "") + "</span></li>";
        }).join("") + "</ul></div>" : "") +
        '<div class="hotel-block"><h3 class="hotel-h3">Room policies</h3><ul class="hotel-policy-grid">' + policies.join("") + "</ul>" +
        note("Check-in", r.check_in_instructions) + note("Check-out", r.check_out_instructions) + note("Restrictions", r.room_restrictions) + "</div>";

      const ratesEl = $("hb-room-rates");
      ratesEl.innerHTML = '<p class="hotel-muted">Checking availability for your dates…</p>';
      const avail = await loadAvailability(r.name);
      if (parseRoute().view !== "room") return;
      const s = state.search;
      const head = '<p class="hotel-muted" style="font-size:14px">' + esc(fmtDate(s.checkIn)) + " → " + esc(fmtDate(s.checkOut)) + "<br>" + esc(stayText(s)) +
        ' · <a href="#home" class="hotel-link" data-hb-scroll="hb-search">Change</a></p>';
      const sticky = $("hb-room-sticky");
      sticky.hidden = true;
      if (avail.error) {
        ratesEl.innerHTML = head + '<p class="hotel-form__error">' + esc(avail.error) + "</p>";
        return;
      }
      const a = avail.byRoom[r.name];
      if (!a || !a.available) {
        ratesEl.innerHTML = head + '<div class="hotel-empty"><strong>Not available</strong>' + esc((a && a.reason) || "This room is not available for the selected dates.") + "</div>";
        return;
      }
      const offers = a.offers.slice().sort(function (p, q) { return p.nightly_rate - q.nightly_rate; });
      ratesEl.innerHTML = head + (a.rooms_left ? '<p><span class="hotel-chip hotel-chip--no">Only ' + plural(a.rooms_left, "room") + " left</span></p>" : "") +
        offers.map(function (o) { return offerCard(o, r.name, false); }).join("");
      $("hb-room-sticky-price").textContent = money(offers[0].nightly_rate);
      sticky.hidden = false;
    }

    /* ---------- booking ---------- */
    let quoteTimer = null, quoteSeq = 0;
    async function refreshQuote() {
      const b = state.booking;
      if (!b) return;
      const seq = ++quoteSeq;
      $("hb-book-summary").setAttribute("aria-busy", "true");
      $("hb-book-submit").disabled = true;
      try {
        const q = await HotelAPI.getQuote(b.room.name, b.ratePlan, b.search);
        if (seq !== quoteSeq) return;
        b.quote = q;
        b.quoteError = q.available ? null : "This room is no longer available for the selected dates.";
        // Set default payment amount to total
        if (q && q.total) {
          const customAmtInput = $("hb-custom-amount");
          if (customAmtInput && !customAmtInput.value) {
            customAmtInput.value = Math.round(q.total);
            customAmtInput.max = Math.round(q.total);
          }
        }
      } catch (err) {
        if (seq !== quoteSeq) return;
        b.quote = null;
        b.quoteError = err.message;
      }
      $("hb-book-summary").removeAttribute("aria-busy");
      $("hb-book-submit").disabled = !b.quote || !!b.quoteError;
      renderSummary();
    }

    function renderSummary() {
      const b = state.booking;
      if (!b) return;
      const q = b.quote;
      const row = function (a, v) { return '<div class="hotel-summary__row"><span>' + a + "</span><span>" + v + "</span></div>"; };
      let html = img(coverOf(b.room), b.room.room_type_name, "380px").replace("<img ", '<img class="hotel-summary__img" ') +
        '<div class="hotel-summary__body"><h3 class="hotel-h3" style="margin:0">' + esc(b.room.room_type_name) + "</h3>";
      if (q) {
        const c = cancellationTag(q);
        html += '<div class="hotel-chips"><span class="hotel-chip">' + icon("meal") + esc(q.meal_plan) + '</span><span class="hotel-chip hotel-chip--' + c.cls + '">' + c.label + "</span></div>" +
          row("Rate plan", esc(q.plan_name)) +
          row("Check-in", esc(fmtDate(q.check_in))) + row("Check-out", esc(fmtDate(q.check_out))) +
          row("Nights", esc(q.nights) + (q.billable_nights !== q.nights ? " (minimum " + q.billable_nights + " billed)" : "")) +
          row("Guests", plural(q.room_count, "room") + ", " + plural(q.adults, "adult") + (q.children ? ", " + childText(q.children) : "")) +
          row("Room charges" + (q.discount_percentage ? " (" + q.discount_percentage + "% off)" : ""), money(q.room_charges)) +
          (q.extra_guest_charges ? row("Additional guest charges", money(q.extra_guest_charges)) : "") +
          (q.tax_breakdown.length ? q.tax_breakdown.map(function (t) { return row(esc(t.description), money(t.amount)); }).join("")
            : row("Taxes", q.taxes_configured ? money(q.taxes) : "None applied")) +
          '<div class="hotel-summary__row hotel-summary__total"><span>Total</span><span>' + money(q.total) + "</span></div>" +
          (q.cancellation_policy ? '<p class="hotel-summary__note">' + esc(q.cancellation_policy) + "</p>" : "") +
          '<p class="hotel-summary__note">Price calculated by the hotel for your dates and guests.</p>';
      } else if (!b.quoteError) {
        html += '<p class="hotel-muted">Calculating price…</p>';
      }
      if (b.quoteError) html += '<p class="hotel-form__error">' + esc(b.quoteError) + "</p>";
      $("hb-book-summary").innerHTML = html + "</div>";
    }

    async function renderBooking(roomName, key) {
      $("hb-book-result").hidden = true;
      $("hb-book-form").hidden = false;
      $("hb-book-error").hidden = true;
      $("hb-book-summary").innerHTML = "";
      const room = await getRoom(roomName);
      if (parseRoute().view !== "book") return;
      if (!room || !key) {
        $("hb-book-form").hidden = true;
        showResult("err", "Selection unavailable", "<p>This room or rate is no longer available. Please choose another rate.</p>");
        return;
      }
      state.booking = { room: room, ratePlan: key === STD_PLAN_KEY ? "" : key, search: Object.assign({}, state.search),
        quote: null, quoteError: null, token: newToken(), submitting: false };
      const s = state.booking.search;
      $("hb-book-checkin").min = today;
      $("hb-book-checkin").value = s.checkIn;
      $("hb-book-checkout").min = addDays(s.checkIn, 1);
      $("hb-book-checkout").value = s.checkOut;
      $("hb-book-rooms").max = state.limits.max_rooms || 5;
      $("hb-book-rooms").value = s.rooms;
      $("hb-book-adults").value = s.adults;
      $("hb-book-children").value = s.children;
      $("hb-book-children").disabled = !room.children_allowed;

      // Handle Quick payment buttons
      $("hb-pay-full-btn").onclick = function () {
        if (state.booking && state.booking.quote) {
          $("hb-custom-amount").value = Math.round(state.booking.quote.total);
        }
      };
      $("hb-pay-25-btn").onclick = function () {
        if (state.booking && state.booking.quote) {
          $("hb-custom-amount").value = Math.round(state.booking.quote.total * 0.25);
        }
      };

      // Toggle custom amount box visibility
      const togglePayOptions = function () {
        const isOnline = $("hb-pay-rzp").checked;
        $("hb-custom-amount-wrap").hidden = !isOnline;
        $("hb-book-submit").textContent = isOnline ? "Proceed to Payment →" : "Confirm Booking";
      };
      $("hb-pay-rzp").onchange = togglePayOptions;
      $("hb-pay-hotel").onchange = togglePayOptions;
      togglePayOptions();

      const ss = state.session;
      if (ss.logged_in) {
        $("hb-book-name").value = ss.full_name || ""; $("hb-book-name").readOnly = true;
        $("hb-book-email").value = ss.email || "";    $("hb-book-email").readOnly = true;
        $("hb-book-phone").value = ss.phone || "";
      }
      if (state.restored) {
        if (state.restored.phone) $("hb-book-phone").value = state.restored.phone;
        $("hb-book-notes").value = state.restored.notes || "";
        state.restored = null;
      }
      renderSummary();
      refreshQuote();
    }

    function clampInt(v, min, max) { const n = parseInt(v, 10); return isNaN(n) ? min : Math.max(min, Math.min(max, n)); }
    $("hb-book-form").addEventListener("input", function (e) {
      const b = state.booking;
      if (!b) return;
      const t = e.target;
      t.classList.remove("is-invalid");
      const s = b.search;
      if (t.id === "hb-book-checkin" && parseISO(t.value)) {
        s.checkIn = t.value;
        $("hb-book-checkout").min = addDays(s.checkIn, 1);
        if (s.checkOut <= s.checkIn) { s.checkOut = addDays(s.checkIn, 1); $("hb-book-checkout").value = s.checkOut; }
      }
      if (t.id === "hb-book-checkout" && parseISO(t.value)) s.checkOut = t.value;
      if (t.id === "hb-book-rooms") s.rooms = clampInt(t.value, 1, state.limits.max_rooms || 5);
      if (t.id === "hb-book-adults") s.adults = clampInt(t.value, 1, 30);
      if (t.id === "hb-book-children") s.children = clampInt(t.value, 0, 20);
      if (/checkin|checkout|rooms|adults|children/.test(t.id)) {
        Object.assign(state.search, s);
        state.availability = null;
        const err = validateSearch(s);
        clearTimeout(quoteTimer);
        if (err) {
          b.quote = null;
          b.quoteError = err;
          $("hb-book-submit").disabled = true;
          renderSummary();
          return;
        }
        b.quoteError = null;
        quoteTimer = setTimeout(refreshQuote, 350);
      }
    });

    function showResult(kind, title, html) {
      const el = $("hb-book-result");
      el.className = "hotel-result-panel hotel-result-panel--" + kind;
      el.innerHTML = "<h3>" + esc(title) + "</h3><div>" + html + "</div>";
      el.hidden = false;
      el.focus();
    }

    // /* ---------- BOOKING SUBMIT: DIRECT REDIRECT TO PAYMENT ---------- */
    // $("hb-book-form").addEventListener("submit", async function (e) {
    //   e.preventDefault();
    //   const b = state.booking;
    //   const form = e.target;
    //   const errEl = $("hb-book-error");
    //   errEl.hidden = true;
    //   if (!b || b.submitting) return;

    //   if (!state.session.logged_in) { savePending(); openAuth("login"); return; }
    //   let firstBad = null;
    //   Array.from(form.querySelectorAll("input, textarea")).forEach(function (i) {
    //     const bad = !i.disabled && !i.checkValidity();
    //     i.classList.toggle("is-invalid", bad && i.type !== "checkbox");
    //     if (bad && !firstBad) firstBad = i;
    //   });
    //   let msg = firstBad ? (firstBad.id === "hb-book-terms" ? "Please accept the hotel and cancellation policies." : "Please complete the highlighted fields.")
    //     : validateSearch(b.search);
    //   if (!msg && (!b.quote || b.quoteError)) msg = b.quoteError || "Please wait for the price to be calculated.";
    //   if (msg) {
    //     errEl.textContent = msg;
    //     errEl.hidden = false;
    //     if (firstBad) firstBad.focus();
    //     return;
    //   }

    //   const isOnlineChosen = $("hb-pay-rzp") && $("hb-pay-rzp").checked;
    //   let payAmt = parseFloat($("hb-custom-amount").value);
    //   if (isOnlineChosen && (!payAmt || payAmt <= 0)) {
    //     errEl.textContent = "Please enter an amount to pay.";
    //     errEl.hidden = false;
    //     $("hb-custom-amount").focus();
    //     return;
    //   }

    //   const s = b.search;
    //   const payload = {
    //     room_type: b.room.name,
    //     rate_plan: b.ratePlan || null,
    //     check_in: s.checkIn,
    //     check_out: s.checkOut,
    //     rooms: s.rooms,
    //     adults: s.adults,
    //     children: s.children,
    //     guest_name: $("hb-book-name").value.trim(),
    //     email: $("hb-book-email").value.trim(),
    //     phone: $("hb-book-phone").value.trim(),
    //     special_requests: $("hb-book-notes").value.trim(),
    //     booking_token: b.token,
    //     custom_payment_amount: isOnlineChosen ? payAmt : null
    //   };

    //   const btn = $("hb-book-submit");
    //   b.submitting = true;
    //   btn.disabled = true;
    //   btn.textContent = isOnlineChosen ? "Redirecting to Razorpay…" : "Submitting…";

    //   try {
    //     const res = await HotelAPI.createBooking(payload);
    //     if (!res || !res.booking_references || !res.booking_references.length) {
    //       throw new ApiError("The hotel could not confirm the reservation.", 0);
    //     }

    //     // Direct Redirect to Razorpay Checkout Page
    //     if (isOnlineChosen && res.payment && res.payment.url) {
    //       window.location.href = res.payment.url;
    //       return;
    //     }

    //     // Offline / Pay at hotel result
    //     form.hidden = true;
    //     showResult("ok", "Your room is reserved", "<p>Your booking is confirmed! Payment will be settled upon arrival at the hotel.</p>");
    //   } catch (err) {
    //     if (err.status === 401 || err.status === 403) { savePending(); openAuth("login"); }
    //     showResult("err", "Booking not completed", "<p>" + esc(err.message) + "</p>");
    //   } finally {
    //     b.submitting = false;
    //     btn.textContent = isOnlineChosen ? "Proceed to Payment →" : "Confirm Booking";
    //     btn.disabled = !b.quote || !!b.quoteError;
    //   }
    // });
    
    
    /* ---------- BOOKING SUBMIT: DIRECT REDIRECT TO PAYMENT ---------- */
    $("hb-book-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const b = state.booking;
      const form = e.target;
      const errEl = $("hb-book-error");
      errEl.hidden = true;
      if (!b || b.submitting) return;
      if (!state.session.logged_in) { savePending(); openAuth("login"); return; }
      // Validate required booking fields specifically (ignore custom payment input in standard check)
      const requiredInputs = form.querySelectorAll("#hb-book-checkin, #hb-book-checkout, #hb-book-rooms, #hb-book-adults, #hb-book-name, #hb-book-email, #hb-book-phone");
      let firstBad = null;
      requiredInputs.forEach(function (i) {
        const bad = !i.disabled && !i.checkValidity();
        i.classList.toggle("is-invalid", bad);
        if (bad && !firstBad) firstBad = i;
      });
      if (!$("hb-book-terms").checked) {
        errEl.textContent = "Please accept the hotel and cancellation policies.";
        errEl.hidden = false;
        $("hb-book-terms").focus();
        return;
      }
      let msg = firstBad ? "Please complete the highlighted fields." : validateSearch(b.search);
      if (!msg && (!b.quote || b.quoteError)) msg = b.quoteError || "Please wait for the price to be calculated.";
      if (msg) {
        errEl.textContent = msg;
        errEl.hidden = false;
        if (firstBad) firstBad.focus();
        return;
      }
      const isOnlineChosen = $("hb-pay-rzp") && $("hb-pay-rzp").checked;
      let payAmt = parseFloat($("hb-custom-amount").value);
      if (isOnlineChosen && (!payAmt || payAmt <= 0)) {
        errEl.textContent = "Please enter an amount to pay.";
        errEl.hidden = false;
        $("hb-custom-amount").focus();
        return;
      }
      const s = b.search;
      const payload = {
        room_type: b.room.name,
        rate_plan: b.ratePlan || null,
        check_in: s.checkIn,
        check_out: s.checkOut,
        rooms: s.rooms,
        adults: s.adults,
        children: s.children,
        guest_name: $("hb-book-name").value.trim(),
        email: $("hb-book-email").value.trim(),
        phone: $("hb-book-phone").value.trim(),
        special_requests: $("hb-book-notes").value.trim(),
        booking_token: b.token,
        custom_payment_amount: isOnlineChosen ? payAmt : null
      };
      const btn = $("hb-book-submit");
      b.submitting = true;
      btn.disabled = true;
      btn.textContent = isOnlineChosen ? "Redirecting to Razorpay…" : "Submitting…";
      try {
        const res = await HotelAPI.createBooking(payload);
        if (!res || !res.booking_references || !res.booking_references.length) {
          throw new ApiError("The hotel could not confirm the reservation.", 0);
        }
        // Direct Redirect to Razorpay Checkout Page
        if (isOnlineChosen && res.payment && res.payment.url) {
          window.location.href = res.payment.url;
          return;
        }
        form.hidden = true;
        showResult("ok", "Your room is reserved", "<p>Your booking is confirmed! Payment will be settled upon arrival at the hotel.</p>");
      } catch (err) {
        if (err.status === 401 || err.status === 403) { savePending(); openAuth("login"); }
        showResult("err", "Booking not completed", "<p>" + esc(err.message) + "</p>");
      } finally {
        b.submitting = false;
        btn.textContent = isOnlineChosen ? "Proceed to Payment →" : "Confirm Booking";
        btn.disabled = !b.quote || !!b.quoteError;
      }
    });

    /* ---------- auth ---------- */
    const PENDING_KEY = "hb_pending";
    const authDlg = $("hb-auth");
    function authMsg(t, ok) {
      const m = $("hb-auth-msg");
      m.textContent = t || "";
      m.style.color = ok ? "var(--hb-success)" : "var(--hb-danger)";
      m.hidden = !t;
    }
    function openAuth(mode) {
      authMsg("");
      $("hb-login-form").hidden = mode === "signup";
      $("hb-signup-form").hidden = mode !== "signup";
      $("hb-auth-title").textContent = mode === "signup" ? "Create your account" : "Login to continue";
      if (!authDlg.open) authDlg.showModal();
    }
    function initials(n) {
      const p = String(n || "").trim().split(/\s+/).filter(Boolean);
      return ((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
    }
    function renderAuthNav() {
      const s = state.session;
      $("hb-auth-nav").innerHTML = s.logged_in
        ? '<div class="hotel-user">' +
            '<button type="button" class="hotel-user__btn" aria-haspopup="true" aria-label="Account menu">' + esc(initials(s.full_name || s.email)) + "</button>" +
            '<div class="hotel-user__menu" role="menu">' +
              '<div class="hotel-user__who"><strong>' + esc(s.full_name || "") + "</strong><small>" + esc(s.email || "") + "</small></div>" +
              '<a href="/my-profile" role="menuitem">Update Profile</a>' +
              '<a href="/my-bookings" role="menuitem">My Bookings</a>' +
              '<a href="#" role="menuitem" data-hb-logout>Logout</a>' +
            "</div></div>"
        : '<a href="#" class="hotel-btn hotel-btn--ghost hotel-btn--sm" data-hb-auth="login">Login / Register</a>';
    }
    function savePending() {
      try {
        sessionStorage.setItem(PENDING_KEY, JSON.stringify({
          hash: window.location.hash,
          search: state.booking ? state.booking.search : state.search,
          phone: $("hb-book-phone").value, notes: $("hb-book-notes").value
        }));
      } catch (e) { /* storage unavailable */ }
    }
    function restorePending() {
      try {
        const p = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
        sessionStorage.removeItem(PENDING_KEY);
        if (p && state.session.logged_in) {
          Object.assign(state.search, p.search || {});
          if (p.hash) history.replaceState(null, "", p.hash);
          state.restored = p;
        }
      } catch (e) { /* ignore */ }
    }
    root.addEventListener("click", function (e) {
      const a = e.target.closest("[data-hb-auth]");
      if (a) {
        e.preventDefault();
        closeNav();
        if (a.dataset.hbAuth === "close") authDlg.close(); else openAuth(a.dataset.hbAuth);
        return;
      }
      if (e.target.closest("[data-hb-logout]")) {
        e.preventDefault();
        fetch("/api/method/logout", { method: "POST", credentials: "same-origin", headers: { "X-Frappe-CSRF-Token": csrfToken() } })
          .then(function (r) { if (!r.ok) throw new Error("logout " + r.status); })
          .then(function () { try { sessionStorage.removeItem(PENDING_KEY); } catch (x) {} window.location.replace("/home"); })
          .catch(function () { window.alert("Could not log out. Please refresh the page and try again."); });
      }
    });
    authDlg.addEventListener("click", function (e) { if (e.target === authDlg) authDlg.close(); });
    $("hb-login-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      authMsg("");
      try {
        const res = await fetch("/api/method/login", { method: "POST", credentials: "same-origin", body: new URLSearchParams(new FormData(e.target)) });
        if (!res.ok) { authMsg("Invalid email or password."); return; }
        window.location.reload();
      } catch (x) { authMsg("Could not reach the server. Please try again."); }
    });
    $("hb-signup-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      authMsg("");
      const body = new URLSearchParams(new FormData(e.target));
      body.set("redirect_to", "/home");
      try {
        const res = await fetch("/api/method/frappe.core.doctype.user.user.sign_up", {
          method: "POST", credentials: "same-origin", headers: { "X-Frappe-CSRF-Token": csrfToken() }, body: body });
        const j = await res.json().catch(function () { return {}; });
        const m = j.message;
        const okSignup = Array.isArray(m) && m[0] !== 0;
        authMsg(Array.isArray(m) && m[1] ? m[1] : (res.ok ? "Please check your email to set your password." : "Could not sign up. Please try again."), okSignup);
      } catch (x) { authMsg("Could not reach the server. Please try again."); }
    });

    /* ---------- bootstrap ---------- */
    async function load() {
      setLoading(true);
      try {
        const data = await HotelAPI.getSiteData();
        state.profile = mapHotel(data.hotel || {});
        state.propertyImages = mapImages(data.hotel && data.hotel.images);
        state.propertyAmenities = mapAmenities(data.hotel && data.hotel.amenities);
        state.rooms = (data.room_types || []).map(mapRoom);
        state.limits = Object.assign(state.limits, data.limits || {});
        try {
          moneyFmt = new Intl.NumberFormat(HOTEL_CONFIG.locale, { style: "currency", currency: data.currency || "INR", maximumFractionDigits: 0 });
        } catch (e) { moneyFmt = null; }
        renderHome();
      } catch (err) {
        state.unavailable = true;
        notice(err.message || "Online booking is not available at the moment.");
        ["hb-search", "hb-hero", "hb-about", "hb-featured", "hb-facts", "hb-features", "hb-attractions", "hb-directions", "hb-faq", "hb-promo"].forEach(function (id) { $(id).hidden = true; });
        $("hb-hero-title").textContent = "Online booking is unavailable";
        $("hb-hero-desc").textContent = err.message || "";
        root.querySelectorAll("[data-hb-scroll='hb-search'], [data-hb-route='rooms']").forEach(function (el) { el.hidden = true; });
      } finally {
        setLoading(false);
      }

      try { state.session = (await HotelAPI.getSession()) || { logged_in: 0 }; } catch (e) { state.session = { logged_in: 0 }; }
      renderAuthNav();
      restorePending();

      syncDateInputs();
      renderCounters();
      window.addEventListener("hashchange", renderRoute);
      renderRoute();
    }
    load();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();