(function () {
  var scrollTimer;
  function onScroll() {
    document.documentElement.style.setProperty("--scroll-y", window.scrollY || 0);
    document.body.classList.add("is-scrolling");
    window.clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(function () {
      document.body.classList.remove("is-scrolling");
    }, 160);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
})();
