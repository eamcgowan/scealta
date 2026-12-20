// Apply display preferences before the page paints (no flash of the wrong theme).
(function () {
  try {
    var p = JSON.parse(localStorage.getItem('scealta-prefs') || '{}');
    var r = document.documentElement;
    if (p.theme && p.theme !== 'auto') r.dataset.theme = p.theme;
    if (p.size) r.dataset.size = p.size;
    if (p.font) r.dataset.font = p.font;
  } catch (e) { /* ignore */ }
})();
