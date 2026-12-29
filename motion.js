// Directed motion for the showcase: hero entrance, scroll reveals,
// slice flips are CSS. Everything degrades cleanly without GSAP or
// with reduced motion.
(function () {
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || !window.gsap) {
    document.documentElement.classList.add("motion-off");
    return;
  }
  var gsap = window.gsap;
  gsap.registerPlugin(window.ScrollTrigger);

  gsap.fromTo(".hero .reveal",
    { y: 34, opacity: 0 },
    { y: 0, opacity: 1, duration: 0.95, stagger: 0.09, ease: "power3.out", delay: 0.08 });

  gsap.fromTo(".stage-temp, .stage-logger",
    { y: -10, opacity: 0 },
    { y: 0, opacity: 1, duration: 0.65, stagger: 0.12, delay: 0.48, ease: "power2.out" });
  gsap.fromTo(".stage-route, .stage-note",
    { y: 12, opacity: 0 },
    { y: 0, opacity: 1, duration: 0.7, stagger: 0.1, delay: 0.62, ease: "power2.out" });

  gsap.utils.toArray("main .reveal").forEach(function (el) {
    if (el.closest(".hero")) return;
    gsap.fromTo(el,
      { y: 40, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.85, ease: "power3.out",
        scrollTrigger: { trigger: el, start: "top 88%" } });
  });

  // Stage breathes slightly as you scroll past the hero.
  gsap.to(".stage", {
    y: -26, ease: "none",
    scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: 0.6 }
  });

  // Totals pulse when their value changes.
  ["driverTotal", "refundTotal", "lockedTotal"].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    new MutationObserver(function () {
      gsap.fromTo(el, { scale: 1.09 }, { scale: 1, duration: 0.45, ease: "back.out(2.2)" });
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });

  // Reveal the final receipt only after the application has made it visible.
  var receipt = document.getElementById("receipt");
  if (receipt) {
    new MutationObserver(function () {
      if (receipt.hidden) return;
      gsap.fromTo(receipt, { y: 22, opacity: 0, scale: 0.985 }, {
        y: 0, opacity: 1, scale: 1, duration: 0.7, ease: "power3.out", clearProps: "transform"
      });
    }).observe(receipt, { attributes: true, attributeFilter: ["hidden"] });
  }
})();
