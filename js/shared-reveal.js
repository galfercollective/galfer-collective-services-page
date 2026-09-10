(function () {
  function collectTargets() {
    var seen = new Set();
    var out = [];

    function add(el) {
      if (!el || seen.has(el)) return;
      seen.add(el);
      out.push(el);
    }

    var main = document.querySelector("main");
    if (main) {
      Array.prototype.slice.call(main.children).forEach(function (el) {
        /* Homepage: .home-split wraps most of main; do not hide the whole band until scroll. */
        if (el && el.classList && el.classList.contains("home-split")) return;
        /* Services ticker sits right at the fold — keep it visible immediately. */
        if (el && el.classList && el.classList.contains("services-ticker")) return;
        add(el);
      });
    }

    [
      ".hero",
      ".services-hero",
      ".about-hero",
      ".contact-hero",
      ".process",
      ".diagnostic",
      ".cs-hero",
      ".cs-section",
      ".apply",
      ".cs-cta",
      ".site-footer",
      ".site-footer",
      ".reveal-on-scroll",
    ].forEach(function (sel) {
      document.querySelectorAll(sel).forEach(add);
    });

    return out;
  }

  function isHeroLike(el) {
    if (!el) return false;
    if (el.matches(".hero, .services-hero, .about-hero, .contact-hero, .cs-hero")) {
      return true;
    }
    if (el.tagName === "SECTION" && /(^|\s)hero(\s|$)/i.test(el.className)) {
      return true;
    }
    return false;
  }

  function runReveal() {
    var nodes = collectTargets();
    if (!nodes.length) return;

    var heroEls = nodes.filter(isHeroLike);
    if (!heroEls.length && nodes[0]) {
      heroEls = [nodes[0]];
    }

    var sectionSeq = 0;
    nodes.forEach(function (el) {
      el.classList.add("gc-reveal");
      if (heroEls.indexOf(el) !== -1) {
        el.classList.add("gc-reveal--hero");
        el.style.transitionDelay = "0ms";
      } else {
        el.classList.add("gc-reveal--section");
        el.style.transitionDelay = Math.min(sectionSeq++ * 22, 100) + "ms";
      }
    });

    if (!("IntersectionObserver" in window)) {
      nodes.forEach(function (el) {
        el.classList.add("in-view");
      });
      return;
    }

    heroEls.forEach(function (heroEl) {
      heroEl.classList.add("in-view");
    });

    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in-view");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: "0px 0px -10% 0px" }
    );

    nodes.forEach(function (el) {
      if (heroEls.indexOf(el) !== -1) return;
      if (el.classList.contains("in-view")) return;
      observer.observe(el);
    });
  }

  function runH2WordReveal() {
    var reducedMotion =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    var headings = Array.prototype.slice
      .call(document.querySelectorAll("h2"))
      .filter(function (el) {
        if (!el) return false;

        var inMain = !!el.closest("main");
        var inCaseStudyPage = !!el.closest(".page--case-study");
        if (!inMain && !inCaseStudyPage) return false;

        // Never animate CTA headings.
        if (el.closest(".apply, .cs-cta")) return false;

        // Exclude Services diagnostic/booking headings.
        if (el.closest(".diagnostic, .services-booking-section")) return false;

        // Exclude newsletter opt-in headings.
        if (el.closest(".site-footer")) return false;

        return true;
      });

    if (!headings.length) return;

    function wrapWords(root) {
      if (!root || root.dataset.wordWrapped === "1") return [];

      var walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_TEXT,
        {
          acceptNode: function (node) {
            if (!node || !node.nodeValue || !node.nodeValue.trim()) {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_ACCEPT;
          },
        }
      );

      var textNodes = [];
      while (walker.nextNode()) {
        textNodes.push(walker.currentNode);
      }

      textNodes.forEach(function (node) {
        var parts = node.nodeValue.split(/(\s+)/);
        var frag = document.createDocumentFragment();
        parts.forEach(function (part) {
          if (!part) return;
          if (/^\s+$/.test(part)) {
            frag.appendChild(document.createTextNode(part));
            return;
          }
          var span = document.createElement("span");
          span.className = "scroll-word";
          span.textContent = part;
          frag.appendChild(span);
        });
        node.parentNode.replaceChild(frag, node);
      });

      root.dataset.wordWrapped = "1";
      return Array.prototype.slice.call(root.querySelectorAll(".scroll-word"));
    }

    var targets = [];
    headings.forEach(function (el) {
      var words = wrapWords(el);
      if (!words.length) return;
      el.classList.add("scroll-word-reveal");
      targets.push({ el: el, words: words, maxProgress: 0 });
    });

    if (!targets.length) return;

    if (reducedMotion) {
      targets.forEach(function (item) {
        item.words.forEach(function (word) {
          word.classList.add("is-clear");
        });
      });
      return;
    }

    function clamp(value, min, max) {
      return Math.max(min, Math.min(max, value));
    }

    function updateWordReveal(isScrollingDown) {
      if (!isScrollingDown) return;

      var vh = window.innerHeight || document.documentElement.clientHeight || 1;
      var start = vh * 0.9;
      var end = vh * 0.2;
      var denom = Math.max(1, start - end);

      targets.forEach(function (item) {
        var rect = item.el.getBoundingClientRect();
        var progress = clamp((start - rect.top) / denom, 0, 1);
        item.maxProgress = Math.max(item.maxProgress, progress);
        var clearCount = Math.round(item.maxProgress * item.words.length);
        item.words.forEach(function (word, idx) {
          if (idx < clearCount) word.classList.add("is-clear");
        });
      });
    }

    var ticking = false;
    var lastScrollY = window.scrollY || window.pageYOffset || 0;

    function requestUpdate() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        var currentY = window.scrollY || window.pageYOffset || 0;
        var isScrollingDown = currentY >= lastScrollY;
        updateWordReveal(isScrollingDown);
        lastScrollY = currentY;
        ticking = false;
      });
    }

    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);
    requestUpdate();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      runReveal();
      runH2WordReveal();
    });
  } else {
    runReveal();
    runH2WordReveal();
  }
})();
