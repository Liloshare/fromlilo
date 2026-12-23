(() => {
  'use strict';
  const total = (rows, key='amount') => rows.reduce((n,r)=>n+(Number(r[key])||0),0);
  const grouped = (rows, key) => {
    const groups = new Map();
    for (const row of rows) groups.set(row[key], (groups.get(row[key])||0)+total([row]));
    return [...groups].sort((a,b)=>b[1]-a[1]);
  };
  const percent = (n,d) => d ? `${Number((100*n/d).toFixed(1))}%` : '—';
  const titles = {trip:'테마 예산',tripCost:'테마 예산 비용',asset:'자산',saving:'저축',investment:'투자',goal:'연말 목표',assetTarget:'자산 목표 구성비'};
  // Fixed 4-category split used by the 자산현황 '자산 구성 요약' block.
  const ASSET_CATEGORIES = ['현금','저축','연금','투자'];
  const pad2 = n => String(n).padStart(2,'0');
  const monthKey = (y,m) => `${String(y).padStart(4,'0')}-${pad2(m)}`;
  const prevMonth = month => { const [y,m]=month.split('-').map(Number); return monthKey(m===1?y-1:y, m===1?12:m-1); };
  // Presentation helpers shared by the travel / stats / saving pages (no computations here).
  const esc0 = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const bar = (pct,label='') => `<div class="progress-track" role="img" aria-label="${esc0(label)}${pct.toFixed(1)}%"><div class="progress-fill" style="width:${Math.max(0,Math.min(100,pct))}%"></div></div>`;
  const PALETTE = ['c0','c1','c2','c3'];
  const ME = '나';
  const payerOf = r => String(r.payer ?? '').trim() || ME;
  // Who paid, as a key: '나' (the record's creator, private trips), a member uid (shared trips store uids), or free text.
  // A blank payer on a row someone else wrote in a shared trip means THEY paid, so the key becomes their uid.
  const payerKey = r => { const p = payerOf(r); return p===ME && r.shared ? String(r.ownerId||'') : p; };
  // "Me" = '나' on my own rows, or my uid on shared-trip rows; `me` is the signed-in user's id (auth.users.id).
  const isMine = (r, me) => { const k = payerKey(r); return k===ME || (!!me && k===me); };
  const mine = (rows, me) => rows.filter(r=>isMine(r, me));
  // 제외 (v16): expense / tripCost rows with `exclude:true` stay in the lists (muted, tagged) but drop out of EVERY total and category sum.
  // Stored only when on (payload deletes it otherwise). Single source for app.js too (`extras.excluded`): never scatter `!r.exclude` checks.
  const EXCLUDE_KEY = '__excluded__', EXCLUDE_LABEL = '제외', EXCLUDE_EMOJI = '🚫';
  const isExcluded = r => !!r && r.exclude === true;
  const counted = rows => rows.filter(r => !isExcluded(r));
  const excludeSeg = (value, esc=esc0) => seg2('exclude', ['count','exclude'], value ? 'exclude' : 'count', '합계 포함 여부', esc, ['합계 포함', EXCLUDE_LABEL]);
  const sharedTrip = (t, members) => !!(t && (t.shared || (members?.get(String(t.id))||[]).length > 1));
  // tripCost timing/method: optional attributes; legacy rows without them count as the defaults (현장 · 카드). Only non-defaults are stored/tagged.
  const TIMING = ['사전','현장'], METHOD = ['현금','카드'], TIMING_DEFAULT = '현장', METHOD_DEFAULT = '카드';
  const timingOf = r => r.timing===TIMING[0] ? TIMING[0] : TIMING_DEFAULT;
  const methodOf = r => r.method===METHOD[0] ? METHOD[0] : METHOD_DEFAULT;
  // Two-state segmented toggle = a radio pair styled as pills (native FormData/draft support, CSP-safe, no JS).
  const seg2 = (name, options, value, label, esc=esc0, labels=options) => `<span class="seg2" role="radiogroup" aria-label="${esc(label)}">${options.map((o,i)=>`<label class="seg2-opt"><input type="radio" name="${name}" value="${esc(o)}" ${o===value?'checked':''}><span>${esc(labels[i])}</span></label>`).join('')}</span>`;
  // Travel cost categories: preset chips in this order (emoji shared by row icons, filter chips and the 전체 legend via categoryEmoji).
  const TRAVEL_CATS = [['항공','✈️'],['숙소','🏨'],['교통','🚌'],['외식','🍽️'],['쇼핑','🛍️'],['입장권·투어','🎟️'],['비자','🛂'],['마사지','💆'],['통신','📶'],['기타비용','📦']];
  const CUSTOM = '__custom__';
  // 공동 (shared budgets) purposes. A trip record carries `purpose` ('여행' | '모임' | '데이트' | '기념일' | custom ≤ 8 chars; legacy trips
  // without one are 여행) and optional `categories` (names chosen at creation). Each purpose has an emoji (tabs, header, 전체 bars) and a
  // category template = the preset chip row for that group's costs; the per-group list wins when stored. Custom purposes use 📌 + CUSTOM_CATS.
  const PURPOSES = {
    '여행': {emoji:'✈️', cats:TRAVEL_CATS, hint:'도쿄 여행'},
    '모임': {emoji:'🍻', cats:[['식사','🍽️'],['술·음료','🍺'],['카페','☕'],['교통','🚌'],['장소·대관','🏠'],['활동','🎯'],['선물','🎁'],['기타','📦']], hint:'동창회 모임'},
    '데이트': {emoji:'💕', cats:[['식사','🍽️'],['카페','☕'],['마실·문화','🎬'],['교통','🚌'],['숙소','🏨'],['쇼핑','🛍️'],['선물','🎁'],['기타','📦']], hint:'주말 데이트'},
    '기념일': {emoji:'🎂', cats:[['식사','🍽️'],['선물','🎁'],['꽃·장식','💐'],['케이크·디저트','🍰'],['숙소','🏨'],['기타','📦']], hint:'결혼기념일'},
  };
  const PURPOSE_NAMES = Object.keys(PURPOSES), PURPOSE_DEFAULT = '여행', PURPOSE_MAX = 8;
  const CUSTOM_PURPOSE = {emoji:'📌', cats:[['식사','🍽️'],['교통','🚌'],['쇼핑','🛍️'],['활동','🎯'],['기타','📦']], hint:'이름'};
  const purposeOf = t => { const p = String(t?.purpose ?? '').trim(); return p || PURPOSE_DEFAULT; };
  const purposeInfo = p => PURPOSES[p] || CUSTOM_PURPOSE;
  const purposeEmoji = p => purposeInfo(p).emoji;
  // Preset category names for a group: its stored `categories` (non-empty array) or the purpose template.
  const catsFor = t => { const own = Array.isArray(t?.categories) ? t.categories.map(c=>String(c||'').trim()).filter(Boolean) : []; return own.length ? own : purposeInfo(purposeOf(t)).cats.map(c=>c[0]); };
  // Exact emoji for every preset name across purposes (first definition wins); app.js builtinEmoji checks this before its keyword table.
  const CAT_EMOJI = new Map(); for (const info of [...Object.values(PURPOSES), CUSTOM_PURPOSE]) for (const [c,e] of info.cats) if (!CAT_EMOJI.has(c)) CAT_EMOJI.set(c, e);
  // Chip picker = radio group styled as chips: presets, then any extra categories already used (so legacy free text keeps working), then a tiny ＋
  // chip that reveals a text input (`categoryCustom`). app.js resolves `category === CUSTOM` to the typed text before payload().
  const catPicker = (value, extras, emoji, esc=esc0, custom='', presets=TRAVEL_CATS.map(c=>c[0])) => {
    const names = presets, extra = [...new Set(extras.filter(c=>c&&!names.includes(c)))].sort((a,b)=>a.localeCompare(b,'ko'));
    const chip = (c,label) => `<label class="cchip"><input type="radio" name="category" value="${esc(c)}" required ${c===value?'checked':''}><span>${label}</span></label>`;
    return `<div class="cat-chips" role="radiogroup" aria-label="카테고리">${names.map(c=>chip(c,`${esc(emoji(c,'expense'))} ${esc(c)}`)).join('')}${extra.map(c=>chip(c,`${esc(emoji(c,'expense'))} ${esc(c)}`)).join('')}${chip(CUSTOM,'＋')}<input class="cat-custom" name="categoryCustom" type="text" maxlength="80" placeholder="새 카테고리" aria-label="새 카테고리" autocomplete="off" value="${esc(custom)}"></div>`;
  };
  // 공동 create/edit form (one screen, no wizard): 목적 chips (presets + ＋추가 custom text) → 이름 (placeholder suggested by purpose) → 기간
  // (optional 시작·종료; 출발·귀국 wording for 여행) + 예산 → 카테고리 템플릿 (checkbox chips of the purpose preset, prechecked, plus a comma-separated
  // custom input). Same markup for the welcome screen (#ledger-trip-add), the ＋ modal and the editor (#ledger-entry); app.js calls
  // tripFormSync(form) when the purpose changes so the hints, date labels and template chips follow the new purpose.
  const dateLabels = p => p===PURPOSE_DEFAULT ? ['출발일','귀국일'] : ['시작일','종료일'];
  const purposeChips = (value, custom, esc=esc0) => {
    const chip=(v,label)=>`<label class="cchip"><input type="radio" name="purpose" value="${esc(v)}" required ${v===value?'checked':''}><span>${label}</span></label>`;
    return `<div class="cat-chips purpose-chips" role="radiogroup" aria-label="목적">${PURPOSE_NAMES.map(p=>chip(p,`${purposeEmoji(p)} ${esc(p)}`)).join('')}${chip(CUSTOM,'＋ 추가')}<input class="cat-custom" name="purposeCustom" type="text" maxlength="${PURPOSE_MAX}" placeholder="목적 (${PURPOSE_MAX}자 이내)" aria-label="목적 직접 입력" autocomplete="off" value="${esc(custom)}"></div>`;
  };
  const catTemplate = (names, checked, emoji, esc=esc0, key='') => `<div class="cat-chips cat-template" data-purpose="${esc(key)}" aria-label="카테고리 템플릿">${names.map(c=>`<label class="cchip"><input type="checkbox" name="cat:${esc(c)}" value="1" ${checked.includes(c)?'checked':''}><span>${esc(emoji(c,'expense'))} ${esc(c)}</span></label>`).join('')}<input class="cat-more" name="catCustom" type="text" maxlength="200" placeholder="＋ 직접 추가 (쉼표로 구분)" aria-label="카테고리 직접 추가" autocomplete="off"></div>`;
  const tripFields = (r, {esc=esc0, today='', emoji=()=>'🧾', invite=false}={}) => {
    const p = purposeOf(r), preset = PURPOSE_NAMES.includes(p), value = preset ? p : CUSTOM, custom = preset ? '' : p;
    const [d0, d1] = dateLabels(p), hint = purposeInfo(p).hint, names = catsFor(r), own = Array.isArray(r.categories) && r.categories.length;
    // Template chips: stored categories first (all checked), then the purpose presets not yet listed (unchecked) so one tap re-adds them.
    const all = own ? [...names, ...purposeInfo(p).cats.map(c=>c[0]).filter(c=>!names.includes(c))] : names;
    return `<div class="trip-fields"><div class="field-label">목적</div>${purposeChips(value, custom, esc)}`
      +`<label>이름<input name="label" type="text" required maxlength="100" value="${esc(r.label??'')}" placeholder="${esc(hint)}" autocomplete="off" enterkeyhint="next"></label>`
      +`<div class="period-row"><label><span class="d-start">${d0} <small class="muted">(선택)</small></span><input name="date" type="date" value="${esc(r.date??(r.id==null?today:''))}"></label><label><span class="d-end">${d1} <small class="muted">(선택)</small></span><input name="endDate" type="date" value="${esc(r.endDate??'')}"></label></div>`
      +`<label><span>예산 <small class="muted">(선택)</small></span><input name="budget" type="number" min="0" step="any" max="9007199254740991" inputmode="numeric" value="${esc(r.budget??0)}" placeholder="0"></label>`
      +`<div class="field-label">카테고리 <small class="muted">쓸 것만 남겨요</small></div>${catTemplate(all, names, emoji, esc, preset ? p : CUSTOM)}`
      +(invite?`<label class="check invite-check"><input type="checkbox" name="invite" value="1"><span>함께 쓸 사람 초대 <small class="muted">— 만든 뒤 바로 초대 링크를 보여줘요</small></span></label>`:'')+'</div>';
  };
  // Live sync after a purpose change: placeholder, date wording, and the template chips (reset to the new purpose's presets, all checked).
  const tripFormSync = (form, emoji=()=>'🧾', esc=esc0) => {
    if(!form) return; const v = form.elements.purpose?.value, custom = String(form.elements.purposeCustom?.value||'').trim();
    const p = v===CUSTOM ? (custom||'') : (v||PURPOSE_DEFAULT), info = purposeInfo(p), [d0,d1] = dateLabels(p||PURPOSE_DEFAULT);
    const label = form.elements.label; if(label) label.placeholder = info.hint;
    const s = form.querySelector('.d-start'), e = form.querySelector('.d-end'); if(s) s.innerHTML = `${d0} <small class="muted">(선택)</small>`; if(e) e.innerHTML = `${d1} <small class="muted">(선택)</small>`;
    const box = form.querySelector('.cat-template'), key = PURPOSES[p] ? p : CUSTOM; if(box && box.dataset.purpose !== key){ const names = info.cats.map(c=>c[0]); box.outerHTML = catTemplate(names, names, emoji, esc); form.querySelector('.cat-template').dataset.purpose = key; }
    if(v===CUSTOM && !custom) form.elements.purposeCustom?.focus();
  };
  // The create form (#ledger-trip-add, submit handled by app.js): fields + 함께 쓸 사람 초대 toggle + one 만들기 button.
  const tripAddForm = ({esc=esc0, today='', emoji=()=>'🧾'}={}) => `<form id="ledger-trip-add" class="entry trip-form" aria-label="테마 예산 추가">${tripFields({},{esc,today,emoji,invite:true})}<p class="error" role="alert"></p><div class="entry-actions"><button class="primary">만들기</button></div></form>`;
  // Which group the 테마 예산 page shows: a selected group wins over `theme` (its purpose becomes the theme); otherwise `theme`, or the
  // purpose of the most recently created group (highest id); within the theme the default group is the latest by date. Used by the page
  // AND by app.js `currentTrip()` so adding a cost / inviting always targets the visible group.
  const resolveTrip = (records, tripId='', theme='') => {
    const allTrips=records.filter(r=>r.kind==='trip').sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')) || Number(b.id)-Number(a.id));
    const newest=allTrips.slice().sort((a,b)=>Number(b.id)-Number(a.id))[0];
    const picked0=tripId&&tripId!=='all'?allTrips.find(r=>String(r.id)===String(tripId)):null;
    const themesSeen=[...new Set(allTrips.map(purposeOf))].sort((a,b)=>{const ia=PURPOSE_NAMES.indexOf(a),ib=PURPOSE_NAMES.indexOf(b);return (ia<0?99:ia)-(ib<0?99:ib)||a.localeCompare(b,'ko');});
    const curTheme=picked0?purposeOf(picked0):(theme&&themesSeen.includes(theme)?theme:(newest?purposeOf(newest):PURPOSE_DEFAULT));
    const trips=allTrips.filter(t=>purposeOf(t)===curTheme);
    const isAll=tripId==='all', current=isAll?null:(picked0||trips[0]);
    return {allTrips,newest,picked0,themesSeen,curTheme,trips,current,isAll};
  };
  // Trip period: date = 출발, optional endDate = 귀국 (legacy trips have date only). nights = whole days between, days = nights + 1.
  const dayOf = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s||'')); return m ? Date.UTC(+m[1], +m[2]-1, +m[3]) : NaN; };
  const shortDate = s => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(s||'')); return m ? `${Number(m[1])}.${Number(m[2])}` : String(s||''); };
  const periodOf = t => {
    const a = dayOf(t?.date), b = dayOf(t?.endDate);
    // No start date (meetups/dates may be open-ended): empty label → callers omit the period segment.
    if (Number.isNaN(a)) return { nights: null, days: null, range: '', stay: '', label: '' };
    if (Number.isNaN(b) || b < a) return { nights: null, days: null, range: String(t?.date||''), stay: '', label: String(t?.date||'') };
    const nights = Math.round((b - a) / 86400000), days = nights + 1, stay = nights === 0 ? '당일' : `${nights}박 ${days}일`;
    const range = nights === 0 ? shortDate(t.date) : `${shortDate(t.date)}–${shortDate(t.endDate)}`;
    return { nights, days, range, stay, label: `${range} · ${stay}` };
  };
  // 여행 리포트 (v17) character tiers by daily spend (total ÷ days). ONE map: tier → title / playful lines / art. `artFor(tier)` is the single
  // hook that returns the character markup — swap it for generated images later (`<img src=…>` keyed by tier.key) without touching the page.
  const REPORT_SEEN_KEY = 'don:report-seen:';
  const blob = (props, cls) => `<svg class="char ${cls}" viewBox="0 0 120 120" role="img" aria-hidden="true"><defs><linearGradient id="cg-${cls}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3df08a"/><stop offset=".7" stop-color="#22d3a0"/><stop offset="1" stop-color="#19c4a8"/></linearGradient></defs>`
    + `<ellipse cx="60" cy="108" rx="34" ry="6" fill="#17C97F" opacity=".18"/><circle cx="60" cy="62" r="40" fill="url(#cg-${cls})"/>`
    + `<circle cx="42" cy="66" r="6" fill="#ff9ab0" opacity=".55"/><circle cx="78" cy="66" r="6" fill="#ff9ab0" opacity=".55"/>`
    + `<path d="M44 56q5-6 10 0" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/><path d="M66 56q5-6 10 0" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/>`
    + `<path d="M52 72q8 8 16 0" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>${props}</svg>`;
  const REPORT_TIERS = [
    {max: 200000, key: 'thrifty', title: '알뜰살뜰 여행', lines: ['지갑이 웃고 있어요. 다음 여행 적금은 이미 시작!', '아낀 만큼 추억은 두 배였길 바라요.'],
      art: () => blob('<text x="88" y="104" font-size="30" text-anchor="middle">🐷</text><text x="24" y="30" font-size="16" text-anchor="middle">✨</text><text x="100" y="40" font-size="12" text-anchor="middle">💰</text>', 'thrifty')},
    {max: 500000, key: 'moment', title: '한 번뿐인 순간 누리자 여행', lines: ['지금 아니면 언제! 순간을 제대로 누렸어요.', '추억에 투자한 만큼 오래 남을 거예요.'],
      art: () => blob('<text x="20" y="34" font-size="22" text-anchor="middle">✨</text><text x="100" y="30" font-size="22" text-anchor="middle">🎉</text><text x="92" y="106" font-size="26" text-anchor="middle">🍹</text>', 'moment')},
    {max: Infinity, key: 'moneygun', title: '머니건 들고 돈 뿌리는 여행', lines: ['머니건 장전 완료! 돈이 비처럼 내렸어요.', '통장이 흔들렸지만 추억은 확실하네요.'],
      art: () => blob('<text x="94" y="92" font-size="30" text-anchor="middle">🔫</text><text x="22" y="28" font-size="20" text-anchor="middle">💸</text><text x="60" y="18" font-size="16" text-anchor="middle">💸</text><text x="104" y="48" font-size="18" text-anchor="middle">💸</text>', 'moneygun')},
  ];
  const tierOf = daily => REPORT_TIERS.find(t => daily <= t.max) || REPORT_TIERS[REPORT_TIERS.length - 1];
  const artFor = tier => (tier && typeof tier.art === 'function') ? tier.art() : '';
  const reportSeen = id => { try { return !!localStorage.getItem(REPORT_SEEN_KEY + id); } catch { return false; } };
  // Month metrics shared by the home 분석 tab and the 통계 page (single source of truth).
  // Approximation: tripCost has no own date, so travel spend is attributed to its trip's departure month.
  // Travel spend counts only what I paid (payer = me) — a shared trip's other members' rows are theirs.
  function metrics(records, mo, me='') {
    const of = kind => records.filter(r=>r.kind===kind);
    const monExp=counted(of('expense').filter(r=>String(r.date).slice(0,7)===mo)), monInc=of('income').filter(r=>String(r.date).slice(0,7)===mo);
    const fixed=total(monExp.filter(r=>r.flow==='fixed')), variable=total(monExp.filter(r=>r.flow!=='fixed'));
    const tripsInMonth=new Set(of('trip').filter(t=>String(t.date).slice(0,7)===mo).map(t=>String(t.id)));
    const travel=total(mine(counted(of('tripCost')).filter(c=>tripsInMonth.has(String(c.tripId))), me));
    const totalExpense=fixed+variable+travel, income=total(monInc);
    const saving=total(of('saving').filter(r=>r.month===mo),'contribution'), investment=total(of('investment').filter(r=>r.month===mo),'contribution');
    const saveInvest=saving+investment;
    const monAssets=of('asset').filter(r=>r.month===mo);
    return {income,fixed,variable,travel,totalExpense,saving,investment,saveInvest,net:income-totalExpense-saveInvest,
      assetTotal:total(monAssets),investVal:total(monAssets.filter(r=>r.category==='연금'||r.category==='투자')),monAssets};
  }
  function extras(page, {records,month,tripId,theme='',esc,money,btn,panel,empty,chips,categoryEmoji,txn,sheets,me='',members,payerName,email='',nickname='',tripAddOpen=false,membersOpen=false,today='',navRight='stats',navRightOptions={},bulk=new Set(),groupMenu=''}) {
    const of = kind => records.filter(r=>r.kind===kind);
    const add = (kind,label) => `<button type="button" class="tadd" data-ledger="new" data-value="${esc(kind)}" aria-label="${esc(label)}">＋</button>`;
    const autoTag = r => r.auto?' <em class="auto-tag" title="고정 항목에서 자동 추가됨">자동</em>':'';
    const editRow = (r,label,value) => btn('edit',`<span>${esc(label)}${autoTag(r)}</span><strong>${esc(value)} ›</strong>`,'budget-row',r.id);
    const emoji = typeof categoryEmoji==='function'?categoryEmoji:(window.categoryEmoji||(()=>'🧾'));
    // One-line transaction row shared with Home (app.js txn); fallback keeps the same shape without the inline category pill.
    const txnRow = (r,kind='expense',tag='') => typeof txn==='function'?txn(r,kind,tag):`<div class="txn${isExcluded(r)?' excluded':''}" role="button" tabindex="0" data-ledger="edit" data-value="${esc(r.id)}"><span class="row-icon" aria-hidden="true">${esc(emoji(r.category,kind))}</span><span class="details"><b>${esc(r.label||r.category)}</b>${autoTag(r)}${tag}</span><span class="cat-pill">${esc(r.category)}</span><strong>${money(r.amount)}</strong></div>`;
    // Travel payer: optional tripCost.payer; blank/missing counts as '나' (me). Uids (shared trips) show as member names.
    const nameOf = typeof payerName==='function'?payerName:(p=>p);
    const payerTag = r => isMine(r,me)?'':`<em class="payer-tag" title="지출자">${esc(nameOf(payerKey(r)))}</em>`;
    const list = (rows,render) => rows.length ? rows.map(render).join('') : empty('아직 등록한 항목이 없어요.');
    // Travel rows: small muted tags only when an attribute is NOT the default (사전 / 현금).
    const attrTags = r => (timingOf(r)!==TIMING_DEFAULT?`<em class="attr-tag" title="지출 시점">${TIMING[0]}</em>`:'')+(methodOf(r)!==METHOD_DEFAULT?`<em class="attr-tag" title="결제 수단">${METHOD[0]}</em>`:'');
    const stat = (label,value,cls='') => `<div class="stat-card ${cls}"><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`;
    const cards = html => `<div class="stat-cards">${html}</div>`;
    const headSum = (label,value) => `<div class="list-sum"><small>${label}</small><strong>${esc(value)}</strong></div>`;
    // Ranked list with proportional bars (largest first). pairs = [[label, amount], ...] already sorted desc.
    const ranked = (pairs,denominator) => {
      if(!pairs.length) return '';
      const max = Math.max(1,...pairs.map(p=>p[1]));
      return `<div class="rank">${pairs.map(([label,n])=>`<div class="rank-row"><div class="rank-head"><b>${esc(label)}</b><strong>${money(n)}</strong></div><div class="rank-bar"><i style="width:${Math.max(0,100*n/max)}%"></i></div><small>${percent(n,denominator)}</small></div>`).join('')}</div>`;
    };
    const pick = chips || ((_,rows)=>({html:'',rows}));
    if (page==='settings') {
      // v14 settings: three sections (계정 · 앱 설정 · 템플릿), read-only 40px rows; a tap opens the item modal (app.js itemSheet via data-ledger=edit),
      // the round ＋ in each panel header opens it empty (data-ledger=new / template-new). No inline forms remain on this page.
      const secLabel=t=>`<h3 class="sec-label">${t}</h3>`;
      const plus=(action,value,label)=>`<button type="button" class="tadd" data-ledger="${action}" data-value="${esc(value)}" aria-label="${esc(label)}">＋</button>`;
      // Compact row: label · muted meta · amount right; inactive items muted with a 중지 tag. Same `edit` action as every other row in the app.
      const irow=(r,meta,amount)=>`<button type="button" class="irow${r.active===false?' off':''}" data-ledger="edit" data-value="${esc(r.id)}"><span class="irow-main"><b>${esc(r.label||'')}</b>${meta?`<small>${esc(meta)}</small>`:''}</span>${r.active===false?'<em class="off-tag">중지</em>':''}<strong>${esc(amount)}</strong></button>`;
      const rows=(items,render,msg)=>items.length?`<div class="irows">${items.map(render).join('')}</div>`:empty(msg);
      // Templates live here (not on Home); Home only offers a compact picker that prefills the entry sheet.
      const tpls=of('template'), tplOf=t=>tpls.filter(r=>r.target===t);
      const group=(target,title)=>tplOf(target).length?`<div class="sub-head"><h3 class="sub">${title}</h3></div>`+rows(tplOf(target),r=>irow(r,r.category,money(r.amount)),''):'';
      const templates=panel('자주 쓰는 내역(템플릿)',tpls.length?group('expense','지출')+group('income','수입'):empty('아직 등록한 템플릿이 없어요.'),plus('template-new','expense','템플릿 추가'));
      // Recurring item lists (the spreadsheet's fixed list): kind='fixedItem' / kind='recurringItem'. app.js posts one row per active item
      // into every current/future month; editing here changes future months only.
      const fixedItems=of('fixedItem'), recItems=of('recurringItem');
      const itemsPanel=panel(`고정지출 항목 · 월 ${money(total(fixedItems.filter(r=>r.active!==false)))}`,rows(fixedItems,r=>irow(r,[r.category,r.day?`매월 ${r.day}일`:''].filter(Boolean).join(' · '),money(r.amount)),'아직 고정지출 항목이 없어요.'),plus('new','fixedItem','고정지출 항목 추가'));
      const recurringPanel=panel(`저축·투자 월 납입 항목 · 월 ${money(total(recItems.filter(r=>r.active!==false),'contribution'))}`,rows(recItems,r=>irow(r,r.target==='investment'?'투자':'저축',money(r.contribution)),'아직 월 납입 항목이 없어요.'),plus('new','recurringItem','월 납입 항목 추가'));
      // Category icons: every category seen in expense/travel/budget/template (expense kind) and income records, with its current emoji editable.
      const ko=(a,b)=>a.localeCompare(b,'ko');
      const expCats=[...new Set([...of('expense'),...of('tripCost'),...of('budget'),...of('template').filter(r=>r.target!=='income')].map(r=>r.category).filter(Boolean))].sort(ko);
      const incCats=[...new Set([...of('income'),...of('template').filter(r=>r.target==='income')].map(r=>r.category).filter(Boolean))].filter(c=>!expCats.includes(c)).sort(ko);
      // Rows = emoji · category; a tap opens the small emoji modal (app.js iconSheet; action icon-edit carries the category, data-kind the fallback kind).
      const iconRow=(c,kind)=>`<button type="button" class="irow icon-row" data-ledger="icon-edit" data-value="${esc(c)}" data-kind="${kind}"><span class="row-icon" aria-hidden="true">${esc(emoji(c,kind))}</span><span class="irow-main"><b>${esc(c)}</b></span><strong class="chev">›</strong></button>`;
      const iconRows=[...expCats.map(c=>iconRow(c,'expense')),...incCats.map(c=>iconRow(c,'income'))];
      const icons=panel('카테고리 아이콘',iconRows.length?`<details class="more icons"><summary>아이콘 바꾸기 · ${iconRows.length}개 카테고리</summary><div class="irows">${iconRows.join('')}</div></details>`:empty('지출이나 수입을 기록하면 카테고리별 아이콘을 바꿀 수 있어요.'));
      // Google Sheets link panel comes from sheets.js (renders from records alone, so it works even when Google is unreachable).
      let sheetsPanel='';try{sheetsPanel=typeof sheets?.panel==='function'?sheets.panel({records,esc,btn,panel,empty}):'';}catch(e){sheetsPanel=panel('구글 시트 연동',empty('구글 시트 연동 화면을 불러오지 못했어요.'));}
      // Account panel: 탈퇴 wipes every record then signs out (app.js 'delete-account', double confirm); legal pages linked at the very bottom.
      // Account panel: the ONLY place the email is shown; nickname (what trip members see) is edited inline here; 탈퇴 wipes every record then signs out.
      const account=panel('계정',`<div class="meta-line account-meta"><span class="account-email">${esc(email)}</span> · 기록 ${records.length}건</div><form id="ledger-nick-inline" class="nick-row"><label>닉네임<input name="nickname" type="text" required minlength="2" maxlength="12" autocomplete="nickname" value="${esc(nickname)}" placeholder="2~12자"></label><button class="primary">저장</button><p class="error" role="alert"></p></form><p class="account-foot">${btn('delete-account','탈퇴(계정·데이터 삭제)','danger')}<span class="legal-links"><a href="./privacy.html">개인정보처리방침</a> · <a href="./terms.html">이용약관</a></span></p>`);
      const monthBudgets=of('budget').filter(r=>r.month===month);
      // 화면: the bottom nav's right button (record kind 'pref' {key:'navRight', value}; app.js NAV_RIGHT). Chips = one per page, the active one mint.
      const navChips=`<div class="nav-label">오른쪽 버튼</div><div class="nav-choice" role="radiogroup" aria-label="오른쪽 버튼">${Object.entries(navRightOptions).map(([k,label])=>`<button type="button" class="nchip" role="radio" data-ledger="nav-right" data-value="${esc(k)}" aria-checked="${k===navRight}" aria-pressed="${k===navRight}">${esc(label)}</button>`).join('')}</div>`;
      const screen=panel('화면',navChips);
      const budgets=panel(`${Number(month.slice(5))}월 카테고리 예산 · ${money(total(monthBudgets))}`,list(monthBudgets,r=>editRow(r,r.category,money(r.amount))),btn('budgets','예산 설정','text'));
      return secLabel('계정')+account+sheetsPanel+secLabel('앱 설정')+screen+icons+budgets+secLabel('템플릿')+itemsPanel+recurringPanel+templates;
    }
    if (page==='travel') {
      // Layout: theme index → tab strip (전체 · the theme's groups by date desc; default = latest) → two-line header (name + tools / period · 👥 N명) → compact
      // stats card (totals line · category chips · 사용자별 chips) → 비용 내역 with an inline add row. Members live in a popover behind 👥. No page title.
      // 테마 예산 (v12): the page opens with a THEME INDEX (one tile per purpose present + ＋), then the group strip filtered to that theme
      // (전체 first = analysis across the theme's groups), then the group content. Resolution lives in `resolveTrip` (shared with app.js
      // `currentTrip()` so 비용 추가 / 초대 act on the group that is actually shown, not the newest-by-date one).
      const {allTrips,picked0,themesSeen,curTheme,trips,current,isAll}=resolveTrip(records,tripId,theme);
      const tile=p=>`<button type="button" class="theme-tile" role="tab" data-ledger="theme-tab" data-value="${esc(p)}" aria-pressed="${p===curTheme}"><i class="tt-purpose" aria-hidden="true">${purposeEmoji(p)}</i><span>${esc(p)}</span></button>`;
      const themeIndex=`<div class="theme-index" role="tablist" aria-label="테마 선택">${allTrips.length?themesSeen.map(tile).join(''):''}<button type="button" class="theme-tile theme-add tadd" data-ledger="trip-add" data-value="${esc(allTrips.length?curTheme:'')}" aria-label="테마 예산 추가">＋</button></div>`;
      // v18: the horizontal group strip is GONE. Groups are picked from `.group-menu` (a bottom-sheet <dialog>, rendered while ctx.groupMenu names a
      // theme): 전체 (분석) first, then the theme's groups newest first as `name · period` rows (shared = 👥). Opened by a long-press on a theme tile
      // or a tap on the group name in the header (▾ caret).
      const gmTheme=groupMenu&&themesSeen.includes(groupMenu)?groupMenu:'';
      const gmRow=t=>`<button type="button" class="gm-row" role="menuitemradio" data-ledger="group-pick" data-value="${esc(t.id)}" aria-pressed="${t===current}"><b>${sharedTrip(t,members)?'👥 ':''}${esc(t.label)}</b><small>${esc(periodOf(t).label||'')}</small></button>`;
      const menu=gmTheme?`<dialog class="group-menu" aria-label="${esc(gmTheme)} 그룹 선택"><div class="gm-head"><h3>${esc(purposeEmoji(gmTheme))} ${esc(gmTheme)}</h3>${btn('group-close','닫기','text')}</div><div class="gm-rows" role="menu"><button type="button" class="gm-row gm-all" role="menuitemradio" data-ledger="group-pick" data-value="all" aria-pressed="${isAll&&curTheme===gmTheme}"><b>전체 (분석)</b><small>${allTrips.filter(t=>purposeOf(t)===gmTheme).length}개</small></button>${allTrips.filter(t=>purposeOf(t)===gmTheme).map(gmRow).join('')}</div></dialog>`:'';
      const strip=themeIndex+menu;
      // Create flow (one screen): 목적 chips · 이름 · 기간(선택) · 예산 · 카테고리 템플릿 · 초대 toggle → 만들기. Inline on the welcome screen; the ＋ opens
      // the same form in a modal (app.js tripCreate → extras.tripAddForm).
      const addForm=!allTrips.length?tripAddForm({esc,today,emoji}):'';
      const costsByTrip=new Map(trips.map(t=>[String(t.id),[]]));
      for(const cost of of('tripCost')) costsByTrip.get(String(cost.tripId))?.push(cost);
      const all=[...costsByTrip.values()].flat();
      const line=(parts)=>`<div class="trip-line">${parts.filter(Boolean).join(' · ')}</div>`;
      const kv=(k,v,cls='')=>`<span>${k} <b class="${cls}">${v}</b></span>`;
      // Welcome (no groups yet): headline + the create flow inline.
      if(!allTrips.length) return strip+`<section class="panel trip-empty trip-welcome"><h2 class="welcome-title">테마별로 예산을 관리해보세요</h2><p class="welcome-sub">여행·모임·데이트·기념일 예산을 함께 기록해요.</p>${addForm}</section>`;
      if(isAll){
        // 전체 = analysis page over the selected theme's groups (date desc): one-line summary → 테마별 총 지출 (SVG bars, my share = darker inner bar) →
        // 카테고리 비교 (stacked SVG bars, top 6 categories + 기타, tap a legend chip to highlight) → 사전 vs 현장 / 현금 vs 카드
        // (two-segment ratio bars: overall + per group) → the compact per-group list. The theme index above replaces the old purpose filter chips.
        const stats=trips.map(t=>{const rows=counted(costsByTrip.get(String(t.id))||[]);const by=new Map();for(const r of rows){const c=r.category||'기타';by.set(c,(by.get(c)||0)+(Number(r.amount)||0));}
          return {t,rows,total:total(rows),my:total(mine(rows,me)),by,pre:total(rows.filter(r=>timingOf(r)===TIMING[0])),cash:total(rows.filter(r=>methodOf(r)===METHOD[0]))};});
        const T=esc(curTheme);
        const allRows=stats.flatMap(s=>s.rows), grand=total(allRows), myAll=total(mine(allRows,me));
        const summary=line([`<span>${T} <b>${stats.length}개</b></span>`,kv('총 지출',money(grand)),kv('내 지출',money(myAll))]);
        const trunc=(s,n=8)=>{const a=[...String(s)];return a.length>n?a.slice(0,n-1).join('')+'…':s;};
        const W=360,LW=108,AW=76,RH=34,BW=W-LW-AW,max=Math.max(1,...stats.map(s=>s.total));
        const rowLabel=(s,mid)=>`<text class="tlabel" x="0" y="${mid-2}">${esc(trunc(s.t.label,8))}</text><text class="tdate" x="0" y="${mid+10}">${esc(periodOf(s.t).nights==null?(s.t.date||''):periodOf(s.t).range)}</text>`;
        const svgOf=(cls,label,inner)=>`<svg class="tall-svg ${cls}" viewBox="0 0 ${W} ${stats.length*RH+4}" role="img" aria-label="${label}">${inner}</svg>`;
        const noCost=empty(`비용을 기록하면 ${T}별 비교를 볼 수 있어요.`);
        // (b) 테마별 총 지출: total bar (light mint) with my share as a darker inner bar; amounts right-aligned.
        const bars=grand?svgOf('tbar',`${T}별 총 지출과 내 지출`,stats.map((s,i)=>{const mid=i*RH+2+RH/2,len=Math.round(BW*s.total/max),myLen=Math.round(BW*s.my/max);
          return `<g class="tbar-row" data-trip="${esc(s.t.id)}" data-total="${s.total}" data-my="${s.my}">${rowLabel(s,mid)}<rect class="ttotal" x="${LW}" y="${mid-8}" width="${len}" height="16" rx="4"/><rect class="tmine" x="${LW}" y="${mid-5}" width="${myLen}" height="10" rx="3"/><text class="tamt" x="${W}" y="${mid+4}" text-anchor="end">${money(s.total)}</text></g>`;}).join(''))
          +`<div class="legend tall-legend"><span><i class="ttotal"></i>총 지출</span><span><i class="tmine"></i>내 지출</span></div>`:noCost;
        // (c) 여행별 카테고리 비교: stacked by category, shared palette; categories past the top 6 fold into 기타.
        const catSum=new Map();for(const s of stats)for(const [c,v] of s.by)catSum.set(c,(catSum.get(c)||0)+v);
        const rankedCats=[...catSum].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ko')).map(x=>x[0]);
        const OTHER='기타', top=rankedCats.slice(0,6), rest=rankedCats.slice(6), keys=rest.length&&!top.includes(OTHER)?[...top,OTHER]:top;
        const CAT_COLORS=['#17C97F','#3ac8f2','#f5b942','#d94f4f','#8b7bf2','#f08ab4','#9aa7b4'];
        const colorOf=k=>k===OTHER&&rest.length?CAT_COLORS[6]:CAT_COLORS[keys.indexOf(k)]||CAT_COLORS[6];
        const seriesOf=s=>{const m=new Map(keys.map(k=>[k,0]));for(const [c,v] of s.by){const k=top.includes(c)?c:OTHER;m.set(k,(m.get(k)||0)+v);}return m;};
        const stacked=grand?svgOf('tcat',`${T}별 카테고리 비교`,stats.map((s,i)=>{const mid=i*RH+2+RH/2;let x=LW;
          const segs=[...seriesOf(s)].filter(([,v])=>v>0).map(([k,v])=>{const w=Math.max(1,Math.round(BW*v/max)),r=`<rect class="seg" data-cat="${esc(k)}" x="${x}" y="${mid-8}" width="${w}" height="16" fill="${colorOf(k)}"/>`;x+=w;return r;}).join('');
          return `<g class="tcat-row" data-trip="${esc(s.t.id)}">${rowLabel(s,mid)}${segs}<text class="tamt" x="${W}" y="${mid+4}" text-anchor="end">${money(s.total)}</text></g>`;}).join(''))
          +`<div class="legend tall-legend cat-legend">${keys.map(k=>`<button type="button" class="lg" data-ledger="cat-hl" data-value="${esc(k)}" aria-pressed="false"><i style="background:${colorOf(k)}"></i>${esc(emoji(k,'expense'))} ${esc(k)}</button>`).join('')}</div>`:noCost;
        // (d)(e) two-segment ratio bars: overall (with amounts) + one mini bar per trip with percentages.
        const pct=(a,b)=>a+b?Math.round(100*a/(a+b)):0;
        const ratio=(title,aLabel,bLabel,aOf,cls)=>{const A=stats.reduce((n,s)=>n+aOf(s),0),B=grand-A,pa=pct(A,B);
          const seg=(a,b)=>`<div class="ratio ${cls}" role="img" aria-label="${aLabel} ${pct(a,b)}% · ${bLabel} ${100-pct(a,b)}%"><i class="ra" style="width:${pct(a,b)}%"></i><i class="rb" style="width:${100-pct(a,b)}%"></i></div>`;
          const head=`<div class="ratio-head ${cls}"><span><i class="dot ra"></i>${aLabel} <b>${pa}%</b> <small>${money(A)}</small></span><span><i class="dot rb"></i>${bLabel} <b>${100-pa}%</b> <small>${money(B)}</small></span></div>${seg(A,B)}`;
          const rows=stats.filter(s=>s.total>0).map(s=>{const a=aOf(s),b=s.total-a;return `<div class="ratio-row ${cls}" data-trip="${esc(s.t.id)}" data-a="${a}" data-b="${b}"><b>${esc(s.t.label)}</b>${seg(a,b)}<small>${pct(a,b)}% · ${100-pct(a,b)}%</small></div>`;}).join('');
          return panel(title,grand?head+`<div class="ratio-rows">${rows}</div>`:empty('비용을 기록하면 비율을 볼 수 있어요.'));};
        // 현장 reads 당일 when none of the shown groups is a 여행 (meetups/dates spend on the day itself).
        const onsite=stats.length&&stats.every(s=>purposeOf(s.t)!==PURPOSE_DEFAULT)?'당일':TIMING[1];
        const timingCard=ratio(`${TIMING[0]} vs ${onsite}`,TIMING[0],onsite,s=>s.pre,'r-timing'), methodCard=ratio('현금 vs 카드',METHOD[0],METHOD[1],s=>s.cash,'r-method');
        // Per-group list: emoji name · 시작 (–종료 · N박) · total · my. Legacy date-only groups show just the date; dateless ones none.
        const when=t=>{const p=periodOf(t);return p.nights==null?esc(t.date||''):`${esc(p.range)} · ${esc(p.nights===0?'당일':p.nights+'박')}`;};
        const rowsHtml=stats.map(s=>`<div class="trow" data-trip="${esc(s.t.id)}" data-purpose="${esc(purposeOf(s.t))}"><b>${sharedTrip(s.t,members)?'👥 ':''}${esc(s.t.label)}</b><small class="trow-when">${when(s.t)}</small><strong>${money(s.total)}</strong><small class="trow-my">내 ${money(s.my)}</small></div>`).join('');
        return strip+addForm+`<section class="panel trip-all" data-theme="${T}"><div class="panel-head trip-head"><div class="trip-name" role="button" tabindex="0" data-ledger="group-menu" data-value="all" aria-haspopup="menu" aria-expanded="${!!gmTheme}" title="그룹 고르기"><h2 class="trip-title"><b>${T} 전체</b></h2></div></div>${summary}</section>`
          +panel(`${T}별 총 지출`,bars)+panel(`${T}별 카테고리 비교`,stacked)+timingCard+methodCard
          +`<section class="panel trip-list"><div class="panel-head"><h2>${T} 목록 · ${stats.length}개</h2></div><div class="trows">${rowsHtml}</div></section>`;
      }
      const costs=costsByTrip.get(String(current.id));
      const shared=sharedTrip(current,members), owner=!current.shared, memb=members?.get(String(current.id))||[];
      // Header line: ✈︎ name · date · 👥 N명 (shared only; tap = member popover). Tools: owner 수정 / 초대 / 삭제, member 나가기 — RLS enforces it.
      const ICON={edit:'<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/>',invite:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M18 8v6M15 11h6"/>',del:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',leave:'<path d="M10 4H5v16h5M14 8l5 4-5 4M19 12H9"/>'};
      const ibtn=(action,label,icon,value)=>`<button type="button" class="ibtn" data-ledger="${action}" data-value="${esc(value)}" title="${label}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[icon]}</svg></button>`;
      const tools=btn('report','리포트 ›','text report-btn',current.id)+(owner?ibtn('edit','테마 예산 수정','edit',current.id)+ibtn('invite','초대하기','invite',current.id)+ibtn('delete','테마 예산 삭제','del',current.id):ibtn('leave','나가기','leave',current.id));
      const memBtn=shared?`<button type="button" class="mem-toggle" data-ledger="members-toggle" data-value="${esc(current.id)}" aria-expanded="${!!membersOpen}">👥 ${memb.length||'…'}명</button>`:'';
      // Header (v12, two lines): line 1 = name (wraps, never truncated) + right-aligned tools; line 2 (`.tt-sub`, small muted) = period
      // ('3.2–3.8 · 6박 7일', same day '3.2 · 당일', legacy plain date) · 👥 N명 — rendered only when there is a date or the group is shared.
      // The purpose emoji lives in the theme index now, not here.
      const period=periodOf(current), purpose=purposeOf(current);
      const sub=[period.label?`<span class="tt-date" data-nights="${period.nights??''}">${esc(period.label)}</span>`:'',memBtn].filter(Boolean);
      const head=`<div class="panel-head trip-head"><div class="trip-name" role="button" tabindex="0" data-ledger="group-menu" data-value="${esc(current.id)}" aria-haspopup="menu" aria-expanded="${!!gmTheme}" title="다른 그룹 보기"><h2 class="trip-title" data-purpose="${esc(purpose)}"><b>${esc(current.label)}</b></h2>${sub.length?`<div class="tt-sub">${sub.join('<span class="dot-sep"> · </span>')}</div>`:''}</div><div class="actions">${tools}</div></div>`;
      // Member popover (chips with nicknames; owner ✕ per member, member 나가기) — never emails.
      const chip=m=>`<span class="mchip${m.member===me?' me':''}"><span>${esc(m.displayName||'멤버')}</span>${m.isOwner?'<i class="owner-badge">소유자</i>':''}${owner&&!m.isOwner?btn('member-remove','✕','icon',m.member):''}</span>`;
      const popover=shared&&membersOpen?`<div class="members" aria-label="멤버">${memb.length?memb.map(chip).join(''):'<small class="muted">불러오는 중…</small>'}${!owner?btn('leave','나가기','text',current.id):''}</div>`:'';
      // Stats: line 1 totals (budget only when > 0), line 2 category chips, line 3 사용자별 (shared trips, or a private trip where someone else paid).
      const budget=Number(current.budget)||0, cnt=counted(costs), actual=total(cnt), own=total(mine(cnt,me));
      const totals=line([kv('총 지출',money(actual)),kv('내 지출',money(own)),budget>0?kv('예산',money(budget)):'',budget>0?kv('잔액',money(budget-actual),budget-actual<0?'neg':''):'']);
      const byPayer=shared||costs.some(r=>!isMine(r,me));
      // Shared trips: payer values are member uids; a legacy free-text payer (set before sharing) counts for the row's writer.
      const memberIds=new Set(memb.map(m=>m.member).concat(me?[me]:[]));
      const sharedKey=r=>{const k=payerKey(r);return memberIds.has(k)?k:(r.shared?String(r.ownerId||''):me);};
      const payers=byPayer?pick('travel-payer:'+current.id,costs,{by:shared?sharedKey:payerKey,pills:true,label:'사용자별',labelOf:p=>nameOf(p),ensure:shared?[...memb.map(m=>m.member),me].filter(Boolean):[],excluded:isExcluded}):{bar:'',rows:costs,active:new Set()};
      const picked=pick('travel:'+current.id,payers.rows,{excluded:isExcluded});
      const shown=picked.rows, labels=[...[...payers.active].map(nameOf),...[...picked.active].map(c=>c===EXCLUDE_KEY?EXCLUDE_LABEL:c)].map(esc).join(' · ');
      const shownCnt=picked.active.has(EXCLUDE_KEY)?shown:counted(shown);
      const listHead=(payers.active.size||picked.active.size)?`<div class="list-sum"><small>${labels} · ${shown.length}건 · 내 지출 ${money(total(mine(shownCnt,me)))}</small><strong>${money(total(shownCnt))}</strong></div>`:'';
      // Rows: emoji · label · (payer nickname, muted) · category pill · amount. Shared trips name every payer; private ones only non-나 payers.
      const tag=r=>((shared||!isMine(r,me))?`<em class="payer-tag" title="지출자">${esc(nameOf(payerKey(r)))}</em>`:'')+attrTags(r);
      // Costs grouped under day headers (newest first); rows without a 일자 (legacy) sit last under '날짜 없음'.
      const DOW=['일','월','화','수','목','금','토'];
      const dayHead=d=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d||''));if(!m)return '날짜 없음';const dt=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]));return `${Number(m[2])}월 ${Number(m[3])}일 (${DOW[dt.getDay()]})`;};
      // Bulk selection (long-press → app.js `bulk`): selected rows get `.sel` + a check mark; a sticky bar above the list offers the actions.
      const selRow=r=>{const html=txnRow(r,'expense',tag(r));return bulk.has(String(r.id))?html.replace(/class="txn( excluded)?"/,'class="txn sel$1" aria-pressed="true"'):html;};
      const byDay=rows=>{if(!rows.length)return empty('아직 등록한 항목이 없어요.');const sorted=rows.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));let out='',cur=null;for(const r of sorted){const d=String(r.date||'');if(d!==cur){cur=d;out+=`<div class="day-head">${esc(dayHead(d))}</div>`;}out+=selRow(r);}return out;};
      const selN=shown.filter(r=>bulk.has(String(r.id))).length;
      const bulkBar=bulk.size?`<div class="bulk-bar" role="toolbar" aria-label="선택 항목 작업"><strong>${selN}건 선택</strong><div class="bulk-acts">${btn('bulk-all','전체','text')}${btn('bulk-date','일자','text')}${btn('bulk-cat','분류','text')}${btn('bulk-delete','삭제','text danger')}${btn('bulk-clear','취소','text')}</div></div>`:'';
      // v16: the rows (and the sticky bulk bar) live in `.list-scroll`, an inner scroller sized by app.js fitLists() so the stats card stays put.
      return strip+addForm
        +`<section class="panel trip">${head}${popover}${totals}${picked.bar}${payers.bar}</section>`
        +`<section class="panel trip-costs${bulk.size?' bulk-on':''}"><div class="panel-head"><h2>비용 내역 · ${costs.length}건</h2><div class="actions">${btn('fx','환율','text')}${add('tripCost','비용 추가')}</div></div>${listHead}<div class="list-scroll">${costs.length?bulkBar:''}${byDay(shown)}</div></section>`;
    }
    if (page==='report') {
      // 여행 리포트 (v17): ← link → group strip (all groups, current pressed) → hero (tier character by daily spend) → 카테고리 donut → 가장 많이 쓴 날 →
      // 다른 여행과 비교 → 사용자별 지출 → Top 3 · 사전/현장 · 현금/카드 · 예산 대비. Every amount goes through counted() (제외 rows never count).
      // First visit per group (localStorage REPORT_SEEN_KEY + id) shows the greeting with the 그럼~! button (app.js 'report-go' sets the key).
      const {allTrips,current}=resolveTrip(records,tripId,theme);
      const back=`<div class="report-top">${btn('page','← 테마 예산','text back-btn','travel')}<span class="report-kicker">여행 리포트</span></div>`;
      if(!current) return back+panel('여행 리포트',empty('리포트를 볼 테마 예산이 없어요.'));
      const id=String(current.id), purpose=purposeOf(current), isTravel=purpose===PURPOSE_DEFAULT, noun=isTravel?'여행':purpose;
      const rows=counted(of('tripCost').filter(c=>String(c.tripId)===id)), sum=total(rows), amt=r=>Number(r.amount)||0;
      const isDay=d=>/^\d{4}-\d{2}-\d{2}$/.test(String(d||''));
      const period=periodOf(current), dates=[...new Set(rows.map(r=>String(r.date||'')).filter(isDay))].sort();
      const daysOf=t=>{const p=periodOf(t);if(p.days)return p.days;const ds=new Set(counted(of('tripCost').filter(c=>String(c.tripId)===String(t.id))).map(r=>String(r.date||'')).filter(isDay));return ds.size||1;};
      const days=daysOf(current), daily=Math.round(sum/days), tier=tierOf(daily);
      const hash=s=>[...String(s)].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,7);
      const art=`<div class="report-art" data-tier="${tier.key}">${artFor(tier)}</div>`;
      if(!reportSeen(id)) return back+`<section class="panel report-greet" data-trip="${esc(id)}">${art}<h2 class="greet-title">${isTravel?'여행 잘 다녀오셨나요?':'잘 즐기셨나요?'}</h2><p class="greet-sub">${esc(current.label)}의 지출을 리포트로 정리했어요.</p><button type="button" class="primary" data-ledger="report-go" data-value="${esc(id)}">그럼~!</button></section>`;
      // Group strip: every group (date desc), the reported one pressed.
      const strip=`<div class="trip-strip report-strip"><div class="trip-tabs" role="tablist" aria-label="리포트 그룹 선택">${allTrips.map(t=>`<button type="button" class="ttab" role="tab" data-ledger="report-trip" data-value="${esc(t.id)}" aria-pressed="${String(t.id)===id}">${esc(t.label)}</button>`).join('')}</div></div>`;
      const stay=period.stay||`${days}일`;
      // Hero facts = three stacked stat cells (label above value) so no number is ever split from its unit on a narrow screen.
      const statCell=(k,v)=>`<div class="stat"><small>${esc(k)}</small><b>${v}</b></div>`;
      const hero=`<section class="panel report-hero tier-${tier.key}">${art}<div class="hero-text"><small class="hero-name">${esc(current.label)}</small><h2 class="tier-title">${esc(tier.title)}</h2><p class="tier-line">${esc(tier.lines[hash(id)%tier.lines.length])}</p></div><div class="hero-stats">${statCell('하루 평균',money(daily))}${statCell('기간',esc(stay))}${statCell('총 지출',money(sum))}</div></section>`;
      const noData=msg=>empty(msg);
      // (b) 카테고리별 지출 donut: top 6 + 기타, legend with % and amounts.
      const CAT_COLORS=['#17C97F','#3ac8f2','#f5b942','#d94f4f','#8b7bf2','#f08ab4','#9aa7b4'];
      const by=new Map();for(const r of rows){const c=r.category||'기타';by.set(c,(by.get(c)||0)+amt(r));}
      const rankedCats=[...by].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ko'));
      let segs=rankedCats.slice(0,6);const restSum=rankedCats.slice(6).reduce((n,x)=>n+x[1],0);
      if(restSum){const i=segs.findIndex(s=>s[0]==='기타');if(i>=0)segs[i]=['기타',segs[i][1]+restSum];else segs=[...segs,['기타',restSum]];}
      const R=44,C=2*Math.PI*R;let off=0;
      const donutSvg=`<svg class="donut-svg" viewBox="0 0 120 120" role="img" aria-label="카테고리별 지출 비율"><circle cx="60" cy="60" r="${R}" fill="none" stroke="#f1f4f7" stroke-width="18"/>${segs.map(([c,v],i)=>{const len=C*v/sum,s=`<circle class="seg" data-cat="${esc(c)}" cx="60" cy="60" r="${R}" fill="none" stroke="${c==='기타'&&restSum?CAT_COLORS[6]:CAT_COLORS[i%7]}" stroke-width="18" stroke-dasharray="${len.toFixed(2)} ${(C-len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 60 60)"/>`;off+=len;return s;}).join('')}<text x="60" y="56" text-anchor="middle" class="donut-pct">${segs.length?percent(segs[0][1],sum):''}</text><text x="60" y="72" text-anchor="middle" class="donut-cat">${esc(segs[0]?.[0]||'')}</text></svg>`;
      const legend=`<div class="donut-legend">${segs.map(([c,v],i)=>`<div class="lg-row"><i style="background:${c==='기타'&&restSum?CAT_COLORS[6]:CAT_COLORS[i%7]}"></i><span class="lg-name">${esc(emoji(c,'expense'))} ${esc(c)}</span><span class="lg-amt"><small>${percent(v,sum)}</small><strong>${money(v)}</strong></span></div>`).join('')}</div>`;
      const donut=panel('카테고리별 지출',sum?`<div class="donut">${donutSvg}${legend}</div>`:noData('비용을 기록하면 카테고리별 비율을 볼 수 있어요.'));
      // (c) 가장 많이 쓴 날: one bar per day across the period (dated rows outside it included), undated rows under 날짜 없음; the max day highlighted.
      const DOW=['일','월','화','수','목','금','토'];
      const dayLabel=d=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(d);if(!m)return '날짜 없음';return `${Number(m[2])}월 ${Number(m[3])}일 (${DOW[new Date(Number(m[1]),Number(m[2])-1,Number(m[3])).getDay()]})`;};
      const byDay=new Map();for(const r of rows){const d=isDay(r.date)?String(r.date):'';byDay.set(d,(byDay.get(d)||0)+amt(r));}
      let keys=[];if(period.days&&period.days<=31){const a=dayOf(current.date);for(let i=0;i<period.days;i++){const dt=new Date(a+i*86400000);keys.push(dt.toISOString().slice(0,10));}}
      keys=[...new Set([...keys,...dates])].sort();if(byDay.has(''))keys.push('');
      const maxDay=Math.max(0,...keys.map(k=>byDay.get(k)||0)), maxKey=keys.find(k=>(byDay.get(k)||0)===maxDay&&maxDay>0);
      const topItem=maxKey!=null?rows.filter(r=>(isDay(r.date)?String(r.date):'')===maxKey).sort((a,b)=>amt(b)-amt(a))[0]:null;
      const dense=keys.length>10;
      const dayBars=`<div class="daybars${dense?' dense':''}" role="img" aria-label="일별 지출">${keys.map(k=>{const v=byDay.get(k)||0,isMax=k===maxKey;const m=/^\d{4}-(\d{2})-(\d{2})$/.exec(k);const lab=m?`${Number(m[1])}.${Number(m[2])}`:'없음';return `<div class="daybar${isMax?' max':''}" title="${esc(dayLabel(k))} · ${money(v)}"><i style="height:${maxDay?Math.max(v?4:0,Math.round(100*v/maxDay)):0}%"></i><small${dense&&!isMax&&k!==keys[0]&&k!==keys[keys.length-1]?' class="hide"':''}>${lab}</small></div>`;}).join('')}</div>`;
      const maxLine=maxKey!=null?`<div class="meta-line max-line"><span class="max-day"><b>${esc(dayLabel(maxKey))}</b> <b>${money(maxDay)}</b></span>${topItem?`<span class="max-top">최고 ${esc(emoji(topItem.category,'expense'))} <span class="max-name">${esc(topItem.label||topItem.category)}</span> <b>${money(amt(topItem))}</b></span>`:''}</div>`:'';
      const dayCard=panel('가장 많이 쓴 날',sum?maxLine+dayBars:noData('비용에 일자를 적으면 날짜별 지출을 볼 수 있어요.'));
      // (d) 다른 여행과 비교: daily average of every group with the same purpose (current highlighted) + vs the average of the others.
      const peers=allTrips.filter(t=>purposeOf(t)===purpose).map(t=>{const rs=counted(of('tripCost').filter(c=>String(c.tripId)===String(t.id)));const tot=total(rs);return {t,tot,daily:Math.round(tot/daysOf(t))};}).filter(p=>p.tot>0||String(p.t.id)===id);
      const others=peers.filter(p=>String(p.t.id)!==id);
      let cmpCard='';
      if(others.length){const maxD=Math.max(1,...peers.map(p=>p.daily));const avg=others.reduce((n,p)=>n+p.daily,0)/others.length;const diff=avg?Math.round(100*(daily-avg)/avg):0;
        // ≤ 2 short sentences; numbers never split from their unit (nowrap <b>).
        const line=`<div class="meta-line cmp-line">${avg?(Math.abs(diff)<1?`다른 ${esc(noun)} 평균과 비슷해요.`:`다른 ${esc(noun)} 평균보다 <b class="${diff>0?'neg':'pos'}">${Math.abs(diff)}% ${diff>0?'더':'덜'}</b> 썼어요.`):`다른 ${esc(noun)}에는 아직 비용이 없어요.`}</div>`;
        const barsC=peers.sort((a,b)=>b.daily-a.daily).map(p=>`<div class="cmp-row${String(p.t.id)===id?' me':''}"><b>${esc(p.t.label)}</b><div class="cmp-bar"><i style="width:${Math.round(100*p.daily/maxD)}%"></i></div><strong>${money(p.daily)}</strong></div>`).join('');
        cmpCard=panel('다른 여행과 비교 · 하루 평균',line+`<div class="cmp-rows">${barsC}</div>`);}
      // (e) 사용자별 지출: per payer (nicknames; 나 = me) with share bars; shared groups get a settlement hint against the equal share.
      const shared=sharedTrip(current,members), memb=members?.get(id)||[];
      const memberIds=new Set(memb.map(m=>m.member).concat(me?[me]:[]));
      const keyOf=r=>{const k=payerKey(r);return shared?(memberIds.has(k)?k:(r.shared?String(r.ownerId||''):me)):k;};
      const isMe=k=>k===ME||(!!me&&k===me);
      const byPayer=new Map();if(shared)for(const m of memb)byPayer.set(m.member,0);if(shared&&me)byPayer.set(me,byPayer.get(me)||0);
      for(const r of rows){const k=keyOf(r);byPayer.set(k,(byPayer.get(k)||0)+amt(r));}
      const payers=[...byPayer].sort((a,b)=>b[1]-a[1]);
      const nameFor=k=>isMe(k)?'나':nameOf(k);
      const payerRows=payers.map(([k,v])=>`<div class="payer-row${isMe(k)?' me':''}"><b>${esc(nameFor(k))}</b><div class="cmp-bar"><i style="width:${sum?Math.round(100*v/sum):0}%"></i></div><small>${percent(v,sum)}</small><strong>${money(v)}</strong></div>`).join('');
      let settle='';
      if(payers.length>1&&sum){const share=sum/payers.length;const over=payers.filter(p=>p[1]-share>=1),under=payers.filter(p=>share-p[1]>=1);
        const part=(list,word)=>list.map(([k,v])=>`<span class="settle-part">${esc(nameFor(k))} <b>${money(Math.round(Math.abs(v-share)))}</b> ${word} 냈어요</span>`).join(' · ');
        settle=`<div class="meta-line settle"><span class="settle-part">1인당 <b>${money(Math.round(share))}</b></span><br>${over.length||under.length?[part(over,'더'),part(under,'덜')].filter(Boolean).join(' · '):'똑같이 나눠 냈어요'}</div>`;}
      const payerCard=panel('사용자별 지출',sum?`<div class="payer-rows">${payerRows}</div>${settle}`:noData('비용을 기록하면 사용자별 지출을 볼 수 있어요.'));
      // (f) extras: Top 3 items · 사전 vs 현장(당일) · 현금 vs 카드 · 예산 대비.
      const top3=rows.slice().sort((a,b)=>amt(b)-amt(a)).slice(0,3);
      const top3Html=top3.length?`<ol class="top3">${top3.map((r,i)=>`<li><i class="rank-no">${i+1}</i><span class="row-icon" aria-hidden="true">${esc(emoji(r.category,'expense'))}</span><span class="details"><b>${esc(r.label||r.category)}</b><small>${esc(r.category||'기타')}${isDay(r.date)?` · ${esc(shortDate(r.date))}`:''}</small></span><strong>${money(amt(r))}</strong></li>`).join('')}</ol>`:noData('비용을 기록하면 큰 지출 순위를 볼 수 있어요.');
      const pct=(a,b)=>a+b?Math.round(100*a/(a+b)):0;
      const ratio2=(aLabel,bLabel,A,B,cls)=>`<div class="ratio-head ${cls}"><span><i class="dot ra"></i>${aLabel} <b>${pct(A,B)}%</b> <small>${money(A)}</small></span><span><i class="dot rb"></i>${bLabel} <b>${100-pct(A,B)}%</b> <small>${money(B)}</small></span></div><div class="ratio ${cls}" role="img" aria-label="${aLabel} ${pct(A,B)}% · ${bLabel} ${100-pct(A,B)}%"><i class="ra" style="width:${pct(A,B)}%"></i><i class="rb" style="width:${100-pct(A,B)}%"></i></div>`;
      const pre=total(rows.filter(r=>timingOf(r)===TIMING[0])), cash=total(rows.filter(r=>methodOf(r)===METHOD[0])), onsite=isTravel?TIMING[1]:'당일';
      const ratios=sum?`<div class="ratio-pair"><div><h3 class="sub">${TIMING[0]} vs ${onsite}</h3>${ratio2(TIMING[0],onsite,pre,sum-pre,'r-timing')}</div><div><h3 class="sub">현금 vs 카드</h3>${ratio2(METHOD[0],METHOD[1],cash,sum-cash,'r-method')}</div></div>`:'';
      const budget=Number(current.budget)||0, used=budget>0?Math.round(100*sum/budget):0;
      const budgetHtml=budget>0?`<div class="budget-vs${sum>budget?' over':''}"><div class="meta-line"><span class="nw">예산 ${money(budget)} 중 <b>${used}%</b> 사용</span> · <span class="nw">${sum>budget?`초과 <b>${money(sum-budget)}</b>`:`남음 <b>${money(budget-sum)}</b>`}</span></div>${bar(Math.min(100,used),'예산 사용률 ')}</div>`:'';
      const extraCard=panel('큰 지출 Top 3',top3Html)+(ratios||budgetHtml?panel('지출 방식',ratios+budgetHtml):'');
      return back+strip+hero+donut+dayCard+cmpCard+payerCard+extraCard;
    }
    if (page==='stats') {
      const [y] = month.split('-').map(Number);
      const prev = prevMonth(month);
      const exp=of('expense'), assets=of('asset'), goals=of('goal'), targets=of('assetTarget');
      // 월별요약: one row per metric, columns = this month / 연간합계 / 월평균 (shared metrics()).
      const monthMetrics = mo => metrics(records, mo, me);
      const months=Array.from({length:12},(_,i)=>monthKey(y,i+1));
      const perMonth=months.map(monthMetrics);
      const current=monthMetrics(month);
      const annual=key=>perMonth.reduce((n,r)=>n+(r[key]||0),0);
      const avg=key=>annual(key)/12;
      const summaryDefs=[
        {label:'수입',key:'income'},{label:'고정지출',key:'fixed'},{label:'변동지출',key:'variable'},
        {label:'테마 예산 지출',key:'travel'},{label:'총지출',key:'totalExpense'},{label:'저축·투자',key:'saveInvest'},
        {label:'순현금흐름',key:'net'},{label:'저축률',rate:['saveInvest','income']},{label:'지출률',rate:['totalExpense','income']},
        {label:'총자산',key:'assetTotal'},{label:'투자평가액',key:'investVal'},
      ];
      // Presentation: 4 big-number cards + rate badges on top; every 월별요약 metric (with 연간합계/월평균) in a collapsible detail list.
      const heroCards=cards(stat('수입',money(current.income))+stat('총지출',money(current.totalExpense))+stat('저축·투자',money(current.saveInvest))+stat('순현금흐름',money(current.net),current.net<0?'neg':'pos'));
      const badges=`<div class="meta-line">저축률 <b>${percent(current.saveInvest,current.income)}</b> · 지출률 <b>${percent(current.totalExpense,current.income)}</b> · 총자산 <b>${money(current.assetTotal)}</b></div>`;
      const detailRows=summaryDefs.map(d=>d.rate
        ?`<div class="metric-row"><span>${esc(d.label)}</span><div><strong>${percent(current[d.rate[0]],current[d.rate[1]])}</strong><small>연간 ${percent(annual(d.rate[0]),annual(d.rate[1]))} · 월평균 —</small></div></div>`
        :`<div class="metric-row"><span>${esc(d.label)}</span><div><strong>${money(current[d.key])}</strong><small>연간 ${money(annual(d.key))} · 월평균 ${money(Math.round(avg(d.key)))}</small></div></div>`
      ).join('');
      const details=`<details class="more"><summary>항목별 상세 · 연간합계 · 월평균</summary>${detailRows}</details>`;
      // 12-month trend: CSS bars (income / total expense / saving+investment), selected month highlighted.
      const maxVal=Math.max(1,...perMonth.flatMap(r=>[r.income,r.totalExpense,r.saveInvest]));
      const h=v=>v>0?Math.max(2,Math.round(100*v/maxVal)):0;
      const trend=perMonth.some(r=>r.income||r.totalExpense||r.saveInvest)
        ?`<div class="trend" role="img" aria-label="${y}년 월별 수입·총지출·저축투자 추이">${months.map((mo,i)=>{const r=perMonth[i];return `<div class="trend-m${mo===month?' now':''}" title="${i+1}월 · 수입 ${money(r.income)} · 총지출 ${money(r.totalExpense)} · 저축·투자 ${money(r.saveInvest)}"><div class="bars"><i class="inc" style="height:${h(r.income)}%"></i><i class="exp" style="height:${h(r.totalExpense)}%"></i><i class="sav" style="height:${h(r.saveInvest)}%"></i></div><small>${i+1}</small></div>`;}).join('')}</div><div class="legend"><span><i class="inc"></i>수입</span><span><i class="exp"></i>총지출</span><span><i class="sav"></i>저축·투자</span></div>`
        :empty('수입·지출·저축을 기록하면 월별 추이를 볼 수 있어요.');
      // 연말목표자산 vs 현재총자산 (목표/달성률 settings live on this page since there's no dedicated goal sheet in-app).
      const goal=goals.filter(g=>String(g.year)===String(y)).slice(-1)[0];
      const goalAmt=goal?Number(goal.amount)||0:0;
      const goalLine=goalAmt?` · ${y}년 목표 <b>${money(goalAmt)}</b> · 달성률 <b>${percent(current.assetTotal,goalAmt)}</b> · 남은 금액 <b>${money(goalAmt-current.assetTotal)}</b>`:'';
      const goalBar=goalAmt?bar(Math.max(0,Math.min(100,100*current.assetTotal/goalAmt)),'달성률 '):'';
      // 자산 구성 요약: 4 fixed categories (현금/저축/연금/투자), current% vs target%, target amount gap, MoM change.
      const priorAssets=assets.filter(r=>r.month===prev);
      const hasChange=current.monAssets.length&&priorAssets.length;
      const changeTxt=hasChange?`${money(current.assetTotal-total(priorAssets))} (${percent(current.assetTotal-total(priorAssets),total(priorAssets))})`:'비교 자료 없음';
      const targetPct=cat=>{const list=targets.filter(t=>t.category===cat);return list.length?Number(list[list.length-1].percent):null;};
      const compCats=[...new Set([...ASSET_CATEGORIES, ...current.monAssets.map(r=>r.category)])];
      const colorOf=i=>PALETTE[i]||'cx';
      const compAmts=compCats.map(cat=>total(current.monAssets.filter(r=>r.category===cat)));
      const stack=`<div class="stack" role="img" aria-label="자산 구성비">${current.assetTotal?compCats.map((cat,i)=>compAmts[i]?`<i class="${colorOf(i)}" style="width:${100*compAmts[i]/current.assetTotal}%" title="${esc(cat)} ${percent(compAmts[i],current.assetTotal)}"></i>`:'').join(''):'<i class="cx" style="width:100%"></i>'}</div>`;
      const compRows=compCats.map((cat,i)=>{
        const amt=total(current.monAssets.filter(r=>r.category===cat));
        const curPct=current.assetTotal?percent(amt,current.assetTotal):'—';
        const tp=targetPct(cat);
        const tgtAmt=tp!=null&&goalAmt?Math.round(goalAmt*tp/100):null;
        const gap=tgtAmt!=null?amt-tgtAmt:null;
        return `<div class="comp-row"><i class="dot ${colorOf(i)}"></i><b>${esc(cat)}</b><small>현재 ${curPct} · 목표 ${tp!=null?tp+'%':'—'}${tgtAmt!=null?` · ${gap>=0?'+':''}${money(gap)}`:''}</small><strong>${money(amt)}</strong></div>`;
      }).join('');
      const compView=`<div class="meta-line">전월 대비 <b>${esc(changeTxt)}</b>${goalLine}</div>`+goalBar+stack+compRows;
      const targetsList=list(ASSET_CATEGORIES.map(cat=>targets.filter(t=>t.category===cat).slice(-1)[0]).filter(Boolean),t=>editRow(t,t.category,t.percent+'%'));
      // 변동지출분석: per-category totals vs 설정 예산; 변동지출합계 shown in the header above the ranked list.
      const yearStr=String(y);
      const variableExp=exp.filter(r=>r.flow!=='fixed');
      const yearVariable=variableExp.filter(r=>String(r.date).slice(0,4)===yearStr);
      const monthVariable=yearVariable.filter(r=>String(r.date).slice(0,7)===month);
      const monthBudgets=of('budget').filter(r=>r.month===month);
      const annualVariableTotal=total(yearVariable);
      const catSet=[...new Set([...yearVariable.map(r=>r.category), ...monthBudgets.map(r=>r.category)])];
      const catStats=catSet.map(cat=>({cat,
        monthAmt:total(monthVariable.filter(r=>r.category===cat)),
        annualAmt:total(yearVariable.filter(r=>r.category===cat)),
        budgetAmt:total(monthBudgets.filter(r=>r.category===cat))}))
        .sort((a,b)=>b.monthAmt-a.monthAmt||b.annualAmt-a.annualAmt);
      const maxCat=Math.max(1,...catStats.map(c=>c.monthAmt));
      const catRows=catStats.map(({cat,monthAmt,annualAmt,budgetAmt})=>`<div class="rank-row"><div class="rank-head"><b>${esc(cat)}</b><strong>${money(monthAmt)}</strong></div><div class="rank-bar"><i class="${budgetAmt&&monthAmt>budgetAmt?'over':''}" style="width:${100*monthAmt/maxCat}%"></i></div><small>연간 ${money(annualAmt)} · 월평균 ${money(Math.round(annualAmt/12))} · 비중 ${annualVariableTotal?percent(annualAmt,annualVariableTotal):'—'}${budgetAmt?` · 예산 ${money(budgetAmt)} · 잔액 ${money(budgetAmt-monthAmt)} · 사용률 ${percent(monthAmt,budgetAmt)}`:''}</small></div>`).join('');
      const monthVariableTotal=total(monthVariable), monthBudgetTotal=total(monthBudgets);
      // Totals live in the header above the ranked list (no bottom 합계 row).
      const variableHead=headSum(`변동지출합계 · ${catSet.length}개 카테고리 · 연간 ${money(annualVariableTotal)} · 월평균 ${money(Math.round(annualVariableTotal/12))}`,money(monthVariableTotal))
        +(monthBudgetTotal?`<div class="meta-line">월예산 <b>${money(monthBudgetTotal)}</b> · 잔액 <b>${money(monthBudgetTotal-monthVariableTotal)}</b> · 사용률 <b>${percent(monthVariableTotal,monthBudgetTotal)}</b></div>`:'');
      const variableView=catSet.length?variableHead+`<div class="rank">${catRows}</div>`:empty('변동지출이나 예산을 기록하면 분석을 볼 수 있어요.');
      // 일별 변동지출 히트맵: per-day variable spend for the selected year (dayTotals keyed "month-day").
      const dayTotals=new Map();
      for(const r of yearVariable){
        const d=String(r.date);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(d))continue;
        const mon=Number(d.slice(5,7)), day=Number(d.slice(8,10));
        const key=mon+'-'+day;
        dayTotals.set(key,(dayTotals.get(key)||0)+(Number(r.amount)||0));
      }
      const maxDay=Math.max(1,...dayTotals.values());
      // Compact orientation: months as rows, days 1–31 as scrollable columns (same dayTotals, same color buckets).
      const heatHead=`<tr><th></th>${Array.from({length:31},(_,i)=>`<th>${i+1}</th>`).join('')}</tr>`;
      const heatBody=Array.from({length:12},(_,i)=>i+1).map(mon=>{
        const cells=Array.from({length:31},(_,i)=>i+1).map(day=>{
          const amt=dayTotals.get(mon+'-'+day)||0;
          const level=amt?Math.min(4,Math.ceil(amt/maxDay*4)):0;
          return `<td class="heat heat-${level}" title="${mon}월 ${day}일 · ${money(amt)}"></td>`;
        }).join('');
        return `<tr><th>${mon}월</th>${cells}</tr>`;
      }).join('');
      const heatmap=yearVariable.length?`<div class="table-wrap"><table class="heatmap"><thead>${heatHead}</thead><tbody>${heatBody}</tbody></table></div><p class="heat-legend">${yearStr}년 · 최대 1일 지출 ${money(maxDay)}</p>`:empty('변동지출을 날짜별로 기록하면 히트맵을 볼 수 있어요.');
      // 자산: ONE panel — `자산 · 총자산`, meta line (전월 대비 · 연말 목표 · 달성률 · 남은 금액), bar, stack, one-line category rows,
      // then the month's asset rows and the target shares as sub-sections (previously four stacked panels).
      const subHead=(title,action)=>`<div class="sub-head"><h3 class="sub">${title}</h3>${action}</div>`;
      const assetsPanel=panel(`자산 · ${money(current.assetTotal)}`,compView
        +subHead(`${Number(month.slice(5))}월 말 자산 내역 · ${current.monAssets.length}건`,add('asset','자산 추가'))+list(current.monAssets,r=>editRow(r,`${r.category} · ${r.label}`,money(r.amount)))
        +subHead('목표 구성비',add('assetTarget','구성비 추가'))+targetsList,
        goal?btn('edit','목표 수정','text',goal.id):add('goal','연말 목표'));
      return panel('이번 달 요약',heroCards+badges+details)
        +panel(`${y}년 월별 추이`,trend)
        +assetsPanel
        +panel('변동지출 카테고리',variableView)
        +panel('일별 변동지출 히트맵',heatmap);
    }
    if (page==='saving') {
      // Dense layout: a one-line page summary (합산 월말 잔액 · 이번달 납입) above two panels whose title carries the 월말 잔액 and whose
      // meta line holds 이월 · 납입 · 이자/손익 — no 4-card grid, no card that only repeats a label. Rows: 항목 · 납입 / 이자.
      let closing=0, paidAll=0;
      const sections=['saving','investment'].map(kind=>{
        const rows=of(kind),prior=rows.filter(r=>r.month<month),now=rows.filter(r=>r.month===month),opening=total(prior,'contribution')+total(prior,'gain');
        const paid=total(now,'contribution'),gain=total(now,'gain'),end=opening+paid+gain; closing+=end; paidAll+=paid;
        const meta=`<div class="meta-line">이월 <b>${money(opening)}</b> · 납입 <b>${money(paid)}</b> · ${kind==='saving'?'이자':'손익'} <b class="${gain<0?'neg':''}">${money(gain)}</b></div>`;
        return panel(`${titles[kind]} · 월말 잔액 ${money(end)}`,meta+list(now,r=>editRow(r,r.label,`${money(r.contribution)} / ${money(r.gain)}`)),add(kind,'내역 추가'));
      });
      return `<div class="page-line">합산 월말 잔액 <b class="pos">${money(closing)}</b> · 이번달 납입 <b>${money(paidAll)}</b></div>`+sections.join('');
    }
    return '';
  }
  // Headline extras: the page title and its primary control share ONE row (조회 월 on 통계/저축/설정, 월 납입 항목 관리 on 저축).
  extras.headline = function(page,{month,esc,btn}){
    const sel=`<input aria-label="조회 월" class="month" type="month" value="${esc(month)}" id="ledger-month">`;
    if(page==='saving')return `<div class="head-tools">${btn('page','월 납입 항목','text','settings')}${sel}</div>`;
    if(page==='stats'||page==='settings')return sel;
    return '';
  };
  // Share the ledger dialog, mutation path, and error handling with home entries.
  extras.fields = function(kind,r,{esc,month,today,records=[],me='',members,tripId,nickname='',categoryEmoji}) {
    if(!Object.hasOwn(titles,kind))return null;
    const input=(title,key,type,initial,attrs)=>`<label>${title}<input required name="${key}" type="${type}" value="${esc(r[key]??initial)}" ${attrs}></label>`;
    const select=(title,key,options,initial)=>`<label>${title}<select required name="${key}">${options.map(o=>`<option value="${esc(o)}" ${String(r[key]??initial)===o?'selected':''}>${esc(o)}</option>`).join('')}</select></label>`;
    const text=(t,k)=>input(t,k,'text','','maxlength="100"');
    const amt=(t,k,min,initial='')=>input(t+' (원)',k,'number',initial,`step="any" min="${min}" max="${Number.MAX_SAFE_INTEGER}" inputmode="numeric"`);
    const period=input('기록 월','month','month',month,'');
    const common=text('항목 이름','label');
    const category=text('분류','category');
    // Travel payer. Private trip: free text defaulting to 나 (datalist of payers already used). Shared trip: a <select> of the
    // members (나 first) whose values are uids, so every member's '내 지출' is computed from the same stored key.
    const tid=String(r.tripId??tripId??''), trip=records.find(x=>x.kind==='trip'&&String(x.id)===tid), memb=members?.get(tid)||[];
    let payer;
    if(kind==='tripCost'&&sharedTrip(trip,members)){
      const cur=r.id==null?me:payerKey(r)===ME?me:payerKey(r);
      // Member nicknames only (me first, as my own nickname — never '나' on a shared trip, never an email).
      const opts=[...memb.filter(m=>m.member===me),...memb.filter(m=>m.member!==me)].map(m=>[m.member,m.displayName||'멤버']);
      if(!opts.some(o=>o[0]===me))opts.unshift([me,nickname||ME]);
      if(cur&&!opts.some(o=>o[0]===cur))opts.push([cur,cur]);
      payer=`<label>지출자<select name="payer" class="payer-select">${opts.map(([v,l])=>`<option value="${esc(v)}" ${v===cur?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
    } else {
      const payerList=[...new Set([ME,...records.filter(x=>x.kind==='tripCost'&&!x.shared).map(payerOf).filter(p=>!/^[0-9a-f-]{20,}$/i.test(p)&&!/^\d+$/.test(p))])];
      payer=`<label>지출자<input name="payer" type="text" list="payer-list" maxlength="40" placeholder="${ME}" value="${esc(r.payer??ME)}" autocomplete="off"></label><datalist id="payer-list">${payerList.map(p=>`<option value="${esc(p)}"></option>`).join('')}</datalist>`;
    }
    let fields;
    switch(kind){
      // 공동 group: the same one-screen form as the create flow (purpose · name · optional period · budget · category template).
      case 'trip': fields=tripFields(r,{esc,today,emoji:typeof categoryEmoji==='function'?categoryEmoji:(()=>'🧾')}); break;
      case 'tripCost': { const used=records.filter(x=>x.kind==='tripCost'&&String(x.tripId)===tid).map(x=>x.category); if(r.category)used.push(r.category);
        const picker=`<div class="field-label">분류</div>`+catPicker(String(r.category??''),used,typeof categoryEmoji==='function'?categoryEmoji:(()=>'🧾'),esc,'',catsFor(trip));
        const row=`<div class="entry-row"><input name="label" type="text" required maxlength="100" placeholder="내역" aria-label="내역 이름" value="${esc(r.label??'')}" enterkeyhint="next"><input name="amount" type="number" required min="0" step="any" max="${Number.MAX_SAFE_INTEGER}" inputmode="numeric" placeholder="금액" aria-label="실제 비용 (원)" value="${esc(r.amount??'')}" enterkeyhint="done"></div>`;
        // 일자 (optional, default = today clamped into the group's period for new rows; legacy rows without a date stay blank).
        const clampDay=d=>{if(!d)return '';const s=String(trip?.date||''),e=String(trip?.endDate||'');if(s&&d<s)return s;if(e&&d>e)return e;return d;};
        const costDate=r.id==null?clampDay(String(today||'')):String(r.date||'');
        const when=`<div class="entry-row sub cost-date"><label class="inline-date">일자<input name="date" type="date" value="${esc(costDate)}" aria-label="지출 일자"></label></div>`;
        // 현장 reads 당일 for non-travel purposes (stored value unchanged).
        const tLabels=purposeOf(trip)===PURPOSE_DEFAULT?TIMING:[TIMING[0],'당일'];
        fields=row+when+`<div class="entry-row sub cost-opts edit">${seg2('timing',TIMING,timingOf(r),'지출 시점',esc,tLabels)}${seg2('method',METHOD,methodOf(r),'결제 수단',esc)}</div><div class="entry-row sub excl-row">${excludeSeg(isExcluded(r),esc)}</div>`+payer+picker; break; }
      case 'asset': fields=period+common+select('분류','category',ASSET_CATEGORIES,'현금')+amt('월말 평가액','amount',0); break;
      case 'goal': fields=input('목표 연도','year','number',r.year??month.slice(0,4),'min="2000" max="2100" step="1"')+amt('연말목표자산','amount',0); break;
      case 'assetTarget': fields=select('분류','category',ASSET_CATEGORIES,'현금')+input('목표 비중 (%)','percent','number',r.percent??0,'min="0" max="100" step="1"'); break;
      default: fields=period+common+amt('납입액','contribution',0,0)+amt(kind==='saving'?'이자':'투자 손익','gain',Number.MIN_SAFE_INTEGER,0);
    }
    return {title:titles[kind],fields};
  };
  extras.payload = function(kind,fields,original){
    // Chip picker's ＋ chip: the typed text (categoryCustom) becomes the category; an empty one fails the 분류 check below.
    if(fields.category===CUSTOM)fields={...fields,category:String(fields.categoryCustom||'').trim()};
    const data={...original,...fields,kind};delete data.id;delete data.auto;
    for(const k of ['label','category'])if(k in fields && !(data[k]=fields[k].trim()))throw Error('이름과 분류를 확인해 주세요.');
    // Payer: '나' is never stored (private trips); a member uid (36-char uuid on Supabase) is stored as-is for shared trips.
    if('payer' in fields){const p=String(fields.payer).trim().slice(0,40);if(p&&p!==ME)data.payer=p;else delete data.payer;}
    // timing/method: store only the non-default value (사전 / 현금); defaults (현장 / 카드) are omitted so legacy and new rows look alike.
    if('timing' in fields){if(fields.timing===TIMING[0])data.timing=TIMING[0];else delete data.timing;}
    // Trip period: both dates optional; blank → removed. 종료 must not precede 시작, and needs a 시작.
    if(kind==='trip'){
      // Purpose: preset name, or the ＋추가 text (≤ PURPOSE_MAX chars). 여행 is the default and is never stored (legacy trips have no purpose).
      if('purpose' in fields){const p=fields.purpose===CUSTOM?String(fields.purposeCustom||'').trim():String(fields.purpose||'').trim();
        if(!p)throw Error('목적을 입력해 주세요.');if([...p].length>PURPOSE_MAX)throw Error(`목적은 ${PURPOSE_MAX}자 이내로 적어 주세요.`);if(p===PURPOSE_DEFAULT)delete data.purpose;else data.purpose=p;}
      delete data.purposeCustom;delete data.invite;
      // Category template: checked `cat:<name>` chips + comma-separated catCustom → `categories`; equal to the purpose preset → not stored (fallback).
      if(Object.keys(fields).some(k=>k.startsWith('cat:'))||'catCustom' in fields){
        const picked=Object.keys(fields).filter(k=>k.startsWith('cat:')&&fields[k]).map(k=>k.slice(4).trim());
        const extra=String(fields.catCustom||'').split(/[,，]/).map(s=>s.trim()).filter(Boolean);
        const cats=[...new Set([...picked,...extra])].filter(c=>[...c].length<=80);
        const preset=purposeInfo(purposeOf(data)).cats.map(c=>c[0]);
        if(cats.length&&cats.join('\u0001')!==preset.join('\u0001'))data.categories=cats;else delete data.categories;
      }
      for(const k of Object.keys(data))if(k.startsWith('cat:'))delete data[k];delete data.catCustom;
      const end=purposeOf(data)===PURPOSE_DEFAULT?['출발일','귀국일']:['시작일','종료일'];
      if('date' in fields){const d=String(fields.date||'').trim();if(!d)delete data.date;else{if(!/^\d{4}-\d{2}-\d{2}$/.test(d))throw Error(`${end[0]}을 확인해 주세요.`);data.date=d;}}
      if('endDate' in fields){const e=String(fields.endDate||'').trim();if(!e)delete data.endDate;else{if(!/^\d{4}-\d{2}-\d{2}$/.test(e))throw Error(`${end[1]}을 확인해 주세요.`);if(!data.date)throw Error(`${end[1]}만 정할 수 없어요. ${end[0]}을 먼저 골라 주세요.`);if(e<String(data.date))throw Error(`${end[1]}은 ${end[0]}보다 빨라요.`);data.endDate=e;}}
    }
    delete data.categoryCustom;
    if('method' in fields){if(fields.method===METHOD[0])data.method=METHOD[0];else delete data.method;}
    // 제외: stored only when on (`exclude:true`); 합계 포함 (default) is never stored.
    if('exclude' in fields){if(fields.exclude==='exclude')data.exclude=true;else delete data.exclude;}
    for(const k of ['amount','budget','contribution','gain','year','percent'])if(k in fields){
      data[k]=Number(fields[k]);
      if(!Number.isSafeInteger(data[k]))throw Error('금액을 확인해 주세요.');
      if(k==='percent'&&(data[k]<0||data[k]>100))throw Error('비중은 0~100 사이여야 해요.');
      if(!['gain','year','percent'].includes(k)&&data[k]<0)throw Error('금액을 확인해 주세요.');
    }
    if(kind==='tripCost' && !data.tripId)throw Error('테마 예산을 먼저 선택해 주세요.');
    // tripCost 일자: optional; blank → removed; must be YYYY-MM-DD.
    if(kind==='tripCost' && 'date' in fields){const d=String(fields.date||'').trim();if(!d)delete data.date;else{if(!/^\d{4}-\d{2}-\d{2}$/.test(d))throw Error('일자를 확인해 주세요.');data.date=d;}}
    return data;
  };
  extras.metrics = metrics;
  extras.payer = {payerOf, payerKey, isMine, sharedTrip, ME};
  extras.attrs = {timingOf, methodOf, TIMING, METHOD, TIMING_DEFAULT, METHOD_DEFAULT};
  extras.excluded = {isExcluded, counted, EXCLUDE_KEY, EXCLUDE_LABEL, EXCLUDE_EMOJI, excludeSeg};
  extras.travel = {TRAVEL_CATS, CUSTOM, periodOf, shortDate, CAT_EMOJI, catsFor, catPicker};
  // 여행 리포트: the ONE tier map (daily spend → character/title/lines) + the art hook; generated images later replace `artFor` only.
  extras.report = {REPORT_TIERS, tierOf, artFor, REPORT_SEEN_KEY};
  // 공동 purposes: emoji + category template per purpose; `tripFormSync(form)` is called by app.js on purpose changes in the create/edit form.
  extras.purposes = {PURPOSES, PURPOSE_NAMES, PURPOSE_DEFAULT, PURPOSE_MAX, CUSTOM_PURPOSE, CUSTOM_PURPOSE_VALUE:CUSTOM, purposeOf, purposeEmoji, purposeInfo, catsFor, tripFormSync, tripAddForm, resolveTrip};
  window.extras=extras;
})();
