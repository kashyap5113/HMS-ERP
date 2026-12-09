(function () {
  "use strict";
  var HOTEL = "hospitality_core.api.website.", ACCOUNT = "hospitality_core.api.account.";
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };
  var csrf = function () {
    var t = window.frappe && window.frappe.csrf_token;
    if (t && t !== "None") return t;
    var m = document.cookie.match(/(?:^|; )csrf_token=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : "";
  };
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
  function renderNav(s) {
    $("hb-auth-nav").innerHTML = s.logged_in
      ? '<div class="hotel-user"><button type="button" class="hotel-user__btn" aria-haspopup="true" aria-label="Account menu">' + esc(initials(s.full_name || s.email)) + "</button>" +
        '<div class="hotel-user__menu" role="menu"><div class="hotel-user__who"><strong>' + esc(s.full_name || "") + "</strong><small>" + esc(s.email || "") + "</small></div>" +
        '<a href="/my-profile" role="menuitem">Update Profile</a><a href="/my-bookings" role="menuitem">My Bookings</a>' +
        '<a href="#" role="menuitem" data-hb-logout>Logout</a></div></div>'
      : '<a href="/login?redirect-to=' + encodeURIComponent(location.pathname) + '" class="hotel-btn hotel-btn--ghost hotel-btn--sm">Login / Register</a>';
  }
  function renderChrome(h) {
    var name = h.name || "";
    $("hb-brand-name").textContent = name || "Hotel";
    if (name) document.title = (document.title ? document.title + " | " : "") + name;
    if (h.logo) { $("hb-logo").src = h.logo; $("hb-logo").alt = name + " logo"; $("hb-logo").hidden = false; }
    $("hb-foot-name").textContent = name;
    $("hb-foot-name2").textContent = name;
    $("hb-foot-year").textContent = new Date().getFullYear();
    $("hb-foot-address").textContent = [h.address_line, h.city, h.state, h.postal_code, h.country].filter(Boolean).join(", ");
    var c = [];
    if (h.contact_number) c.push('<li><a href="tel:' + esc(String(h.contact_number).replace(/[^\d+]/g, "")) + '">' + esc(h.contact_number) + "</a></li>");
    if (h.email) c.push('<li><a href="mailto:' + esc(h.email) + '">' + esc(h.email) + "</a></li>");
    $("hb-foot-contact").innerHTML = c.join("");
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
        .finally(function () { location.href = "/home"; });
    }
  });

  var ready = Promise.all([
    get(ACCOUNT, "get_session").catch(function () { return { logged_in: 0 }; }),
    get(HOTEL, "get_site_data").catch(function () { return {}; })
  ]).then(function (r) {
    var s = r[0], d = r[1] || {};
    renderNav(s);
    renderChrome(d.hotel || {});
    if (!s.logged_in) {
      location.href = "/login?redirect-to=" + encodeURIComponent(location.pathname);
      return new Promise(function () {});
    }
    return s;
  });
  window.HC = { ready: ready, get: get, esc: esc, csrf: csrf, ACCOUNT: ACCOUNT, $: $ };
})();

/* ===== My Profile ===== */
HC.ready.then(function (s) {
  var $ = HC.$, msg = $("p-msg");
  $("p-email").value = s.email || "";
  $("p-name").value = s.full_name || "";
  $("p-phone").value = s.phone || "";
  function say(t, ok) { msg.textContent = t; msg.style.color = ok ? "var(--hb-success)" : "var(--hb-danger)"; msg.hidden = !t; }
  $("hc-profile-form").addEventListener("submit", function (e) {
    e.preventDefault();
    say("");
    var btn = $("p-save"); btn.disabled = true;
    fetch("/api/method/" + HC.ACCOUNT + "update_profile", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Frappe-CSRF-Token": HC.csrf() },
      body: JSON.stringify({ full_name: $("p-name").value, phone: $("p-phone").value })
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (x.ok) { say("Profile updated.", true); setTimeout(function () { location.reload(); }, 700); return; }
        var m = "Could not update. Please check the details.";
        try { m = JSON.parse(JSON.parse(x.j._server_messages)[0]).message.replace(/<[^>]+>/g, ""); } catch (err) {}
        say(m, false);
      }).catch(function () { say("Could not reach the server. Please try again.", false); })
      .finally(function () { btn.disabled = false; });
  });
});