/* global window */
(function () {
  function invoke(handlerName) {
    try {
      const args = window.arguments && window.arguments[0];
      if (args && typeof args[handlerName] === "function") {
        args[handlerName](window);
      }
    } catch (e) {
      try {
        window.console?.error?.(`[Autotag UI] ${handlerName} failed:`, e);
      } catch {
        // ignore
      }
    }
  }

  if (window.document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", () => invoke("onInit"), {
      once: true,
    });
  } else {
    invoke("onInit");
  }

  window.addEventListener("unload", () => invoke("onUnload"));
})();
