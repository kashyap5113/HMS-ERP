/* ===== My reservations ===== */
/* Frappe keeps only one page <script>, so the shared account script is loaded from here first. */
(function start() {
  if (!window.HC) {
    var s = document.createElement("script");
    s.src = "/assets/hospitality_core/js/website/account-common.js";
    s.onload = start;
    document.head.appendChild(s);
    return;
  }
  HC.ready.then(function () {
  var box = HC.$("hc-bookings"), esc = HC.esc, site = HC.site();
  var currency = site.currency || "INR";
  var fmt;
  try { fmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: currency, maximumFractionDigits: 0 }); } catch (e) { fmt = null; }
  var money = function (v) { v = Number(v) || 0; return fmt ? fmt.format(v) : v.toFixed(2); };
  var rooms = {};
  (site.room_types || []).forEach(function (r) { rooms[r.name] = r; });
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var parse = function (s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); };
  var fdate = function (s) { return parse(s).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" }); };
  var nights = function (b) { return Math.max(1, Math.round((parse(b.check_out_date) - parse(b.check_in_date)) / 864e5)); };
  var plural = function (n, w) { return n + " " + w + (n === 1 ? "" : "s"); };
  var STATUS = { "Reserved": "upcoming", "Checked In": "stay", "Checked Out": "past", "Cancelled": "cancelled" };
  function group(b) {
    var g = STATUS[b.status] || "upcoming";
    if (g === "upcoming" && parse(b.check_out_date) < today) g = "past";
    return g;
  }
  var all = [], filter = "upcoming";

  function card(b) {
    var rt = rooms[b.room_type] || {};
    var g = group(b), n = nights(b);
    var guests = plural(b.adults || 1, "adult") + (b.children ? ", " + plural(b.children, "child").replace("childs", "children") : "");
    var bal = Number(b.balance) || 0;
    return '<article class="hc-booking">' +
      '<div class="hc-booking__media">' + (rt.primary_image ? '<img src="' + esc(rt.primary_image) + '" alt="' + esc(rt.title || b.room_type) + '" loading="lazy">' : "") + "</div>" +
      '<div class="hc-booking__body">' +
        '<div class="hc-booking__head"><div><h3>' + esc(rt.title || b.room_type) + '</h3><small>Booking ref. ' + esc(b.name) + "</small></div>" +
        '<span class="hc-status hc-status--' + g + '">' + esc(b.status === "Reserved" && g === "past" ? "Not checked in" : b.status) + "</span></div>" +
        '<div class="hc-booking__dates">' +
          "<div><small>Check-in</small><strong>" + esc(fdate(b.check_in_date)) + "</strong></div>" +
          '<div class="hc-booking__nights">' + plural(n, "night") + "</div>" +
          "<div><small>Check-out</small><strong>" + esc(fdate(b.check_out_date)) + "</strong></div></div>" +
        '<div class="hc-booking__foot">' +
          '<span class="hc-muted">' + esc(guests) + "</span>" +
          '<div class="hc-booking__amounts">' +
            "<span><small>Total</small><strong>" + money(b.estimated_total) + "</strong></span>" +
            "<span><small>Paid</small><strong>" + money(b.total_paid) + "</strong></span>" +
            '<span class="' + (bal > 0 && g !== "cancelled" ? "hc-due" : "") + '"><small>Balance</small><strong>' + money(bal) + "</strong></span>" +
          "</div></div>" +
      "</div></article>";
  }
  function render() {
    HC.$("hc-filters").querySelectorAll("[data-hc-filter]").forEach(function (b) {
      var count = b.dataset.hcFilter === "all" ? all.length : all.filter(function (x) { return group(x) === b.dataset.hcFilter; }).length;
      b.classList.toggle("is-active", b.dataset.hcFilter === filter);
      b.innerHTML = esc(b.textContent.replace(/\s*\(\d+\)$/, "")) + (count ? " (" + count + ")" : "");
    });
    var rows = filter === "all" ? all : all.filter(function (x) { return group(x) === filter; });
    if (!all.length) {
      box.innerHTML = '<div class="hc-empty"><strong>No reservations yet</strong><p>When you book a room it will appear here.</p><a href="/home" class="hotel-btn hotel-btn--primary">Find a room</a></div>';
      return;
    }
    box.innerHTML = rows.length ? rows.map(card).join("") :
      '<div class="hc-empty"><strong>Nothing here</strong><p>You have no ' + esc(filter === "stay" ? "in-house" : filter) + ' reservations.</p></div>';
  }
  HC.$("hc-filters").addEventListener("click", function (e) {
    var b = e.target.closest("[data-hc-filter]");
    if (b) { filter = b.dataset.hcFilter; render(); }
  });
  HC.get(HC.ACCOUNT, "get_my_bookings").then(function (rows) {
    all = (rows || []).slice().sort(function (a, b) {
      // upcoming / in-house first by arrival date, then past and cancelled most recent first
      var ga = group(a), gb = group(b), rank = { stay: 0, upcoming: 1, past: 2, cancelled: 3 };
      if (rank[ga] !== rank[gb]) return rank[ga] - rank[gb];
      return ga === "upcoming" || ga === "stay" ? parse(a.check_in_date) - parse(b.check_in_date) : parse(b.check_in_date) - parse(a.check_in_date);
    });
    if (!all.some(function (x) { return group(x) === "upcoming"; }) && all.length) filter = "all";
    render();
  }).catch(function () { box.innerHTML = '<p class="hotel-form__error">Could not load your bookings. Please try again.</p>'; });
});
})();
