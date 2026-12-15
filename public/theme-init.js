// Applies the saved theme before first paint to avoid a light/dark flash.
// Loaded as an external script because the CSP forbids inline scripts.
(function () {
  try {
    var stored = localStorage.getItem("mailsieve-theme");
    var mode = stored === "light" || stored === "dark" ? stored : "system";
    var dark =
      mode === "dark" ||
      (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  } catch {
    // Storage blocked: fall back to the default light theme.
  }
})();
