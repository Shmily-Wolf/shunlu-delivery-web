'use strict';

const $ = (sel) => document.querySelector(sel);
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

let toastTimer, session, lastFocus;

function toast(value, ms = 2700) {
  const t = $('#toast');
  t.textContent = value;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}
const card = $('#dialog'),
  overlay = $('#overlay');
function close() {
  session?.abort();
  session = null;
  overlay.hidden = true;
  card.replaceChildren();
  lastFocus?.focus({ preventScroll: true });
  lastFocus = null;
}
function modal(title, body) {
  session?.abort();
  session = new AbortController();
  if (overlay.hidden) lastFocus = document.activeElement;
  card.innerHTML =
    '<div class="dialoghead"><h2 id="dialogTitle">' +
    esc(title) +
    '</h2><button aria-label="关闭" data-do="close">' +
    icon('close') +
    '</button></div><div class="inner">' +
    body +
    '</div>';
  overlay.hidden = false;
  card.scrollTop = 0;
  card.focus({ preventScroll: true });
  return session.signal;
}
function confirmDialog(title, desc, yes, fn, red = false) {
  modal(
    title,
    '<p>' +
      esc(desc) +
      '</p><div class="row bottom"><button data-do="close" class="outline">取消</button><button class="primary ' +
      (red ? 'warn' : '') +
      '" id="yes">' +
      esc(yes) +
      '</button></div>'
  );
  $('#yes').onclick = () => {
    close();
    fn();
  };
}
overlay.addEventListener('click', (e) => {
  if (e.target === overlay) close();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!overlay.hidden) close();
    else if (document.body.classList.contains('expanded')) full();
  }
  if (e.key === 'Tab' && !overlay.hidden) {
    const list = [...card.querySelectorAll('input,textarea,button,a[href],summary')].filter(
      (el) => !el.disabled && el.offsetWidth > 0
    );
    if (!list.length) return;
    if (e.shiftKey && (document.activeElement === card || document.activeElement === list[0])) {
      e.preventDefault();
      list.at(-1).focus();
    } else if (!e.shiftKey && document.activeElement === list.at(-1)) {
      e.preventDefault();
      list[0].focus();
    }
  }
});
