/* Shared header, footer and session handling for /my-bookings and /my-profile. */
(function () {
  "use strict";
  var HOTEL = "hospitality_core.api.website.", ACCOUNT = "hospitality_core.api.account.";
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };
  var csrf = function () {
    var app = document.getElementById("hotel-booking-app");
    if (app && app.dataset.csrf && app.dataset.csrf !== "None") return app.dataset.csrf;
    var t = window.frappe && window.frappe.csrf_token;
    if (t && t !== "None") return t;
    var m = document.cookie.match(/(?:^|; )csrf_token=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : "";
  };
  var safeUrl = function (u) { return /^https?:\/\//i.test(u) || /^\//.test(u) ? u : "https://" + u; };
  function get(mod, method) {
    return fetch("/api/method/" + mod + method, { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) {
        if (!r.ok) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
        return r.json();
      }).then(function (j) { return j.message; });
  }
  function initials(n) {
    var p = String(n || "").trim().split(/\s+/).filter(Boolean);
    return ((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
  }
  var page = (document.getElementById("hotel-booking-app") || {}).dataset || {};
  document.querySelectorAll("[data-hc-nav]").forEach(function (a) {
    a.classList.toggle("is-active", a.dataset.hcNav === page.hcPage);
  });

  function renderNav(s) {
    $("hb-auth-nav").innerHTML = s.logged_in
      ? '<div class="hotel-user"><button type="button" class="hotel-user__btn" aria-haspopup="true" aria-label="Account menu">' + esc(initials(s.full_name || s.email)) + "</button>" +
        '<div class="hotel-user__menu" role="menu"><div class="hotel-user__who"><strong>' + esc(s.full_name || "") + "</strong><small>" + esc(s.email || "") + "</small></div>" +
        '<a href="/my-profile" role="menuitem">Update Profile</a><a href="/my-bookings" role="menuitem">My Bookings</a>' +
        '<a href="#" role="menuitem" data-hb-logout>Logout</a></div></div>'
      : '<a href="/login?redirect-to=' + encodeURIComponent(location.pathname) + '" class="hotel-btn hotel-btn--ghost hotel-btn--sm">Login / Register</a>';
    if (s.logged_in) {
      $("hc-avatar").textContent = initials(s.full_name || s.email);
      $("hc-side-name").textContent = s.full_name || "";
      $("hc-side-email").textContent = s.email || "";
    }
  }
  function renderChrome(h) {
    var name = h.name || "", d = h.details || {};
    $("hb-brand-name").textContent = name || "Hotel";
    if (name) document.title = (document.title ? document.title.split(" · ")[0] + " · " : "") + name;
    if (h.logo) { $("hb-logo").src = h.logo; $("hb-logo").alt = name + " logo"; $("hb-logo").hidden = false; }
    $("hb-foot-name").textContent = name;
    $("hb-foot-name2").textContent = name;
    $("hb-foot-year").textContent = new Date().getFullYear();
    $("hb-foot-address").textContent = [h.address_line, h.city, h.state, h.postal_code, h.country].filter(Boolean).join(", ");
    $("hb-foot-note").textContent = d.footer_note || "";
    var c = [];
    if (h.contact_number) c.push('<li><a href="tel:' + esc(String(h.contact_number).replace(/[^\d+]/g, "")) + '">' + esc(h.contact_number) + "</a></li>");
    if (h.email) c.push('<li><a href="mailto:' + esc(h.email) + '">' + esc(h.email) + "</a></li>");
    $("hb-foot-contact").innerHTML = c.join("");
    var social = d.social_links || [];
    $("hb-foot-social").innerHTML = social.map(function (x) {
      return '<li><a href="' + esc(safeUrl(x.url)) + '" target="_blank" rel="noopener">' + esc(x.platform) + "</a></li>";
    }).join("");
    $("hb-foot-social-wrap").hidden = !social.length;
  }

  var nt = $("hb-nav-toggle"), nav = $("hb-nav");
  nt.addEventListener("click", function () {
    var open = !nav.classList.contains("is-open");
    nav.classList.toggle("is-open", open);
    nt.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-hb-logout]")) {
      e.preventDefault();
      fetch("/api/method/logout", { method: "POST", credentials: "same-origin", headers: { "X-Frappe-CSRF-Token": csrf() } })
        .then(function (r) { if (!r.ok) throw new Error("logout " + r.status); location.replace("/home"); })
        .catch(function () { window.alert("Could not log out. Please refresh the page and try again."); });
    }
  });

  var site = {};
  var ready = Promise.all([
    get(ACCOUNT, "get_session").catch(function () { return { logged_in: 0 }; }),
    get(HOTEL, "get_site_data").catch(function () { return {}; })
  ]).then(function (r) {
    var s = r[0];
    site = r[1] || {};
    renderNav(s);
    renderChrome(site.hotel || {});
    if (!s.logged_in) {
      location.href = "/login?redirect-to=" + encodeURIComponent(location.pathname);
      return new Promise(function () {});
    }
    return s;
  });
  window.HC = { ready: ready, get: get, esc: esc, csrf: csrf, ACCOUNT: ACCOUNT, $: $, site: function () { return site; } };
})();
