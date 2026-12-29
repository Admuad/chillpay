// Directed product motion. No dependency beyond the GSAP bundle already vendored
// for the showcase. Every interaction has a CSS/native fallback and reduced-motion
// users receive the same information without choreography.
(function () {
  "use strict";
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var gsap = window.gsap;
  if (reduce || !gsap) {
    document.documentElement.classList.add("motion-off");
    return;
  }

  function intro() {
    var hero = document.querySelector(".app-hero");
    if (!hero) return;
    var targets = hero.querySelectorAll(".kicker,h1,.lede,.honest-card");
    // Animate position only. Text stays visible even if GSAP loads slowly,
    // is interrupted, or fails after this script has started.
    gsap.from(targets, {
      y: 22, duration: .72, stagger: .09, ease: "power3.out", clearProps: "transform"
    });
  }

  function bindViewTransitions() {
    document.querySelectorAll(".segmented .seg").forEach(function (button) {
      button.addEventListener("click", function () {
        var view = document.getElementById("view-" + button.dataset.view);
        if (!view || view.hidden) return;
        gsap.fromTo(view, { y: 12, opacity: .65 }, {
          y: 0, opacity: 1, duration: .34, ease: "power2.out", clearProps: "transform,opacity"
        });
      });
    });
  }

  function bindAmountFeedback() {
    document.querySelectorAll('input[type="number"], input[name="fareNaira"]').forEach(function (input) {
      input.addEventListener("input", function () {
        gsap.fromTo(input, { backgroundColor: "#eaf6ef" }, {
          backgroundColor: "#fffefa", duration: .38, ease: "power1.out"
        });
      });
    });
  }

  function bindSuccessState() {
    var receipt = document.getElementById("receipt");
    if (!receipt) return;
    new MutationObserver(function () {
      if (receipt.hidden) return;
      gsap.fromTo(receipt, { y: 18, opacity: 0, scale: .985 }, {
        y: 0, opacity: 1, scale: 1, duration: .62, ease: "back.out(1.35)", clearProps: "transform"
      });
    }).observe(receipt, { attributes: true, attributeFilter: ["hidden"] });
  }

  function init() {
    intro();
    bindViewTransitions();
    bindAmountFeedback();
    bindSuccessState();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();