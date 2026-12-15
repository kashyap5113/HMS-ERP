/* ===== My profile ===== */
/* Frappe keeps only one page <script>, so the shared account script is loaded from here first. */
(function start() {
  if (!window.HC) {
    var s = document.createElement("script");
    s.src = "/assets/hospitality_core/js/website/account-common.js";
    s.onload = start;
    document.head.appendChild(s);
    return;
  }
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

  // stay summary
  HC.get(HC.ACCOUNT, "get_my_bookings").then(function (rows) {
    rows = rows || [];
    var active = rows.filter(function (r) { return r.status !== "Cancelled"; });
    var nights = active.filter(function (r) { return r.status === "Checked Out"; }).reduce(function (n, r) {
      return n + Math.max(1, Math.round((new Date(r.check_out_date) - new Date(r.check_in_date)) / 864e5));
    }, 0);
    var upcoming = rows.filter(function (r) { return r.status === "Reserved"; }).length;
    $("hc-stats").innerHTML = '<h2 class="hc-card__title">Your stays</h2><div class="hc-stats__grid">' +
      "<div><strong>" + active.length + "</strong><small>Reservations</small></div>" +
      "<div><strong>" + upcoming + "</strong><small>Upcoming</small></div>" +
      "<div><strong>" + nights + "</strong><small>Nights stayed</small></div></div>" +
      '<a href="/my-bookings" class="hotel-link">View my reservations →</a>';
    $("hc-stats").hidden = false;
  }).catch(function () {});
});
})();
