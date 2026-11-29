// SSJ Serp Checker: holds one Google search in an embedded frame (the clean view).
// Only Google search addresses are loaded.
(function () {
  const u = new URLSearchParams(location.search).get('u') || '';
  if (/^https:\/\/www\.google\.com\/search\?/.test(u)) document.getElementById('g').src = u;
})();
