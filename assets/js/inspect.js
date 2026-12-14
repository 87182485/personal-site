// "Inspect my work" mode: outlines the parts of a demo I built and shows a build note for each.
(function () {
  document.querySelectorAll('[data-inspect-root]').forEach(function (root) {
    var toggle = root.querySelector('[data-inspect-toggle]');
    var parts = root.querySelectorAll('[data-part]');
    var notes = root.querySelectorAll('[data-note]');
    var count = root.querySelector('[data-note-count]');
    var total = notes.length;
    var current = 1;

    function show(n) {
      current = ((n - 1 + total) % total) + 1;
      parts.forEach(function (p) { p.classList.toggle('is-active', +p.dataset.part === current); });
      notes.forEach(function (el) { el.classList.toggle('is-active', +el.dataset.note === current); });
      if (count) count.textContent = 'Build note ' + current + ' / ' + total;
    }
    function setOn(on) {
      root.classList.toggle('inspecting', on);
      if (toggle) toggle.setAttribute('aria-pressed', String(on));
    }

    if (toggle) toggle.addEventListener('click', function () { setOn(!root.classList.contains('inspecting')); });
    root.querySelectorAll('.marker').forEach(function (m) {
      m.addEventListener('click', function (e) { e.stopPropagation(); setOn(true); show(+m.dataset.goto); });
    });
    var prev = root.querySelector('[data-note-prev]');
    var next = root.querySelector('[data-note-next]');
    if (prev) prev.addEventListener('click', function () { show(current - 1); });
    if (next) next.addEventListener('click', function () { show(current + 1); });

    setOn(false); // off by default; visitors switch it on
    show(1);
  });
})();
