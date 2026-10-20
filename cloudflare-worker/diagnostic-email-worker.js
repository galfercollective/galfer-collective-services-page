/**
 * Galfer Collective — diagnostic results emailer (Cloudflare Worker).
 *
 * Sends the "check your inbox" results email via Resend when someone
 * completes the services-page diagnostic quiz and opts in, and sends a
 * second, more detailed internal notification email so you know about
 * the lead before they book a call.
 *
 * DEPLOY (no CLI needed, ~5 minutes):
 * 1. Sign up free at https://dash.cloudflare.com if you don't have an account.
 * 2. Workers & Pages -> Create -> Create Worker -> give it a name
 *    (e.g. "diagnostic-email") -> Deploy (it'll deploy a hello-world first,
 *    that's fine).
 * 3. Click "Edit code", delete everything in the editor, and paste this
 *    entire file in its place. Click "Deploy".
 * 4. Go to the Worker's Settings -> Variables and Secrets -> Add:
 *      RESEND_API_KEY     = your Resend API key (from resend.com -> API Keys)
 *      EMAIL_FROM         = the sender, e.g. "Galfer Collective <hello@galfercollective.com>"
 *                           (the DOMAIN must be verified in Resend; the mailbox
 *                           itself does not need to exist — Resend only checks
 *                           DNS records on the domain, not that an inbox is live)
 *      REPLY_TO           = where replies to the LEAD's email should land, e.g.
 *                           "zyrene@galfercollective.com" — set this to a real,
 *                           monitored inbox so a lead's reply doesn't vanish
 *                           into an unmonitored "hello@" address. Optional: if
 *                           left unset, replies go to EMAIL_FROM instead.
 *      INTERNAL_NOTIFY_EMAIL = where YOU get notified of each new lead, with
 *                           full detail (phone, every flagged problem, revenue
 *                           bracket). Optional: if left unset, falls back to
 *                           REPLY_TO, then EMAIL_FROM.
 *    Make sure RESEND_API_KEY is added as "Secret" (encrypted), not plain text.
 * 5. Copy the Worker's URL (shown on its overview page, looks like
 *    https://diagnostic-email.<your-subdomain>.workers.dev).
 * 6. Give that URL to Claude (or paste it into RESULTS_EMAIL_ENDPOINT in the
 *    services-page repo's index.html) so the landing page can call it.
 *
 * If you ever move the landing page to a different domain, update
 * ALLOWED_ORIGIN below to match (or deploy will still work, it just won't
 * accept requests from a different origin's browser fetch).
 */

const ALLOWED_ORIGIN = "https://inquire.galfercollective.com";

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: Object.assign({ "Content-Type": "application/json" }, corsHeaders()),
  });
}

function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function nl2br(s) {
  return escapeHtml(s).replace(/\n/g, "<br/>");
}

function buildLeadEmailHtml(data) {
  var firstName = escapeHtml(data.firstName || "there");
  var vendorType = escapeHtml(data.vendorType || "vendor");
  var servicesText = escapeHtml(data.recommendedServicesText || "a few key areas");
  var summary = escapeHtml(data.summary || "");

  return (
    '<div style="font-family: Inter, Arial, sans-serif; color: #0f1328; max-width: 560px; margin: 0 auto; line-height: 1.6;">' +
    "<p>Hey " + firstName + ",</p>" +
    "<p>You just ran through our diagnostic as a <strong>" + vendorType + "</strong>. Here's where we think you should focus first:</p>" +
    '<p style="font-size: 18px; font-weight: 600; color: #454bdd;">' + servicesText + "</p>" +
    "<p>" + summary + "</p>" +
    "<p>Want to talk it through instead of just reading about it? Grab 30 minutes on our calendar &mdash; no pitch, just an honest conversation about what this looks like for your business:</p>" +
    '<p><a href="https://inquire.galfercollective.com/#booking" style="display:inline-block;background:#454bdd;color:#fff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:600;">Book your free strategy call</a></p>' +
    "<p>Talk soon,<br/>Galfer Collective</p>" +
    "</div>"
  );
}

function buildInternalNotificationHtml(data) {
  var firstName = escapeHtml(data.firstName || "(no name)");
  var email = escapeHtml(data.email || "");
  var phone = escapeHtml(data.phone || "(no phone)");
  var vendorType = escapeHtml(data.vendorType || "(not set)");
  var revenue = escapeHtml(data.avgMonthlyRevenue || "(not set)");
  var servicesText = escapeHtml(data.recommendedServicesText || "(none flagged)");
  var summary = escapeHtml(data.summary || "");
  var problems = data.currentBusinessProblems ? nl2br(data.currentBusinessProblems) : "(none flagged)";

  return (
    '<div style="font-family: Inter, Arial, sans-serif; color: #0f1328; max-width: 600px; margin: 0 auto; line-height: 1.6;">' +
    "<p><strong>New diagnostic lead</strong></p>" +
    "<table style=\"border-collapse: collapse; width: 100%;\">" +
    "<tr><td style=\"padding:4px 8px 4px 0; color:#666;\">Name</td><td style=\"padding:4px 0;\"><strong>" + firstName + "</strong></td></tr>" +
    "<tr><td style=\"padding:4px 8px 4px 0; color:#666;\">Email</td><td style=\"padding:4px 0;\"><a href=\"mailto:" + email + "\">" + email + "</a></td></tr>" +
    "<tr><td style=\"padding:4px 8px 4px 0; color:#666;\">Phone</td><td style=\"padding:4px 0;\">" + phone + "</td></tr>" +
    "<tr><td style=\"padding:4px 8px 4px 0; color:#666;\">Vendor type</td><td style=\"padding:4px 0;\">" + vendorType + "</td></tr>" +
    "<tr><td style=\"padding:4px 8px 4px 0; color:#666;\">Avg. monthly revenue</td><td style=\"padding:4px 0;\">" + revenue + "</td></tr>" +
    "</table>" +
    "<p style=\"margin-top:16px;\"><strong>Recommended services:</strong><br/>" + servicesText + "</p>" +
    "<p><strong>Summary:</strong><br/>" + summary + "</p>" +
    "<p><strong>Everything they flagged:</strong><br/>" + problems + "</p>" +
    "</div>"
  );
}

async function sendResendEmail(env, payload) {
  var resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    var errText = await resp.text();
    throw new Error(errText);
  }
  return resp;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders() });
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    var data;
    try {
      data = await request.json();
    } catch (err) {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    if (!data || !data.email || !data.consent) {
      return jsonResponse({ error: "email and consent are required" }, 400);
    }

    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
      return jsonResponse({ error: "Worker is not configured (missing RESEND_API_KEY or EMAIL_FROM)" }, 500);
    }

    var firstName = data.firstName || "there";

    try {
      await sendResendEmail(env, {
        from: env.EMAIL_FROM,
        to: data.email,
        reply_to: env.REPLY_TO || env.EMAIL_FROM,
        subject: "Your diagnosis is in, " + firstName,
        html: buildLeadEmailHtml(data),
      });
    } catch (err) {
      return jsonResponse({ error: "Resend rejected the lead email", detail: String(err) }, 502);
    }

    var internalTo = env.INTERNAL_NOTIFY_EMAIL || env.REPLY_TO || env.EMAIL_FROM;
    try {
      await sendResendEmail(env, {
        from: env.EMAIL_FROM,
        to: internalTo,
        subject: "New diagnostic lead: " + firstName + " (" + (data.vendorType || "vendor") + ")",
        html: buildInternalNotificationHtml(data),
      });
    } catch (err) {
      // The lead already got their email — don't fail the whole request
      // over the internal copy, just log it so it's visible in the
      // Worker's logs (Observability -> Logs in the dashboard).
      console.error("Internal notification email failed", err);
    }

    return jsonResponse({ ok: true }, 200);
  },
};
