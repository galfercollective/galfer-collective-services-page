/**
 * GoHighLevel — capture this site’s newsletter <form> without webhooks.
 *
 * Either paste your full External Tracking <script> from
 * Settings → External Tracking (recommended, anywhere before </body>),
 * OR set the two values below to match that snippet (src + data-tracking-id).
 */
(function () {
  var TRACKING_SRC = "";
  var TRACKING_ID = "";

  function trackingAlreadyOnPage() {
    var scripts = document.getElementsByTagName("script");
    for (var i = 0; i < scripts.length; i++) {
      var src = scripts[i].getAttribute("src") || "";
      if (src.indexOf("external-tracking.js") !== -1) return true;
    }
    return false;
  }

  function loadTracking() {
    if (!TRACKING_SRC || !TRACKING_ID) return;
    var s = document.createElement("script");
    s.src = TRACKING_SRC;
    s.async = false;
    s.setAttribute("data-tracking-id", TRACKING_ID);
    document.body.appendChild(s);
  }

  function guardNewsletterForms() {
    if (TRACKING_SRC && TRACKING_ID) return;
    if (trackingAlreadyOnPage()) return;
    document.querySelectorAll("form.newsletter-form").forEach(function (form) {
      form.addEventListener(
        "submit",
        function (e) {
          e.preventDefault();
          console.warn(
            "[GHL] Newsletter form: add External Tracking (Settings → External Tracking) or set TRACKING_SRC / TRACKING_ID in shared-ghl-external-tracking.js."
          );
        },
        true
      );
    });
  }

  loadTracking();
  guardNewsletterForms();
})();
