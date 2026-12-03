// Google Sheets sync (ES module). Pure mapping/export helpers are exported for tests
// (node, mocked fetch); the browser-only part (token, toast, auto sync) lives in init().
// The OAuth access token only ever lives in memory + sessionStorage; Supabase stores one
// record kind='sheetLink' {spreadsheetId, title, lastSyncAt, autoSync}. Tokens are never logged.
import { GOOGLE_CLIENT_ID } from './config.js';
import { layoutRequests, COMPUTED_TITLES } from './sheets-layout.js';
export { COMPUTED_TITLES };

export const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
export const SHEET_TITLE = '돈세잼 가계부';
export const API = 'https://sheets.googleapis.com/v4/spreadsheets';
export const GIS_SRC = 'https://accounts.google.com/gsi/client';
const TOKEN_KEY = 'don:sheets-token';

const num = v => Number(v) || 0;
const str = v => String(v ?? '');
const cmp = (...keys) => (a, b) => { for (const k of keys) { const x = str(a[k]), y = str(b[k]); if (x !== y) return x < y ? -1 : 1; } return 0; };
const of = (records, kind) => records.filter(r => r.kind === kind);

// One tab per workbook sheet: header row (frozen) + rows sorted by date/month. Amounts stay numeric.
export const TABS = [
  { title: '지출', kinds: ['expense'], header: ['날짜', '구분', '카테고리', '내용', '금액', 'ID'],
    rows: R => of(R, 'expense').sort(cmp('date', 'category', 'label')).map(r => [str(r.date), r.flow === 'fixed' ? '고정' : '변동', str(r.category), str(r.label), num(r.amount), str(r.id)]) },
  { title: '수입', kinds: ['income'], header: ['날짜', '카테고리', '내용', '금액', 'ID'],
    rows: R => of(R, 'income').sort(cmp('date', 'category', 'label')).map(r => [str(r.date), str(r.category), str(r.label), num(r.amount), str(r.id)]) },
  { title: '예산', kinds: ['budget'], header: ['월', '카테고리', '금액', 'ID'],
    rows: R => of(R, 'budget').sort(cmp('month', 'category')).map(r => [str(r.month), str(r.category), num(r.amount), str(r.id)]) },
  { title: '자산', kinds: ['asset'], header: ['월', '계정', '분류', '금액', 'ID'],
    rows: R => of(R, 'asset').sort(cmp('month', 'category', 'label')).map(r => [str(r.month), str(r.label), str(r.category), num(r.amount), str(r.id)]) },
  { title: '저축·투자', kinds: ['saving', 'investment'], header: ['월', '종류', '항목', '납입액', '이자·손익', 'ID'],
    rows: R => [...of(R, 'saving'), ...of(R, 'investment')].sort(cmp('month', 'kind', 'label')).map(r => [str(r.month), r.kind === 'saving' ? '저축' : '투자', str(r.label), num(r.contribution), num(r.gain), str(r.id)]) },
  { title: '여행', kinds: ['trip', 'tripCost'], header: ['여행', '출발일', '항목', '카테고리', '지출자', '금액', 'ID'],
    rows: R => {
      const trips = of(R, 'trip').sort(cmp('date', 'label')), out = [];
      for (const t of trips) {
        out.push([str(t.label), str(t.date), '여행 예산', '', '', num(t.budget), str(t.id)]);
        for (const c of of(R, 'tripCost').filter(c => str(c.tripId) === str(t.id)).sort(cmp('category', 'label')))
          out.push([str(t.label), str(t.date), str(c.label), str(c.category), str(c.payer).trim() || '나', num(c.amount), str(c.id)]);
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
const quote = title => `'${title.replace(/'/g, "''")}'`;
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
  if (!res.ok) { const e = Error(messageFor(res.status)); e.status = res.status; throw e; }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
// Create '돈세잼 가계부' with every tab (header row frozen). Returns {spreadsheetId, title}.
export async function createSpreadsheet(opts, title = SHEET_TITLE) {
  const body = { properties: { title, locale: 'ko_KR', timeZone: 'Asia/Seoul' }, sheets: TABS.map((t, i) => ({ properties: { title: t.title, index: i, gridProperties: { frozenRowCount: 1 } } })) };
  const data = await sheetsRequest('?fields=spreadsheetId,properties.title', { ...opts, method: 'POST', body });
  return { spreadsheetId: data.spreadsheetId, title: data.properties?.title || title };
}
// Read title + existing tabs (validates access); adds any missing tab with a frozen header row.
export async function ensureTabs(spreadsheetId, opts) {
  const meta = await sheetsRequest(`/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties.title`, opts);
  const have = new Set((meta.sheets || []).map(s => s.properties?.title));
  const missing = TABS.filter(t => !have.has(t.title));
  if (missing.length) await sheetsRequest(`/${encodeURIComponent(spreadsheetId)}:batchUpdate`, { ...opts, method: 'POST', body: { requests: missing.map(t => ({ addSheet: { properties: { title: t.title, gridProperties: { frozenRowCount: 1 } } } })) } });
  return { title: meta.properties?.title || '', added: missing.map(t => t.title) };
}
// Export the given tabs: one batchClear, then one batchUpdate (RAW).
export async function pushTabs(spreadsheetId, records, titles, opts) {
  const plan = exportPlan(records, titles);
  if (!plan.data.length) return plan;
  const base = `/${encodeURIComponent(spreadsheetId)}/values`;
  await sheetsRequest(`${base}:batchClear`, { ...opts, method: 'POST', body: { ranges: plan.clear } });
  await sheetsRequest(`${base}:batchUpdate`, { ...opts, method: 'POST', body: { valueInputOption: 'RAW', data: plan.data } });
  return plan;
}
// Computed tabs (월별요약 · 자산현황 · 변동지출분석) + raw tab styling, in one batchUpdate. Reads the current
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
const state = { ctx: null, token: null, busy: '', gisFailed: false, pending: new Set(), timer: 0, toast: null, gisSrc: GIS_SRC, tokenClient: null };
const esc = v => str(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => Date.now();
function loadToken() {
  if (state.token) return state.token;
  try { const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null'); if (t?.access_token && t.expires_at > now() + 30000) state.token = t; } catch { /* ignore */ }
  return state.token;
}
function storeToken(t) { state.token = t; try { if (t) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(t)); else sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } }
export function validToken() { const t = loadToken(); return t && t.expires_at > now() + 30000 ? t.access_token : null; }
export function reset() { storeToken(null); state.pending.clear(); clearTimeout(state.timer); hideToast(); }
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
// Interactive token request (opens Google's popup); must be triggered from a user gesture.
async function requestToken() {
  await loadGis();
  return new Promise((resolve, reject) => {
    const done = resp => {
      if (!resp?.access_token) return reject(Error('구글 로그인이 취소됐어요.'));
      storeToken({ access_token: resp.access_token, expires_at: now() + (Number(resp.expires_in) || 3600) * 1000 });
      resolve(resp.access_token);
    };
    try {
      state.tokenClient = globalThis.google.accounts.oauth2.initTokenClient({ client_id: GOOGLE_CLIENT_ID, scope: SCOPE, callback: done, error_callback: e => reject(Error(e?.type === 'popup_closed' ? '구글 로그인 창이 닫혔어요.' : '구글 로그인을 완료하지 못했어요.')) });
      state.tokenClient.requestAccessToken({ prompt: '' });
    } catch { reject(Error('구글 로그인을 시작하지 못했어요.')); }
  });
}
const link = () => state.ctx?.records().find(r => r.kind === 'sheetLink') || null;
function fmtTime(iso) { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
// Settings panel markup (pure: uses the records only, so it renders even when GIS is unreachable).
export function panel({ records, btn, panel: wrap, esc: e = esc }) {
  const l = records.find(r => r.kind === 'sheetLink');
  const busy = state.busy ? `<p class="sheets-status" role="status">${e(state.busy)}</p>` : '';
  if (!l) {
    const warn = state.gisFailed ? `<p class="sheets-warn">구글 로그인 스크립트를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.</p>` : '';
    return wrap('구글 시트 연동', `<p class="muted">가계부 내역을 내 구글 드라이브의 스프레드시트로 내보내요. 시트는 내 구글 계정에만 만들어지고, 돈세잼은 시트 주소만 기억해요. 구글 로그인은 이 브라우저 안에서만 유지돼요.</p>${warn}${busy}<div class="sheets-actions">${btn('sheets-connect', '구글 계정으로 연동', 'primary')}${btn('sheets-link-existing', '기존 시트 연결', 'text')}</div>`);
  }
  const auto = l.autoSync !== false;
  const meta = `<div class="sheets-link"><a href="${e(sheetUrl(l.spreadsheetId))}" target="_blank" rel="noopener noreferrer">${e(l.title || SHEET_TITLE)} ↗</a><small>${l.lastSyncAt ? `마지막 동기화 · ${e(fmtTime(l.lastSyncAt))}` : '아직 내보내지 않았어요'}</small></div>`;
  const toggle = `<button type="button" class="toggle" role="switch" aria-checked="${auto}" data-ledger="sheets-autosync" data-value="${auto ? 'off' : 'on'}"><span class="knob"></span>자동 동기화 ${auto ? '켜짐' : '꺼짐'}</button>`;
  return wrap('구글 시트 연동', meta + busy + `<div class="sheets-actions"><a class="primary sheets-open" href="${e(sheetUrl(l.spreadsheetId))}" target="_blank" rel="noopener noreferrer">시트 확인하기 ↗</a>${btn('sheets-export', '지금 전체 내보내기', 'text')}${toggle}${btn('sheets-unlink', '연동 해제', 'text danger')}</div><p class="muted">변경한 내역은 ${auto ? '3초 뒤 해당 탭만 자동으로' : '전체 내보내기를 누를 때'} 시트에 반영돼요. 연동을 해제해도 시트는 그대로 남아요.</p>`);
}
function setBusy(text) { state.busy = text; state.ctx?.render(); }
// Non-blocking toast with an action button (used when a sync needs a Google login click).
function toast(text, action, label) {
  hideToast();
  const el = document.createElement('div'); el.id = 'sheets-toast'; el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button" class="primary" data-ledger="${action}">${esc(label)}</button>` : ''}<button type="button" class="text" data-ledger="sheets-toast-close" aria-label="닫기">✕</button>`;
  document.body.appendChild(el); state.toast = el;
}
function hideToast() { state.toast?.remove(); state.toast = null; }
async function withToken(interactive, fn) {
  let token = validToken();
  if (!token) { if (!interactive) return null; token = await requestToken(); }
  try { return await fn(token); }
  catch (e) {
    if (e.status === 401) { storeToken(null); if (interactive) { token = await requestToken(); return fn(token); } }
    throw e;
  }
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
    const r = await withToken(interactive, token => fullExport(l.spreadsheetId, c.records(), { token }));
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
    const token = await requestToken();
    const made = await createSpreadsheet({ token });
    await saveLink({ spreadsheetId: made.spreadsheetId, title: made.title, lastSyncAt: null });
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
    const token = await requestToken();
    const info = await ensureTabs(id, { token });
    await saveLink({ spreadsheetId: id, title: info.title || SHEET_TITLE, lastSyncAt: null });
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
    case 'sheets-link-existing': return c.dialog('기존 시트 연결', `<form id="ledger-sheet-link"><p class="hint">연결할 구글 시트의 주소(URL)나 ID를 붙여 넣어 주세요. 없는 탭은 자동으로 만들고, 기존 탭의 내용은 내보내기 때 덮어써요. 월별요약·자산현황·변동지출분석 탭은 전체 내보내기마다 새로 만들어져요.</p><label>시트 주소 또는 ID<input name="sheet" type="text" required autocomplete="off" placeholder="https://docs.google.com/spreadsheets/d/…"></label><p class="error" role="alert"></p><button class="primary">연결하고 내보내기</button></form>`);
    case 'sheets-export': try { if (await exportAll(true)) c.notify('구글 시트에 전체 내보내기를 마쳤어요.'); } catch (e) { fail(e); } return;
    case 'sheets-sync-now': hideToast(); try { if (await exportAll(true)) c.notify('구글 시트에 반영했어요.'); } catch (e) { fail(e); } return;
    case 'sheets-unlink': { const l = link(); hideToast(); if (!l) return; if (!confirm('구글 시트 연동을 해제할까요? 시트 자체는 삭제되지 않아요.')) return; state.pending.clear(); clearTimeout(state.timer); await c.remove(l.id); c.notify('구글 시트 연동을 해제했어요.'); return; }
    case 'sheets-autosync': { const l = link(); if (!l) return; await saveLink({ autoSync: value === 'on' }, l.id); c.notify(value === 'on' ? '자동 동기화를 켰어요.' : '자동 동기화를 꺼뒀어요.'); return; }
    case 'sheets-toast-close': return hideToast();
  }
}
// Auto sync: app.js dispatches 'don:changed' {detail:{kind}} after every save/remove/batch; we debounce 3 s and
// re-export only the affected tabs. Without a valid token we never pop a login window — a toast offers it instead.
function schedule() { clearTimeout(state.timer); state.timer = setTimeout(() => flush().catch(fail), 3000); }
export async function flush() {
  const c = state.ctx, l = link();
  if (!c || !l || l.autoSync === false || !state.pending.size) return;
  if (state.busy) { schedule(); return; }
  const tabs = [...state.pending];
  const r = await withToken(false, token => pushTabs(l.spreadsheetId, c.records(), tabs, { token }));
  if (!r) { toast('구글 시트에 반영할 변경이 있어요. 구글 로그인이 필요해요.', 'sheets-sync-now', '지금 동기화'); return; }
  for (const t of tabs) state.pending.delete(t);
  await saveLink({ lastSyncAt: new Date().toISOString() }, l.id);
}
export function onChanged(kind) {
  if (kind === 'sheetLink') return;
  const l = link(); if (!l || l.autoSync === false) return;
  const tabs = tabsFor(kind); if (!tabs.length) return;
  for (const t of tabs) state.pending.add(t);
  schedule();
}
// ctx: {records(), quiet(payload,id) (save without a full reload), remove(id), notify, dialog, render}
export function init(ctx) {
  state.ctx = ctx;
  window.addEventListener('don:changed', e => onChanged(e.detail?.kind));
  // Test/diagnostic hooks only; nothing here exposes the token.
  window.donSheets = { get pending() { return [...state.pending]; }, set gisSrc(v) { state.gisSrc = v; }, get gisFailed() { return state.gisFailed; }, tabsFor, exportPlan, parseSpreadsheetId, flush };
}
