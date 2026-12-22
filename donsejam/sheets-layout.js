// Pure builders for the computed Google Sheets tabs (월별요약 · 자산현황 · 변동지출분석): formulas,
// formats, conditional formats and charts as spreadsheets.batchUpdate requests. No network, no DOM —
// sheets.js feeds it the spreadsheet's {title → sheetId} map and the records; tests call it directly.
// Convention (mirrors the user's workbook): yellow = manual input, grey = auto-calculated, dark grey =
// totals, mint header rows. Everything is a live formula over the 7 raw tabs; the year lives in 월별요약!B2.
export const SUMMARY = '월별요약', ASSETS = '자산현황', VARIABLE = '변동지출분석', TRIPS = '테마 예산 요약';
export const COMPUTED_TITLES = [SUMMARY, ASSETS, VARIABLE, TRIPS];
// Legacy names (v8 여행 → v10 공동 → v12 테마 예산): a raw 여행/공동 tab is renamed in place by sheets.js ensureTabs (LEGACY_TITLES,
// newest legacy name first so it wins when both exist); computed 여행요약/공동요약 are deleted here like the current computed tabs.
export const RAW_TRIPS = '테마 예산';
export const LEGACY_TITLES = { 공동: RAW_TRIPS, 여행: RAW_TRIPS };
export const LEGACY_COMPUTED = ['여행요약', '공동요약'];
// Raw tabs the user never needs to read (they only feed 자산현황 / 월별요약 formulas) are hidden; auto-sync still
// writes them. Visible raw tab order after the 4 computed tabs: 지출 · 수입 · 예산 · 테마 예산 · 설정.
export const HIDDEN_TITLES = ['자산', '저축·투자'];
export const RAW_ORDER = ['지출', '수입', '예산', RAW_TRIPS, '설정', ...HIDDEN_TITLES];
// "YYYY-MM" of `now` in Asia/Seoul (the app's calendar), independent of the browser/OS time zone.
export function seoulMonth(now = new Date()) {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).formatToParts(now).filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
    if (p.year && p.month) return `${p.year}-${p.month}`;
  } catch { /* fall back to local time */ }
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}
// Fixed sheetIds let the fill requests reference the tabs added earlier in the same batchUpdate; when a
// previous export's tabs still hold those ids (they are deleted in the same batch) we step to a fresh block.
export function computedIds(sheets = []) {
  const used = new Set(sheets.map(s => s.sheetId));
  let base = 900001; while (COMPUTED_TITLES.some((_, i) => used.has(base + i))) base += 10;
  return Object.fromEntries(COMPUTED_TITLES.map((t, i) => [t, base + i]));
}
export const ASSET_CATS = ['현금', '저축', '연금', '투자'];
// Raw tab columns (must match TABS in sheets.js) → '탭'!$X:$X ranges (rng always quotes the tab title — '테마 예산' has a space).
const RAW = { 지출: { date: 'A', flow: 'B', cat: 'C', amt: 'E', excl: 'G' }, 수입: { date: 'A', amt: 'D' }, 예산: { month: 'A', cat: 'B', amt: 'C' },
  자산: { month: 'A', acct: 'B', cat: 'C', amt: 'D' }, '저축·투자': { month: 'A', type: 'B', item: 'C', contrib: 'D', gain: 'E' }, [RAW_TRIPS]: { trip: 'A', purpose: 'B', date: 'C', item: 'D', cat: 'E', payer: 'F', amt: 'G', timing: 'H', method: 'I', excl: 'M' }, 설정: { type: 'A', key: 'B', val: 'C' } };
export const GAIN_HEADER = '이자·손익'; // must equal the 저축·투자 raw tab header (TABS in sheets.js) → column E
export const BUDGET_ITEM = '예산 설정'; // the per-group budget marker row written to the 테마 예산 raw tab (sheets.js) — excluded from spend sums
// Older exports wrote the marker as 공동 예산 / 여행 예산; sheets.js rewrites them on export, and every spend formula excludes all three.
export const LEGACY_BUDGET_ITEMS = ['공동 예산', '여행 예산'];
export const BUDGET_ITEMS = [BUDGET_ITEM, ...LEGACY_BUDGET_ITEMS];
export const rng = (tab, col) => `'${tab}'!$${RAW[tab][col]}:$${RAW[tab][col]}`;
// SUMIFS criteria pairs that drop every budget marker row (current + legacy labels) from a spend sum.
export const notBudget = tab => BUDGET_ITEMS.map(b => `,${rng(tab, 'item')},"<>${b}"`).join('');
// SUMIFS/COUNTIFS criteria pair that drops 제외 rows (trailing 제외 column = 'Y') from every 지출 / 테마 예산 amount (v16).
export const notExcluded = tab => `,${rng(tab, 'excl')},"<>Y"`;
export const col = i => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26)); // 0-based → A, B, … AA
const q = s => `"${String(s).replace(/"/g, '""')}"`;
// Month key "YYYY-MM" from the year cell B2 and the month-number header cell in row `hdr` of column `c`.
export const monthKey = (c, hdr) => `$B$2&"-"&TEXT(${c}$${hdr},"00")`;

const rgb = hex => ({ red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255 });
export const COLORS = { input: '#FFF2CC', auto: '#F3F3F3', total: '#D9D9D9', header: '#D9F2E6', over: '#F4C7C3', border: '#BFBFBF', mint: '#17C97F' };
const FMT = { money: { type: 'NUMBER', pattern: '#,##0' }, pct: { type: 'PERCENT', pattern: '0.0%' }, month: { type: 'NUMBER', pattern: '0"월"' }, day: { type: 'NUMBER', pattern: '0"일"' }, year: { type: 'NUMBER', pattern: '0' } };
// Cell DSL: T(text) · N(number) · F(formula) with a style {bg, fmt, bold, size, right}.
function cell(value, s = {}) {
  const f = {};
  if (s.bg) f.backgroundColor = rgb(s.bg);
  if (s.fmt) f.numberFormat = FMT[s.fmt];
  if (s.bold || s.size) f.textFormat = { ...(s.bold ? { bold: true } : {}), ...(s.size ? { fontSize: s.size } : {}) };
  if (s.right) f.horizontalAlignment = 'RIGHT';
  if (s.wrap) f.wrapStrategy = 'WRAP';
  return { userEnteredValue: value, ...(Object.keys(f).length ? { userEnteredFormat: f } : {}) };
}
export const T = (v, s) => cell({ stringValue: String(v) }, s);
export const N = (v, s) => cell({ numberValue: Number(v) || 0 }, s);
export const F = (v, s) => cell({ formulaValue: v.startsWith('=') ? v : '=' + v }, s);
const E = {}; // blank cell
const HDR = { bg: COLORS.header, bold: true }, AUTO = { bg: COLORS.auto, fmt: 'money' }, PCT = { bg: COLORS.auto, fmt: 'pct' },
  TOT = { bg: COLORS.total, bold: true, fmt: 'money' }, TOTP = { bg: COLORS.total, bold: true, fmt: 'pct' }, LBL = { bold: true }, TITLE = { bold: true, size: 13 };
export const formulaOf = c => c?.userEnteredValue?.formulaValue || '';
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const monthHeader = () => MONTHS.map(m => N(m, { ...HDR, fmt: 'month', right: true }));
const last = (a, b, r) => `IFERROR(LOOKUP(2,1/(${a}${r}:${b}${r}<>0),${a}${r}:${b}${r}),0)`; // latest non-zero value in a row
const avg = (a, b, r) => `IFERROR(AVERAGEIF(${a}${r}:${b}${r},"<>0"),0)`;

// --- requests shared by every tab -----------------------------------------------------------------
const grid = (sheetId, r0, r1, c0, c1) => ({ sheetId, startRowIndex: r0, endRowIndex: r1, startColumnIndex: c0, endColumnIndex: c1 });
const updateCells = (sheetId, rows) => ({ updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, fields: 'userEnteredValue,userEnteredFormat', rows: rows.map(r => ({ values: r })) } });
const freeze = (sheetId, rows, cols) => ({ updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: rows, frozenColumnCount: cols } }, fields: 'gridProperties.frozenRowCount,gridProperties.frozenColumnCount' } });
const widths = (sheetId, list) => list.map(([c0, c1, px]) => ({ updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: c0, endIndex: c1 }, properties: { pixelSize: px }, fields: 'pixelSize' } }));
const border = { style: 'SOLID', color: rgb(COLORS.border) };
const borders = range => ({ updateBorders: { range, top: border, bottom: border, left: border, right: border, innerHorizontal: border, innerVertical: border } });
const redWhen = (range, formula) => ({ addConditionalFormatRule: { index: 0, rule: { ranges: [range], booleanRule: { condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: formula }] }, format: { backgroundColor: rgb(COLORS.over), textFormat: { foregroundColor: rgb('#A61B1B'), bold: true } } } } } });
const heat = range => ({ addConditionalFormatRule: { index: 0, rule: { ranges: [range], gradientRule: { minpoint: { color: rgb('#FFFFFF'), type: 'MIN' }, midpoint: { color: rgb('#C6EFD9'), type: 'PERCENTILE', value: '50' }, maxpoint: { color: rgb(COLORS.mint), type: 'MAX' } } } } });
const chart = (sheetId, title, spec, row, column, w = 620, h = 320) => ({ addChart: { chart: { spec: { title, fontName: 'Arial', ...spec }, position: { overlayPosition: { anchorCell: { sheetId, rowIndex: row, columnIndex: column }, widthPixels: w, heightPixels: h } } } } });
const src = range => ({ sourceRange: { sources: [range] } });
const basic = (type, domain, series, extra = {}) => ({ basicChart: { chartType: type, legendPosition: 'BOTTOM_LEGEND', headerCount: 1, domains: [{ domain: src(domain) }], series: series.map(s => ({ series: src(s.range), targetAxis: 'LEFT_AXIS', ...(s.type ? { type: s.type } : {}) })), ...extra } });

// --- 월별요약 ----------------------------------------------------------------------------------------
// Rows (1-based): B2 year · header 4 · 5 수입 · 6 고정 · 7 변동 · 8 여행 · 9 총지출 · 10 저축·투자 · 11 순현금흐름 ·
// 12 저축률 · 13 지출률 · 14 총자산 · 15 투자·연금 평가액 · 17–20 연말 목표 블록. Months B..M, N 연간 합계, O 월평균.
export const SUMMARY_ROWS = ['수입', '고정지출', '변동지출', '테마 예산 지출', '총지출', '저축·투자', '순현금흐름', '저축률', '지출률', '총자산(월말)', '투자·연금 평가액'];
export function summaryRows({ year }) {
  const H = 4, rows = [];
  rows[0] = [T('월별 요약', TITLE), E, T('노란 칸은 직접 입력 · 회색 칸은 자동 계산 (원본 탭의 값으로 계산돼요)')];
  rows[1] = [T('연도', LBL), N(year, { bg: COLORS.input, fmt: 'year', bold: true })];
  rows[2] = [];
  rows[3] = [T('항목', HDR), ...monthHeader(), T('연간 합계', HDR), T('월평균', HDR)];
  const flow = (label, f, style = AUTO, total = TOT) => [T(label, LBL), ...MONTHS.map((_, i) => F(f(col(i + 1), i + 5), style)), F(`SUM(B${rows.length + 1}:M${rows.length + 1})`, total), F(avg('B', 'M', rows.length + 1), total)];
  const push = r => rows.push(r);
  push(flow('수입', c => `SUMIFS(${rng('수입', 'amt')},${rng('수입', 'date')},${monthKey(c, H)}&"*")`));
  push(flow('고정지출', c => `SUMIFS(${rng('지출', 'amt')},${rng('지출', 'date')},${monthKey(c, H)}&"*",${rng('지출', 'flow')},"고정"${notExcluded('지출')})`));
  push(flow('변동지출', c => `SUMIFS(${rng('지출', 'amt')},${rng('지출', 'date')},${monthKey(c, H)}&"*",${rng('지출', 'flow')},"변동"${notExcluded('지출')})`));
  push(flow('테마 예산 지출', c => `SUMIFS(${rng(RAW_TRIPS, 'amt')},${rng(RAW_TRIPS, 'date')},${monthKey(c, H)}&"*"${notBudget(RAW_TRIPS)},${rng(RAW_TRIPS, 'payer')},"나"${notExcluded(RAW_TRIPS)})`));
  push(flow('총지출', c => `${c}6+${c}7+${c}8`, TOT));
  push(flow('저축·투자', c => `SUMIFS(${rng('저축·투자', 'contrib')},${rng('저축·투자', 'month')},${monthKey(c, H)})`));
  push(flow('순현금흐름', c => `${c}5-${c}9-${c}10`, TOT));
  const rate = (label, num) => [T(label, LBL), ...[...'BCDEFGHIJKLMNO'].map(c => F(`IF(${c}5=0,"",${c}${num}/${c}5)`, c === 'N' || c === 'O' ? TOTP : PCT))];
  push(rate('저축률', 10)); push(rate('지출률', 9));
  const stock = (label, f) => [T(label, LBL), ...MONTHS.map((_, i) => F(f(col(i + 1)), AUTO)), F(last('B', 'M', rows.length + 1), TOT), F(avg('B', 'M', rows.length + 1), TOT)];
  push(stock('총자산(월말)', c => `SUMIFS(${rng('자산', 'amt')},${rng('자산', 'month')},${monthKey(c, H)})`));
  push(stock('투자·연금 평가액', c => `SUMIFS(${rng('자산', 'amt')},${rng('자산', 'month')},${monthKey(c, H)},${rng('자산', 'cat')},"투자")+SUMIFS(${rng('자산', 'amt')},${rng('자산', 'month')},${monthKey(c, H)},${rng('자산', 'cat')},"연금")`));
  rows.push([]);
  rows.push([T('연말 목표 자산', LBL), F(`SUMIFS(${rng('설정', 'val')},${rng('설정', 'type')},"연말 목표자산",${rng('설정', 'key')},TEXT($B$2,"0"))`, AUTO)]);
  rows.push([T('현재 총자산', LBL), F('N14', AUTO)]);
  rows.push([T('남은 금액', LBL), F('B17-B18', TOT)]);
  rows.push([T('달성률', LBL), F('IF(B17=0,"",B18/B17)', TOTP)]);
  return rows;
}
function summaryRequests(id, ctx) {
  const rows = summaryRows(ctx);
  return [updateCells(id, rows), freeze(id, 4, 1), ...widths(id, [[0, 1, 150], [1, 13, 90], [13, 15, 110]]), borders(grid(id, 3, 15, 0, 15)), borders(grid(id, 16, 20, 0, 2)),
    redWhen(grid(id, 10, 11, 1, 15), '=B11<0'),
    // Row-oriented series include the label column A so headerCount:1 names each series.
    chart(id, '수입 · 총지출 · 저축·투자', basic('COMBO', grid(id, 3, 4, 0, 13), [{ range: grid(id, 4, 5, 0, 13), type: 'COLUMN' }, { range: grid(id, 8, 9, 0, 13), type: 'COLUMN' }, { range: grid(id, 9, 10, 0, 13), type: 'LINE' }]), 3, 16),
    chart(id, '총자산 추이', basic('LINE', grid(id, 3, 4, 0, 13), [{ range: grid(id, 13, 14, 0, 13) }]), 21, 16)];
}

// --- 변동지출분석 ------------------------------------------------------------------------------------
// B2 = 월별요약 year · B3 = 조회 월 (input) · header 4 · category rows 5.. · 합계 row · 월 예산 현황 block · 일별 히트맵.
export function variableCategories(records) {
  const sum = new Map();
  for (const r of records) if (r.kind === 'expense' && r.flow !== 'fixed') sum.set(String(r.category || '기타'), (sum.get(String(r.category || '기타')) || 0) + (Number(r.amount) || 0));
  for (const r of records) if (r.kind === 'budget' && !sum.has(String(r.category))) sum.set(String(r.category), 0);
  const cats = [...sum].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(x => x[0]);
  return cats.length ? cats : ['기타'];
}
export function variableRows({ records, month }) {
  const cats = variableCategories(records), H = 4, n = cats.length, first = 5, totalRow = first + n, rows = [];
  rows[0] = [T('변동지출 분석', TITLE)];
  rows[1] = [T('연도', LBL), F(`'${SUMMARY}'!$B$2`, { bg: COLORS.auto, fmt: 'year' })];
  rows[2] = [T('조회 월', LBL), N(month, { bg: COLORS.input, fmt: 'month', bold: true })];
  rows[3] = [T('카테고리', HDR), ...monthHeader(), T('연간합계', HDR), T('월평균', HDR), T('비중', HDR), T('월예산(조회 월)', HDR)];
  cats.forEach((cat, k) => {
    const r = first + k;
    rows.push([T(cat, LBL), ...MONTHS.map((_, i) => F(`SUMIFS(${rng('지출', 'amt')},${rng('지출', 'date')},${monthKey(col(i + 1), H)}&"*",${rng('지출', 'flow')},"변동",${rng('지출', 'cat')},$A${r}${notExcluded('지출')})`, AUTO)),
      F(`SUM(B${r}:M${r})`, TOT), F(avg('B', 'M', r), AUTO), F(`IF(N$${totalRow}=0,"",N${r}/N$${totalRow})`, PCT),
      F(`SUMIFS(${rng('예산', 'amt')},${rng('예산', 'month')},$B$2&"-"&TEXT($B$3,"00"),${rng('예산', 'cat')},$A${r})`, AUTO)]);
  });
  rows.push([T('합계', { ...LBL, bg: COLORS.total }), ...[...'BCDEFGHIJKLMN'].map(c => F(`SUM(${c}${first}:${c}${totalRow - 1})`, TOT)), F(avg('B', 'M', totalRow), TOT), F(`IF(N${totalRow}=0,"",1)`, TOTP), F(`SUM(Q${first}:Q${totalRow - 1})`, TOT)]);
  rows.push([]);
  const bTitle = rows.length + 1, bHead = bTitle + 1, bFirst = bHead + 1, bTotal = bFirst + n;
  rows.push([T('월 예산 현황', TITLE), F(`$B$2&"년 "&$B$3&"월"`, { bg: COLORS.auto })]);
  rows.push(['카테고리', '예산', '사용액', '잔액', '사용률'].map(h => T(h, HDR)));
  cats.forEach((cat, k) => {
    const r = bFirst + k, srcRow = first + k;
    rows.push([T(cat, LBL), F(`Q${srcRow}`, AUTO), F(`INDEX($B${srcRow}:$M${srcRow},1,$B$3)`, AUTO), F(`B${r}-C${r}`, AUTO), F(`IF(B${r}=0,"",C${r}/B${r})`, PCT)]);
  });
  rows.push([T('합계', { ...LBL, bg: COLORS.total }), F(`SUM(B${bFirst}:B${bTotal - 1})`, TOT), F(`SUM(C${bFirst}:C${bTotal - 1})`, TOT), F(`B${bTotal}-C${bTotal}`, TOT), F(`IF(B${bTotal}=0,"",C${bTotal}/B${bTotal})`, TOTP)]);
  rows.push([]);
  const hTitle = rows.length + 1, hHead = hTitle + 1, hFirst = hHead + 1;
  rows.push([T('일별 변동지출 히트맵', TITLE)]);
  rows.push([T('일', HDR), ...monthHeader()]);
  for (let d = 1; d <= 31; d++) rows.push([N(d, { fmt: 'day', bold: true }), ...MONTHS.map((_, i) => F(`SUMIFS(${rng('지출', 'amt')},${rng('지출', 'date')},${monthKey(col(i + 1), hHead)}&"-"&TEXT($A${hFirst + d - 1},"00"),${rng('지출', 'flow')},"변동"${notExcluded('지출')})`, { fmt: 'money' }))]);
  return { rows, cats, first, totalRow, bHead, bFirst, bTotal, hHead, hFirst };
}
function variableRequests(id, ctx) {
  const { rows, cats, first, totalRow, bHead, bFirst, bTotal, hHead, hFirst } = variableRows(ctx), n = cats.length;
  return [updateCells(id, rows), freeze(id, 4, 1), ...widths(id, [[0, 1, 140], [1, 13, 90], [13, 17, 110]]),
    borders(grid(id, 3, totalRow, 0, 17)), borders(grid(id, bHead - 1, bTotal, 0, 5)), borders(grid(id, hHead - 1, hFirst + 30, 0, 13)),
    redWhen(grid(id, bFirst - 1, bTotal, 3, 4), `=AND(ISNUMBER(D${bFirst}),D${bFirst}<0)`), redWhen(grid(id, bFirst - 1, bTotal, 4, 5), `=AND(ISNUMBER(E${bFirst}),E${bFirst}>1)`),
    heat(grid(id, hFirst - 1, hFirst + 30, 1, 13)),
    chart(id, '카테고리별 연간 변동지출', basic('BAR', grid(id, first - 2, totalRow - 1, 0, 1), [{ range: grid(id, first - 2, totalRow - 1, 13, 14) }]), 3, 18, 520, Math.max(260, 60 + 28 * n))];
}

// --- 자산현황 ----------------------------------------------------------------------------------------
// header 4: 계정 | 분류 | C..N months | O 최근 · account rows 5.. · 총자산 row · 자산 구성 요약 block
// (분류 | B..M months | N 최근 | O 현재 구성비 | P 목표 구성비) + 총자산 / 전월대비 증감 / 연말목표 달성률 rows.
export function assetAccounts(records) {
  const seen = new Map();
  for (const r of records) if (r.kind === 'asset') seen.set(`${r.category}\u0000${r.label}`, [String(r.label || ''), String(r.category || '')]);
  const order = c => { const i = ASSET_CATS.indexOf(c); return i < 0 ? 9 : i; };
  const list = [...seen.values()].sort((a, b) => order(a[1]) - order(b[1]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return list.length ? list : [['(계정 없음)', '현금']];
}
// Distinct saving/investment items [label, 저축|투자] (저축 first, then by label) — rows of the 납입 section.
export function savingItems(records) {
  const seen = new Map();
  for (const r of records) if (r.kind === 'saving' || r.kind === 'investment') { const type = r.kind === 'saving' ? '저축' : '투자'; seen.set(`${type}\u0000${r.label}`, [String(r.label || ''), type]); }
  const list = [...seen.values()].sort((a, b) => (a[1] === b[1] ? 0 : a[1] === '저축' ? -1 : 1) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return list.length ? list : [['(항목 없음)', '저축']];
}
export function assetRows({ records }) {
  const accounts = assetAccounts(records), H = 4, first = 5, n = accounts.length, totalRow = first + n, rows = [];
  rows[0] = [T('자산 현황', TITLE)];
  rows[1] = [T('연도', LBL), F(`'${SUMMARY}'!$B$2`, { bg: COLORS.auto, fmt: 'year' })];
  rows[2] = [];
  rows[3] = [T('계정', HDR), T('분류', HDR), ...monthHeader(), T('최근', HDR)];
  accounts.forEach(([label, cat], k) => {
    const r = first + k;
    rows.push([T(label, LBL), T(cat), ...MONTHS.map((_, i) => F(`SUMIFS(${rng('자산', 'amt')},${rng('자산', 'month')},${monthKey(col(i + 2), H)},${rng('자산', 'acct')},$A${r},${rng('자산', 'cat')},$B${r})`, AUTO)), F(last('C', 'N', r), TOT)]);
  });
  rows.push([T('총자산', { ...LBL, bg: COLORS.total }), T('', { bg: COLORS.total }), ...[...'CDEFGHIJKLMNO'].map(c => F(`SUM(${c}${first}:${c}${totalRow - 1})`, TOT))]);
  rows.push([]);
  const cTitle = rows.length + 1, cHead = cTitle + 1, cFirst = cHead + 1, cTotal = cFirst + 4, cDelta = cTotal + 1, cGoal = cTotal + 2;
  rows.push([T('자산 구성 요약', TITLE)]);
  rows.push([T('분류', HDR), ...monthHeader(), T('최근', HDR), T('현재 구성비', HDR), T('목표 구성비', HDR)]);
  ASSET_CATS.forEach((cat, k) => {
    const r = cFirst + k;
    rows.push([T(cat, LBL), ...MONTHS.map((_, i) => F(`SUMIFS(${rng('자산', 'amt')},${rng('자산', 'month')},${monthKey(col(i + 1), cHead)},${rng('자산', 'cat')},$A${r})`, AUTO)),
      F(last('B', 'M', r), TOT), F(`IF(N$${cTotal}=0,"",N${r}/N$${cTotal})`, PCT), F(`IFERROR(SUMIFS(${rng('설정', 'val')},${rng('설정', 'type')},"목표 구성비(%)",${rng('설정', 'key')},$A${r})/100,0)`, PCT)]);
  });
  rows.push([T('총자산', { ...LBL, bg: COLORS.total }), ...[...'BCDEFGHIJKLMN'].map(c => F(`SUM(${c}${cFirst}:${c}${cTotal - 1})`, TOT)), F(`IF(N${cTotal}=0,"",1)`, TOTP), F(`SUM(P${cFirst}:P${cTotal - 1})`, TOTP)]);
  rows.push([T('전월대비 증감', LBL), F('""', AUTO), ...[...'CDEFGHIJKLM'].map((c, i) => F(`IF(OR(${c}${cTotal}=0,${col(i + 1)}${cTotal}=0),"",${c}${cTotal}-${col(i + 1)}${cTotal})`, AUTO))]);
  rows.push([T('연말목표 달성률', LBL), ...[...'BCDEFGHIJKLM'].map(c => F(`IF('${SUMMARY}'!$B$17=0,"",${c}${cTotal}/'${SUMMARY}'!$B$17)`, PCT)), F(`IF('${SUMMARY}'!$B$17=0,"",N${cTotal}/'${SUMMARY}'!$B$17)`, TOTP)]);
  rows.push([]);
  // 저축·투자 납입: the hidden 저축·투자 raw tab, pivoted item × month (항목 | 종류 | C..N months | O 연간합계) + totals + 이자·손익.
  const items = savingItems(records), sTitle = rows.length + 1, sHead = sTitle + 1, sFirst = sHead + 1, sTotal = sFirst + items.length, sGain = sTotal + 1;
  const SV = '저축·투자';
  rows.push([T('저축·투자 납입', TITLE), E, T('숨겨진 저축·투자 탭의 납입액을 항목·월별로 모은 표예요')]);
  rows.push([T('항목', HDR), T('종류', HDR), ...monthHeader(), T('연간합계', HDR)]);
  items.forEach(([label, type], k) => {
    const r = sFirst + k;
    rows.push([T(label, LBL), T(type), ...MONTHS.map((_, i) => F(`SUMIFS(${rng(SV, 'contrib')},${rng(SV, 'month')},${monthKey(col(i + 2), sHead)},${rng(SV, 'item')},$A${r},${rng(SV, 'type')},$B${r})`, AUTO)), F(`SUM(C${r}:N${r})`, TOT)]);
  });
  rows.push([T('납입 합계', { ...LBL, bg: COLORS.total }), T('', { bg: COLORS.total }), ...[...'CDEFGHIJKLMNO'].map(c => F(`SUM(${c}${sFirst}:${c}${sTotal - 1})`, TOT))]);
  rows.push([T(GAIN_HEADER, LBL), T(''), ...MONTHS.map((_, i) => F(`SUMIFS(${rng(SV, 'gain')},${rng(SV, 'month')},${monthKey(col(i + 2), sHead)})`, AUTO)), F(`SUM(C${sGain}:N${sGain})`, TOT)]);
  return { rows, accounts, items, first, totalRow, cHead, cFirst, cTotal, cDelta, cGoal, sHead, sFirst, sTotal, sGain };
}
function assetRequests(id, ctx) {
  const { rows, first, totalRow, cHead, cFirst, cTotal, cGoal, sHead, sGain } = assetRows(ctx);
  return [updateCells(id, rows), freeze(id, 4, 2), ...widths(id, [[0, 1, 150], [1, 14, 90], [14, 16, 100]]),
    borders(grid(id, 3, totalRow, 0, 15)), borders(grid(id, cHead - 1, cGoal, 0, 16)), borders(grid(id, sHead - 1, sGain, 0, 15)),
    redWhen(grid(id, cTotal, cTotal + 1, 1, 13), `=AND(ISNUMBER(B${cTotal + 1}),B${cTotal + 1}<0)`),
    redWhen(grid(id, sGain - 1, sGain, 2, 15), `=AND(ISNUMBER(C${sGain}),C${sGain}<0)`),
    chart(id, '자산 구성 (최근)', { pieChart: { legendPosition: 'RIGHT_LEGEND', pieHole: 0.5, domain: src(grid(id, cFirst - 1, cTotal - 1, 0, 1)), series: src(grid(id, cFirst - 1, cTotal - 1, 13, 14)) } }, 3, 17, 420, 300),
    chart(id, '월별 자산 구성', basic('COLUMN', grid(id, cHead - 1, cHead, 0, 13), ASSET_CATS.map((_, k) => ({ range: grid(id, cFirst - 1 + k, cFirst + k, 0, 13) })), { stackedType: 'STACKED' }), 3 + 16, 17)];
}

// --- 테마 예산 요약 ----------------------------------------------------------------------------------
// header 4: 이름 | 목적 | 시작일 | 종료일 | 박수 | 예산 | 총 지출 | 내 지출 | 건수 | 사전 | 현장 | 현금 | 카드 · one row per group (latest first) · 합계 row ·
// (목적/종료일/박수 are static values from the trip record — blank for date-less or legacy date-only groups; nights = days between 시작 and 종료) ·
// (사전/현장 = 시점 column H, 현금/카드 = 수단 column I of the raw 테마 예산 tab; sheets.js writes the resolved value on every cost row) ·
// 테마별 카테고리 block: 조회 이름 (input, default = latest group) → 카테고리 | 금액 | 비중 rows + 합계.
// Groups: [label, date, endDate, nights, purpose] newest first, one row per distinct label (the raw tab keys costs by the group label).
const dayNum = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
export function tripNights(t) { const a = dayNum(t?.date), b = dayNum(t?.endDate); return Number.isNaN(a) || Number.isNaN(b) || b < a ? '' : Math.round((b - a) / 86400000); }
export const tripPurpose = t => String(t?.purpose || '').trim() || '여행';
export function tripList(records) {
  const trips = records.filter(r => r.kind === 'trip').map(r => [String(r.label || ''), String(r.date || ''), String(r.endDate || ''), tripNights(r), tripPurpose(r)]).sort((a, b) => (a[1] > b[1] ? -1 : a[1] < b[1] ? 1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const seen = new Set(), out = [];
  for (const t of trips) if (!seen.has(t[0])) { seen.add(t[0]); out.push(t); }
  return out;
}
export const latestTrip = records => tripList(records)[0]?.[0] || '';
export function tripCategories(records) {
  const sum = new Map();
  for (const r of records) if (r.kind === 'tripCost' && String(r.category || '').trim()) sum.set(String(r.category), (sum.get(String(r.category)) || 0) + (Number(r.amount) || 0));
  const cats = [...sum].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(x => x[0]);
  return cats.length ? cats : ['기타'];
}
export const TRIP_HEADER = ['이름', '목적', '시작일', '종료일', '박수', '예산', '총 지출', '내 지출', '건수', '사전', '현장', '현금', '카드'];
export function tripRows({ records }) {
  const trips = tripList(records), cats = tripCategories(records), first = 5, totalRow = first + Math.max(trips.length, 1), rows = [], TR = RAW_TRIPS;
  const spend = (extra = '') => `SUMIFS(${rng(TR, 'amt')},${rng(TR, 'trip')},$A{r}${notBudget(TR)}${notExcluded(TR)}${extra})`;
  // 예산 = the marker row of the group; legacy labels still count so a sheet that was not re-exported keeps its budgets.
  const budget = BUDGET_ITEMS.map(b => `SUMIFS(${rng(TR, 'amt')},${rng(TR, 'trip')},$A{r},${rng(TR, 'item')},"${b}")`).join('+');
  rows[0] = [T('테마 예산 요약', TITLE), E, T('테마 예산 탭의 비용 행을 테마별로 모은 표예요 (예산 설정 행은 지출에서 제외)')];
  rows[1] = []; rows[2] = [];
  rows[3] = TRIP_HEADER.map(h => T(h, HDR));
  (trips.length ? trips : [['(테마 예산 없음)', '', '', '', '']]).forEach(([label, date, endDate, nights, purpose], k) => {
    const r = first + k, at = s => s.replaceAll('{r}', r);
    rows.push([T(label, LBL), T(purpose), T(date), T(endDate), nights === '' ? T('') : N(nights), F(at(budget), AUTO), F(at(spend()), AUTO),
      F(at(`${spend(`,${rng(TR, 'payer')},"나"`)}+${spend(`,${rng(TR, 'payer')},""`)}`), AUTO), F(at(`COUNTIFS(${rng(TR, 'trip')},$A{r}${notBudget(TR)}${notExcluded(TR)})`), { bg: COLORS.auto }),
      F(at(spend(`,${rng(TR, 'timing')},"사전"`)), AUTO), F(at(spend(`,${rng(TR, 'timing')},"현장"`)), AUTO), F(at(spend(`,${rng(TR, 'method')},"현금"`)), AUTO), F(at(spend(`,${rng(TR, 'method')},"카드"`)), AUTO)]);
  });
  // 합계: A label · B–D blank · E 박수 · F–H money · I count · J–M money.
  rows.push([T('합계', { ...LBL, bg: COLORS.total }), T('', { bg: COLORS.total }), T('', { bg: COLORS.total }), T('', { bg: COLORS.total }), F(`SUM(E${first}:E${totalRow - 1})`, { bg: COLORS.total, bold: true }), ...[...'FGH'].map(c => F(`SUM(${c}${first}:${c}${totalRow - 1})`, TOT)), F(`SUM(I${first}:I${totalRow - 1})`, { bg: COLORS.total, bold: true }), ...[...'JKLM'].map(c => F(`SUM(${c}${first}:${c}${totalRow - 1})`, TOT))]);
  rows.push([]);
  const bTitle = rows.length + 1, bSel = bTitle + 1, bHead = bSel + 1, bFirst = bHead + 1, bTotal = bFirst + cats.length;
  rows.push([T('테마별 카테고리', TITLE)]);
  rows.push([T('조회 이름', LBL), T(latestTrip(records), { bg: COLORS.input, bold: true })]);
  rows.push(['카테고리', '금액', '비중'].map(h => T(h, HDR)));
  cats.forEach((cat, k) => {
    const r = bFirst + k;
    rows.push([T(cat, LBL), F(`SUMIFS(${rng(TR, 'amt')},${rng(TR, 'trip')},$B$${bSel},${rng(TR, 'cat')},$A${r}${notBudget(TR)}${notExcluded(TR)})`, AUTO), F(`IF(B$${bTotal}=0,"",B${r}/B$${bTotal})`, PCT)]);
  });
  rows.push([T('합계', { ...LBL, bg: COLORS.total }), F(`SUM(B${bFirst}:B${bTotal - 1})`, TOT), F(`IF(B${bTotal}=0,"",1)`, TOTP)]);
  return { rows, trips, cats, first, totalRow, bSel, bHead, bFirst, bTotal };
}
function tripRequests(id, ctx) {
  const { rows, first, totalRow, bHead, bTotal } = tripRows(ctx);
  return [updateCells(id, rows), freeze(id, 4, 1), ...widths(id, [[0, 1, 160], [1, 2, 70], [2, 4, 100], [4, 5, 60], [5, 13, 100]]),
    borders(grid(id, 3, totalRow, 0, 13)), borders(grid(id, bHead - 1, bTotal, 0, 3)),
    chart(id, '테마별 총 지출', basic('BAR', grid(id, first - 2, totalRow - 1, 0, 1), [{ range: grid(id, first - 2, totalRow - 1, 6, 7) }]), 3, 7, 520, Math.max(260, 60 + 28 * (totalRow - first)))];
}

// --- raw tabs: header style, frozen header, number formats, auto widths, basic filter ------------------
const RAW_AMOUNT_COLS = { 지출: [4], 수입: [3], 예산: [2], 자산: [3], '저축·투자': [3, 4], [RAW_TRIPS]: [6], 설정: [] };
// Default filter criterion per raw tab so it opens on the current month (지출/수입 날짜 starts with "YYYY-MM", 예산 월 =
// "YYYY-MM") or on the latest group (테마 예산). The user changes the month/group in the column's filter dropdown; auto-sync only
// touches values (values:batchClear / values:batchUpdate), so the filter survives until the next full export resets it.
export function rawFilterSpecs(title, { month = '', trip = '' } = {}) {
  const spec = (columnIndex, type, v) => [{ columnIndex, filterCriteria: { condition: { type, values: [{ userEnteredValue: v }] } } }];
  if ((title === '지출' || title === '수입') && month) return spec(0, 'TEXT_STARTS_WITH', month);
  if (title === '예산' && month) return spec(0, 'TEXT_EQ', month);
  if (title === RAW_TRIPS && trip) return spec(0, 'TEXT_EQ', trip);
  return [];
}
export function rawTabRequests(title, sheetId, columns, defaults = {}) {
  const reqs = [freeze(sheetId, 1, 0),
    { repeatCell: { range: grid(sheetId, 0, 1, 0, columns), cell: { userEnteredFormat: { backgroundColor: rgb(COLORS.header), textFormat: { bold: true } } }, fields: 'userEnteredFormat(backgroundColor,textFormat)' } }];
  for (const c of RAW_AMOUNT_COLS[title] || []) reqs.push({ repeatCell: { range: grid(sheetId, 1, 5000, c, c + 1), cell: { userEnteredFormat: { numberFormat: FMT.money } }, fields: 'userEnteredFormat.numberFormat' } });
  const filterSpecs = rawFilterSpecs(title, defaults);
  reqs.push({ setBasicFilter: { filter: { range: grid(sheetId, 0, 5000, 0, columns), ...(filterSpecs.length ? { filterSpecs } : {}) } } });
  reqs.push({ autoResizeDimensions: { dimensions: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: columns } } });
  if (HIDDEN_TITLES.includes(title)) reqs.push({ updateSheetProperties: { properties: { sheetId, hidden: true }, fields: 'hidden' } });
  return reqs;
}
// Tab order requests. The API applies `index` with "before the move" positions, so we simulate the list after the
// delete/add requests and move one sheet at a time from the front: at step k every sheet before k is already in
// place, so the sheet to put at k sits at j ≥ k and `index: k` lands it there. Unknown (user-made) tabs stay after ours.
export function orderRequests(sheets, ids) {
  const order = [...COMPUTED_TITLES.map(t => ({ title: t, sheetId: ids[t] })), ...sheets.filter(s => !COMPUTED_TITLES.includes(s.title) && !LEGACY_COMPUTED.includes(s.title))];
  const rank = s => { const i = COMPUTED_TITLES.indexOf(s.title); if (i >= 0) return i; const j = RAW_ORDER.indexOf(s.title); return j >= 0 ? COMPUTED_TITLES.length + j : 99; };
  const target = [...order].sort((a, b) => rank(a) - rank(b) || 0), reqs = [];
  target.forEach((s, k) => {
    const j = order.findIndex(x => x.sheetId === s.sheetId);
    if (j === k) return;
    order.splice(j, 1); order.splice(k, 0, s);
    reqs.push({ updateSheetProperties: { properties: { sheetId: s.sheetId, index: k }, fields: 'index' } });
  });
  return reqs;
}

// --- entry point --------------------------------------------------------------------------------------
// sheets: [{title, sheetId}] from the spreadsheet metadata; rawColumns: {title → header length}.
// Deletes existing computed tabs, recreates them at index 0..3 with fixed ids, fills + styles them, styles raw tabs
// (current-month / latest-trip filters, hidden 자산·저축·투자), then puts the tabs in RAW_ORDER.
export function layoutRequests({ sheets, records, rawColumns, now = new Date() }) {
  const ym = seoulMonth(now), year = Number(ym.slice(0, 4)), month = Number(ym.slice(5, 7)), ctx = { records, year, month };
  const reqs = [], ids = computedIds(sheets), stale = t => COMPUTED_TITLES.includes(t) || LEGACY_COMPUTED.includes(t);
  for (const s of sheets) if (stale(s.title)) reqs.push({ deleteSheet: { sheetId: s.sheetId } });
  const body = { [SUMMARY]: summaryRequests(ids[SUMMARY], ctx), [ASSETS]: assetRequests(ids[ASSETS], ctx), [VARIABLE]: variableRequests(ids[VARIABLE], ctx), [TRIPS]: tripRequests(ids[TRIPS], ctx) };
  const rowCount = title => Math.max(60, (body[title][0].updateCells.rows.length) + 20);
  COMPUTED_TITLES.forEach((title, i) => reqs.push({ addSheet: { properties: { sheetId: ids[title], title, index: i, tabColor: rgb(COLORS.mint), gridProperties: { rowCount: rowCount(title), columnCount: 30 } } } }));
  for (const title of COMPUTED_TITLES) reqs.push(...body[title]);
  const defaults = { month: ym, trip: latestTrip(records) };
  for (const s of sheets) if (rawColumns[s.title] && !COMPUTED_TITLES.includes(s.title)) reqs.push(...rawTabRequests(s.title, s.sheetId, rawColumns[s.title], defaults));
  reqs.push(...orderRequests(sheets, ids));
  return reqs;
}
