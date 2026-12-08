(() => {
  'use strict';
  const total = (rows, key='amount') => rows.reduce((n,r)=>n+(Number(r[key])||0),0);
  const grouped = (rows, key) => {
    const groups = new Map();
    for (const row of rows) groups.set(row[key], (groups.get(row[key])||0)+total([row]));
    return [...groups].sort((a,b)=>b[1]-a[1]);
  };
  const percent = (n,d) => d ? `${Number((100*n/d).toFixed(1))}%` : '—';
  const titles = {trip:'여행',tripCost:'여행 비용',asset:'자산',saving:'저축',investment:'투자',goal:'연말 목표',assetTarget:'자산 목표 구성비'};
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
  const sharedTrip = (t, members) => !!(t && (t.shared || (members?.get(String(t.id))||[]).length > 1));
  // tripCost timing/method: optional attributes; legacy rows without them count as the defaults (현장 · 카드). Only non-defaults are stored/tagged.
  const TIMING = ['사전','현장'], METHOD = ['현금','카드'], TIMING_DEFAULT = '현장', METHOD_DEFAULT = '카드';
  const timingOf = r => r.timing===TIMING[0] ? TIMING[0] : TIMING_DEFAULT;
  const methodOf = r => r.method===METHOD[0] ? METHOD[0] : METHOD_DEFAULT;
  // Two-state segmented toggle = a radio pair styled as pills (native FormData/draft support, CSP-safe, no JS).
  const seg2 = (name, options, value, label, esc=esc0) => `<span class="seg2" role="radiogroup" aria-label="${esc(label)}">${options.map(o=>`<label class="seg2-opt"><input type="radio" name="${name}" value="${esc(o)}" ${o===value?'checked':''}><span>${esc(o)}</span></label>`).join('')}</span>`;
  // Travel cost categories: preset chips in this order (emoji shared by row icons, filter chips and the 전체 legend via categoryEmoji).
  const TRAVEL_CATS = [['항공','✈️'],['숙소','🏨'],['교통','🚌'],['외식','🍽️'],['쇼핑','🛍️'],['입장권·투어','🎟️'],['비자','🛂'],['마사지','💆'],['통신','📶'],['기타비용','📦']];
  const CUSTOM = '__custom__';
  // Chip picker = radio group styled as chips: presets, then any extra categories already used (so legacy free text keeps working), then a tiny ＋
  // chip that reveals a text input (`categoryCustom`). app.js resolves `category === CUSTOM` to the typed text before payload().
  const catPicker = (value, extras, emoji, esc=esc0, custom='') => {
    const names = TRAVEL_CATS.map(c=>c[0]), extra = [...new Set(extras.filter(c=>c&&!names.includes(c)))].sort((a,b)=>a.localeCompare(b,'ko'));
    const chip = (c,label) => `<label class="cchip"><input type="radio" name="category" value="${esc(c)}" required ${c===value?'checked':''}><span>${label}</span></label>`;
    return `<div class="cat-chips" role="radiogroup" aria-label="카테고리">${names.map(c=>chip(c,`${esc(emoji(c,'expense'))} ${esc(c)}`)).join('')}${extra.map(c=>chip(c,`${esc(emoji(c,'expense'))} ${esc(c)}`)).join('')}${chip(CUSTOM,'＋')}<input class="cat-custom" name="categoryCustom" type="text" maxlength="80" placeholder="새 카테고리" aria-label="새 카테고리" autocomplete="off" value="${esc(custom)}"></div>`;
  };
  // Trip period: date = 출발, optional endDate = 귀국 (legacy trips have date only). nights = whole days between, days = nights + 1.
  const dayOf = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s||'')); return m ? Date.UTC(+m[1], +m[2]-1, +m[3]) : NaN; };
  const shortDate = s => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(s||'')); return m ? `${Number(m[1])}.${Number(m[2])}` : String(s||''); };
  const periodOf = t => {
    const a = dayOf(t?.date), b = dayOf(t?.endDate);
    if (Number.isNaN(a) || Number.isNaN(b) || b < a) return { nights: null, days: null, range: String(t?.date||''), stay: '', label: String(t?.date||'') };
    const nights = Math.round((b - a) / 86400000), days = nights + 1, stay = nights === 0 ? '당일' : `${nights}박 ${days}일`;
    const range = nights === 0 ? shortDate(t.date) : `${shortDate(t.date)}–${shortDate(t.endDate)}`;
    return { nights, days, range, stay, label: `${range} · ${stay}` };
  };
  // Month metrics shared by the home 분석 tab and the 통계 page (single source of truth).
  // Approximation: tripCost has no own date, so travel spend is attributed to its trip's departure month.
  // Travel spend counts only what I paid (payer = me) — a shared trip's other members' rows are theirs.
  function metrics(records, mo, me='') {
    const of = kind => records.filter(r=>r.kind===kind);
    const monExp=of('expense').filter(r=>String(r.date).slice(0,7)===mo), monInc=of('income').filter(r=>String(r.date).slice(0,7)===mo);
    const fixed=total(monExp.filter(r=>r.flow==='fixed')), variable=total(monExp.filter(r=>r.flow!=='fixed'));
    const tripsInMonth=new Set(of('trip').filter(t=>String(t.date).slice(0,7)===mo).map(t=>String(t.id)));
    const travel=total(mine(of('tripCost').filter(c=>tripsInMonth.has(String(c.tripId))), me));
    const totalExpense=fixed+variable+travel, income=total(monInc);
    const saving=total(of('saving').filter(r=>r.month===mo),'contribution'), investment=total(of('investment').filter(r=>r.month===mo),'contribution');
    const saveInvest=saving+investment;
    const monAssets=of('asset').filter(r=>r.month===mo);
    return {income,fixed,variable,travel,totalExpense,saving,investment,saveInvest,net:income-totalExpense-saveInvest,
      assetTotal:total(monAssets),investVal:total(monAssets.filter(r=>r.category==='연금'||r.category==='투자')),monAssets};
  }
  function extras(page, {records,month,tripId,esc,money,btn,panel,empty,chips,categoryEmoji,txn,sheets,me='',members,payerName,email='',nickname='',tripAddOpen=false,membersOpen=false,costDraft={},today=''}) {
    const of = kind => records.filter(r=>r.kind===kind);
    const add = (kind,label) => btn('new','＋ '+label,'text',kind);
    const autoTag = r => r.auto?' <em class="auto-tag" title="고정 항목에서 자동 추가됨">자동</em>':'';
    const editRow = (r,label,value) => btn('edit',`<span>${esc(label)}${autoTag(r)}</span><strong>${esc(value)} ›</strong>`,'budget-row',r.id);
    const emoji = typeof categoryEmoji==='function'?categoryEmoji:(window.categoryEmoji||(()=>'🧾'));
    // One-line transaction row shared with Home (app.js txn); fallback keeps the same shape without the inline category pill.
    const txnRow = (r,kind='expense',tag='') => typeof txn==='function'?txn(r,kind,tag):`<div class="txn" role="button" tabindex="0" data-ledger="edit" data-value="${esc(r.id)}"><span class="row-icon" aria-hidden="true">${esc(emoji(r.category,kind))}</span><span class="details"><b>${esc(r.label||r.category)}</b>${autoTag(r)}${tag}</span><span class="cat-pill">${esc(r.category)}</span><strong>${money(r.amount)}</strong></div>`;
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
      // Templates live here (not on Home); Home only offers a compact picker that prefills the inline entry row.
      const group=(target,title)=>`<div class="sub-head"><h3 class="sub">${title}</h3>${btn('template-new','＋ 추가','text',target)}</div>`+list(of('template').filter(r=>r.target===target),r=>editRow(r,`${r.label} · ${r.category}`,money(r.amount)));
      const templates=panel('자주 쓰는 내역(템플릿)',group('expense','지출')+group('income','수입'));
      // Recurring item lists (the spreadsheet's fixed list): kind='fixedItem' / kind='recurringItem'. app.js posts one row per active item
      // into every current/future month; editing here changes future months only. Inline inputs + one 저장; 중지/재개 and ✕ act at once.
      const num=(name,v,label,attrs='')=>`<input name="${name}" type="number" min="0" step="any" max="9007199254740991" inputmode="numeric" value="${esc(v??'')}" aria-label="${label}" placeholder="${label}" ${attrs}>`;
      const txt=(name,v,label,max)=>`<input name="${name}" type="text" maxlength="${max}" value="${esc(v??'')}" aria-label="${label}" placeholder="${label}" autocomplete="off">`;
      const state=r=>r.id==null?'':`${btn('item-toggle',r.active===false?'재개':'중지','text',r.id)}${btn('item-delete','✕','icon',r.id)}`;
      const fixedRow=(r={})=>`<div class="item-row${r.id==null?' new':''}${r.active===false?' off':''}"${r.id==null?'':` data-id="${esc(r.id)}"`}>${txt('label',r.label,'항목',100)}${txt('category',r.category,'분류',80)}${num('amount',r.amount,'금액')}${num('day',r.day,'결제일','min="1" max="31"')}${state(r)}</div>`;
      const recRow=(r={})=>`<div class="item-row rec${r.id==null?' new':''}${r.active===false?' off':''}"${r.id==null?'':` data-id="${esc(r.id)}"`}><select name="target" aria-label="종류"><option value="saving" ${r.target!=='investment'?'selected':''}>저축</option><option value="investment" ${r.target==='investment'?'selected':''}>투자</option></select>${txt('label',r.label,'항목',100)}${num('contribution',r.contribution,'월 납입액')}${state(r)}</div>`;
      const fixedItems=of('fixedItem'), recItems=of('recurringItem');
      const itemsPanel=panel(`고정지출 항목 · 월 ${money(total(fixedItems.filter(r=>r.active!==false)))}`,`<form id="ledger-items"><div class="item-head"><span>항목</span><span>분류</span><span>금액</span><span>결제일</span></div>${fixedItems.length?fixedItems.map(fixedRow).join(''):empty('아직 고정지출 항목이 없어요. 아래 줄에 첫 항목을 적어 주세요.')}${fixedRow()}<p class="error" role="alert"></p><button class="primary">저장</button></form>`);
      const recurringPanel=panel(`저축·투자 월 납입 항목 · 월 ${money(total(recItems.filter(r=>r.active!==false),'contribution'))}`,`<form id="ledger-recurring">${recItems.length?recItems.map(recRow).join(''):empty('아직 월 납입 항목이 없어요.')}${recRow()}<p class="error" role="alert"></p><button class="primary">저장</button></form>`);
      // Category icons: every category seen in expense/travel/budget/template (expense kind) and income records, with its current emoji editable.
      const ko=(a,b)=>a.localeCompare(b,'ko');
      const expCats=[...new Set([...of('expense'),...of('tripCost'),...of('budget'),...of('template').filter(r=>r.target!=='income')].map(r=>r.category).filter(Boolean))].sort(ko);
      const incCats=[...new Set([...of('income'),...of('template').filter(r=>r.target==='income')].map(r=>r.category).filter(Boolean))].filter(c=>!expCats.includes(c)).sort(ko);
      const iconRow=(c,kind)=>`<div class="brow icon-row" data-cat="${esc(c)}" data-kind="${kind}"><span class="row-icon" aria-hidden="true">${esc(emoji(c,kind))}</span><b>${esc(c)}</b><input type="text" maxlength="8" value="${esc(emoji(c,kind))}" aria-label="${esc(c)} 아이콘" autocomplete="off"></div>`;
      const iconRows=[...expCats.map(c=>iconRow(c,'expense')),...incCats.map(c=>iconRow(c,'income'))];
      const icons=panel('카테고리 아이콘',iconRows.length?`<details class="more icons"><summary>아이콘 바꾸기 · ${iconRows.length}개 카테고리</summary><form id="ledger-icons"><div id="icon-rows">${iconRows.join('')}</div><p class="error" role="alert"></p><button class="primary">저장</button></form></details>`:empty('지출이나 수입을 기록하면 카테고리별 아이콘을 바꿀 수 있어요.'));
      // Google Sheets link panel comes from sheets.js (renders from records alone, so it works even when Google is unreachable).
      let sheetsPanel='';try{sheetsPanel=typeof sheets?.panel==='function'?sheets.panel({records,esc,btn,panel,empty}):'';}catch(e){sheetsPanel=panel('구글 시트 연동',empty('구글 시트 연동 화면을 불러오지 못했어요.'));}
      // Account panel: 탈퇴 wipes every record then signs out (app.js 'delete-account', double confirm); legal pages linked at the very bottom.
      // Account panel: the ONLY place the email is shown; nickname (what trip members see) is edited inline here; 탈퇴 wipes every record then signs out.
      const account=panel('계정',`<div class="meta-line account-meta"><span class="account-email">${esc(email)}</span> · 기록 ${records.length}건</div><form id="ledger-nick-inline" class="nick-row"><label>닉네임<input name="nickname" type="text" required minlength="2" maxlength="12" autocomplete="nickname" value="${esc(nickname)}" placeholder="2~12자"></label><button class="primary">저장</button><p class="error" role="alert"></p></form><p class="account-foot">${btn('delete-account','탈퇴(계정·데이터 삭제)','danger')}<span class="legal-links"><a href="./privacy.html">개인정보처리방침</a> · <a href="./terms.html">이용약관</a></span></p>`);
      const monthBudgets=of('budget').filter(r=>r.month===month);
      return itemsPanel+recurringPanel+templates+panel(`${Number(month.slice(5))}월 카테고리 예산 · ${money(total(monthBudgets))}`,list(monthBudgets,r=>editRow(r,r.category,money(r.amount))),btn('budgets','예산 설정','text'))+icons+sheetsPanel+account;
    }
    if (page==='travel') {
      // Layout: tab strip (전체 · trips by date desc · ＋; default = latest trip) → ONE header line per trip (✈︎ name · date · 👥 N명 + icon tools) → compact
      // stats card (totals line · category chips · 사용자별 chips) → 비용 내역 with an inline add row. Members live in a popover behind 👥.
      const trips=of('trip').sort((a,b)=>String(b.date).localeCompare(String(a.date)) || Number(b.id)-Number(a.id));
      const isAll=tripId==='all', current=isAll?null:(trips.find(r=>String(r.id)===tripId)||trips[0]);
      const tab=t=>`<button type="button" class="ttab" role="tab" data-ledger="trip-tab" data-value="${esc(t.id)}" aria-pressed="${t===current}">${sharedTrip(t,members)?'<i class="tt-shared" aria-label="공유 여행">👥</i>':''}${esc(t.label)}</button>`;
      const strip=`<div class="trip-strip"><div class="trip-tabs" role="tablist" aria-label="여행 선택">${trips.length?`<button type="button" class="ttab ttab-all" role="tab" data-ledger="trip-tab" data-value="all" aria-pressed="${isAll}">전체</button>`:''}${trips.map(tab).join('')}</div><button type="button" class="tadd${tripAddOpen?' on':''}" data-ledger="trip-add" data-value="" aria-label="여행 추가" aria-expanded="${tripAddOpen}">＋</button></div>`;
      // Inline add: row 1 = 여행 이름 · 예산, row 2 = 출발 · 귀국(선택) · ＋ (the two dates share one row at every width).
      const addForm=(tripAddOpen||!trips.length)?`<form id="ledger-trip-add" class="quick trip-add" aria-label="여행 추가"><input name="label" type="text" required maxlength="100" placeholder="여행 이름" aria-label="여행 이름" autocomplete="off"><input name="budget" type="number" min="0" step="any" max="9007199254740991" inputmode="numeric" placeholder="예산(선택)" aria-label="여행 예산" value="0"><input name="date" type="date" required value="${esc(today)}" aria-label="출발일" title="출발일"><input name="endDate" type="date" value="" aria-label="귀국일 (선택)" title="귀국일 (선택)"><button class="primary add" aria-label="추가">＋</button><p class="error" role="alert"></p></form>`:'';
      const costsByTrip=new Map(trips.map(t=>[String(t.id),[]]));
      for(const cost of of('tripCost')) costsByTrip.get(String(cost.tripId))?.push(cost);
      const all=[...costsByTrip.values()].flat();
      const line=(parts)=>`<div class="trip-line">${parts.filter(Boolean).join(' · ')}</div>`;
      const kv=(k,v,cls='')=>`<span>${k} <b class="${cls}">${v}</b></span>`;
      if(!trips.length) return strip+`<section class="panel trip-empty">${addForm}${empty('첫 여행을 추가해 주세요.')}</section>`;
      if(isAll){
        // 전체 = analysis page over every trip (date desc): one-line summary → 여행별 총 지출 (SVG bars, my share = darker inner bar) →
        // 여행별 카테고리 비교 (stacked SVG bars, top 6 categories + 기타, tap a legend chip to highlight) → 사전 vs 현장 / 현금 vs 카드
        // (two-segment ratio bars: overall + per trip) → the compact per-trip list. No chips here; the category card covers it.
        const stats=trips.map(t=>{const rows=costsByTrip.get(String(t.id))||[];const by=new Map();for(const r of rows){const c=r.category||'기타';by.set(c,(by.get(c)||0)+(Number(r.amount)||0));}
          return {t,rows,total:total(rows),my:total(mine(rows,me)),by,pre:total(rows.filter(r=>timingOf(r)===TIMING[0])),cash:total(rows.filter(r=>methodOf(r)===METHOD[0]))};});
        const grand=total(all), myAll=total(mine(all,me));
        const summary=line([`<span>여행 <b>${trips.length}회</b></span>`,kv('총 지출',money(grand)),kv('내 지출',money(myAll))]);
        const trunc=(s,n=8)=>{const a=[...String(s)];return a.length>n?a.slice(0,n-1).join('')+'…':s;};
        const W=360,LW=108,AW=76,RH=34,BW=W-LW-AW,max=Math.max(1,...stats.map(s=>s.total));
        const rowLabel=(s,mid)=>`<text class="tlabel" x="0" y="${mid-2}">${esc(trunc(s.t.label))}</text><text class="tdate" x="0" y="${mid+10}">${esc(periodOf(s.t).nights==null?s.t.date:periodOf(s.t).range)}</text>`;
        const svgOf=(cls,label,inner)=>`<svg class="tall-svg ${cls}" viewBox="0 0 ${W} ${stats.length*RH+4}" role="img" aria-label="${label}">${inner}</svg>`;
        const noCost=empty('비용을 기록하면 여행별 비교를 볼 수 있어요.');
        // (b) 여행별 총 지출: total bar (light mint) with my share as a darker inner bar; amounts right-aligned.
        const bars=grand?svgOf('tbar','여행별 총 지출과 내 지출',stats.map((s,i)=>{const mid=i*RH+2+RH/2,len=Math.round(BW*s.total/max),myLen=Math.round(BW*s.my/max);
          return `<g class="tbar-row" data-trip="${esc(s.t.id)}" data-total="${s.total}" data-my="${s.my}">${rowLabel(s,mid)}<rect class="ttotal" x="${LW}" y="${mid-8}" width="${len}" height="16" rx="4"/><rect class="tmine" x="${LW}" y="${mid-5}" width="${myLen}" height="10" rx="3"/><text class="tamt" x="${W}" y="${mid+4}" text-anchor="end">${money(s.total)}</text></g>`;}).join(''))
          +`<div class="legend tall-legend"><span><i class="ttotal"></i>총 지출</span><span><i class="tmine"></i>내 지출</span></div>`:noCost;
        // (c) 여행별 카테고리 비교: stacked by category, shared palette; categories past the top 6 fold into 기타.
        const catSum=new Map();for(const s of stats)for(const [c,v] of s.by)catSum.set(c,(catSum.get(c)||0)+v);
        const rankedCats=[...catSum].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ko')).map(x=>x[0]);
        const OTHER='기타', top=rankedCats.slice(0,6), rest=rankedCats.slice(6), keys=rest.length&&!top.includes(OTHER)?[...top,OTHER]:top;
        const CAT_COLORS=['#17C97F','#3ac8f2','#f5b942','#d94f4f','#8b7bf2','#f08ab4','#9aa7b4'];
        const colorOf=k=>k===OTHER&&rest.length?CAT_COLORS[6]:CAT_COLORS[keys.indexOf(k)]||CAT_COLORS[6];
        const seriesOf=s=>{const m=new Map(keys.map(k=>[k,0]));for(const [c,v] of s.by){const k=top.includes(c)?c:OTHER;m.set(k,(m.get(k)||0)+v);}return m;};
        const stacked=grand?svgOf('tcat','여행별 카테고리 비교',stats.map((s,i)=>{const mid=i*RH+2+RH/2;let x=LW;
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
        const timingCard=ratio('사전 vs 현장',TIMING[0],TIMING[1],s=>s.pre,'r-timing'), methodCard=ratio('현금 vs 카드',METHOD[0],METHOD[1],s=>s.cash,'r-method');
        // Per-trip list: name · 출발 (–귀국 · N박) · total · my. Legacy date-only trips show just the departure date.
        const when=t=>{const p=periodOf(t);return p.nights==null?esc(t.date):`${esc(p.range)} · ${esc(p.nights===0?'당일':p.nights+'박')}`;};
        const rowsHtml=stats.map(s=>`<div class="trow" data-trip="${esc(s.t.id)}"><b>${sharedTrip(s.t,members)?'👥 ':''}${esc(s.t.label)}</b><small class="trow-when">${when(s.t)}</small><strong>${money(s.total)}</strong><small class="trow-my">내 ${money(s.my)}</small></div>`).join('');
        return strip+addForm+`<section class="panel trip-all"><div class="panel-head"><h2>전체 여행</h2></div>${summary}</section>`
          +panel('여행별 총 지출',bars)+panel('여행별 카테고리 비교',stacked)+timingCard+methodCard
          +`<section class="panel trip-list"><div class="panel-head"><h2>여행 목록 · ${trips.length}회</h2></div><div class="trows">${rowsHtml}</div></section>`;
      }
      const costs=costsByTrip.get(String(current.id));
      const shared=sharedTrip(current,members), owner=!current.shared, memb=members?.get(String(current.id))||[];
      // Header line: ✈︎ name · date · 👥 N명 (shared only; tap = member popover). Tools: owner 수정 / 초대 / 삭제, member 나가기 — RLS enforces it.
      const ICON={edit:'<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/>',invite:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M18 8v6M15 11h6"/>',del:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',leave:'<path d="M10 4H5v16h5M14 8l5 4-5 4M19 12H9"/>'};
      const ibtn=(action,label,icon,value)=>`<button type="button" class="ibtn" data-ledger="${action}" data-value="${esc(value)}" title="${label}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[icon]}</svg></button>`;
      const tools=owner?ibtn('edit','여행 수정','edit',current.id)+ibtn('invite','초대하기','invite',current.id)+ibtn('delete','여행 삭제','del',current.id):ibtn('leave','나가기','leave',current.id);
      const memBtn=shared?`<button type="button" class="mem-toggle" data-ledger="members-toggle" data-value="${esc(current.id)}" aria-expanded="${!!membersOpen}">👥 ${memb.length||'…'}명</button>`:'';
      // Period: '3.2–3.8 · 6박 7일' (same day → '3.2 · 당일'); legacy trips without endDate keep the plain date.
      const period=periodOf(current);
      const head=`<div class="panel-head trip-head"><h2 class="trip-title"><i class="tt-plane" aria-hidden="true">✈︎</i><b>${esc(current.label)}</b><span class="tt-date" data-nights="${period.nights??''}">· ${esc(period.label)}</span>${memBtn?' · '+memBtn:''}</h2><div class="actions">${tools}</div></div>`;
      // Member popover (chips with nicknames; owner ✕ per member, member 나가기) — never emails.
      const chip=m=>`<span class="mchip${m.member===me?' me':''}"><span>${esc(m.displayName||'멤버')}</span>${m.isOwner?'<i class="owner-badge">소유자</i>':''}${owner&&!m.isOwner?btn('member-remove','✕','icon',m.member):''}</span>`;
      const popover=shared&&membersOpen?`<div class="members" aria-label="여행 멤버">${memb.length?memb.map(chip).join(''):'<small class="muted">불러오는 중…</small>'}${!owner?btn('leave','나가기','text',current.id):''}</div>`:'';
      // Stats: line 1 totals (budget only when > 0), line 2 category chips, line 3 사용자별 (shared trips, or a private trip where someone else paid).
      const budget=Number(current.budget)||0, actual=total(costs), own=total(mine(costs,me));
      const totals=line([kv('총 지출',money(actual)),kv('내 지출',money(own)),budget>0?kv('예산',money(budget)):'',budget>0?kv('잔액',money(budget-actual),budget-actual<0?'neg':''):'']);
      const byPayer=shared||costs.some(r=>!isMine(r,me));
      // Shared trips: payer values are member uids; a legacy free-text payer (set before sharing) counts for the row's writer.
      const memberIds=new Set(memb.map(m=>m.member).concat(me?[me]:[]));
      const sharedKey=r=>{const k=payerKey(r);return memberIds.has(k)?k:(r.shared?String(r.ownerId||''):me);};
      const payers=byPayer?pick('travel-payer:'+current.id,costs,{by:shared?sharedKey:payerKey,pills:true,label:'사용자별',labelOf:p=>nameOf(p),ensure:shared?[...memb.map(m=>m.member),me].filter(Boolean):[]}):{bar:'',rows:costs,active:new Set()};
      const picked=pick('travel:'+current.id,payers.rows);
      const shown=picked.rows, labels=[...[...payers.active].map(nameOf),...picked.active].map(esc).join(' · ');
      const listHead=(payers.active.size||picked.active.size)?`<div class="list-sum"><small>${labels} · ${shown.length}건 · 내 지출 ${money(total(mine(shown,me)))}</small><strong>${money(total(shown))}</strong></div>`:'';
      // Inline add row: 분류 · 내역 · 금액 (· 지출자 select of member nicknames on shared trips) · ＋. Draft survives re-renders (costDraft).
      const cats=[...new Set(costs.map(r=>r.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
      const d=costDraft||{};
      let payerSel='';
      if(shared){const opts=[...memb.filter(m=>m.member===me),...memb.filter(m=>m.member!==me)].map(m=>[m.member,m.displayName||'멤버']);if(!opts.some(o=>o[0]===me))opts.unshift([me,nickname||'나']);
        payerSel=`<select name="payer" class="payer-select" aria-label="지출자">${opts.map(([v,l])=>`<option value="${esc(v)}" ${(d.payer||me)===v?'selected':''}>${esc(l)}</option>`).join('')}</select>`;}
      // Category = chip picker (presets + this trip's extra categories + ＋ custom); the chips wrap to a second line at 375px.
      const costForm=`<form id="ledger-cost" class="quick cost${shared?' shared':''}" aria-label="비용 추가">${catPicker(d.category||'',cats,emoji,esc,d.categoryCustom||'')}<input name="label" required maxlength="100" placeholder="내역" aria-label="내역 이름" value="${esc(d.label||'')}"><input name="amount" type="number" required min="1" step="any" max="9007199254740991" inputmode="numeric" placeholder="금액" aria-label="금액 (원)" value="${esc(d.amount||'')}">${payerSel}<button class="primary add" aria-label="추가">＋</button><div class="cost-opts">${seg2('timing',TIMING,TIMING.includes(d.timing)?d.timing:TIMING_DEFAULT,'지출 시점',esc)}${seg2('method',METHOD,METHOD.includes(d.method)?d.method:METHOD_DEFAULT,'결제 수단',esc)}</div><p class="error" role="alert"></p></form>`;
      // Rows: emoji · label · (payer nickname, muted) · category pill · amount. Shared trips name every payer; private ones only non-나 payers.
      const tag=r=>((shared||!isMine(r,me))?`<em class="payer-tag" title="지출자">${esc(nameOf(payerKey(r)))}</em>`:'')+attrTags(r);
      return strip+addForm
        +`<section class="panel trip">${head}${popover}${totals}${picked.bar}${payers.bar}</section>`
        +`<section class="panel trip-costs"><div class="panel-head"><h2>비용 내역 · ${costs.length}건</h2></div>${listHead}${costForm}${list(shown,r=>txnRow(r,'expense',tag(r)))}</section>`;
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
        {label:'여행지출',key:'travel'},{label:'총지출',key:'totalExpense'},{label:'저축·투자',key:'saveInvest'},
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
      // Trip: 출발/귀국 on one row (귀국 optional — legacy trips have date only).
      case 'trip': fields=text('여행 이름','label')+`<div class="period-row">${input('출발일','date','date',today,'')}<label><span>귀국일 <small class="muted">(선택)</small></span><input name="endDate" type="date" value="${esc(r.endDate??'')}"></label></div>`+amt('여행 예산','budget',0); break;
      case 'tripCost': { const used=records.filter(x=>x.kind==='tripCost'&&String(x.tripId)===tid).map(x=>x.category); if(r.category)used.push(r.category);
        const picker=`<div class="field-label">분류</div>`+catPicker(String(r.category??''),used,typeof categoryEmoji==='function'?categoryEmoji:(()=>'🧾'),esc);
        fields=common+picker+amt('실제 비용','amount',0)+payer+`<div class="cost-opts edit"><div class="seg2-label"><span>시점</span>${seg2('timing',TIMING,timingOf(r),'지출 시점',esc)}</div><div class="seg2-label"><span>수단</span>${seg2('method',METHOD,methodOf(r),'결제 수단',esc)}</div></div>`; break; }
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
    // Trip period: endDate optional; blank → removed (date-only trip); must not precede the departure date.
    if(kind==='trip'&&'endDate' in fields){const e=String(fields.endDate||'').trim();if(!e)delete data.endDate;else{if(!/^\d{4}-\d{2}-\d{2}$/.test(e))throw Error('귀국일을 확인해 주세요.');if(e<String(data.date))throw Error('귀국일은 출발일보다 빨라요.');data.endDate=e;}}
    delete data.categoryCustom;
    if('method' in fields){if(fields.method===METHOD[0])data.method=METHOD[0];else delete data.method;}
    for(const k of ['amount','budget','contribution','gain','year','percent'])if(k in fields){
      data[k]=Number(fields[k]);
      if(!Number.isSafeInteger(data[k]))throw Error('금액을 확인해 주세요.');
      if(k==='percent'&&(data[k]<0||data[k]>100))throw Error('비중은 0~100 사이여야 해요.');
      if(!['gain','year','percent'].includes(k)&&data[k]<0)throw Error('금액을 확인해 주세요.');
    }
    if(kind==='tripCost' && !data.tripId)throw Error('여행을 먼저 선택해 주세요.');
    return data;
  };
  extras.metrics = metrics;
  extras.payer = {payerOf, payerKey, isMine, sharedTrip, ME};
  extras.attrs = {timingOf, methodOf, TIMING, METHOD, TIMING_DEFAULT, METHOD_DEFAULT};
  extras.travel = {TRAVEL_CATS, CUSTOM, periodOf, shortDate};
  window.extras=extras;
})();
