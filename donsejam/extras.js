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
  function extras(page, {records,month,tripId,esc,money,btn,panel,empty,chips,categoryEmoji,txn,sheets,me='',members,payerName}) {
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
    const selectMonth = `<label>조회 월<input id="ledger-month" type="month" value="${esc(month)}"></label>`;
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
      const templates=panel('자주 쓰는 내역(템플릿)',`<p class="muted">홈의 <b>템플릿</b> 버튼으로 불러오면 빠른 입력란에 내역·금액이 채워져요.</p>`+group('expense','지출')+group('income','수입'));
      // Recurring item lists (the spreadsheet's fixed list): kind='fixedItem' / kind='recurringItem'. app.js posts one row per active item
      // into every current/future month; editing here changes future months only. Inline inputs + one 저장; 중지/재개 and ✕ act at once.
      const num=(name,v,label,attrs='')=>`<input name="${name}" type="number" min="0" step="1" max="9007199254740991" inputmode="numeric" value="${esc(v??'')}" aria-label="${label}" placeholder="${label}" ${attrs}>`;
      const txt=(name,v,label,max)=>`<input name="${name}" type="text" maxlength="${max}" value="${esc(v??'')}" aria-label="${label}" placeholder="${label}" autocomplete="off">`;
      const state=r=>r.id==null?'':`${btn('item-toggle',r.active===false?'재개':'중지','text',r.id)}${btn('item-delete','✕','icon',r.id)}`;
      const fixedRow=(r={})=>`<div class="item-row${r.id==null?' new':''}${r.active===false?' off':''}"${r.id==null?'':` data-id="${esc(r.id)}"`}>${txt('label',r.label,'항목',100)}${txt('category',r.category,'분류',80)}${num('amount',r.amount,'금액')}${num('day',r.day,'결제일','min="1" max="31"')}${state(r)}</div>`;
      const recRow=(r={})=>`<div class="item-row rec${r.id==null?' new':''}${r.active===false?' off':''}"${r.id==null?'':` data-id="${esc(r.id)}"`}><select name="target" aria-label="종류"><option value="saving" ${r.target!=='investment'?'selected':''}>저축</option><option value="investment" ${r.target==='investment'?'selected':''}>투자</option></select>${txt('label',r.label,'항목',100)}${num('contribution',r.contribution,'월 납입액')}${state(r)}</div>`;
      const fixedItems=of('fixedItem'), recItems=of('recurringItem');
      const itemsPanel=panel('고정지출 항목',`<p class="muted">대출금·통신비·보험처럼 매달 나가는 항목이에요. 이번 달부터 매달 자동으로 한 줄씩 추가되고, 홈에서 그달 금액만 바꿀 수 있어요. 여기서 바꾼 금액은 다음 달부터 적용돼요.</p><form id="ledger-items"><div class="item-head"><span>항목</span><span>분류</span><span>금액</span><span>결제일</span></div>${fixedItems.length?fixedItems.map(fixedRow).join(''):empty('아직 고정지출 항목이 없어요. 아래 줄에 첫 항목을 적어 주세요.')}${fixedRow()}<p class="error" role="alert"></p><button class="primary">저장</button></form>`);
      const recurringPanel=panel('저축·투자 월 납입 항목',`<p class="muted">매달 넣는 적금·투자 금액이에요. 저축 화면의 현재 달 이후에 자동으로 추가돼요(이자·손익은 0으로 시작).</p><form id="ledger-recurring">${recItems.length?recItems.map(recRow).join(''):empty('아직 월 납입 항목이 없어요.')}${recRow()}<p class="error" role="alert"></p><button class="primary">저장</button></form>`);
      // Category icons: every category seen in expense/travel/budget/template (expense kind) and income records, with its current emoji editable.
      const ko=(a,b)=>a.localeCompare(b,'ko');
      const expCats=[...new Set([...of('expense'),...of('tripCost'),...of('budget'),...of('template').filter(r=>r.target!=='income')].map(r=>r.category).filter(Boolean))].sort(ko);
      const incCats=[...new Set([...of('income'),...of('template').filter(r=>r.target==='income')].map(r=>r.category).filter(Boolean))].filter(c=>!expCats.includes(c)).sort(ko);
      const iconRow=(c,kind)=>`<div class="brow icon-row" data-cat="${esc(c)}" data-kind="${kind}"><span class="row-icon" aria-hidden="true">${esc(emoji(c,kind))}</span><b>${esc(c)}</b><input type="text" maxlength="8" value="${esc(emoji(c,kind))}" aria-label="${esc(c)} 아이콘" autocomplete="off"></div>`;
      const iconRows=[...expCats.map(c=>iconRow(c,'expense')),...incCats.map(c=>iconRow(c,'income'))];
      const icons=panel('카테고리 아이콘',iconRows.length?`<details class="more icons"><summary>아이콘 바꾸기 · ${iconRows.length}개 카테고리</summary><form id="ledger-icons"><p class="muted">카테고리 이름으로 아이콘을 자동으로 고르고, 여기서 바꾼 이모지가 우선 적용돼요. 비우면 기본 아이콘으로 돌아가요.</p><div id="icon-rows">${iconRows.join('')}</div><p class="error" role="alert"></p><button class="primary">저장</button></form></details>`:empty('지출이나 수입을 기록하면 카테고리별 아이콘을 바꿀 수 있어요.'));
      // Google Sheets link panel comes from sheets.js (renders from records alone, so it works even when Google is unreachable).
      let sheetsPanel='';try{sheetsPanel=typeof sheets?.panel==='function'?sheets.panel({records,esc,btn,panel,empty}):'';}catch(e){sheetsPanel=panel('구글 시트 연동',empty('구글 시트 연동 화면을 불러오지 못했어요.'));}
      // Account panel: 탈퇴 wipes every record then signs out (app.js 'delete-account', double confirm); legal pages linked at the very bottom.
      const account=panel('계정',`<p class="muted">기록은 Supabase(AWS 서울 리전)에 본인만 접근 가능한 행 단위 보안(RLS)으로 저장돼요. 탈퇴하면 가계부 기록 ${records.length}건이 모두 즉시 삭제되고 로그아웃돼요.</p>${btn('delete-account','탈퇴(계정·데이터 삭제)','danger')}<p class="legal-links"><a href="./privacy.html">개인정보처리방침</a> · <a href="./terms.html">이용약관</a></p>`);
      return itemsPanel+recurringPanel+templates+panel('월별 카테고리 예산',selectMonth+list(of('budget').filter(r=>r.month===month),r=>editRow(r,r.category,money(r.amount))),btn('budgets','예산 설정','text'))+icons+sheetsPanel+account;
    }
    if (page==='travel') {
      const trips=of('trip').sort((a,b)=>String(b.date).localeCompare(String(a.date)) || Number(b.id)-Number(a.id));
      const current=trips.find(r=>String(r.id)===tripId)||trips[0];
      if(!current)return panel('여행 목록',empty('첫 여행의 날짜와 예산을 등록해 주세요.'),add('trip','여행 추가'));
      const costsByTrip = new Map(trips.map(t=>[String(t.id),[]]));
      for(const cost of of('tripCost')) costsByTrip.get(String(cost.tripId))?.push(cost);
      const costs=costsByTrip.get(String(current.id)), all=[...costsByTrip.values()].flat();
      // Header: 총 지출 (every row) + 내 지출 (payer '나' or missing); budget rows only when a budget was actually set (> 0).
      const summary=(budget,rows,extra='')=>{const actual=total(rows), own=total(mine(rows,me));
        const base=stat('총 지출',money(actual))+stat('내 지출',money(own));
        return budget>0
          ? cards(base+stat('예산',money(budget))+stat('예산 − 총 지출',money(budget-actual),budget-actual<0?'neg':'')+extra)+bar(100*actual/budget,'예산 사용률 ')+`<p class="muted">예산 사용률 ${percent(actual,budget)}</p>`
          : cards(base+extra);};
      // Shared trips (여행 초대하기): 👥 in the chooser; owner-only 초대하기 / 여행 수정; members see 나가기. The server (RLS) enforces
      // all of it — these are only the visible controls. Member chips come from app.js's tripMembers() cache (owner first).
      const shared=sharedTrip(current,members), owner=!current.shared, memb=members?.get(String(current.id))||[];
      const chooser=`<label>여행 선택<select id="trip-choice">${trips.map(t=>`<option value="${esc(t.id)}" ${t===current?'selected':''}>${sharedTrip(t,members)?'👥 ':''}${esc(t.label)} · ${esc(t.date)}</option>`).join('')}</select></label>`;
      const chip=m=>`<span class="mchip${m.member===me?' me':''}"><span>${esc(m.member===me?ME:m.displayName||'멤버')}</span>${m.isOwner?'<i class="owner-badge">소유자</i>':''}${owner&&!m.isOwner?btn('member-remove','✕','icon',m.member):''}</span>`;
      const memberRow=shared||memb.length>1?`<div class="members" aria-label="여행 멤버">${memb.map(chip).join('')}${!owner?btn('leave','나가기','text',current.id):''}</div>`:'';
      const tripHead=`<div class="trip-meta"><small>${esc(current.date)}${shared?' · 👥 공유 여행':''}</small><b>${esc(current.label)}</b></div>`+memberRow;
      const tripTools=(owner?btn('invite','초대하기','text',current.id)+btn('edit','여행 수정','text',current.id):'');
      // Payer pills (전체 / 나 / others) only when someone other than me paid; category cards are built from the payer-filtered rows (AND).
      const payers=costs.some(r=>!isMine(r,me))?pick('travel-payer:'+current.id,costs,{by:payerKey,pills:true,label:'지출자',labelOf:p=>nameOf(p)}):{bar:'',rows:costs,active:new Set()};
      const picked=pick('travel:'+current.id,payers.rows);
      const shown=picked.rows, labels=[...[...payers.active].map(nameOf),...picked.active].map(esc).join(' · ')||'전체';
      const listHead=costs.length?`<div class="list-sum"><small>${labels} · ${shown.length}건 · 내 지출 ${money(total(mine(shown,me)))}</small><strong>${money(total(shown))}</strong></div>`:'';
      const anyBudget=trips.some(t=>Number(t.budget)>0);
      const allActual=total(all);
      const allStats=cards(stat('여행 수',trips.length+'건')+stat('총 지출',money(allActual))+stat('내 지출',money(total(mine(all,me))))+stat('여행당 평균 비용',money(Math.round(allActual/trips.length)))+(anyBudget?stat('예산',money(total(trips,'budget')))+stat('예산 − 총 지출',money(total(trips,'budget')-allActual),total(trips,'budget')-allActual<0?'neg':''):''));
      return panel('여행 목록',chooser,add('trip','여행 추가'))
        +panel('선택한 여행',tripHead+summary(Number(current.budget)||0,costs,stat('비용 건수',costs.length+'건')),tripTools)
        +panel('비용 내역',listHead+payers.bar+picked.bar+list(shown,r=>txnRow(r,'expense',payerTag(r))),add('tripCost','비용 추가'))
        +panel('전체 여행 통계',allStats+(all.length?`<h3 class="sub">카테고리별 비용</h3>`+ranked(grouped(all,'category'),allActual):''));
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
      const badge=(label,value)=>`<span class="badge">${esc(label)} <b>${esc(value)}</b></span>`;
      const badges=`<div class="badges">${badge('저축률',percent(current.saveInvest,current.income))}${badge('지출률',percent(current.totalExpense,current.income))}${badge('총자산',money(current.assetTotal))}</div>`;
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
      const goalBody=goalAmt
        ?`<div class="goal-head"><strong>${percent(current.assetTotal,goalAmt)}</strong><small>${y}년 연말목표 달성률</small></div>`+bar(Math.max(0,Math.min(100,100*current.assetTotal/goalAmt)),'달성률 ')+cards(stat('연말목표자산',money(goalAmt))+stat('현재총자산',money(current.assetTotal))+stat('목표까지 남은 금액',money(goalAmt-current.assetTotal)))
        :empty('연말 목표자산을 설정하면 달성률을 볼 수 있어요.');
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
        return `<div class="comp-row"><i class="dot ${colorOf(i)}"></i><div class="comp-body"><div class="comp-top"><b>${esc(cat)}</b><strong>${money(amt)}</strong></div><div class="comp-sub"><span class="pcts"><span class="pct">현재 ${curPct}</span><span class="pct tgt">목표 ${tp!=null?tp+'%':'—'}</span></span><small>${tgtAmt!=null?`목표 ${money(tgtAmt)} · ${gap>=0?'+':''}${money(gap)}`:'목표금액 —'}</small></div></div></div>`;
      }).join('');
      const compView=headSum(`총자산 · 전월 대비 ${esc(changeTxt)} · 연말목표달성률 ${goalAmt?percent(current.assetTotal,goalAmt):'—'}`,money(current.assetTotal))+stack+compRows;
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
        +(monthBudgetTotal?`<div class="badges">${badge('월예산',money(monthBudgetTotal))}${badge('잔액',money(monthBudgetTotal-monthVariableTotal))}${badge('사용률',percent(monthVariableTotal,monthBudgetTotal))}</div>`:'');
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
      const heatmap=yearVariable.length?`<div class="table-wrap"><table class="heatmap"><thead>${heatHead}</thead><tbody>${heatBody}</tbody></table></div><p class="heat-legend">색이 짙을수록 그날의 변동지출이 많아요 (${yearStr}년, 최대 1일 지출 ${money(maxDay)}).</p>`:empty('변동지출을 날짜별로 기록하면 히트맵을 볼 수 있어요.');
      return panel('이번 달 요약',selectMonth+heroCards+badges+details)
        +panel(`${y}년 월별 추이`,trend)
        +panel('연말 목표 달성',goalBody,goal?btn('edit','목표 수정','text',goal.id):add('goal','목표 설정'))
        +panel('자산 구성',compView)
        +panel('목표 구성비 설정',targetsList,add('assetTarget','목표 구성비 추가'))
        +panel('월말 자산 내역',list(current.monAssets,r=>editRow(r,`${r.category} · ${r.label}`,money(r.amount))),add('asset','자산 추가'))
        +panel('변동지출 카테고리',variableView)
        +panel('일별 변동지출 히트맵',heatmap);
    }
    if (page==='saving') {
      let closing=0;
      const sections=['saving','investment'].map(kind=>{
        const rows=of(kind),prior=rows.filter(r=>r.month<month),now=rows.filter(r=>r.month===month),opening=total(prior,'contribution')+total(prior,'gain');
        const paid=total(now,'contribution'),gain=total(now,'gain'),end=opening+paid+gain; closing+=end;
        // Summary header (월말 잔액 first) above the list; no bottom total row.
        return panel(titles[kind],cards(stat('월말 잔액',money(end),'pos')+stat('이월 잔액',money(opening))+stat('이달 납입',money(paid))+stat(kind==='saving'?'이달 이자':'이달 투자 손익',money(gain),gain<0?'neg':''))+(now.length?headSum(`${esc(month)} 내역 · ${now.length}건 · 납입 / ${kind==='saving'?'이자':'손익'}`,money(paid+gain)):'')+list(now,r=>editRow(r,r.label,`${money(r.contribution)} / ${money(r.gain)}`)),add(kind,'내역 추가'));
      });
      return panel('월별 저축·투자',selectMonth+cards(stat('합산 월말 잔액',money(closing),'wide pos')),btn('page','월 납입 항목 관리','text','settings'))+sections.join('');
    }
    return '';
  }
  // Share the ledger dialog, mutation path, and error handling with home entries.
  extras.fields = function(kind,r,{esc,month,today,records=[],me='',members,tripId}) {
    if(!Object.hasOwn(titles,kind))return null;
    const input=(title,key,type,initial,attrs)=>`<label>${title}<input required name="${key}" type="${type}" value="${esc(r[key]??initial)}" ${attrs}></label>`;
    const select=(title,key,options,initial)=>`<label>${title}<select required name="${key}">${options.map(o=>`<option value="${esc(o)}" ${String(r[key]??initial)===o?'selected':''}>${esc(o)}</option>`).join('')}</select></label>`;
    const text=(t,k)=>input(t,k,'text','','maxlength="100"');
    const amt=(t,k,min,initial='')=>input(t+' (원)',k,'number',initial,`step="1" min="${min}" max="${Number.MAX_SAFE_INTEGER}"`);
    const period=input('기록 월','month','month',month,'');
    const common=text('항목 이름','label');
    const category=text('분류','category');
    // Travel payer. Private trip: free text defaulting to 나 (datalist of payers already used). Shared trip: a <select> of the
    // members (나 first) whose values are uids, so every member's '내 지출' is computed from the same stored key.
    const tid=String(r.tripId??tripId??''), trip=records.find(x=>x.kind==='trip'&&String(x.id)===tid), memb=members?.get(tid)||[];
    let payer;
    if(kind==='tripCost'&&sharedTrip(trip,members)){
      const cur=r.id==null?me:payerKey(r)===ME?me:payerKey(r);
      const opts=[...memb.filter(m=>m.member===me),...memb.filter(m=>m.member!==me)].map(m=>[m.member,m.member===me?ME:m.displayName||'멤버']);
      if(!opts.some(o=>o[0]===me))opts.unshift([me,ME]);
      if(cur&&!opts.some(o=>o[0]===cur))opts.push([cur,cur]);
      payer=`<label>지출자<select name="payer" class="payer-select">${opts.map(([v,l])=>`<option value="${esc(v)}" ${v===cur?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
    } else {
      const payerList=[...new Set([ME,...records.filter(x=>x.kind==='tripCost'&&!x.shared).map(payerOf).filter(p=>!/^[0-9a-f-]{20,}$/i.test(p)&&!/^\d+$/.test(p))])];
      payer=`<label>지출자<input name="payer" type="text" list="payer-list" maxlength="40" placeholder="${ME}" value="${esc(r.payer??ME)}" autocomplete="off"></label><datalist id="payer-list">${payerList.map(p=>`<option value="${esc(p)}"></option>`).join('')}</datalist>`;
    }
    let fields;
    switch(kind){
      case 'trip': fields=text('여행 이름','label')+input('출발일','date','date',today,'')+amt('여행 예산','budget',0); break;
      case 'tripCost': fields=common+category+amt('실제 비용','amount',0)+payer; break;
      case 'asset': fields=period+common+select('분류','category',ASSET_CATEGORIES,'현금')+amt('월말 평가액','amount',0); break;
      case 'goal': fields=input('목표 연도','year','number',r.year??month.slice(0,4),'min="2000" max="2100" step="1"')+amt('연말목표자산','amount',0); break;
      case 'assetTarget': fields=select('분류','category',ASSET_CATEGORIES,'현금')+input('목표 비중 (%)','percent','number',r.percent??0,'min="0" max="100" step="1"'); break;
      default: fields=period+common+amt('납입액','contribution',0,0)+amt(kind==='saving'?'이자':'투자 손익','gain',Number.MIN_SAFE_INTEGER,0);
    }
    return {title:titles[kind],fields};
  };
  extras.payload = function(kind,fields,original){
    const data={...original,...fields,kind};delete data.id;delete data.auto;
    for(const k of ['label','category'])if(k in fields && !(data[k]=fields[k].trim()))throw Error('이름과 분류를 확인해 주세요.');
    // Payer: '나' is never stored (private trips); a member uid (36-char uuid on Supabase) is stored as-is for shared trips.
    if('payer' in fields){const p=String(fields.payer).trim().slice(0,40);if(p&&p!==ME)data.payer=p;else delete data.payer;}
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
  window.extras=extras;
})();
