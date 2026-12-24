/* Runs before first paint. Marks the page as JS-capable, and if a later script
   fails to load, still shows the plain page instead of a half-hidden one. */
(function () {
  var root = document.documentElement;
  root.classList.add('js', 'in-film');
  window.__bootTimer = setTimeout(function () {
    root.classList.add('is-ready');
    root.classList.remove('in-film');
  }, 9000);
})();
