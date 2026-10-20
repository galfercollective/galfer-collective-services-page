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
 *                           full detail (phone, website, every flagged
 *                           problem, revenue bracket). Optional: if left
 *                           unset, falls back to REPLY_TO, then EMAIL_FROM.
 *    Make sure RESEND_API_KEY is added as "Secret" (encrypted), not plain text.
 * 5. Copy the Worker's URL (shown on its overview page, looks like
 *    https://diagnostic-email.<your-subdomain>.workers.dev).
 * 6. Give that URL to Claude (or paste it into RESULTS_EMAIL_ENDPOINT in the
 *    services-page repo's index.html) so the landing page can call it.
 *
 * If you ever move the landing page to a different domain, or add a
 * mirror of it, add that origin to ALLOWED_ORIGINS below (or deploy will
 * still work, it just won't accept requests from an origin not listed
 * there, since that's a browser CORS restriction, not something a page
 * itself can override).
 */

/**
 * Every origin this Worker accepts browser requests from. Add or remove
 * entries here as the diagnostic page moves or gets mirrored elsewhere —
 * a page calling this Worker from an origin NOT in this list will have
 * its request silently blocked by the browser (CORS), not by this code.
 */
const ALLOWED_ORIGINS = [
  "https://galfercollective.com",
  "https://www.galfercollective.com",
  "https://inquire.galfercollective.com",
];
const BOOKING_URL = "https://www.galfercollective.com/contact";
const CASE_STUDIES_URL = "https://www.galfercollective.com/#case-studies";
const CONTACT_EMAIL = "zyrene@galfercollective.com";

/**
 * Generic, vendor-agnostic fallback: used for "Other" and for any vendor
 * type not covered in SERVICE_COPY_BY_VENDOR below. An action framed around
 * what to DO (not the service name as a headline), plus why it's worth
 * doing — kept honest ("typically", "usually") rather than overpromising
 * specific numbers.
 */
const SERVICE_COPY = {
  "Paid Ads (Meta)": {
    action: "Rebuild your ad campaigns around what actually leads to bookings, not just clicks.",
    value: "This usually means you stop burning budget on ads that attract lookers instead of bookers, and get back the few hours a week that go into tweaking campaigns that weren't converting.",
  },
  "Social Media Management": {
    action: "Put your content on a consistent, professional system instead of posting whenever you remember to.",
    value: "This typically frees up several hours a week that would otherwise go into planning, shooting, and posting, while actually turning your feed into something that brings in inquiries.",
  },
  "Email Marketing & Automation": {
    action: "Set up automatic follow-up so no inquiry goes quiet, even when you're on-site shooting or working an event.",
    value: "Vendors doing this usually recover bookings they would have otherwise lost to silence, without spending hours a week manually chasing leads.",
  },
  "Web Design & Development": {
    action: "Rebuild your site so people can see your pricing, packages, and availability without having to message you first.",
    value: "This cuts down the back-and-forth of answering the same questions over DM or phone, and stops potential clients from leaving before they ever reach out.",
  },
  "Review & Reputation Management": {
    action: "Put a system in place to consistently generate and respond to reviews.",
    value: "A strong review profile does a lot of the convincing before anyone gets you on a call, which shortens the sales conversation and closes leads faster.",
  },
};

/**
 * Vendor-specific copy. Keyed by the exact vendorType string the quiz
 * sends (see VENDOR_TYPES in the page's own script). Falls back to
 * SERVICE_COPY above for "Other" or any vendor type not listed here.
 */
const SERVICE_COPY_BY_VENDOR = {
  "Photographer / Videographer": {
    "Paid Ads (Meta)": {
      action: "Run ads built around your actual photo and video work, aimed at people actively planning an event, not just anyone scrolling.",
      value: "This usually means fewer clicks from people just looking, and more inquiries from couples and planners who are already further along and ready to book.",
    },
    "Social Media Management": {
      action: "Put your best shoots and behind-the-scenes clips on a schedule instead of posting whenever you get around to it.",
      value: "This typically keeps your feed looking active and current, which matters a lot to people comparing photographers before they ever reach out.",
    },
    "Email Marketing & Automation": {
      action: "Set up automatic follow-up so questions about your packages and availability don't go cold while you're out shooting.",
      value: "Vendors doing this usually book clients who would have otherwise gone with whoever replied first.",
    },
    "Web Design & Development": {
      action: "Rebuild your site so your galleries load fast and your pricing and availability are easy to find.",
      value: "This cuts down the back-and-forth of people messaging just to ask what you charge, and stops slow-loading photos from costing you the booking.",
    },
    "Review & Reputation Management": {
      action: "Put a system in place to collect reviews right after each event, while the experience is still fresh.",
      value: "A strong set of reviews does a lot of the convincing before anyone messages you, since most people check reviews before booking a photographer.",
    },
  },
  "DJ / Live Entertainment": {
    "Paid Ads (Meta)": {
      action: "Run ads that show your actual energy on the mic or behind the decks, aimed at people planning an event, not just anyone scrolling.",
      value: "This usually means fewer clicks from people who were never going to book, and more inquiries from people who already like your vibe.",
    },
    "Social Media Management": {
      action: "Post real clips from real events on a consistent schedule instead of only when you remember to.",
      value: "This typically keeps you visible to planners and couples comparing entertainment options months before their date.",
    },
    "Email Marketing & Automation": {
      action: "Set up automatic follow-up so questions about your availability or packages don't go quiet before you get back to them.",
      value: "Vendors doing this usually recover bookings from people who were ready, but never heard back in time.",
    },
    "Web Design & Development": {
      action: "Rebuild your site so people can see your setup, hear a sample, and check your availability without messaging first.",
      value: "This cuts down the back-and-forth of explaining your packages over DM, and stops people from leaving before they ever reach out.",
    },
    "Review & Reputation Management": {
      action: "Put a system in place to ask for reviews right after the event, while people are still excited.",
      value: "A strong review profile reassures planners and couples who have never heard you perform live before they book.",
    },
  },
  "Caterer": {
    "Paid Ads (Meta)": {
      action: "Run ads built around your actual menu and plating, aimed at people planning an event, not just anyone hungry.",
      value: "This usually means fewer clicks from people who just like food photos, and more inquiries from people actually planning a tasting.",
    },
    "Social Media Management": {
      action: "Post your dishes and event setups on a consistent schedule instead of only when there's a free moment.",
      value: "This typically keeps your food looking current and appealing to people comparing caterers before they reach out.",
    },
    "Email Marketing & Automation": {
      action: "Set up automatic follow-up so quote requests and tasting inquiries don't go cold while you're prepping for an event.",
      value: "Vendors doing this usually recover bookings that would have gone to whoever responded first.",
    },
    "Web Design & Development": {
      action: "Rebuild your site so your menus, packages, and minimums are easy to find without a phone call.",
      value: "This cuts down the back-and-forth of answering the same pricing questions, and stops people from leaving before they inquire.",
    },
    "Review & Reputation Management": {
      action: "Put a system in place to ask for reviews after the event, while the food and service are still top of mind.",
      value: "A strong review profile builds trust before anyone tastes a single bite, which matters since catering is a big investment for most clients.",
    },
  },
  "Venue": {
    "Paid Ads (Meta)": {
      action: "Run ads that show your actual space and setups, aimed at people actively touring venues for their date, not just anyone browsing.",
      value: "This usually means fewer clicks from people just admiring photos, and more tour requests from people seriously considering your venue.",
    },
    "Social Media Management": {
      action: "Post real setups and events on a consistent schedule instead of only when you remember to.",
      value: "This typically keeps your space top of mind for planners and couples comparing venues over several months.",
    },
    "Email Marketing & Automation": {
      action: "Set up automatic follow-up so tour requests and date inquiries don't go quiet while you're hosting an event.",
      value: "Vendors doing this usually fill quiet dates that would have otherwise gone unbooked.",
    },
    "Web Design & Development": {
      action: "Rebuild your site so capacity, pricing, and open dates are easy to find without a phone call.",
      value: "This cuts down the back-and-forth of answering the same availability questions, and stops people from leaving before they request a tour.",
    },
    "Review & Reputation Management": {
      action: "Put a system in place to ask for reviews after every event held at your venue.",
      value: "A strong review profile reassures planners who are choosing between several venues before they ever reach out.",
    },
  },
  "Event Planner / Coordinator": {
    "Paid Ads (Meta)": {
      action: "Run ads built around real events you've planned, aimed at people actively planning their own, not just anyone browsing inspiration.",
      value: "This usually means fewer clicks from people just window shopping, and more inquiries from people ready to hire a planner.",
    },
    "Social Media Management": {
      action: "Post real events and behind-the-scenes planning on a consistent schedule instead of only when you remember to.",
      value: "This typically builds the kind of trust that gets people comfortable handing over their whole event to you.",
    },
    "Email Marketing & Automation": {
      action: "Set up automatic follow-up so consultation requests don't go cold while you're managing an event.",
      value: "Vendors doing this usually book clients who would have otherwise gone with whoever replied first.",
    },
    "Web Design & Development": {
      action: "Rebuild your site so your process, packages, and past events are easy to find without a call.",
      value: "This cuts down the back-and-forth of explaining what you do, and stops people from leaving before they ever reach out.",
    },
    "Review & Reputation Management": {
      action: "Put a system in place to ask for reviews once the event wraps, while clients are still grateful.",
      value: "A strong review profile does a lot of the convincing before anyone trusts you with their event.",
    },
  },
  "Florist / Decor": {
    "Paid Ads (Meta)": {
      action: "Run ads built around your actual arrangements and installations, aimed at people planning an event, not just anyone who likes flowers.",
      value: "This usually means fewer clicks from casual scrollers, and more inquiries from people ready to book a consultation.",
    },
    "Social Media Management": {
      action: "Post your designs on a consistent schedule instead of only when you have time after an event.",
      value: "This typically keeps your work visible to people comparing florists months before their date.",
    },
    "Email Marketing & Automation": {
      action: "Set up automatic follow-up so quote requests don't go quiet while you're prepping for an event.",
      value: "Vendors doing this usually recover bookings that would have gone to whoever responded first.",
    },
    "Web Design & Development": {
      action: "Rebuild your site so your packages and starting prices are easy to find without a phone call.",
      value: "This cuts down the back-and-forth of answering the same pricing questions, and stops people from leaving before they inquire.",
    },
    "Review & Reputation Management": {
      action: "Put a system in place to ask for reviews after the event, once everyone has seen the final arrangements.",
      value: "A strong review profile builds trust before anyone sees your work in person.",
    },
  },
  "Rentals & Equipment": {
    "Paid Ads (Meta)": {
      action: "Run ads built around your actual inventory, aimed at people actively planning an event, not just anyone browsing.",
      value: "This usually means fewer clicks from people just looking, and more inquiries from people ready to reserve.",
    },
    "Social Media Management": {
      action: "Post your inventory and real setups on a consistent schedule instead of only when you remember to.",
      value: "This typically keeps you top of mind for planners who need to know what's actually available before they commit.",
    },
    "Email Marketing & Automation": {
      action: "Set up automatic follow-up so reservation requests don't go cold while you're handling deliveries.",
      value: "Vendors doing this usually recover bookings that would have gone to a competitor who responded faster.",
    },
    "Web Design & Development": {
      action: "Rebuild your site so your inventory, pricing, and availability are easy to check without a phone call.",
      value: "This cuts down the back-and-forth of answering what's in stock, and stops people from leaving before they reserve.",
    },
    "Review & Reputation Management": {
      action: "Put a system in place to ask for reviews after every event your equipment is part of.",
      value: "A strong review profile reassures people who are trusting you with their event logistics, often sight unseen.",
    },
  },
};

function pickAllowedOrigin(request) {
  var origin = request.headers.get("Origin") || "";
  return ALLOWED_ORIGINS.indexOf(origin) !== -1 ? origin : ALLOWED_ORIGINS[0];
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: Object.assign({ "Content-Type": "application/json" }, corsHeaders(origin)),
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
  var services = Array.isArray(data.recommendedServices) ? data.recommendedServices : [];

  var vendorCopy = SERVICE_COPY_BY_VENDOR[data.vendorType];

  var recommendationsHtml = "";
  var mentionedServices = [];
  var num = 0;
  services.slice(0, 3).forEach(function (name) {
    var copy = (vendorCopy && vendorCopy[name]) || SERVICE_COPY[name];
    if (!copy) return;
    num++;
    mentionedServices.push(name);
    recommendationsHtml +=
      '<div style="margin: 0 0 20px;">' +
      '<p style="margin: 0 0 4px; font-weight: 600; color: #0f1328;">' + num + ". " + escapeHtml(copy.action) + "</p>" +
      '<p style="margin: 0; color: #444;">' + escapeHtml(copy.value) + "</p>" +
      "</div>";
  });

  var intro;
  var closing;
  if (!recommendationsHtml) {
    intro =
      "<p>Hey " + firstName + ",</p>" +
      "<p>Based on what you told us, you didn't flag any major bottlenecks across the areas we covered. That's a good sign. The more useful conversation at this point is about what to strengthen next and where your biggest growth opportunity actually is.</p>";
    closing = "";
  } else {
    intro =
      "<p>Hey " + firstName + ",</p>" +
      "<p>Based on what you told us, here's what we'd focus on first:</p>";
    closing =
      mentionedServices.length
        ? '<p style="margin-top:24px; color:#444;">This lines up with our ' + escapeHtml(formatList(mentionedServices)) + " work. Happy to walk through exactly what it would look like for your business.</p>"
        : "";
  }

  return (
    '<div style="font-family: Inter, Arial, sans-serif; font-size: 17px; color: #0f1328; max-width: 560px; margin: 0 auto; line-height: 1.6;">' +
    intro +
    recommendationsHtml +
    closing +
    '<p>Want to see this play out for a real business first? Take a look at <a href="' + CASE_STUDIES_URL + '" style="color:#454bdd;">results from clients we\'ve worked with</a>.</p>' +
    "<p>If you'd like to talk it through, you're welcome to book a free strategy call:</p>" +
    '<p><a href="' + BOOKING_URL + '" style="display:inline-block;background:#454bdd;color:#fff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:600;">Book your free strategy call</a></p>' +
    '<p>Not ready for a call yet? Feel free to just email us at <a href="mailto:' + CONTACT_EMAIL + '" style="color:#454bdd;">' + CONTACT_EMAIL + "</a>.</p>" +
    "<p>Talk soon,<br/>Galfer Collective</p>" +
    "</div>"
  );
}

function formatList(names) {
  if (names.length === 1) return names[0];
  if (names.length === 2) return names[0] + " and " + names[1];
  return names.slice(0, -1).join(", ") + ", and " + names[names.length - 1];
}

function buildInternalNotificationHtml(data) {
  var firstName = escapeHtml(data.firstName || "(no name)");
  var email = escapeHtml(data.email || "");
  var phone = escapeHtml(data.phone || "(no phone)");
  var website = data.website ? escapeHtml(data.website) : "(not provided)";
  var vendorType = escapeHtml(data.vendorType || "(not set)");
  var revenue = escapeHtml(data.avgMonthlyRevenue || "(not set)");
  var servicesText = escapeHtml(data.recommendedServicesText || "(none flagged)");
  var problems = data.currentBusinessProblems ? nl2br(data.currentBusinessProblems) : "(none flagged)";

  return (
    '<div style="font-family: Inter, Arial, sans-serif; font-size: 17px; color: #0f1328; max-width: 600px; margin: 0 auto; line-height: 1.6;">' +
    "<p style=\"font-size:18px;\"><strong>New diagnostic lead: " + firstName + "</strong></p>" +
    "<table style=\"border-collapse: collapse; width: 100%; margin-bottom: 16px;\">" +
    "<tr><td style=\"padding:4px 8px 4px 0; color:#666; white-space:nowrap;\">Email</td><td style=\"padding:4px 0;\"><a href=\"mailto:" + email + "\">" + email + "</a></td></tr>" +
    "<tr><td style=\"padding:4px 8px 4px 0; color:#666; white-space:nowrap;\">Phone</td><td style=\"padding:4px 0;\"><strong>" + phone + "</strong></td></tr>" +
    "<tr><td style=\"padding:4px 8px 4px 0; color:#666; white-space:nowrap;\">Website</td><td style=\"padding:4px 0;\">" + website + "</td></tr>" +
    "<tr><td style=\"padding:4px 8px 4px 0; color:#666; white-space:nowrap;\">Vendor type</td><td style=\"padding:4px 0;\">" + vendorType + "</td></tr>" +
    "<tr><td style=\"padding:4px 8px 4px 0; color:#666; white-space:nowrap;\">Avg. monthly revenue</td><td style=\"padding:4px 0;\">" + revenue + "</td></tr>" +
    "</table>" +
    "<p style=\"margin:0 0 4px;\"><strong>Everything they flagged:</strong></p>" +
    "<p style=\"margin:0 0 16px;\">" + problems + "</p>" +
    "<p style=\"margin:0 0 4px;\"><strong>Recommended services (priority order):</strong></p>" +
    "<p style=\"margin:0;\">" + servicesText + "</p>" +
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
    var origin = pickAllowedOrigin(request);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders(origin) });
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405, origin);
    }

    var data;
    try {
      data = await request.json();
    } catch (err) {
      return jsonResponse({ error: "Invalid JSON body" }, 400, origin);
    }

    if (!data || !data.email || !data.consent) {
      return jsonResponse({ error: "email and consent are required" }, 400, origin);
    }

    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
      return jsonResponse({ error: "Worker is not configured (missing RESEND_API_KEY or EMAIL_FROM)" }, 500, origin);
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
      return jsonResponse({ error: "Resend rejected the lead email", detail: String(err) }, 502, origin);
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

    return jsonResponse({ ok: true }, 200, origin);
  },
};
