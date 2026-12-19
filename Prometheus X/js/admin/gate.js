(() => {
  // Theme behavior is centralized in js/core/theme.js to prevent duplicate
  // listeners and double-toggling.

  document.querySelectorAll("#admin-exit, #exit-link").forEach((link) => {
    link.addEventListener("click", async (event) => {
      event.preventDefault();
      await window.PX_AUTH?.signOut?.();
      location.href = link.getAttribute("href") || "../public/index.html";
    });
  });
})();
