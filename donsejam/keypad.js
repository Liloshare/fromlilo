// In-app numeric keypad for 금액 inputs (v12). Web apps cannot replace the OS keyboard, so every amount input becomes a
// text input with `inputmode="none"` on touch (no OS keyboard) and a bottom keypad panel (1 2 3 / 4 5 6 / 7 8 9 / 00 0 ⌫ +
// 000 · 다음 · 완료) edits it. The input DISPLAYS a thousand-separated value ('12,000') while `.value` (instance accessor) and
// `data-raw` carry the plain number, so existing code reading `.value` / the harness `fill()` keep working; FormData sees
// the display text, so forms read through `formData(form)` (temporarily swaps raw in). Desktop (≥ 900px or pointer:fine)
// keeps normal typing (digits only, live formatting) with a small ⌨ toggle that opens the keypad on demand.
const NON_AMOUNT = new Set(['day', 'year', 'percent']);          // number inputs that are not money
const MAX_DIGITS = 15;
const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
const fmtInt = n => new Intl.NumberFormat('ko-KR').format(n);
let touch = null;             // null = auto-detect, true/false = forced (test hook / first touch event)
let active = null;            // the amount input the keypad edits
let panel = null, toggle = null;

export function isTouch() {
  if (touch !== null) return touch;
  if (typeof window === 'undefined') return false;
  return !(window.innerWidth >= 900 || (window.matchMedia && window.matchMedia('(pointer:fine)').matches));
}
export function setTouch(v) { touch = v === null ? null : !!v; for (const el of document.querySelectorAll('input.amt')) mode(el); if (!isTouch()) close(); }

// Raw value helpers. raw = '' | '-' | '-?digits' (no leading zeros, ≤ MAX_DIGITS).
export const sanitize = (v, allowNeg = false) => {
  const s = String(v ?? '').replace(/[\s,원]/g, '').replace(/−/g, '-'); if (!s) return '';
  const neg = allowNeg && s.startsWith('-');
  const digits = s.replace(/^-/, '').split('.')[0].replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '').slice(0, MAX_DIGITS);
  return (neg ? '-' : '') + digits;
};
export const format = raw => { if (raw === '' || raw === '-') return raw === '-' ? '−' : ''; const neg = raw.startsWith('-'); return (neg ? '−' : '') + fmtInt(Number(raw.replace('-', ''))); };
// Plain number of an amount element (or any input): the raw value, never the formatted display.
export const amt = el => { if (!el) return 0; const raw = el.dataset?.raw ?? el.value; const n = Number(String(raw ?? '').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };

const allowNeg = el => Number(el.dataset.min) < 0;
function validate(el) {
  const raw = el.dataset.raw || '', min = el.dataset.min === '' || el.dataset.min == null ? null : Number(el.dataset.min);
  let msg = '';
  if (raw === '-' || (raw === '' && el.required)) msg = '금액을 입력해 주세요.';
  else if (raw !== '' && min !== null && Number(raw) < min) msg = min > 0 ? '금액을 입력해 주세요.' : '금액을 확인해 주세요.';
  el.setCustomValidity(msg);
}
function setRaw(el, v, fire = false) {
  const raw = sanitize(v, allowNeg(el));
  el.dataset.raw = raw; nativeValue.set.call(el, format(raw)); validate(el);
  if (fire) { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
}
function mode(el) {
  const t = isTouch();
  el.setAttribute('inputmode', t ? 'none' : 'numeric');
  if (t) el.setAttribute('data-kp', '1'); else el.removeAttribute('data-kp');
}
// Convert one number input into an amount input (idempotent).
export function convert(el) {
  if (el.classList.contains('amt')) return el;
  if (el.type !== 'number' || NON_AMOUNT.has(el.name)) return null;
  const initial = nativeValue.get.call(el);
  el.dataset.min = el.getAttribute('min') ?? '';
  el.removeAttribute('max'); el.removeAttribute('step'); el.removeAttribute('min');
  el.type = 'text'; el.classList.add('amt'); el.setAttribute('autocomplete', 'off');
  Object.defineProperty(el, 'value', { configurable: true, get() { return el.dataset.raw ?? ''; }, set(v) { setRaw(el, v); } });
  setRaw(el, initial); mode(el);
  return el;
}
export function attach(root = document) { for (const el of root.querySelectorAll('input[type=number]')) convert(el); if (active && !active.isConnected) close(); }
// FormData with raw numbers in place of the formatted display (swap, read, restore).
export function formData(form) {
  const els = [...form.querySelectorAll('input.amt')];
  for (const el of els) nativeValue.set.call(el, el.dataset.raw ?? '');
  const fd = new FormData(form);
  for (const el of els) nativeValue.set.call(el, format(el.dataset.raw ?? ''));
  return fd;
}

// ----- panel -----
const KEYS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['00', '0', '⌫']];
function build() {
  if (panel) return panel;
  panel = document.createElement('div'); panel.id = 'keypad'; panel.className = 'keypad'; panel.hidden = true; panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', '금액 키패드');
  const key = (k, cls = '', label = k) => `<button type="button" class="kp-key ${cls}" data-key="${k}" tabindex="-1" aria-label="${label}">${k}</button>`;
  panel.innerHTML = `<div class="kp-grid">${KEYS.map(r => r.map(k => key(k, k === '⌫' ? 'kp-del' : '', k === '⌫' ? '지우기' : k)).join('')).join('')}</div>`
    + `<div class="kp-side">${key('000', 'kp-000')}${key('±', 'kp-sign', '부호')}${key('다음', 'kp-next')}${key('완료', 'kp-done')}</div>`;
  panel.addEventListener('pointerdown', e => e.preventDefault());   // keep focus (and the caret) on the input
  panel.addEventListener('mousedown', e => e.preventDefault());
  panel.addEventListener('click', e => { const b = e.target.closest('.kp-key'); if (b) press(b.dataset.key); });
  toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'kp-toggle'; toggle.hidden = true; toggle.textContent = '⌨'; toggle.setAttribute('aria-label', '키패드 열기'); toggle.tabIndex = -1;
  toggle.addEventListener('mousedown', e => e.preventDefault());
  toggle.addEventListener('click', () => { const el = document.activeElement?.classList?.contains('amt') ? document.activeElement : active; if (el) open(el, true); });
  document.body.append(panel, toggle);
  return panel;
}
function press(k) {
  if (!active || !active.isConnected) { close(); return; }
  const raw = active.dataset.raw || '';
  if (k === '완료') { close(); return; }
  if (k === '다음') { next(); return; }
  if (k === '⌫') { setRaw(active, raw.slice(0, -1), true); return; }
  if (k === '±') { if (!allowNeg(active)) return; setRaw(active, raw.startsWith('-') ? raw.slice(1) : '-' + raw, true); return; }
  if (k === '00' || k === '000') { if (!raw || raw === '0' || raw === '-') return; setRaw(active, raw + k, true); return; }
  setRaw(active, (raw === '0' ? '' : raw) + k, true);
}
const fields = form => [...(form || document).querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea')].filter(el => !el.disabled && !el.readOnly && el.offsetParent !== null);
function next() {
  const list = fields(active.form), i = list.indexOf(active), nx = list[i + 1];
  if (!nx) { close(); return; }
  if (nx.classList.contains('amt')) { nx.focus(); open(nx, true); return; }
  close(); nx.focus();
}
function host(el) { return el.closest('dialog') || document.body; }
export function open(el, force = false) {
  if (!el || !el.classList.contains('amt')) return;
  if (!force && !isTouch()) return;
  build();
  const h = host(el);
  if (panel.parentNode !== h) h.append(panel);
  if (active && active !== el) active.classList.remove('kp-active');
  active = el; el.classList.add('kp-active');
  panel.hidden = false; panel.querySelector('.kp-sign').hidden = !allowNeg(el);
  h.classList.add('kp-open'); document.body.classList.add('kp-open');
  toggle.hidden = true;
  requestAnimationFrame(() => { if (active === el && el.isConnected) el.scrollIntoView({ block: 'center', behavior: 'auto' }); });
}
export function close() {
  if (panel) { panel.hidden = true; panel.parentNode?.classList.remove('kp-open'); }
  document.body.classList.remove('kp-open'); document.querySelectorAll('.kp-open').forEach(n => n.classList.remove('kp-open'));
  if (active) active.classList.remove('kp-active');
  active = null;
}
export const isOpen = () => !!panel && !panel.hidden;
export const current = () => active;

function wire() {
  if (typeof document === 'undefined') return;
  attach(document);
  new MutationObserver(muts => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches?.('input[type=number]')) convert(n); else attach(n); } if (active && !active.isConnected) close(); })
    .observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (el.classList?.contains('amt')) { if (isTouch()) open(el); else { build(); active = el; toggle.hidden = false; } return; }
    if (panel && panel.contains(el)) return;
    close(); if (toggle) toggle.hidden = true;
  });
  document.addEventListener('focusout', e => { if (!e.relatedTarget && toggle && !isOpen()) toggle.hidden = true; });
  // Re-tap on an already focused amount input reopens the keypad (closed with 완료 but focus stayed).
  document.addEventListener('click', e => { const el = e.target; if (el.classList?.contains('amt') && isTouch() && !isOpen()) open(el); });
  // Typed input (desktop or hardware keyboard): digits only, live formatting; raw stays the source of truth.
  document.addEventListener('input', e => { const el = e.target; if (!el.classList?.contains('amt')) return; const shown = nativeValue.get.call(el); if (shown !== format(el.dataset.raw || '')) setRaw(el, shown); });
  document.addEventListener('keydown', e => { const el = e.target; if (!el.classList?.contains('amt') || !isTouch()) return; if (e.key.length === 1 && !/[\d\-−]/.test(e.key) && !e.metaKey && !e.ctrlKey) e.preventDefault(); });
  document.addEventListener('touchstart', () => { if (touch === null && window.innerWidth < 900) setTouch(true); }, { passive: true, once: true });
  // The dialog `close` event is queued, so a sheet closed and reopened in the same tick must not kill the new keypad: check `.open`.
  document.addEventListener('close', e => { if (e.target.tagName === 'DIALOG' && !e.target.open) close(); }, true);
  window.donKeypad = { attach, convert, amt, format, sanitize, formData, open, close, isOpen, isTouch, setTouch, current, panel: () => panel };
}
wire();
