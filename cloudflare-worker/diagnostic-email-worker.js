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
const BOOKING_URL = "https://cal.com/galfercollective/discovery-call";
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

/**
 * Problem-specific copy, keyed by the EXACT problem text the quiz sends
 * (see the `problems` arrays inside QUIZ_CATEGORIES in the page's own
 * script). This is what makes the diagnosis land on the actual symptom a
 * lead picked rather than just the service it falls under — e.g. "my ads
 * used to work but have slowed down" is a creative-fatigue problem, not
 * the same as "I don't know who my ads are reaching," even though both
 * fall under Paid Ads.
 *
 * Used before the vendor/service-level fallback copy in
 * buildLeadEmailHtml: if a flagged service has a selected problem with an
 * entry here, that's what gets used; only services with no matching entry
 * fall back to SERVICE_COPY_BY_VENDOR / SERVICE_COPY.
 */
const PROBLEM_COPY = {
  // Paid Ads (Meta)
  "My ads get clicks but no one books or inquires": {
    action: "Fix the disconnect between what's getting attention and what's actually converting, rebuilding the funnel and offer around the one action that matters, an inquiry or a booking, not a click.",
    value: "This means the clicks you're already paying for turn into inquiries instead of stopping at a view, so your ad spend actually shows up as leads.",
  },
  "I cannot tell if my ads are actually working": {
    action: "Put proper tracking and reporting in place so you can see exactly which ads are producing real inquiries and which ones are just burning budget.",
    value: "This means you stop guessing and start making decisions based on what's actually working, so every dollar either proves itself or gets reallocated.",
  },
  "My ad creative looks cheap and isn't aligned with my goals": {
    action: "Rebuild your ad creative so it looks like your brand and is built around the specific goal each campaign is running for, not a generic template.",
    value: "This means the first impression your ads make actually matches the quality of your work, so people take the offer seriously enough to inquire.",
  },
  "I do not know who my ads are actually reaching": {
    action: "Rebuild your targeting around the people who actually book with you, rather than letting a broad, untargeted audience eat your budget.",
    value: "This means your budget goes toward the people likely to actually inquire, so you pay less per real lead instead of paying for reach that never converts.",
  },
  "My ads used to work but have slowed down": {
    action: "Refresh your ad creative before fatigue fully sets in. The same creative shown to the same audience for too long is usually what's quietly driving your results down, not something broken in the strategy itself.",
    value: "This means you keep the momentum your ads already proved they could get, instead of waiting until performance tanks and starting over from scratch.",
  },
  "I am spending money on ads without a clear budget or goal": {
    action: "Set a clear budget and a specific goal for every campaign, tied to what you actually want it to produce, so spend is intentional instead of just \"keeping the ads on.\"",
    value: "This means you always know what you're paying for and whether it's working, instead of ads running in the background with no real target to hit.",
  },
  "I want to grow faster and I'm ready to invest in ads": {
    action: "Build a scaling plan around your strongest offer and audience, with the funnel and creative in place to handle the extra demand before more budget goes behind it.",
    value: "This means the extra investment actually turns into more bookings, instead of just amplifying whatever gaps already exist in your funnel.",
  },
  // Social Media Management
  "I have the media, but not the time to turn it into content": {
    action: "Take the photos and videos you already have and turn them into a consistent posting system, so the content you've already paid to create actually gets used.",
    value: "This means the work you've already done keeps earning you visibility, instead of sitting unused on a hard drive.",
  },
  "I do not know what to post or how often": {
    action: "Build a content strategy and posting calendar around what your actual audience responds to, so every post has a purpose.",
    value: "This means you stop guessing what to post, and your presence builds toward getting inquiries instead of just filling space.",
  },
  "My content looks inconsistent and unprofessional": {
    action: "Bring your visuals, captions, and posting into one consistent, professional system that looks like your brand every time.",
    value: "This means people see a business that looks like it's thriving, which matters because most people check your social before they ever reach out.",
  },
  "My competitor social looks way better than mine": {
    action: "Rebuild your presence with the same level of polish your competitors are using, built around your actual work and voice instead of copying theirs.",
    value: "This means you stop losing the comparison before someone even messages you, and start winning it.",
  },
  "My engagement has dropped and I do not know why": {
    action: "Diagnose what changed, whether it's the content, the timing, or the platform itself, and rebuild a strategy around what's actually getting traction now.",
    value: "This means you stop posting into a void and start getting back the visibility that used to come naturally.",
  },
  "I am not showing up consistently across platforms": {
    action: "Put a system in place that keeps you posting consistently everywhere your clients actually look, not just the one platform you remember to check.",
    value: "This means people find an active, trustworthy business wherever they look you up, instead of a page that looks abandoned.",
  },
  "I do not have a system for turning followers into inquiries": {
    action: "Build a clear path from someone finding your page to actually reaching out, with the calls-to-action and content built to move people to inquire.",
    value: "This means your following finally turns into the bookings it should have been producing all along.",
  },
  // Email Marketing & Automation
  "I follow up with inquiries manually and it is not sustainable": {
    action: "Automate your follow-up so every inquiry gets a timely, consistent response without you having to remember to send it yourself.",
    value: "This means no inquiry falls through the cracks just because you were busy with an event, and you get your time back.",
  },
  "I have a list of past clients and leads I never actually use": {
    action: "Turn that list into an active nurture and re-engagement sequence, so the people on it hear from you instead of sitting forgotten.",
    value: "This means the leads and past clients you already have start producing referrals and repeat bookings instead of going cold.",
  },
  "People ask about pricing or availability, then go quiet": {
    action: "Set up a follow-up sequence specifically for people who ask and disappear, so you stay in front of them instead of letting silence be the last word.",
    value: "This means the leads who went quiet come back into the conversation, instead of being lost to whoever else they're comparing you against.",
  },
  "I do not have a way to stay in touch for repeat or referral business": {
    action: "Set up a long-term nurture sequence for past clients, so you stay top of mind for repeat bookings and referrals long after the event is over.",
    value: "This means your best source of future business, people who already trust you, keeps hearing from you instead of forgetting you exist.",
  },
  "My emails do not look professional or on-brand": {
    action: "Rebuild your email templates to look like your brand, polished and consistent every time they land in someone's inbox.",
    value: "This means your emails reinforce the same quality people see in your work, instead of undercutting it.",
  },
  "I lose track of who I already followed up with": {
    action: "Put a proper system in place that tracks every lead and every follow-up automatically, so nothing depends on your memory.",
    value: "This means no lead gets double-messaged or forgotten, and you always know exactly where every conversation stands.",
  },
  // Web Design & Development
  "My site was built years ago and looks outdated": {
    action: "Rebuild your site with a modern design that actually reflects the level you're at now, not where your business was when the site was built.",
    value: "This means your site stops undercutting the impression your work makes everywhere else.",
  },
  "Visitors can't find my pricing, packages, or availability": {
    action: "Restructure your site so pricing, packages, and availability are easy to find in a couple of clicks, instead of buried or missing.",
    value: "This means fewer people leave out of frustration, and more of them actually reach out because the information they needed was right there.",
  },
  "People land on my site and leave without reaching out": {
    action: "Rebuild the site around a clear path to inquire, with the layout, copy, and calls-to-action built to move someone from looking to reaching out.",
    value: "This means the traffic you're already getting stops leaking away and starts converting into actual inquiries.",
  },
  "My site does not look good on phones": {
    action: "Rebuild your site to work properly on mobile, since most people checking you out are doing it from their phone.",
    value: "This means you stop losing the majority of your visitors to a broken, hard-to-use experience before they ever get to your work.",
  },
  "I do not have a simple way for people to check availability or inquire": {
    action: "Add a simple, direct way for people to check your availability or inquire right from the site, without extra steps or back and forth.",
    value: "This means more of your visitors actually follow through and inquire, instead of giving up partway there.",
  },
  "My site does not show enough of my actual work": {
    action: "Rebuild the site to actually showcase your best work properly, with a gallery and structure built to sell what you do.",
    value: "This means visitors get the real sense of your work's quality in the first few seconds, instead of leaving undecided.",
  },
  // Review & Reputation Management
  "I have bad reviews I never responded to": {
    action: "Respond to those reviews professionally and set up a process so no review, good or bad, goes unanswered again.",
    value: "This means people see a business that handles feedback like a pro, which can turn even a bad review into a reason to trust you.",
  },
  "I do not have a system for generating new reviews": {
    action: "Set up an automatic system that requests reviews after every event, so new 5-star reviews come in consistently instead of relying on clients to think of it themselves.",
    value: "This means your review count and rating keep climbing in the background, without you having to ask every client individually.",
  },
  "My Google rating is hurting first impressions": {
    action: "Build a steady stream of new reviews to improve your overall rating, so the first thing people see when they search you is a strong one.",
    value: "This means your rating stops being the reason people choose a competitor before they even look at your work.",
  },
  "Clients say good things, just not publicly": {
    action: "Make it simple for happy clients to turn what they already tell you privately into a public review, with an easy, well-timed request.",
    value: "This means the praise you're already earning actually shows up where future clients can see it.",
  },
  "I lose leads to competitors with more reviews": {
    action: "Close the gap by building a consistent flow of new reviews, so your reputation stops being the deciding factor that sends leads elsewhere.",
    value: "This means you compete on the strength of your actual work again, instead of losing to whoever simply has more reviews.",
  },
  "I do not know how to ask clients for reviews without it feeling awkward": {
    action: "Set up an automatic request sequence that asks for you, at the right moment, so you never have to have that conversation yourself.",
    value: "This means reviews keep coming in without you having to personally ask, or worry about the timing or wording.",
  },
};

/** Looks up problem-specific copy for the first selected problem (on this
 * service) that has an entry in PROBLEM_COPY. Returns null if the service
 * wasn't flagged, has no problemsByService entry, or none of its selected
 * problems have specific copy, so callers can fall back to service-level
 * copy. */
function pickProblemCopy(problemsByService, serviceName) {
  if (!Array.isArray(problemsByService)) return null;
  for (var i = 0; i < problemsByService.length; i++) {
    if (problemsByService[i].service !== serviceName) continue;
    var problems = problemsByService[i].problems || [];
    for (var j = 0; j < problems.length; j++) {
      var copy = PROBLEM_COPY[problems[j]];
      if (copy) return copy;
    }
  }
  return null;
}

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

var FOCUS_SERVICE_COUNT = 2;

function buildLeadEmailHtml(data) {
  var firstName = escapeHtml(data.firstName || "there");
  var services = Array.isArray(data.recommendedServices) ? data.recommendedServices : [];
  var problemsByService = Array.isArray(data.problemsByService) ? data.problemsByService : [];

  var vendorCopy = SERVICE_COPY_BY_VENDOR[data.vendorType];
  var focusServices = services.slice(0, FOCUS_SERVICE_COUNT);
  var attentionServices = services.slice(FOCUS_SERVICE_COUNT);

  var recommendationsHtml = "";
  var mentionedServices = [];
  var num = 0;
  focusServices.forEach(function (name) {
    var copy = pickProblemCopy(problemsByService, name) || (vendorCopy && vendorCopy[name]) || SERVICE_COPY[name];
    if (!copy) return;
    num++;
    mentionedServices.push(name);
    recommendationsHtml +=
      '<div style="margin: 0 0 20px;">' +
      '<p style="margin: 0 0 4px; font-weight: 600; color: #0f1328;">' + num + ". " + escapeHtml(copy.action) + "</p>" +
      '<p style="margin: 0; color: #444;">' + escapeHtml(copy.value) + "</p>" +
      "</div>";
  });

  // Any flagged service beyond the top focusServices still gets named, so
  // nothing the lead actually answered goes silently unacknowledged, just
  // without the full action/value breakdown reserved for the focus areas.
  var attentionHtml = "";
  if (attentionServices.length) {
    attentionHtml =
      '<p style="margin: 20px 0 0; color:#444;"><strong>Also worth your attention:</strong> ' +
      escapeHtml(formatList(attentionServices)) +
      ". You flagged some things here too. Once the above is dialed in, this is next in line." +
      "</p>";
  }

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
    attentionHtml +
    closing +
    '<p>Want to see this play out for a real business first? Take a look at <a href="' + CASE_STUDIES_URL + '" style="color:#454bdd;">results from clients we\'ve worked with</a>.</p>' +
    "<p>If you'd like to talk it through, you're welcome to book a free discovery call:</p>" +
    '<p><a href="' + BOOKING_URL + '" style="display:inline-block;background:#454bdd;color:#fff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:600;">Book your free discovery call</a></p>' +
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

/**
 * Renders "Everything they flagged" as bullets, grouped by service when
 * the structured problemsByService field is present; falls back to
 * splitting the plain-text "Service: problem" lines so this still works
 * against any payload sent before that field existed.
 */
function buildFlaggedListHtml(data) {
  var problemsByService = Array.isArray(data.problemsByService) ? data.problemsByService : null;
  if (problemsByService && problemsByService.length) {
    return problemsByService
      .map(function (entry) {
        var items = (entry.problems || [])
          .map(function (p) { return "<li>" + escapeHtml(p) + "</li>"; })
          .join("");
        return (
          '<p style="margin:0 0 4px;"><strong>' + escapeHtml(entry.service) + "</strong></p>" +
          '<ul style="margin:0 0 14px; padding-left:20px;">' + items + "</ul>"
        );
      })
      .join("");
  }

  var lines = String(data.currentBusinessProblems || "").split("\n").filter(Boolean);
  if (!lines.length) return '<p style="margin:0 0 16px;">(none flagged)</p>';
  return (
    '<ul style="margin:0 0 16px; padding-left:20px;">' +
    lines.map(function (line) { return "<li>" + escapeHtml(line) + "</li>"; }).join("") +
    "</ul>"
  );
}

/** Renders "Recommended services" as a numbered, priority-ordered list. */
function buildRecommendedListHtml(data) {
  var services = Array.isArray(data.recommendedServices) ? data.recommendedServices : [];
  if (!services.length) return '<p style="margin:0;">(none flagged)</p>';
  return (
    '<ol style="margin:0; padding-left:20px;">' +
    services.map(function (name) { return "<li>" + escapeHtml(name) + "</li>"; }).join("") +
    "</ol>"
  );
}

function buildInternalNotificationHtml(data) {
  var firstName = escapeHtml(data.firstName || "(no name)");
  var email = escapeHtml(data.email || "");
  var phone = escapeHtml(data.phone || "(no phone)");
  var website = data.website ? escapeHtml(data.website) : "(not provided)";
  var vendorType = escapeHtml(data.vendorType || "(not set)");
  var revenue = escapeHtml(data.avgMonthlyRevenue || "(not set)");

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
    buildFlaggedListHtml(data) +
    "<p style=\"margin:0 0 4px;\"><strong>Recommended services (priority order):</strong></p>" +
    buildRecommendedListHtml(data) +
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
