// Google Sheets sync (ES module). Pure mapping/export helpers are exported for tests
// (node, mocked fetch); the browser-only part (token, toast, auto sync) lives in init().
// The OAuth access token only ever lives in memory + localStorage (≤1 h, this browser only); Supabase stores one
// record kind='sheetLink' {spreadsheetId, title, lastSyncAt, autoSync, loginHint}. Tokens are never logged.
import { GOOGLE_CLIENT_ID } from './config.js';
import { layoutRequests, COMPUTED_TITLES, BUDGET_ITEM, LEGACY_TITLES, RAW_TRIPS } from './sheets-layout.js';
export { COMPUTED_TITLES };

// userinfo.email (non-sensitive) lets us remember which Google account consented → login_hint for silent re-auth.
export const SCOPE = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email';
export const SHEET_TITLE = '돈세잠 가계부';
export const API = 'https://sheets.googleapis.com/v4/spreadsheets';
export const GIS_SRC = 'https://accounts.google.com/gsi/client';
const TOKEN_KEY = 'don:sheets-token';

const num = v => Number(v) || 0;
const str = v => String(v ?? '');
const cmp = (...keys) => (a, b) => { for (const k of keys) { const x = str(a[k]), y = str(b[k]); if (x !== y) return x < y ? -1 : 1; } return 0; };
const of = (records, kind) => records.filter(r => r.kind === kind);

// One tab per workbook sheet: header row (frozen) + rows sorted by date/month. Amounts stay numeric.
export const TABS = [
  { title: '지출', kinds: ['expense'], header: ['날짜', '구분', '카테고리', '내용', '금액', 'ID', '제외'],
    // 제외 (G) = 'Y' for rows excluded from totals (v16); appended last so A–F refs stay valid. Every SUMIFS over 지출 adds `,G:G,"<>Y"`.
    rows: R => of(R, 'expense').sort(cmp('date', 'category', 'label')).map(r => [str(r.date), r.flow === 'fixed' ? '고정' : '변동', str(r.category), str(r.label), num(r.amount), str(r.id), r.exclude === true ? 'Y' : '']) },
  { title: '수입', kinds: ['income'], header: ['날짜', '카테고리', '내용', '금액', 'ID'],
    rows: R => of(R, 'income').sort(cmp('date', 'category', 'label')).map(r => [str(r.date), str(r.category), str(r.label), num(r.amount), str(r.id)]) },
  { title: '예산', kinds: ['budget'], header: ['월', '카테고리', '금액', 'ID'],
    rows: R => of(R, 'budget').sort(cmp('month', 'category')).map(r => [str(r.month), str(r.category), num(r.amount), str(r.id)]) },
  { title: '자산', kinds: ['asset'], header: ['월', '계정', '분류', '금액', 'ID'],
    rows: R => of(R, 'asset').sort(cmp('month', 'category', 'label')).map(r => [str(r.month), str(r.label), str(r.category), num(r.amount), str(r.id)]) },
  { title: '저축·투자', kinds: ['saving', 'investment'], header: ['월', '종류', '항목', '납입액', '이자·손익', 'ID'],
    rows: R => [...of(R, 'saving'), ...of(R, 'investment')].sort(cmp('month', 'kind', 'label')).map(r => [str(r.month), r.kind === 'saving' ? '저축' : '투자', str(r.label), num(r.contribution), num(r.gain), str(r.id)]) },
  { title: RAW_TRIPS, kinds: ['trip', 'tripCost'], header: ['이름', '목적', '시작일', '항목', '카테고리', '지출자', '금액', '시점', '수단', 'ID', '공유', '일자', '제외'],
    rows: R => {
      // Shared groups (초대하기) export too; the 공유 column marks rows of a group someone else owns (Y) vs my own (N). 목적 = trip.purpose (legacy → 여행).
      // app.js hands records with payer already resolved to a display name ('나' for me), so uids never reach the sheet.
      // 시점 (사전/현장) and 수단 (현금/카드) are written resolved — a missing attribute is the default (현장 · 카드) — so 테마 예산 요약 can SUMIFS on them.
      // The budget marker row is always written as the CURRENT label (BUDGET_ITEM = 예산 설정); legacy 공동 예산/여행 예산 rows vanish on export.
      const trips = of(R, 'trip').sort(cmp('date', 'label')), out = [], purpose = t => str(t.purpose).trim() || '여행';
      for (const t of trips) {
        const shared = t.shared ? 'Y' : 'N';
        out.push([str(t.label), purpose(t), str(t.date), BUDGET_ITEM, '', '', num(t.budget), '', '', str(t.id), shared, '', '']);
        // 일자 (L) = the cost's own date (v15); 제외 (M) = 'Y' when excluded from totals (v16). Both appended last so A–K SUMIFS refs stay valid.
        for (const c of of(R, 'tripCost').filter(c => str(c.tripId) === str(t.id)).sort(cmp('date', 'category', 'label')))
          out.push([str(t.label), purpose(t), str(t.date), str(c.label), str(c.category), str(c.payer).trim() || '나', num(c.amount), c.timing === '사전' ? '사전' : '현장', c.method === '현금' ? '현금' : '카드', str(c.id), shared, str(c.date), c.exclude === true ? 'Y' : '']);
      }
      return out;
    } },
  { title: '설정', kinds: ['goal', 'assetTarget', 'template', 'goalNote', 'categoryIcon'], header: ['종류', '키', '값', 'ID'],
    rows: R => [
      ...of(R, 'goal').sort(cmp('year')).map(r => ['연말 목표자산', str(r.year), num(r.amount), str(r.id)]),
      ...of(R, 'assetTarget').sort(cmp('category')).map(r => ['목표 구성비(%)', str(r.category), num(r.percent), str(r.id)]),
      ...of(R, 'template').sort(cmp('target', 'label')).map(r => [r.target === 'income' ? '템플릿(수입)' : '템플릿(지출)', `${str(r.label)} · ${str(r.category)}`, num(r.amount), str(r.id)]),
      ...of(R, 'goalNote').sort(cmp('month')).map(r => ['이달 목표', str(r.month), str(r.text), str(r.id)]),
      ...of(R, 'categoryIcon').sort(cmp('category')).map(r => ['카테고리 아이콘', str(r.category), str(r.emoji), str(r.id)]),
    ] },
];
export const TAB_TITLES = TABS.map(t => t.title);
export const tabsFor = kind => TABS.filter(t => t.kinds.includes(kind)).map(t => t.title);
export const tabValues = (title, records) => { const t = TABS.find(x => x.title === title); return t ? [t.header, ...t.rows(records)] : null; };
const quote = title => `'${title.replace(/'/g, "''")}'`; // every A1 range is quoted — '테마 예산' contains a space
// Full export plan for the given tabs: clear each tab, then write header + rows from A1. Values go in RAW so
// dates/months stay text ("2030-05-04") — the computed tabs match them with SUMIFS text keys; numbers stay numeric.
export function exportPlan(records, titles = TAB_TITLES) {
  const tabs = titles.filter(t => TAB_TITLES.includes(t));
  return { clear: tabs.map(t => `${quote(t)}!A:Z`), data: tabs.map(t => ({ range: `${quote(t)}!A1`, values: tabValues(t, records) })) };
}
// Accepts a full docs.google.com URL or a bare spreadsheet id.
export function parseSpreadsheetId(input) {
  const s = str(input).trim();
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(s) || /^([A-Za-z0-9_-]{20,})$/.exec(s);
  return m ? m[1] : '';
}
export const sheetUrl = id => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`;

const MESSAGES = {
  401: '구글 로그인이 만료됐어요. 다시 로그인해 주세요.',
  403: '구글 시트 권한이 없어요. 시트 접근 권한을 허용했는지, 이 계정이 테스트 사용자로 등록됐는지 확인해 주세요.',
  404: '연결된 시트를 찾을 수 없어요. 시트가 삭제됐다면 연동을 해제한 뒤 다시 연결해 주세요.',
  429: '구글 시트 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
};
export const messageFor = status => MESSAGES[status] || '구글 시트 요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.';
// Sheets REST call. `fetchImpl` is injectable for tests; errors carry .status, never the token.
export async function sheetsRequest(path, { method = 'GET', body, token, fetch: fetchImpl = globalThis.fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(API + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw Error('구글 시트에 연결하지 못했어요. 네트워크를 확인해 주세요.'); }
  if (!res.ok) {
    // `detail` = Google's own error text (e.g. "Unable to parse range: '테마 예산'!A:Z") for console.warn only — never shown in the UI.
    let detail = ''; try { detail = str(await res.text()).slice(0, 300); } catch { /* ignore */ }
    const e = Error(messageFor(res.status)); e.status = res.status; e.detail = detail; throw e;
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
// Create '돈세잠 가계부' with every tab (header row frozen). Returns {spreadsheetId, title}.
export async function createSpreadsheet(opts, title = SHEET_TITLE) {
  const body = { properties: { title, locale: 'ko_KR', timeZone: 'Asia/Seoul' }, sheets: TABS.map((t, i) => ({ properties: { title: t.title, index: i, gridProperties: { frozenRowCount: 1 } } })) };
  const data = await sheetsRequest('?fields=spreadsheetId,properties.title', { ...opts, method: 'POST', body });
  return { spreadsheetId: data.spreadsheetId, title: data.properties?.title || title };
}
// Read title + existing tabs (validates access); renames a legacy raw tab (여행/공동 → 테마 예산, LEGACY_TITLES) instead of adding a duplicate,
// then adds any missing tab with a frozen header row. Legacy computed tabs (여행요약/공동요약) are deleted and rebuilt by applyLayout.
export async function ensureTabs(spreadsheetId, opts) {
  const meta = await sheetsRequest(`/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties(sheetId,title)`, opts);
  const have = new Set((meta.sheets || []).map(s => s.properties?.title));
  const renames = [];
  for (const [oldTitle, newTitle] of Object.entries(LEGACY_TITLES)) {
    if (!have.has(oldTitle) || have.has(newTitle) || !TAB_TITLES.includes(newTitle)) continue;
    const sheetId = (meta.sheets || []).find(s => s.properties?.title === oldTitle)?.properties?.sheetId;
    if (sheetId == null) continue;
    renames.push({ updateSheetProperties: { properties: { sheetId, title: newTitle }, fields: 'title' } }); have.add(newTitle);
  }
  const missing = TABS.filter(t => !have.has(t.title));
  const requests = [...renames, ...missing.map(t => ({ addSheet: { properties: { title: t.title, gridProperties: { frozenRowCount: 1 } } } }))];
  if (requests.length) await sheetsRequest(`/${encodeURIComponent(spreadsheetId)}:batchUpdate`, { ...opts, method: 'POST', body: { requests } });
  return { title: meta.properties?.title || '', added: missing.map(t => t.title), renamed: renames.map(q => q.updateSheetProperties.properties.title) };
}
// Export the given tabs: one values:batchClear, then one values:batchUpdate (RAW). Both touch cell values only — the
// basic filter / hidden flag / formats set by applyLayout survive, so auto-sync never resets the user's month/trip filter.
export async function pushTabs(spreadsheetId, records, titles, opts) {
  const plan = exportPlan(records, titles);
  if (!plan.data.length) return plan;
  const base = `/${encodeURIComponent(spreadsheetId)}/values`;
  await sheetsRequest(`${base}:batchClear`, { ...opts, method: 'POST', body: { ranges: plan.clear } });
  await sheetsRequest(`${base}:batchUpdate`, { ...opts, method: 'POST', body: { valueInputOption: 'RAW', data: plan.data } });
  return plan;
}
// Auto-sync write with self-healing tabs. `known` caches the tab titles confirmed to exist for `spreadsheetId` (one
// spreadsheets.get per session, not per save). A tab we never confirmed → ensureTabs first (idempotent; renames a legacy
// 여행/공동 tab, adds missing ones). A 400 on a confirmed tab means the cache is stale (user deleted/renamed a tab) → re-check
// once and retry the write once. Root cause this fixes: the raw tab was renamed 여행 → 공동 (now 테마 예산) in the app, but only link /
// full export ran ensureTabs, so on an already-linked sheet every values:batchClear on the renamed tab returned 400.
export async function syncTabs(spreadsheetId, records, titles, opts, known = { id: '', tabs: new Set() }) {
  const confirm = async () => { const info = await ensureTabs(spreadsheetId, opts); known.id = spreadsheetId; known.tabs = new Set(TAB_TITLES); return info; };
  let ensured = false;
  if (known.id !== spreadsheetId || titles.some(t => !known.tabs.has(t))) { await confirm(); ensured = true; }
  try { return await pushTabs(spreadsheetId, records, titles, opts); }
  catch (e) {
    if (e.status !== 400 || ensured) throw e;
    known.tabs.clear(); await confirm();
    return pushTabs(spreadsheetId, records, titles, opts);
  }
}
// Computed tabs (월별요약 · 자산현황 · 변동지출분석 · 테마 예산 요약) + raw tab styling (month/trip filters, hidden 자산·저축·투자, tab order), in one batchUpdate. Reads the current
// {title, sheetId} list first so a previous export's computed tabs are deleted and rebuilt (charts included).
export async function applyLayout(spreadsheetId, records, opts, now = new Date()) {
  const meta = await sheetsRequest(`/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`, opts);
  const sheets = (meta.sheets || []).map(s => ({ title: s.properties?.title, sheetId: s.properties?.sheetId }));
  const rawColumns = Object.fromEntries(TABS.map(t => [t.title, t.header.length]));
  const requests = layoutRequests({ sheets, records, rawColumns, now });
  await sheetsRequest(`/${encodeURIComponent(spreadsheetId)}:batchUpdate`, { ...opts, method: 'POST', body: { requests } });
  return requests.length;
}
// Full export = make sure the raw tabs exist → write their rows → rebuild the computed tabs.
export async function fullExport(spreadsheetId, records, opts) {
  const info = await ensureTabs(spreadsheetId, opts);
  await pushTabs(spreadsheetId, records, TAB_TITLES, opts);
  const layout = await applyLayout(spreadsheetId, records, opts);
  return { ...info, layout };
}

// ---------------------------------------------------------------------------------------------
// Browser runtime: token (GIS token model), settings panel, actions, toast, debounced auto sync.
const state = { ctx: null, token: null, busy: '', gisFailed: false, pending: new Set(), timer: 0, toast: null, toastKind: '', gisSrc: GIS_SRC, tokenClient: null, loginToasted: false, silentFailed: false,
  // `needLogin` = a sync is waiting for an interactive Google login (set when the silent path cannot deliver a token; the
  // toast and the 설정 panel show the same 로그인 button, cleared when a token lands). `env` = runtime detection, overridable in tests.
  needLogin: false, env: null, resume: null,
  // Auto-sync retry queue: `known` = tabs confirmed to exist in the linked sheet (per session), `failures` = consecutive
  // flush failures (backoff index), `retryTimer` = the scheduled retry, `exhausted` = every retry failed → manual 다시 시도.
  known: { id: '', tabs: new Set() }, failures: 0, retryTimer: 0, exhausted: false, backoff: [2000, 5000, 15000] };
// ---- OAuth redirect flow (installed PWA / in-app browsers) -----------------------------------------------------------
// GIS's token model always opens a popup window — even the "silent" prompt:'' request — and relies on window.opener to hand
// the token back. In a standalone PWA or a webview there is no opener: the popup becomes a top-level navigation, Google cannot
// post the token back and lands on its sign-in help page (the Android first-save bug). In those environments every
// interactive login goes through the OAuth2 implicit REDIRECT flow instead (this page → accounts.google.com → back here with
// #access_token), and the silent GIS attempt is skipped entirely. The redirect only ever starts from the 로그인 button.
export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const OAUTH_STATE_KEY = 'don:sheets-oauth-state', OAUTH_RESUME_KEY = 'don:sheets-oauth-resume';
// Standalone = installed PWA (display-mode standalone / iOS navigator.standalone); webview = Android WebView ('wv') and the
// common in-app browsers. Pure given {matchMedia, navigator} so tests can inject either.
export function detectStandalone({ matchMedia, navigator: nav } = globalThis) {
  try {
    if (typeof matchMedia === 'function' && ['standalone', 'fullscreen', 'minimal-ui'].some(m => matchMedia(`(display-mode: ${m})`)?.matches)) return true;
  } catch { /* ignore */ }
  if (nav?.standalone === true) return true;
  const ua = str(nav?.userAgent);
  return /; wv\)|\bwv\b/.test(ua) || /FBAN|FBAV|Instagram|KAKAOTALK|NAVER\(inapp|Line\/|DaumApps|Whale\/.*Mobile.*inapp/i.test(ua);
}
function env() {
  if (!state.env) state.env = { standalone: detectStandalone(), navigate: url => { location.assign(url); } };
  return state.env;
}
const usesRedirect = () => !!env().standalone;
// Pure: the implicit-flow authorization URL. `redirectUri` must be registered on the OAuth client (Authorized redirect URIs).
export function redirectUrl({ clientId = GOOGLE_CLIENT_ID, redirectUri, state: nonce, hint = '', scope = SCOPE } = {}) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'token', scope, include_granted_scopes: 'true', prompt: 'select_account', state: nonce });
  if (hint) q.set('login_hint', hint);
  return `${AUTH_URL}?${q}`;
}
// Pure: parse Google's return hash. Returns {token:{access_token,expires_at}} when the hash carries a token AND its state
// equals `expected` (our nonce from sessionStorage), {error} for a Google error with a matching state, null otherwise —
// so a Supabase OAuth return (#access_token without our nonce) or a stray hash is never consumed here.
export function parseRedirectHash(hash, expected, at = Date.now()) {
  const h = str(hash).replace(/^#/, ''); if (!h || !expected) return null;
  const p = new URLSearchParams(h);
  if (p.get('state') !== expected) return null;
  if (p.get('error')) return { error: p.get('error') };
  const access_token = p.get('access_token'); if (!access_token) return null;
  return { token: { access_token, expires_at: at + (Number(p.get('expires_in')) || 3600) * 1000 } };
}
const nonce = () => { try { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); } catch { return String(Math.random()).slice(2) + String(Date.now()); } };
const redirectUri = () => location.origin + location.pathname;
// Start the redirect flow (interactive only, from a click): remember the nonce + what to resume (pending tabs / intent), then
// navigate. The returned promise never settles here — the page is about to unload; consumeRedirect() finishes the job on boot.
function startRedirect(hint, resume) {
  const st = nonce();
  try { sessionStorage.setItem(OAUTH_STATE_KEY, st); sessionStorage.setItem(OAUTH_RESUME_KEY, JSON.stringify(resume || { intent: 'flush', tabs: [...state.pending] })); } catch { /* ignore */ }
  env().navigate(redirectUrl({ redirectUri: redirectUri(), state: st, hint }));
  return new Promise(() => {});
}
// Boot: consume Google's return hash when (and only when) its state matches our nonce; strip the hash; store the token; keep
// the resume intent for resumeAfterRedirect(). Called from init() — before app.js reads the URL for Supabase/join params.
export function consumeRedirect(hash = location.hash) {
  let expected = ''; try { expected = sessionStorage.getItem(OAUTH_STATE_KEY) || ''; } catch { /* ignore */ }
  const r = parseRedirectHash(hash, expected);
  if (!r) return null;
  try { sessionStorage.removeItem(OAUTH_STATE_KEY); } catch { /* ignore */ }
  let resume = null; try { resume = JSON.parse(sessionStorage.getItem(OAUTH_RESUME_KEY) || 'null'); sessionStorage.removeItem(OAUTH_RESUME_KEY); } catch { /* ignore */ }
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
  if (r.error) { state.resume = { intent: 'error', error: r.error }; return r; }
  storeToken(r.token); state.silentFailed = false; state.needLogin = false;
  for (const t of resume?.tabs || []) if (TAB_TITLES.includes(t)) state.pending.add(t);
  state.resume = resume || { intent: 'flush', tabs: [] };
  return r;
}
// After the redirect brought us back with a token: once app.js has loaded the records ('don:ready'), finish what the click
// started — flush the queued tabs, or continue 연동 / 기존 시트 연결 / 전체 내보내기. Runs at most once.
async function resumeAfterRedirect() {
  const c = state.ctx, r = state.resume; state.resume = null; if (!c || !r) return;
  try {
    if (r.intent === 'error') { c.notify(r.error === 'access_denied' ? '구글 로그인이 취소됐어요.' : '구글 로그인을 완료하지 못했어요.'); return; }
    const token = validToken(); if (!token) return;
    rememberHint({ access_token: token }).catch(() => {});
    if (r.intent === 'connect') { if (!link()) await connect(); return; }
    if (r.intent === 'link') { if (!link()) await linkExisting(r.input); return; }
    if (r.intent === 'export') { if (await exportAll(true)) c.notify('구글 시트에 전체 내보내기를 마쳤어요.'); return; }
    if (state.pending.size) { await flush(true); if (!state.pending.size) c.notify('구글 시트에 반영했어요.'); }
    else c.notify('구글 시트에 로그인했어요.');
  } catch (e) { fail(e); }
}
const esc = v => str(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => Date.now();
function loadToken() {
  if (state.token) return state.token;
  try { const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || 'null'); if (t?.access_token && t.expires_at > now() + 30000) state.token = t; } catch { /* ignore */ }
  return state.token;
}
function storeToken(t) { state.token = t; try { sessionStorage.removeItem(TOKEN_KEY); if (t) localStorage.setItem(TOKEN_KEY, JSON.stringify(t)); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } }
export function validToken() { const t = loadToken(); return t && t.expires_at > now() + 30000 ? t.access_token : null; }
export function reset() { storeToken(null); state.pending.clear(); clearTimeout(state.timer); clearRetry(); hideToast(); state.loginToasted = false; state.silentFailed = false; state.needLogin = false; state.resume = null; state.known = { id: '', tabs: new Set() }; }
function clearRetry() { clearTimeout(state.retryTimer); state.retryTimer = 0; state.failures = 0; state.exhausted = false; }
// Load the GIS script on first use only (the app never talks to Google until the user asks).
function loadGis() {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const fail = () => { state.gisFailed = true; reject(Error('구글 로그인 스크립트를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.')); };
    const old = document.querySelector('script[data-gis]'); if (old) old.remove();
    const s = document.createElement('script'); s.src = state.gisSrc; s.async = true; s.dataset.gis = '1';
    s.onload = () => globalThis.google?.accounts?.oauth2 ? (state.gisFailed = false, resolve()) : fail();
    s.onerror = fail; document.head.appendChild(s);
  });
}
// Token request. `silent` = GIS prompt:'' + login_hint (the Google account that consented at link time): with an existing
// consent Google auto-selects that account and the popup closes by itself. Even this "silent" request opens a popup window,
// so it is only ever attempted in a normal browser (never in a standalone PWA / webview, where usesRedirect() is true).
// Interactive requests use the GIS popup in a normal browser and the redirect flow (startRedirect) in standalone mode;
// `resume` tells the post-redirect boot what the click wanted. Both paths store the token (memory + localStorage).
async function requestToken({ silent = false, hint = link()?.loginHint || '', resume = null } = {}) {
  if (!silent && usesRedirect()) return startRedirect(hint, resume);
  if (silent && usesRedirect()) throw Error('silent');
  await loadGis();
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err, token) => { if (settled) return; settled = true; clearTimeout(watchdog); err ? reject(err) : resolve(token); };
    const done = resp => {
      if (!resp?.access_token) return finish(Error(silent ? 'silent' : '구글 로그인이 취소됐어요.'));
      storeToken({ access_token: resp.access_token, expires_at: now() + (Number(resp.expires_in) || 3600) * 1000 });
      state.silentFailed = false; state.needLogin = false;
      rememberHint(resp).catch(() => {});
      finish(null, resp.access_token);
    };
    // Safety net: a request that never calls back (popup left open and forgotten) must not hang the sync queue forever.
    const watchdog = setTimeout(() => finish(Error(silent ? 'silent' : '구글 로그인을 완료하지 못했어요.')), 90000);
    try {
      const cfg = { client_id: GOOGLE_CLIENT_ID, scope: SCOPE, callback: done, error_callback: e => finish(Error(silent ? 'silent' : e?.type === 'popup_closed' ? '구글 로그인 창이 닫혔어요.' : '구글 로그인을 완료하지 못했어요.')) };
      if (hint) cfg.login_hint = hint;
      state.tokenClient = globalThis.google.accounts.oauth2.initTokenClient(cfg);
      state.tokenClient.requestAccessToken({ prompt: '' });
    } catch { finish(Error(silent ? 'silent' : '구글 로그인을 시작하지 못했어요.')); }
  });
}
// After a consent, keep the Google account email (login_hint) in the sheetLink record so later sessions can get a
// token silently. Looked up from the userinfo endpoint with the token we just got; failures are harmless.
async function rememberHint(resp) {
  const l = link(); if (!l || l.loginHint) return;
  let email = resp?.login_hint || '';
  if (!email) {
    try {
      const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + resp.access_token } });
      if (r.ok) email = (await r.json())?.email || '';
    } catch { /* ignore */ }
  }
  if (email && link() && !link().loginHint) await saveLink({ loginHint: email }, link().id);
}
// Auto-sync policy: silent only. With a stored login_hint (and not in standalone mode) try the hinted GIS request once per
// session; otherwise, or when it fails, return null and mark `needLogin` — the caller shows the one-per-session toast whose
// 로그인 button is the ONLY place an interactive prompt (popup or redirect) can start. `interactive` is true only inside a
// user click (연동 / 내보내기 / 로그인 / 다시 시도). `resume` is carried into the redirect flow.
async function getToken(interactive, resume = null) {
  const t = validToken(); if (t) return t;
  const hint = link()?.loginHint || '';
  if (hint && !state.silentFailed && !usesRedirect()) {
    try { return await requestToken({ silent: true, hint }); }
    catch { state.silentFailed = true; }
  }
  if (!interactive) { state.needLogin = true; return null; }
  return requestToken({ silent: false, hint, resume });
}
// Newest link wins (legacy accounts may hold several sheetLink rows from the pre-paging bug).
const link = () => { const all = state.ctx?.records().filter(r => r.kind === 'sheetLink') || []; return all.length ? all.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a)) : null; };
function fmtTime(iso) { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
// Settings panel markup (pure: uses the records only, so it renders even when GIS is unreachable).
export function panel({ records, btn, panel: wrap, esc: e = esc }) {
  const l = records.find(r => r.kind === 'sheetLink');
  const busy = state.busy ? `<p class="sheets-status" role="status">${e(state.busy)}</p>` : '';
  if (!l) {
    const warn = state.gisFailed ? `<p class="sheets-warn">구글 로그인 스크립트를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.</p>` : '';
    return wrap('구글 시트 연동', `<p class="muted">내 구글 드라이브에 시트를 만들어 내보내고, 돈세잠은 시트 주소만 기억해요.</p>${warn}${busy}<div class="sheets-actions">${btn('sheets-connect', '구글 계정으로 연동', 'primary')}${btn('sheets-link-existing', '기존 시트 연결', 'text')}</div>`);
  }
  const auto = l.autoSync !== false;
  const meta = `<div class="sheets-link"><a href="${e(sheetUrl(l.spreadsheetId))}" target="_blank" rel="noopener noreferrer">${e(l.title || SHEET_TITLE)} ↗</a><small>${l.lastSyncAt ? `마지막 동기화 · ${e(fmtTime(l.lastSyncAt))}` : '아직 내보내지 않았어요'}</small></div>`;
  const toggle = `<button type="button" class="toggle" role="switch" aria-checked="${auto}" data-ledger="sheets-autosync" data-value="${auto ? 'off' : 'on'}"><span class="knob"></span>자동 동기화 ${auto ? '켜짐' : '꺼짐'}</button>`;
  // Pending changes that failed to sync: state the fact and offer a manual retry (same path the toast button takes).
  const stuck = state.pending.size && (state.exhausted || state.failures) ? `<p class="sheets-warn sheets-stuck">미반영 변경 있음 · 시트에 아직 반영되지 않은 변경이 있어요.</p>` : '';
  // Waiting for a Google login (silent token unavailable): same state as the toast, same 로그인 button (interactive inside the click).
  const needLogin = state.needLogin && !validToken() ? `<p class="sheets-warn sheets-login">구글 시트 로그인이 필요해요${state.pending.size ? ' · 변경 내역이 로그인 뒤 반영돼요' : ''}</p>` : '';
  const login = needLogin ? btn('sheets-sync-now', '로그인', 'primary') : '';
  const retry = stuck && !login ? btn('sheets-retry', '다시 시도', 'primary') : '';
  return wrap('구글 시트 연동', meta + busy + needLogin + stuck + `<div class="sheets-actions">${login}${retry}<a class="${retry || login ? 'text' : 'primary'} sheets-open" href="${e(sheetUrl(l.spreadsheetId))}" target="_blank" rel="noopener noreferrer">시트 확인하기 ↗</a>${btn('sheets-export', '지금 전체 내보내기', 'text')}${toggle}${btn('sheets-unlink', '연동 해제', 'text danger')}</div><p class="muted">변경 내역은 ${auto ? '3초 뒤 자동으로' : '전체 내보내기 때'} 시트에 반영돼요.</p>`);
}
function setBusy(text) { state.busy = text; state.ctx?.render(); }
// Non-blocking toast with an action button (used when a sync needs a Google login click).
function toast(text, action, label, kind = action || text) {
  hideToast();
  const el = document.createElement('div'); el.id = 'sheets-toast'; el.setAttribute('role', 'status');
  // When there is an action, tapping the text itself triggers it too (the toast is small on a phone).
  el.innerHTML = `<span${action ? ` data-ledger="${action}" role="button"` : ''}>${esc(text)}</span>${action ? `<button type="button" class="primary" data-ledger="${action}">${esc(label)}</button>` : ''}<button type="button" class="text" data-ledger="sheets-toast-close" aria-label="닫기">✕</button>`;
  document.body.appendChild(el); state.toast = el; state.toastKind = kind;
}
function hideToast() { state.toast?.remove(); state.toast = null; state.toastKind = ''; }
async function withToken(interactive, fn, resume = null) {
  let token = await getToken(interactive, resume);
  if (!token) return null;
  try { return await fn(token); }
  catch (e) {
    if (e.status === 401) { storeToken(null); state.silentFailed = false; token = await getToken(interactive, resume); if (token) return fn(token); return null; }
    throw e;
  }
}
// One non-blocking login toast per session: a change made without a usable Google session must not nag on every edit.
// The dirty tabs stay queued; the button (or the 설정 panel's 로그인) runs the interactive request inside that click.
function loginToast() {
  state.needLogin = true;
  if (state.loginToasted) return;
  state.loginToasted = true;
  toast('구글 시트 로그인이 필요해요', 'sheets-sync-now', '로그인');
  state.ctx?.render();
}
function fail(e) {
  const c = state.ctx; if (!c) return;
  if (e.status === 404 && link()) toast(e.message, 'sheets-unlink', '연동 해제');
  else c.notify(e.message);
}
async function saveLink(data, id) { const c = state.ctx; return id == null ? c.quiet({ kind: 'sheetLink', autoSync: true, ...data }) : c.quiet({ ...link(), ...data, kind: 'sheetLink' }, id); }
async function exportAll(interactive = true) {
  const c = state.ctx, l = link(); if (!l) throw Error('먼저 구글 시트를 연동해 주세요.');
  setBusy('전체 내보내기 중…');
  try {
    const r = await withToken(interactive, token => fullExport(l.spreadsheetId, c.records(), { token }), { intent: 'export' });
    if (!r) return false;
    state.pending.clear();
    await saveLink({ lastSyncAt: new Date().toISOString() }, l.id);
    return true;
  } finally { setBusy(''); }
}
async function connect() {
  const c = state.ctx; if (link()) return;
  setBusy('구글 시트를 만드는 중…');
  try {
    const token = validToken() || await requestToken({ silent: false, resume: { intent: 'connect' } });
    const made = await createSpreadsheet({ token });
    await saveLink({ spreadsheetId: made.spreadsheetId, title: made.title, lastSyncAt: null });
    rememberHint({ access_token: token }).catch(() => {});
    setBusy('내역을 내보내는 중…');
    const l = link(); await pushTabs(l.spreadsheetId, c.records(), TAB_TITLES, { token });
    setBusy('요약 탭과 차트를 만드는 중…');
    await applyLayout(l.spreadsheetId, c.records(), { token });
    await saveLink({ lastSyncAt: new Date().toISOString() }, l.id);
    c.notify('구글 시트를 만들고 내역과 요약 탭을 내보냈어요.');
  } finally { setBusy(''); }
}
// '기존 시트 연결': validate by reading the title, add missing tabs, save link, full export.
export async function linkExisting(input) {
  const c = state.ctx, id = parseSpreadsheetId(input);
  if (!id) throw Error('시트 주소나 ID를 확인해 주세요.');
  if (link()) throw Error('이미 연동된 시트가 있어요. 먼저 연동을 해제해 주세요.');
  setBusy('시트를 확인하는 중…');
  try {
    const token = validToken() || await requestToken({ silent: false, resume: { intent: 'link', input: id } });
    const info = await ensureTabs(id, { token });
    await saveLink({ spreadsheetId: id, title: info.title || SHEET_TITLE, lastSyncAt: null });
    rememberHint({ access_token: token }).catch(() => {});
    const l = link(); await pushTabs(id, c.records(), TAB_TITLES, { token });
    setBusy('요약 탭과 차트를 만드는 중…');
    await applyLayout(id, c.records(), { token });
    await saveLink({ lastSyncAt: new Date().toISOString() }, l.id);
    c.notify(`'${info.title}' 시트에 연결하고 내역을 내보냈어요.`);
  } finally { setBusy(''); }
}
export async function act(action, value) {
  const c = state.ctx; if (!c) return;
  switch (action) {
    case 'sheets-connect': try { await connect(); } catch (e) { c.render(); fail(e); } return;
    case 'sheets-link-existing': return c.dialog('기존 시트 연결', `<form id="ledger-sheet-link"><p class="hint">시트 주소(URL)나 ID를 넣으면 탭을 만들고 내보내기 때 덮어써요.</p><label>시트 주소 또는 ID<input name="sheet" type="text" required autocomplete="off" placeholder="https://docs.google.com/spreadsheets/d/…"></label><p class="error" role="alert"></p><button class="primary">연결하고 내보내기</button></form>`);
    case 'sheets-export': try { if (await exportAll(true)) c.notify('구글 시트에 전체 내보내기를 마쳤어요.'); } catch (e) { fail(e); } return;
    // 로그인 (toast / 설정 panel): the ONLY entry to an interactive Google prompt for auto-sync — popup in a browser, redirect in a
    // standalone PWA (the queue is carried across the redirect). With a token in hand, flush the queued tabs; nothing queued → full export.
    case 'sheets-sync-now': {
      hideToast(); state.silentFailed = false;
      try {
        const token = await getToken(true, { intent: 'flush', tabs: [...state.pending] });
        if (!token) return;
        state.needLogin = false; c.render();
        if (state.pending.size) { await flush(true); if (!state.pending.size) c.notify('구글 시트에 반영했어요.'); }
        else if (await exportAll(true)) c.notify('구글 시트에 반영했어요.');
      } catch (e) { fail(e); }
      return;
    }
    case 'sheets-unlink': { const l = link(); hideToast(); if (!l) return; if (!confirm('구글 시트 연동을 해제할까요? 시트 자체는 삭제되지 않아요.')) return; state.pending.clear(); clearTimeout(state.timer); clearRetry(); state.known = { id: '', tabs: new Set() }; await c.remove(l.id); c.notify('구글 시트 연동을 해제했어요.'); return; }
    // Manual retry (failure toast or the 설정 panel): inside the user's click, so an expired Google session may prompt.
    case 'sheets-retry': { hideToast(); clearTimeout(state.retryTimer); state.retryTimer = 0; state.silentFailed = false; if (!state.pending.size) { clearRetry(); c.render(); c.notify('반영할 변경이 없어요.'); return; } try { await flush(true); } catch (e) { return syncFailed(e); } if (!state.pending.size) c.notify('구글 시트에 반영했어요.'); return; }
    case 'sheets-autosync': { const l = link(); if (!l) return; await saveLink({ autoSync: value === 'on' }, l.id); c.notify(value === 'on' ? '자동 동기화를 켰어요.' : '자동 동기화를 꺼뒀어요.'); return; }
    case 'sheets-toast-close': return hideToast();
  }
}
// Auto sync: app.js dispatches 'don:changed' {detail:{kind}} after every save/remove/batch; we debounce 3 s and
// re-export only the affected tabs. Without a valid token we never pop a login window — a toast offers it instead.
function schedule() { clearTimeout(state.timer); state.timer = setTimeout(() => flush().catch(syncFailed), 3000); }
// One flush attempt for the dirty tabs. `interactive` only for a user click (manual 다시 시도) — a timer may never pop a
// Google window. Missing/renamed tabs heal via syncTabs; a 401 is re-acquired silently inside withToken (one retry).
export async function flush(interactive = false) {
  const c = state.ctx, l = link();
  clearTimeout(state.retryTimer); state.retryTimer = 0;
  if (!c || !l || l.autoSync === false || !state.pending.size) return;
  if (state.busy) { schedule(); return; }
  const tabs = [...state.pending];
  let r;
  try { r = await withToken(interactive, token => syncTabs(l.spreadsheetId, c.records(), tabs, { token }, state.known)); }
  catch (e) { syncFailed(e); return; }
  if (!r) { loginToast(); return; }
  for (const t of tabs) state.pending.delete(t);
  const syncToast = ['sheets-retry', '시트 동기화를 재시도하고 있어요…'].includes(state.toastKind);
  const hadTrouble = state.failures > 0 || state.exhausted || syncToast;
  clearRetry();
  if (hadTrouble) { if (syncToast) hideToast(); c.render(); }
  await saveLink({ lastSyncAt: new Date().toISOString() }, l.id);
}
// Failure policy: 404 → the link is dead (연동 해제 toast); 403 → a permission message the user must act on; anything else
// (400 after self-heal, 429, 5xx, network) → keep the dirty tabs and retry with backoff 2 s → 5 s → 15 s. UI: silent on the
// first failure, ONE '재시도하고 있어요' toast from the 2nd, and after the last retry '시트 동기화 실패 · 다시 시도'
// (tap = retry). The HTTP status and Google's message go to console.warn only. The next save also re-runs the sync.
function syncFailed(e) {
  const c = state.ctx; if (!c) return;
  console.warn('[sheets] sync failed', e?.status || '', e?.detail || e?.message || e);
  if (e?.status === 404 && link()) { toast(e.message, 'sheets-unlink', '연동 해제'); return; }
  if (e?.status === 403) { state.exhausted = true; c.notify(e.message); c.render(); return; }
  state.failures++;
  const delay = state.backoff[state.failures - 1];
  if (delay == null) { state.exhausted = true; toast('시트 동기화 실패 · 다시 시도', 'sheets-retry', '다시 시도'); c.render(); return; }
  if (state.failures >= 2 && state.toastKind !== '시트 동기화를 재시도하고 있어요…') toast('시트 동기화를 재시도하고 있어요…');
  state.retryTimer = setTimeout(() => flush().catch(syncFailed), delay);
}
export function onChanged(kind) {
  if (kind === 'sheetLink') return;
  const l = link(); if (!l || l.autoSync === false) return;
  const tabs = tabsFor(kind); if (!tabs.length) return;
  for (const t of tabs) state.pending.add(t);
  // A new write restarts a stalled queue (fresh backoff cycle); a pending retry timer is folded into the 3 s debounce.
  if (state.exhausted) clearRetry(); else if (state.retryTimer) { clearTimeout(state.retryTimer); state.retryTimer = 0; }
  // Ask for the token now, while the user's click is still a fresh activation (popups are blocked from a timer) — SILENT only:
  // the hinted GIS request in a normal browser; no hint, silent already failed, or standalone PWA → just the once-per-session
  // toast (and the 설정 panel's 로그인). Nothing here may open an interactive Google prompt.
  if (!validToken() && !state.busy) { if (l.loginHint && !state.silentFailed && !usesRedirect()) getToken(false).then(t => { if (!t) loginToast(); }).catch(() => {}); else loginToast(); }
  schedule();
}
// ctx: {records(), quiet(payload,id) (save without a full reload), remove(id), notify, dialog, render}
export function init(ctx) {
  state.ctx = ctx;
  window.addEventListener('don:changed', e => onChanged(e.detail?.kind));
  // Returning from the OAuth redirect (standalone PWA): take the token out of the hash now, finish the click once the records are in.
  try { consumeRedirect(); } catch { /* ignore */ }
  if (state.resume) window.addEventListener('don:ready', () => { resumeAfterRedirect().catch(() => {}); }, { once: true });
  // Test/diagnostic hooks only; nothing here exposes the token.
  window.donSheets = { get pending() { return [...state.pending]; }, set gisSrc(v) { state.gisSrc = v; }, get gisFailed() { return state.gisFailed; }, get loginToasted() { return state.loginToasted; }, get silentFailed() { return state.silentFailed; },
    get failures() { return state.failures; }, get exhausted() { return state.exhausted; }, get retryScheduled() { return !!state.retryTimer; }, get knownTabs() { return [...state.known.tabs]; }, set backoff(v) { state.backoff = v; }, get toastKind() { return state.toastKind; },
    get needLogin() { return state.needLogin; }, get env() { return env(); }, set env(v) { state.env = v ? { ...env(), ...v } : null; }, get resume() { return state.resume; }, resumeAfterRedirect,
    tabsFor, exportPlan, parseSpreadsheetId, flush, getToken };
}
