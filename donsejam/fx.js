// 환율 (exchange-rate banner) for the 테마 예산 page. Pure helpers (COUNTRIES, getRates, convert/toKrw/fmt, drawWallpaper) are
// testable in node (tests/fx.test.mjs); `init()` wires the dialog UI from app.js (delegated listeners only, CSP-safe).
// Rates: open.er-api.com (free, no key, daily) → frankfurter.app fallback, both base KRW; cached in localStorage `don:fx` for 12 h.
// Inputs are `type=text inputmode=decimal` on purpose — keypad.js converts every `input[type=number]` into its own amount keypad.
export const PRIMARY = 'https://open.er-api.com/v6/latest/KRW';
export const FALLBACK = 'https://api.frankfurter.app/latest?from=KRW';
export const CACHE_KEY = 'don:fx', COUNTRY_KEY = 'don:fx-country', CACHE_MS = 12 * 60 * 60 * 1000;
export const OTHER = '__other__';
// `unit` = display unit (Korean banks quote JPY/VND/IDR per 100). `step` = the 'clean' foreign amount (≈ ₩1,000) the table starts from:
// rows = step × STEP_MULT (일본 100엔 / 홍콩 5달러 / 미국 1달러 …). 기타 (custom code) derives it with niceStep().
export const COUNTRIES = [
  {code:'USD', name:'미국', flag:'🇺🇸', unit:1, step:1}, {code:'JPY', name:'일본', flag:'🇯🇵', unit:100, step:100}, {code:'EUR', name:'유럽(유로존)', flag:'🇪🇺', unit:1, step:1},
  {code:'CNY', name:'중국', flag:'🇨🇳', unit:1, step:5}, {code:'GBP', name:'영국', flag:'🇬🇧', unit:1, step:1}, {code:'TWD', name:'대만', flag:'🇹🇼', unit:1, step:20},
  {code:'HKD', name:'홍콩', flag:'🇭🇰', unit:1, step:5}, {code:'THB', name:'태국', flag:'🇹🇭', unit:1, step:20}, {code:'VND', name:'베트남', flag:'🇻🇳', unit:100, step:20000},
  {code:'SGD', name:'싱가포르', flag:'🇸🇬', unit:1, step:1}, {code:'PHP', name:'필리핀', flag:'🇵🇭', unit:1, step:50}, {code:'MYR', name:'말레이시아', flag:'🇲🇾', unit:1, step:5},
  {code:'IDR', name:'인도네시아', flag:'🇮🇩', unit:100, step:10000}, {code:'AUD', name:'호주', flag:'🇦🇺', unit:1, step:1}, {code:'CAD', name:'캐나다', flag:'🇨🇦', unit:1, step:1},
  {code:'CHF', name:'스위스', flag:'🇨🇭', unit:1, step:1}, {code:'NZD', name:'뉴질랜드', flag:'🇳🇿', unit:1, step:1}, {code:'TRY', name:'터키', flag:'🇹🇷', unit:1, step:20},
  {code:'MXN', name:'멕시코', flag:'🇲🇽', unit:1, step:10}, {code:'INR', name:'인도', flag:'🇮🇳', unit:1, step:50},
];
// Table multipliers: step × [1, 5, 10, 20, 50, 100] (JPY → 100 / 500 / 1,000 / 2,000 / 5,000 / 10,000엔; USD → 1 … 100달러).
export const STEP_MULT = [1, 5, 10, 20, 50, 100];
// 'Nice number' 1/2/5 × 10^n (n ≥ 0 — never a fraction of a unit) whose KRW value is closest to ₩1,000 (log distance, smaller wins a tie):
// the step for currencies without one (기타). Units worth more than ₩1,000 (GBP, KWD…) get 1.
export function niceStep(krwPerOne) {
  const k = Number(krwPerOne); if (!(k > 0) || !Number.isFinite(k)) return 1;
  let best = 1, bestD = Infinity;
  for (let e = 0; e <= 9; e++) for (const m of [1, 2, 5]) {
    const s = m * 10 ** e, d = Math.abs(Math.log(s * k / 1000));
    if (d < bestD - 1e-12) { bestD = d; best = s; }
  }
  return best;
}
export const stepOf = (code, rates) => countryOf(code)?.step || niceStep(toKrw(1, code, rates));
// The 6 table rows for a currency: {foreign, krw} from step × STEP_MULT (foreign on the left, KRW on the right).
export const stepRows = (code, rates, step = stepOf(code, rates)) => STEP_MULT.map(m => ({ foreign: step * m, krw: toKrw(step * m, code, rates) }));
const ZERO_DECIMAL = new Set(['JPY', 'VND', 'IDR', 'KRW']);
// Group name → likely currency (optional preselect when the shown group's name mentions a place).
const NAME_HINTS = [[/일본|도쿄|오사카|교토|후쿠오카|삿포로|오키나와/, 'JPY'], [/미국|뉴욕|하와이|LA|샌프란/, 'USD'], [/유럽|파리|로마|런던|스페인|이탈리아|독일|프랑스/, 'EUR'], [/태국|방콕|푸켓|치앙마이/, 'THB'], [/베트남|다낭|하노이|호치민|나트랑/, 'VND'], [/대만|타이베이|타이완/, 'TWD'], [/홍콩|마카오/, 'HKD'], [/싱가포르|싱가폴/, 'SGD']];
export const countryOf = code => COUNTRIES.find(c => c.code === code) || null;
export const unitOf = code => countryOf(code)?.unit || 1;
export const guessCode = label => { const s = String(label || ''); for (const [re, code] of NAME_HINTS) if (re.test(s)) return code; return ''; };
const storage = () => { try { return globalThis.localStorage; } catch { return null; } };
const readCache = () => { try { const v = JSON.parse(storage()?.getItem(CACHE_KEY) || 'null'); return v && v.rates && typeof v.ts === 'number' ? v : null; } catch { return null; } };
const writeCache = v => { try { storage()?.setItem(CACHE_KEY, JSON.stringify(v)); } catch {} };
async function fetchJson(fetchFn, url) {
  const r = await fetchFn(url, {headers: {Accept: 'application/json'}});
  if (!r.ok) throw Error('HTTP ' + r.status);
  return r.json();
}
// Returns {rates (foreign per 1 KRW), fetchedAt (ISO), source:'primary'|'fallback'|'cache'}. Offline with no cache → Korean error.
export async function getRates({fetch: fetchFn = (...a) => globalThis.fetch(...a), now = Date.now(), force = false} = {}) {
  const cached = readCache();
  if (cached && !force && now - cached.ts < CACHE_MS) return {rates: cached.rates, fetchedAt: new Date(cached.ts).toISOString(), source: 'cache'};
  let rates = null, source = '';
  try { const j = await fetchJson(fetchFn, PRIMARY); if (j && j.rates && (j.result === undefined || j.result === 'success')) { rates = j.rates; source = 'primary'; } } catch {}
  if (!rates) { try { const j = await fetchJson(fetchFn, FALLBACK); if (j && j.rates) { rates = j.rates; source = 'fallback'; } } catch {} }
  if (!rates) {
    // Stale cache beats nothing at all (the banner says when it was fetched).
    if (cached) return {rates: cached.rates, fetchedAt: new Date(cached.ts).toISOString(), source: 'cache'};
    throw Error('환율 정보를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
  }
  rates = Object.fromEntries(Object.entries(rates).filter(([, v]) => typeof v === 'number' && v > 0));
  rates.KRW = 1;
  writeCache({ts: now, base: 'KRW', rates});
  return {rates, fetchedAt: new Date(now).toISOString(), source};
}
export const hasRate = (code, rates) => !!rates && typeof rates[code] === 'number' && rates[code] > 0;
// Pure conversions. rates[code] = foreign units per 1 KRW.
export const convert = (amountKrw, code, rates) => hasRate(code, rates) ? (Number(amountKrw) || 0) * rates[code] : NaN;
export const toKrw = (amountForeign, code, rates) => hasRate(code, rates) ? (Number(amountForeign) || 0) / rates[code] : NaN;
// KRW for one display unit of the currency (`100엔 = ₩…`).
export const krwPerUnit = (code, rates, unit = unitOf(code)) => toKrw(unit, code, rates);
export function fmt(code, n) {
  const v = Number(n); if (!Number.isFinite(v)) return '—';
  const d = ZERO_DECIMAL.has(code) ? 0 : 2;
  return new Intl.NumberFormat('ko-KR', {minimumFractionDigits: d, maximumFractionDigits: d}).format(v);
}
export const fmtKrw = n => '₩' + fmt('KRW', n);
// Step amounts are whole units (niceStep ≥ 1, COUNTRIES.step integers) → no decimals even for 2-decimal currencies (`1 USD`, not `1.00 USD`).
export const fmtStep = n => fmt('KRW', n);
const stamp = iso => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`; };
export const shortStamp = iso => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}.${d.getDate()}`; };
// Phone wallpaper 1080×1920: soft white→mint gradient, flag + country + unit rate, the 6-row table, small footer. The top ~220px
// (status bar / clock) and bottom ~260px (home indicator) stay empty. System fonts only (no network, no external fonts).
export function drawWallpaper(canvas, {country, rate, unit = 1, rows = [], fetchedAt = ''}) {
  const W = 1080, H = 1920; canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d'); if (!ctx) throw Error('캔버스를 사용할 수 없어요.');
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#f1fdf7'); g.addColorStop(1, '#d6f7e8');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Decorative soft circles (mint) kept in the empty top/bottom zones.
  ctx.fillStyle = 'rgba(61,240,138,.18)'; ctx.beginPath(); ctx.arc(960, 120, 170, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(34,211,160,.14)'; ctx.beginPath(); ctx.arc(120, 1820, 210, 0, Math.PI * 2); ctx.fill();
  const FONT = '-apple-system, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", "Segoe UI", sans-serif';
  const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  ctx.font = `150px ${EMOJI}`; ctx.fillText(country.flag || '💱', W / 2, 400);
  ctx.fillStyle = '#1f2a37'; ctx.font = `700 64px ${FONT}`; ctx.fillText(`${country.name} ${country.code}`, W / 2, 540);
  ctx.fillStyle = '#0b9f74'; ctx.font = `800 60px ${FONT}`; ctx.fillText(`${unit === 1 ? '1' : fmt('KRW', unit)} ${country.code} = ${fmtKrw(Math.round(rate))}`, W / 2, 630);
  // Table card.
  const x0 = 90, y0 = 740, w = W - 180, rh = 122, h = rows.length * rh + 40, r = 36;
  ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.beginPath();
  ctx.moveTo(x0 + r, y0); ctx.lineTo(x0 + w - r, y0); ctx.arc(x0 + w - r, y0 + r, r, -Math.PI / 2, 0); ctx.lineTo(x0 + w, y0 + h - r); ctx.arc(x0 + w - r, y0 + h - r, r, 0, Math.PI / 2);
  ctx.lineTo(x0 + r, y0 + h); ctx.arc(x0 + r, y0 + h - r, r, Math.PI / 2, Math.PI); ctx.lineTo(x0, y0 + r); ctx.arc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#dff8ec'; ctx.lineWidth = 3; ctx.stroke();
  rows.forEach((row, i) => {
    const y = y0 + 20 + i * rh + rh / 2;
    if (i) { ctx.strokeStyle = '#eef1f4'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0 + 40, y - rh / 2); ctx.lineTo(x0 + w - 40, y - rh / 2); ctx.stroke(); }
    // Foreign amount (clean step) big on the left, KRW on the right.
    ctx.textAlign = 'left'; ctx.fillStyle = '#1f2a37'; ctx.font = `800 54px ${FONT}`; ctx.fillText(`${fmtStep(row.foreign)} ${country.code}`, x0 + 48, y);
    ctx.textAlign = 'right'; ctx.fillStyle = '#0b9f74'; ctx.font = `700 50px ${FONT}`; ctx.fillText(fmtKrw(Math.round(row.krw)), x0 + w - 48, y);
  });
  ctx.textAlign = 'center'; ctx.fillStyle = '#7d8a97'; ctx.font = `500 34px ${FONT}`;
  ctx.fillText(`기준 ${stamp(fetchedAt)} · 돈세잼`, W / 2, Math.min(y0 + h + 60, H - 300));
  return canvas;
}
export function downloadWallpaper(canvas, filename) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) { reject(Error('이미지를 만들지 못했어요.')); return; }
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = filename; a.rel = 'noopener'; a.style.display = 'none'; document.body.appendChild(a); a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000); resolve(filename);
    }, 'image/png');
  });
}
// ---- Dialog UI (app.js: fx.init({dialog, sheet, notify, esc}); actions 'fx' → open(label), 'fx-save' → save()) ----
const esc0 = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
const state = {code: 'USD', other: '', rates: null, fetchedAt: '', foreign: '', krw: ''};
let ui = null;
const savedCountry = () => { try { return storage()?.getItem(COUNTRY_KEY) || ''; } catch { return ''; } };
const rememberCountry = v => { try { storage()?.setItem(COUNTRY_KEY, v); } catch {} };
const activeCode = () => state.code === OTHER ? state.other : state.code;
const activeCountry = () => countryOf(activeCode()) || {code: activeCode(), name: '기타', flag: '💱', unit: 1};
const parseNum = s => { const n = Number(String(s ?? '').replace(/,/g, '').trim()); return Number.isFinite(n) ? n : NaN; };
function view(esc = esc0) {
  const sel = `<select name="fx-country" aria-label="국가">${COUNTRIES.map(c => `<option value="${c.code}" ${c.code === state.code ? 'selected' : ''}>${c.flag} ${esc(c.name)} · ${c.code}</option>`).join('')}<option value="${OTHER}" ${state.code === OTHER ? 'selected' : ''}>기타 (통화 코드 입력)</option></select>`;
  const other = `<input name="fx-code" type="text" maxlength="3" inputmode="latin" autocapitalize="characters" autocomplete="off" placeholder="AED" aria-label="통화 코드" value="${esc(state.other)}" ${state.code === OTHER ? '' : 'hidden'}>`;
  const code = activeCode();
  const conv = `<div class="fx-conv"><label><span class="fx-unit">${esc(code || '—')}</span><input name="fx-foreign" type="text" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="외화 금액" value="${esc(state.foreign)}"></label><span class="fx-eq" aria-hidden="true">⇄</span><label><span>KRW</span><input name="fx-krw" type="text" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="원화 금액" value="${esc(state.krw)}"></label></div>`;
  return `<div class="fx"><div class="fx-pick">${sel}${other}</div><p class="fx-rate" role="status">${rateLine(esc)}</p>${conv}<table class="fx-table" aria-label="외화 → 원화 환산표"><tbody>${tableRows(esc)}</tbody></table><div class="entry-actions fx-actions"><button type="button" class="primary" data-ledger="fx-save">이미지로 저장</button><button type="button" class="text" data-ledger="close">닫기</button></div></div>`;
}
function rateLine(esc = esc0) {
  const code = activeCode();
  if (!state.rates) return '환율을 불러오고 있어요…';
  if (!/^[A-Z]{3}$/.test(code)) return '통화 코드 3글자를 입력해 주세요.';
  if (!hasRate(code, state.rates)) return `${esc(code)} 환율은 아직 제공되지 않아요.`;
  const unit = unitOf(code);
  return `${unit === 1 ? '1' : fmt('KRW', unit)} ${esc(code)} = ${fmtKrw(Math.round(krwPerUnit(code, state.rates, unit)))} · 기준 ${shortStamp(state.fetchedAt)}`;
}
function tableRows(esc = esc0) {
  const code = activeCode(), ok = state.rates && hasRate(code, state.rates);
  if (!ok) return STEP_MULT.map(() => '<tr><td>—</td><td class="fx-arrow" aria-hidden="true">→</td><td>—</td></tr>').join('');
  return stepRows(code, state.rates).map(r => `<tr><td>${fmtStep(r.foreign)} <small>${esc(code)}</small></td><td class="fx-arrow" aria-hidden="true">→</td><td>${fmtKrw(Math.round(r.krw))}</td></tr>`).join('');
}
function refresh() {
  if (!ui) return; const root = ui.sheet.querySelector('.fx'); if (!root) return;
  root.querySelector('.fx-rate').innerHTML = rateLine(ui.esc);
  root.querySelector('.fx-table tbody').innerHTML = tableRows(ui.esc);
  root.querySelector('.fx-unit').textContent = activeCode() || '—';
  const codeInput = root.querySelector('[name=fx-code]'); if (codeInput) codeInput.hidden = state.code !== OTHER;
  // Re-derive the foreign side from the KRW side after a currency/rate change.
  const krw = parseNum(state.krw), code = activeCode();
  if (Number.isFinite(krw) && state.krw !== '' && hasRate(code, state.rates)) { state.foreign = fmt(code, convert(krw, code, state.rates)); root.querySelector('[name=fx-foreign]').value = state.foreign; }
}
export function isOpen() { return !!ui && ui.sheet.open && !!ui.sheet.querySelector('.fx'); }
export async function open(tripLabel = '') {
  if (!ui) throw Error('환율 화면이 준비되지 않았어요.');
  const guess = guessCode(tripLabel), saved = savedCountry();
  state.code = guess || (saved && (saved === OTHER || countryOf(saved)) ? saved : 'USD');
  if (state.code === OTHER) { try { state.other = storage()?.getItem(COUNTRY_KEY + ':code') || ''; } catch {} }
  state.foreign = ''; state.krw = '';
  ui.dialog('환율', view(ui.esc)); ui.sheet.classList.add('tall');
  try { const r = await getRates(); state.rates = r.rates; state.fetchedAt = r.fetchedAt; }
  catch (e) { state.rates = null; const el = ui.sheet.querySelector('.fx-rate'); if (el) el.textContent = e.message; return; }
  refresh();
}
export async function save() {
  if (!ui || !isOpen()) return;
  const code = activeCode();
  if (!state.rates || !hasRate(code, state.rates)) { ui.notify('먼저 환율을 불러온 뒤 저장할 수 있어요.'); return; }
  const country = activeCountry(), unit = unitOf(code);
  const canvas = document.createElement('canvas');
  drawWallpaper(canvas, {country, rate: krwPerUnit(code, state.rates, unit), unit, rows: stepRows(code, state.rates), fetchedAt: state.fetchedAt});
  await downloadWallpaper(canvas, `환율_${code}_${stamp(state.fetchedAt).replace(/\./g, '')}.png`);
  ui.notify('환율 이미지를 저장했어요.');
}
export function init({dialog, sheet, notify, esc = esc0}) {
  ui = {dialog, sheet, notify, esc};
  // Delegated listeners scoped to the open sheet's fx inputs (no inline handlers — CSP).
  document.addEventListener('change', e => {
    const t = e.target; if (!(t instanceof Element) || !t.closest('#sheet .fx') || t.getAttribute('name') !== 'fx-country') return;
    state.code = t.value; rememberCountry(state.code); refresh();
    if (state.code === OTHER) sheet.querySelector('[name=fx-code]')?.focus();
  });
  document.addEventListener('input', e => {
    const t = e.target; if (!(t instanceof Element) || !t.closest('#sheet .fx')) return;
    const name = t.getAttribute('name') || '', code = activeCode();
    if (name === 'fx-code') { state.other = t.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3); if (t.value !== state.other) t.value = state.other; try { storage()?.setItem(COUNTRY_KEY + ':code', state.other); } catch {} refresh(); return; }
    if (name === 'fx-foreign') { state.foreign = t.value; const n = parseNum(t.value); const o = sheet.querySelector('[name=fx-krw]'); state.krw = t.value === '' || !Number.isFinite(n) || !hasRate(code, state.rates) ? '' : fmt('KRW', toKrw(n, code, state.rates)); if (o) o.value = state.krw; return; }
    if (name === 'fx-krw') { state.krw = t.value; const n = parseNum(t.value); const o = sheet.querySelector('[name=fx-foreign]'); state.foreign = t.value === '' || !Number.isFinite(n) || !hasRate(code, state.rates) ? '' : fmt(code, convert(n, code, state.rates)); if (o) o.value = state.foreign; }
  });
}
// Test hooks (tests/submenus.js) — state peek only.
export const _state = () => ({...state});
