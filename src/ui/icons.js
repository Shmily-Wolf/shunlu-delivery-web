'use strict';
const glyphs = {
  history: 'M3 11a9 9 0 1 1 2 7M3 4v7h6m3-4v5l3.5 2',
  settings:
    'm9.5 3 .6-1h3.8l.6 1 .4 1.7 2.2 1.2 1.7-.5 1.2.1 1.9 3.2-.5 1.1-1.4 1.3v2.1l1.4 1.3.5 1.1-1.9 3.2-1.2.1-1.7-.5-2.2 1.2-.4 1.6-.6.8h-3.8l-.6-.8-.4-1.6-2.2-1.2-1.7.5-1.2-.1-1.9-3.2.5-1.1L4 13.2v-2.1L2.6 9.8l-.5-1.1L4 5.5l1.2-.1 1.7.5 2.2-1.2z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  camera:
    'M4 6.5h3l1.7-2.8h6.6L17 6.5h3a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  album:
    'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3M3 16l4-4q1-1 2 0l7.8 9M12 15l4-4q1-1 2 0l3 3m-6.5-6.6a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 1 1 2.6 0',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  close: 'M5 5l14 14M5 19 19 5',
  down: 'm6 9 6 6 6-6',
  chev: 'm9 6 6 6-6 6',
  trash: 'M3 6h18m-12 0V4q0-1 1-1h4q1 0 1 1v2m-10 0 1 14q0 1 2 1h8q2 0 2-1l1-14M10 10v7m4-7v7',
  edit: 'm14 6 4 4M4 20l4.5-1 12-12q.9-1 0-2l-2-2q-1-1-2 0l-12 12L4 20m9 1h8',
  grip:
    '<g fill="currentColor" stroke="none">' +
    [5, 12, 19]
      .map((y) => [9, 15].map((x) => '<circle r="1.55" cx="' + x + '" cy="' + y + '"/>').join(''))
      .join('') +
    '</g>',
  sliders:
    'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  route:
    'M8 18a2.7 2.7 0 1 1-5.4 0A2.7 2.7 0 1 1 8 18M16 6a2.7 2.7 0 1 1 5.4 0A2.7 2.7 0 1 1 16 6m0 0H6a3 3 0 0 0 0 6h12a3 3 0 0 1 0 6H8',
  map: 'm2.5 5 6-2.5 7 2.5 6-2.5V19l-6 2.5-7-2.5-6 2.5zM8.5 2.5V19m7-14v16.5',
  layers: 'm2 8 10-5 10 5-10 5-10-5m0 4 10 5 10-5m-20 4 10 5 10-5',
  full: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  shrink: 'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4',
  focus:
    'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M1.5 12h4m17 0h-4M12 1.5v4m0 17v-4M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  pin: 'M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 1 1 16 0m-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3.5 2',
  check: 'm4 12 5 5L20 6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  box: 'm2 7 10-5 10 5-10 5zm0 0v10l10 5 10-5V7M12 12v10M7 4.5l10 5',
  home: 'M3 10 12 3l9 7v11h-6v-7H9v7H3z',
  save: 'M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-4-7 4z',
  link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m2.8 4a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  amap: '<g stroke="none"><path fill="#fff" d="M21.7 1.4a1 1 0 0 1 1.1 1.3l-6.1 19a1.2 1.2 0 0 1-2.2.1L10.2 14 2 10.3a1.2 1.2 0 0 1 0-2.2z"/><path fill="#34d394" d="m21.2 3.1-10.8 11 4.7 7.8q.7.7 1.2-.5z"/><path fill="#398bff" d="m21.2 3.1-15 8.5 4.2 2.5z"/></g>',
};
function icon(name) {
  const g = glyphs[name] || '';
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' +
    (g[0] === '<' ? g : '<path d="' + g + '"/>') +
    '</svg>'
  );
}
document.querySelectorAll('[data-i]').forEach((el) => (el.outerHTML = icon(el.dataset.i)));
