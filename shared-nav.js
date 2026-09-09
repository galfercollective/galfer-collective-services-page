(function () {
  function buildNav() {
    var header = document.createElement("header");
    header.className = "gc-shared-header";
    header.innerHTML =
      '<div class="gc-shared-container">' +
      '  <nav class="gc-shared-nav">' +
      '    <div class="gc-shared-nav-left">' +
      '      <a href="/" class="gc-shared-logo-link" aria-label="Galfer Collective home">' +
      '        <img src="assets/GC-white.svg" alt="Galfer Collective" class="gc-shared-logo-img" />' +
      "      </a>" +
      "    </div>" +
      '    <div class="gc-shared-nav-links">' +
      '      <a href="/services" class="gc-shared-nav-link">Services</a>' +
      '      <a href="/case-studies" class="gc-shared-nav-link">Case Studies</a>' +
      '      <a href="/about" class="gc-shared-nav-link">About</a>' +
      '      <a href="/contact" class="gc-shared-nav-link">Contact</a>' +
      "    </div>" +
      '    <button class="gc-shared-menu-toggle" type="button" aria-label="Toggle navigation menu" aria-expanded="false">' +
      "      <span></span>" +
      "    </button>" +
      '    <div class="gc-shared-mobile-menu" aria-label="Mobile navigation">' +
      '      <a href="/services" class="gc-shared-mobile-link">Services</a>' +
      '      <a href="/case-studies" class="gc-shared-mobile-link">Case Studies</a>' +
      '      <a href="/about" class="gc-shared-mobile-link">About</a>' +
      '      <a href="/contact" class="gc-shared-mobile-link">Contact</a>' +
      '      <a href="/contact" class="gc-shared-cta">BOOK A FREE CONSULTATION</a>' +
      "    </div>" +
      '    <a href="/contact" class="gc-shared-cta">BOOK A FREE CONSULTATION</a>' +
      "  </nav>" +
      "</div>";
    return header;
  }

  function mountNav() {
    var page = document.querySelector('.page');
    if (!page) return;
    var existing = page.querySelector('header.site-header, header.gc-shared-header');
    var nextHeader = buildNav();
    if (existing) existing.replaceWith(nextHeader);
    else page.insertBefore(nextHeader, page.firstChild);
    setActiveNavLink(nextHeader);
    setupMobileMenu(nextHeader);
  }

  function normalizeNavPath(pathname) {
    var path = (pathname || "").replace(/\/$/, "");
    if (!path || path === "/index.html") return "/";
    if (path.endsWith(".html")) path = path.slice(0, -5);
    if (
      (path.indexOf("/case-study/") === 0 || path.indexOf("/case-study-") === 0) &&
      path !== "/case-studies"
    ) {
      return "/case-studies";
    }
    return path || "/";
  }

  function hrefToNavPath(href) {
    if (!href) return "";
    if (href.charAt(0) === "/") return normalizeNavPath(href);
    return normalizeNavPath("/" + href.replace(/^\.\//, ""));
  }

  function setActiveNavLink(header) {
    if (!header) return;
    var current = normalizeNavPath(window.location.pathname);
    var links = header.querySelectorAll(".gc-shared-nav-link, .gc-shared-mobile-link");
    links.forEach(function (link) {
      var href = link.getAttribute("href");
      if (!href) return;
      var target = hrefToNavPath(href);
      var isActive = current === target;
      link.classList.toggle("is-active", isActive);
      if (isActive) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }

  function setupMobileMenu(header) {
    if (!header) return;
    var toggle = header.querySelector('.gc-shared-menu-toggle');
    var mobileLinks = header.querySelectorAll('.gc-shared-mobile-link, .gc-shared-mobile-menu .gc-shared-cta');
    if (!toggle) return;

    function setMenuOpen(isOpen) {
      header.classList.toggle('is-mobile-open', isOpen);
      toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }

    toggle.addEventListener('click', function () {
      setMenuOpen(!header.classList.contains('is-mobile-open'));
    });

    mobileLinks.forEach(function (link) {
      link.addEventListener('click', function () { setMenuOpen(false); });
    });

    document.addEventListener('click', function (event) {
      if (!header.classList.contains('is-mobile-open')) return;
      if (!header.contains(event.target)) setMenuOpen(false);
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') setMenuOpen(false);
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 960) setMenuOpen(false);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountNav);
  } else {
    mountNav();
  }
})();
