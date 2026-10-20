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
 * doing, kept honest ("typically", "usually") rather than overpromising
 * specific numbers.
 */
const SERVICE_COPY = {
  "Paid Ads (Meta)": {
    action: "Build the right funnel, ad creative, and targeting strategy around your actual clients, whether that's couples, people planning a seasonal shoot, family sessions, or whatever else fits your business, so your calendar fills up months in advance instead of just chasing views and clicks.",
    value: "This usually means fewer dollars spent on ads that get attention but no real inquiries, and a pipeline of the right people booking ahead of time instead of a calendar you're scrambling to fill.",
  },
  "Social Media Management": {
    action: "Put your content on a consistent, professional system, with a real strategy behind what you post and how your business shows up, while also connecting with other business owners and potential clients through genuine community engagement.",
    value: "This typically turns your social presence into something that brings in inquiries and referral partners, not just likes from people who were never going to book.",
  },
  "Email Marketing & Automation": {
    action: "Set up both automatic follow-up, so a ready-to-book lead never goes quiet just because your email got buried, and nurture sequences for people who are still canvassing their options, so you're the one they remember once they're ready to book.",
    value: "This usually means you stop losing bookings to silence, and you stay top of mind with leads who weren't ready yet instead of losing them to whoever followed up last.",
  },
  "Web Design & Development": {
    action: "Build a site that's both good-looking and actually built to convert, since a pretty website and a conversion-optimized website are two different things, and we make sure yours is both.",
    value: "This means visitors don't just admire your site, they actually reach out, instead of leaving because the design looked nice but never gave them a clear next step.",
  },
  "Review & Reputation Management": {
    action: "Set up an automatic system that requests reviews after every event and handles replies for you, so a steady stream of 5-star reviews builds in the background.",
    value: "This means your reputation keeps building itself while you focus on the events already on your calendar, instead of chasing reviews manually or leaving them unanswered.",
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
      action: "Build the right funnel, ad creative, and targeting strategy around your actual work, whether that's couples, people planning a seasonal shoot, or family sessions, so your calendar fills up months in advance instead of just chasing views and clicks.",
      value: "This usually means fewer dollars spent on ads that get attention but no real inquiries, and more of the right couples and families booking ahead of time.",
    },
    "Social Media Management": {
      action: "Put your best shoots and behind-the-scenes clips on a consistent, professional system, with a real strategy behind what you post, while also connecting with planners, venues, and other vendors who can send you referrals.",
      value: "This typically turns your feed into something that brings in inquiries and referral partners, not just likes from people who were never going to book.",
    },
    "Email Marketing & Automation": {
      action: "Set up both automatic follow-up, so a ready-to-book inquiry never goes cold just because you were out shooting, and nurture sequences for people still comparing photographers, so you're the one they remember once they're ready.",
      value: "This usually means you stop losing bookings to silence, and you stay top of mind with people who weren't ready yet instead of losing them to whoever followed up last.",
    },
    "Web Design & Development": {
      action: "Build a site where your galleries are both beautiful and actually built to convert, since a pretty gallery and a site that turns visitors into inquiries are two different things, and we make sure yours is both.",
      value: "This means people don't just admire your photos, they actually reach out, instead of leaving because the site looked nice but never gave them a clear next step.",
    },
    "Review & Reputation Management": {
      action: "Set up an automatic system that requests reviews after every event and handles replies for you, so a steady stream of 5-star reviews builds without you having to think about it.",
      value: "This means your reputation keeps building itself in the background while you focus on the events already on your calendar.",
    },
  },
  "DJ / Live Entertainment": {
    "Paid Ads (Meta)": {
      action: "Build the right funnel, ad creative, and targeting strategy around couples planning their wedding, corporate clients, or private parties, so your calendar fills up months in advance instead of just chasing views and clicks.",
      value: "This usually means fewer dollars spent on ads that get attention but no real inquiries, and more of the right bookings locked in ahead of time.",
    },
    "Social Media Management": {
      action: "Post real clips from real events on a consistent, professional system, with a real strategy behind what you post, while also connecting with planners, venues, and other vendors who can send you referrals.",
      value: "This typically keeps you visible to the people comparing entertainment options, and turns your page into something that brings in referrals, not just likes.",
    },
    "Email Marketing & Automation": {
      action: "Set up both automatic follow-up, so a ready-to-book inquiry doesn't go quiet before you get back to them, and nurture sequences for people still comparing entertainment options, so you're the one they remember once they're ready.",
      value: "This usually means you stop losing bookings to silence, and you stay top of mind with people who weren't ready yet instead of losing them to whoever followed up last.",
    },
    "Web Design & Development": {
      action: "Build a site where people can see your setup and sound and actually book, since a pretty site and a site built to convert are two different things, and we make sure yours is both.",
      value: "This cuts down the back-and-forth of explaining your packages over DM, and stops people from leaving before they ever reach out.",
    },
    "Review & Reputation Management": {
      action: "Set up an automatic system that requests reviews after every event and handles replies for you, so a steady stream of 5-star reviews builds without you having to think about it.",
      value: "This means your reputation keeps building itself in the background while you focus on the events already on your calendar.",
    },
  },
  "Caterer": {
    "Paid Ads (Meta)": {
      action: "Build the right funnel, ad creative, and targeting strategy around couples planning their wedding, corporate clients, or private events, so your calendar fills up months in advance instead of just chasing views and clicks.",
      value: "This usually means fewer dollars spent on ads that get attention but no real quote requests, and more of the right tastings booked ahead of time.",
    },
    "Social Media Management": {
      action: "Post your dishes and event setups on a consistent, professional system, with a real strategy behind what you post, while also connecting with planners, venues, and other vendors who can send you referrals.",
      value: "This typically keeps your food looking current to people comparing caterers, and turns your page into something that brings in referrals, not just likes.",
    },
    "Email Marketing & Automation": {
      action: "Set up both automatic follow-up, so a quote request doesn't go cold while you're prepping for an event, and nurture sequences for people still comparing caterers, so you're the one they remember once they're ready.",
      value: "This usually means you stop losing bookings to silence, and you stay top of mind with people who weren't ready yet instead of losing them to whoever followed up last.",
    },
    "Web Design & Development": {
      action: "Build a site where your menus and packages are both easy to find and actually built to convert, since a pretty site and a site that turns visitors into inquiries are two different things, and we make sure yours is both.",
      value: "This cuts down the back-and-forth of answering the same pricing questions, and stops people from leaving before they inquire.",
    },
    "Review & Reputation Management": {
      action: "Set up an automatic system that requests reviews after every event and handles replies for you, so a steady stream of 5-star reviews builds without you having to think about it.",
      value: "This means your reputation keeps building itself in the background while you focus on the events already on your calendar.",
    },
  },
  "Venue": {
    "Paid Ads (Meta)": {
      action: "Build the right funnel, ad creative, and targeting strategy around couples touring for their wedding, corporate clients, or social celebrations, so your calendar fills up months in advance instead of just chasing views and clicks.",
      value: "This usually means fewer dollars spent on ads that get attention but no real tour requests, and more of the right dates booked ahead of time.",
    },
    "Social Media Management": {
      action: "Post real setups and events on a consistent, professional system, with a real strategy behind what you post, while also connecting with planners and vendors who bring clients to your space.",
      value: "This typically keeps your space top of mind for people comparing venues, and turns your page into something that brings in referrals, not just likes.",
    },
    "Email Marketing & Automation": {
      action: "Set up both automatic follow-up, so a tour request doesn't go quiet while you're hosting an event, and nurture sequences for people still comparing venues, so you're the one they remember once they're ready.",
      value: "This usually means you stop losing bookings to silence, and you fill quiet dates instead of losing them to whoever followed up last.",
    },
    "Web Design & Development": {
      action: "Build a site where your capacity, pricing, and open dates are both easy to find and actually built to convert, since a pretty site and a site that turns visitors into inquiries are two different things, and we make sure yours is both.",
      value: "This cuts down the back-and-forth of answering the same availability questions, and stops people from leaving before they request a tour.",
    },
    "Review & Reputation Management": {
      action: "Set up an automatic system that requests reviews after every event and handles replies for you, so a steady stream of 5-star reviews builds without you having to think about it.",
      value: "This means your reputation keeps building itself in the background while you focus on the events already on your calendar.",
    },
  },
  "Event Planner / Coordinator": {
    "Paid Ads (Meta)": {
      action: "Build the right funnel, ad creative, and targeting strategy around couples planning a full-service wedding, corporate clients, or social event hosts, so your calendar fills up months in advance instead of just chasing views and clicks.",
      value: "This usually means fewer dollars spent on ads that get attention but no real consultation requests, and more of the right clients booking ahead of time.",
    },
    "Social Media Management": {
      action: "Post real events and behind-the-scenes planning on a consistent, professional system, with a real strategy behind what you post, while also connecting with venues, vendors, and past clients who can send you referrals.",
      value: "This typically builds the kind of trust that gets people comfortable handing over their event, and turns your page into something that brings in referrals, not just likes.",
    },
    "Email Marketing & Automation": {
      action: "Set up both automatic follow-up, so a consultation request doesn't go cold while you're managing an event, and nurture sequences for people still comparing planners, so you're the one they remember once they're ready.",
      value: "This usually means you stop losing bookings to silence, and you stay top of mind with people who weren't ready yet instead of losing them to whoever followed up last.",
    },
    "Web Design & Development": {
      action: "Build a site where your process, packages, and past events are both easy to find and actually built to convert, since a pretty site and a site that turns visitors into inquiries are two different things, and we make sure yours is both.",
      value: "This cuts down the back-and-forth of explaining what you do, and stops people from leaving before they ever reach out.",
    },
    "Review & Reputation Management": {
      action: "Set up an automatic system that requests reviews once each event wraps and handles replies for you, so a steady stream of 5-star reviews builds without you having to think about it.",
      value: "This means your reputation keeps building itself in the background while you focus on the events already on your calendar.",
    },
  },
  "Florist / Decor": {
    "Paid Ads (Meta)": {
      action: "Build the right funnel, ad creative, and targeting strategy around couples planning their wedding, corporate clients, or seasonal arrangements, so your calendar fills up months in advance instead of just chasing views and clicks.",
      value: "This usually means fewer dollars spent on ads that get attention but no real consultation requests, and more of the right bookings locked in ahead of time.",
    },
    "Social Media Management": {
      action: "Post your designs on a consistent, professional system, with a real strategy behind what you post, while also connecting with planners, venues, and other vendors who can send you referrals.",
      value: "This typically keeps your work visible to people comparing florists, and turns your page into something that brings in referrals, not just likes.",
    },
    "Email Marketing & Automation": {
      action: "Set up both automatic follow-up, so a quote request doesn't go quiet while you're prepping for an event, and nurture sequences for people still comparing florists, so you're the one they remember once they're ready.",
      value: "This usually means you stop losing bookings to silence, and you stay top of mind with people who weren't ready yet instead of losing them to whoever followed up last.",
    },
    "Web Design & Development": {
      action: "Build a site where your designs and starting prices are both easy to find and actually built to convert, since a pretty site and a site that turns visitors into inquiries are two different things, and we make sure yours is both.",
      value: "This cuts down the back-and-forth of answering the same pricing questions, and stops people from leaving before they inquire.",
    },
    "Review & Reputation Management": {
      action: "Set up an automatic system that requests reviews after every event and handles replies for you, so a steady stream of 5-star reviews builds without you having to think about it.",
      value: "This means your reputation keeps building itself in the background while you focus on the events already on your calendar.",
    },
  },
  "Rentals & Equipment": {
    "Paid Ads (Meta)": {
      action: "Build the right funnel, ad creative, and targeting strategy around weddings, corporate events, or private parties, so your calendar fills up months in advance instead of just chasing views and clicks.",
      value: "This usually means fewer dollars spent on ads that get attention but no real reservation requests, and more of the right bookings locked in ahead of time.",
    },
    "Social Media Management": {
      action: "Post your inventory and real setups on a consistent, professional system, with a real strategy behind what you post, while also connecting with planners, venues, and other vendors who can send you referrals.",
      value: "This typically keeps you top of mind for people planning an event, and turns your page into something that brings in referrals, not just likes.",
    },
    "Email Marketing & Automation": {
      action: "Set up both automatic follow-up, so a reservation request doesn't go cold while you're handling deliveries, and nurture sequences for people still comparing rental options, so you're the one they remember once they're ready.",
      value: "This usually means you stop losing bookings to silence, and you stay top of mind with people who weren't ready yet instead of losing them to a competitor.",
    },
    "Web Design & Development": {
      action: "Build a site where your inventory, pricing, and availability are both easy to check and actually built to convert, since a pretty site and a site that turns visitors into inquiries are two different things, and we make sure yours is both.",
      value: "This cuts down the back-and-forth of answering what's in stock, and stops people from leaving before they reserve.",
    },
    "Review & Reputation Management": {
      action: "Set up an automatic system that requests reviews after every event your equipment is part of and handles replies for you, so a steady stream of 5-star reviews builds without you having to think about it.",
      value: "This means your reputation keeps building itself in the background while you're handling logistics for other events.",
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
