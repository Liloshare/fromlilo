// ES module: extras.js runs first (sets window.extras); the data layer is api.js
// (Supabase; swap api-local.js for the Python server — see README).
import './extras.js';
import * as keypad from './keypad.js';
import * as db from './api.js';
import * as sheets from './sheets.js';
import * as fx from './fx.js';
import { createCache, signature, mergeWrites, inviteUrl } from './api-core.js';
(() => {
  'use strict';
  const $ = s => document.querySelector(s), app = $('#app'), dock = $('#dock'), sheet = $('#sheet');
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const money = n => new Intl.NumberFormat('ko-KR').format(Number(n)||0)+'원';
  // Thin-line icons for the '+' menu tiles (stroke inherits currentColor via CSS).
  const MENU_ICONS={settings:'<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2.2"/><circle cx="15" cy="12" r="2.2"/><circle cx="8" cy="17" r="2.2"/>',travel:'<rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/><path d="M9 7.5V5.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M9 7.5v12M15 7.5v12"/>',stats:'<path d="M3.5 20h17M6.5 20v-7M12 20V5M17.5 20v-10"/>',saving:'<ellipse cx="12" cy="6.5" rx="7" ry="3"/><path d="M5 6.5v11c0 1.7 3.1 3 7 3s7-1.3 7-3v-11M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>'};
  const names = {expense:'지출',income:'수입',analysis:'분석',home:'홈',saving:'저축',settings:'설정',travel:'테마 예산',stats:'통계',report:'여행 리포트'};
  // Bottom-nav right slot (v12): the user picks one of these in 설정 → 화면; stored as record kind 'pref' {key:'navRight', value}. Default 통계.
  // The chosen page leaves the ＋ menu (no duplicate entry); the previous one returns. Glyphs match the ⌂ home glyph style.
  const NAV_RIGHT = {stats:{glyph:'▤',label:'통계'},saving:{glyph:'◇',label:'저축'},travel:{glyph:'◈',label:'테마'},settings:{glyph:'⚙︎',label:'설정'}};
  const NAV_RIGHT_DEFAULT='stats', NAV_RIGHT_LABELS={stats:'통계',saving:'저축·투자',travel:'테마 예산',settings:'설정'};
  // Singleton pref lookup: the newest row wins (a truncated/duplicated list must never flip the setting).
  const pref=key=>{const rows=records.filter(r=>r.kind==='pref'&&r.key===key);return rows.length?rows.sort((a,b)=>Number(a.id)-Number(b.id))[rows.length-1]:undefined;};
  const navRight=()=>{const v=pref('navRight')?.value;return NAV_RIGHT[v]?v:NAV_RIGHT_DEFAULT;};
  let records=[], email='', month=todayISO().slice(0,7), page='home', tab='expense', signup=false, edit=null, revision=0, timer, tripId='', authNote='', recovery=db.isRecoveryUrl(), booting=false;
  // Nickname (auth user_metadata.nickname): required at signup; accounts without one (Google sign-in, older accounts) get a blocking
  // prompt once per session (`nickAsked`). It is the only name other trip members ever see — emails stay in 설정 → 계정.
  let nickname='', nickAsked=false;
  // Travel page UI state: `tripId` '' = latest trip, 'all' = the 전체 tab; the inline add form and the member popover toggle.
  let tripAddOpen=false, membersOpen=false;
  // 테마 예산 index: `theme` = the selected purpose ('' = follow the selected group, else the most recently created group's purpose).
  let theme='';
  // 테마 예산 bulk select (v15): long-press a cost row → selection mode; tap toggles rows; the bar offers 일자/분류 change + 삭제. Ids as strings.
  let bulk=new Set(), bulkArmed=false;
  // v18 group menu (replaces the horizontal group strip): the theme whose groups are listed in the open `dialog.group-menu`, '' = closed.
  let groupMenu='';
  // Shared trips (supabase/sharing.sql): `uid` = my auth user id (payer key on shared trips); `members` caches tripMembers() per trip id
  // ([] = loading/unknown, owner first once loaded); a pending ?join= token waits in sessionStorage until the user is signed in.
  let uid=''; const members=new Map(); const JOIN_KEY='don:join', JOIN_HINT='테마 예산 초대를 수락하려면 로그인하세요';
  const pendingJoin=()=>{try{return sessionStorage.getItem(JOIN_KEY)||'';}catch{return '';}};
  function captureJoin(){try{const u=new URL(location.href),t=u.searchParams.get('join');if(!t)return;sessionStorage.setItem(JOIN_KEY,t);u.searchParams.delete('join');history.replaceState(null,'',u.pathname+u.search+u.hash);}catch{}}
  // Payer key → label: '나' for a blank/'나' payer (private trips), my nickname for my uid (shared trips), a member's nickname from the
  // cache, otherwise the stored text (private trips keep free text). Never an email.
  function payerName(p){const k=String(p??'');if(!k||k==='나')return '나';if(uid&&k===uid)return nickname||'나';for(const list of members.values()){const m=list.find(x=>x.member===k);if(m)return m.displayName||'멤버';}return k;}
  const tripById=id=>records.find(r=>r.kind==='trip'&&String(r.id)===String(id));
  const isSharedTrip=t=>!!(t&&(t.shared||(members.get(String(t.id))||[]).length>1));
  // Newest trip first, like the travel tab strip; tripId '' means "the latest one", 'all' = the 전체 tab (no single trip).
  // The group the 테마 예산 page is showing (theme-aware; see extras.resolveTrip). Used by 비용 추가, 초대, members, Sheets filter.
  const currentTrip=()=>tripId==='all'?undefined:(window.extras?.purposes?.resolveTrip?.(records,tripId,theme).current||(tripId&&tripById(tripId))||records.filter(r=>r.kind==='trip').sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||Number(b.id)-Number(a.id))[0]);
  // Selected cost rows (bulk mode) that still exist; a date clamped into a group's period (shared with the editor default).
  const bulkRows=()=>records.filter(r=>r.kind==='tripCost'&&bulk.has(String(r.id)));
  const clampDate=(d,trip)=>{if(!d)return '';const s=String(trip?.date||''),e=String(trip?.endDate||'');return s&&d<s?s:(e&&d>e?e:d);};
  // Member list for a trip, fetched once per session (and again after invite/remove/leave); re-renders when it lands.
  async function loadMembers(id,force=false){if(!id||!email)return;if(members.has(String(id))&&!force)return;members.set(String(id),[]);try{const list=await db.tripMembers(id);members.set(String(id),Array.isArray(list)?list:[]);if(page==='travel'||page==='report')render();}catch{}}
  // Records as the Google Sheets export sees them: payer uids resolved to names (never export a uid; '나' stays '나').
  const sheetView=()=>records.map(r=>r.kind==='tripCost'&&r.payer!=null?{...r,payer:payerName(r.payer)}:r);
  // Stale-while-revalidate: the last list is kept per user (IndexedDB → localStorage fallback) so a warm open renders at once
  // and only the background refresh goes to the network. `stale` is true while the screen shows the snapshot.
  const cache=createCache(); let stale=false;
  function syncing(on){const d=$('#sync-dot');if(d)d.hidden=!on;}
  // Cache writes never block the UI (fire-and-forget); a slow cache read never delays a cold boot by more than ~1.5 s.
  // Snapshot write (IndexedDB) stays off the UI path: one deferred, coalesced save per burst (idle callback, 300 ms cap), fire-and-forget.
  let persistTimer=0; const idle=cb=>typeof requestIdleCallback==='function'?requestIdleCallback(cb,{timeout:300}):setTimeout(cb,0);
  const persist=()=>{if(persistTimer||!email)return;persistTimer=idle(()=>{persistTimer=0;if(email)cache.save(email,records.filter(r=>!isTmp(r.id))).catch(()=>{});});};
  const timeout=(ms,v)=>new Promise(r=>setTimeout(()=>r(v),ms));
  const btn = (action,text,cls='',value='') => `<button type="button" class="${cls}" data-ledger="${action}" data-value="${esc(value)}">${text}</button>`;
  const sum = rows => rows.reduce((n,r)=>n+(Number(r.amount)||0),0);
  const monthly = kind => records.filter(r=>r.kind===kind && String(r.date).slice(0,7)===month);
  const empty = text => `<p class="empty">${text}</p>`;
  const panel = (title,body,action='') => `<section class="panel"><div class="panel-head"><h2>${title}</h2>${action?`<div class="actions">${action}</div>`:''}</div>${body}</section>`;
  const monthKey = (y,m) => `${y}-${String(m).padStart(2,'0')}`;
  const lastDay = mo => { const [y,m]=mo.split('-').map(Number); return new Date(y,m,0).getDate(); };
  // --- Category emoji: keyword table (first match wins, '기타' last) with a per-user override record kind='categoryIcon' {category, emoji}.
  const EMOJI=[['마트','🛒'],['생필품','🧴'],['카페','☕'],['커피','☕'],['외식','🍽️'],['식비','🍽️'],['식사','🍽️'],['쇼핑','🛍️'],['문화','🎬'],['여가','🎬'],['경조사','🎁'],['교통','🚌'],['의료','💊'],['미용','💊'],['병원','💊'],['약국','💊'],['자기계발','📚'],['교육','📚'],['데이트','💑'],['간식','🍪'],['숙소','🏨'],['항공','✈️'],['입장권','🎟️'],['투어','🎟️'],['주유','⛽'],['통신','📱'],['보험','🛡️'],['구독','📺'],['관리비','🏠'],['주거','🏠'],['월세','🏠'],['대출','🏦'],['급여','💰'],['근로소득','💰'],['월급','💰'],['이자','📈'],['배당','📈'],['환급','💸'],['캐시백','💸'],['상여','🎉'],['블로그','✍️'],['영상','🎥'],['저축','🐷'],['적금','🐷'],['투자','📊'],['연금','🏛️'],['현금','💵'],['여행','🧳'],['기타','🧾']];
  // Exact 공동 presets first (extras.travel.CAT_EMOJI: every purpose template, 항공 ✈️ … 케이크·디저트 🍰), then the keyword table.
  const builtinEmoji=(category,kind='expense')=>{const c=String(category||'').trim();const t=window.extras?.travel?.CAT_EMOJI?.get(c);if(t)return t;for(const [k,e] of EMOJI)if(c.includes(k))return e;return kind==='income'?'💰':'🧾';};
  function categoryEmoji(category,kind='expense'){const c=String(category||'').trim();const o=records.find(r=>r.kind==='categoryIcon'&&r.category===c&&String(r.emoji||'').trim());return o?String(o.emoji).trim():builtinEmoji(c,kind);}
  categoryEmoji.builtin=builtinEmoji;
  window.categoryEmoji=categoryEmoji;
  const icon=(category,kind)=>`<span class="row-icon" aria-hidden="true">${esc(categoryEmoji(category,kind))}</span>`;
  const autoTag=r=>r.auto?' <em class="auto-tag" title="고정 항목에서 자동 추가됨">자동</em>':'';
  // 제외 (v16): shared helpers from extras.js — rows with exclude:true render muted + tagged and are dropped from every total via counted().
  const {isExcluded,counted,EXCLUDE_KEY:EXCL,EXCLUDE_LABEL,EXCLUDE_EMOJI,excludeSeg}=window.extras.excluded;
  const exclTag=r=>isExcluded(r)?` <em class="attr-tag excl-tag" title="합계에서 제외">${EXCLUDE_LABEL}</em>`:'';
  // Category filter strip: one compact row of chips ('🛒 마트 125,000', no count) that scrolls horizontally on phones and wraps
  // at ≥600px; state per list key survives re-renders; categories come from the records themselves. opts.by groups by something
  // other than category (travel payer); opts.pills renders the payer pill row; opts.budgets (Map category → amount for the viewed
  // month) paints a chip's amount red when the category is over budget.
  const filters = {};
  function chips(key,rows,opts={}){
    const by=opts.by||(r=>r.category||'기타');
    // opts.excluded (fn): 제외 rows never feed a group sum or '전체'; they get one trailing 🚫 제외 chip (only when present) that filters to them.
    const exFn=typeof opts.excluded==='function'?opts.excluded:null;
    const cnt=exFn?rows.filter(r=>!exFn(r)):rows, excl=exFn?rows.filter(r=>exFn(r)):[];
    const groups=new Map();
    for(const r of cnt){const c=by(r);const g=groups.get(c)||{n:0,sum:0};g.n++;g.sum+=Number(r.amount)||0;groups.set(c,g);}
    // opts.ensure: keys that get a chip even without rows (every member of a shared trip shows up in 사용자별, at 0원).
    for(const c of opts.ensure||[])if(c&&!groups.has(c))groups.set(c,{n:0,sum:0});
    const active=new Set([...(filters[key]||[])].filter(c=>groups.has(c)||(c===EXCL&&excl.length)));
    filters[key]=active;
    const exOn=active.has(EXCL);
    // No filter → every row (excluded ones muted); a category → counted rows of it; 제외 → the excluded rows only. Payer pills keep a payer's
    // excluded rows in the list (the category strip below handles them).
    const out=exOn?excl:active.size?(opts.pills?rows:cnt).filter(r=>active.has(by(r))):rows;
    if(!rows.length)return {html:'',summary:'',bar:'',rows:out,active};
    const kind=rows[0]?.kind==='income'?'income':'expense';
    const cats=[...groups].sort((a,b)=>b[1].sum-a[1].sum);
    const labelOfKey=c=>c===EXCL?EXCLUDE_LABEL:c;
    const summary=active.size?`<div class="list-sum"><small>${[...active].map(labelOfKey).map(esc).join(' · ')} · ${out.length}건</small><strong>${money(sum(out))}</strong></div>`:'';
    let bar;
    if(opts.pills){
      // 사용자별 chips: one per payer — name · amount · share of the trip total; tapping toggles the filter (no 전체 pill).
      const labelOf=typeof opts.labelOf==='function'?opts.labelOf:(c=>c);
      const all=sum(cnt), share=g=>all?Math.round(100*g.sum/all)+'%':'0%';
      const pill=(c,label,g,on)=>`<button type="button" class="pchip" data-ledger="filter" data-key="${esc(key)}" data-value="${esc(c)}" aria-pressed="${on}"><span>${label}</span><small>${money(g.sum)} · ${share(g)}</small></button>`;
      bar=`<div class="pchips" role="group" aria-label="${esc(opts.label||'필터')}">${opts.label?`<small class="pchips-label">${esc(opts.label)}</small>`:''}${cats.map(([c,g])=>pill(c,esc(labelOf(c)),g,active.has(c))).join('')}</div>`;
    } else {
      const budgets=opts.budgets instanceof Map?opts.budgets:null;
      const over=(c,g)=>!!c&&!!budgets&&budgets.has(c)&&g.sum>budgets.get(c);
      // opts.emojiOf overrides the category emoji (전체 purpose chips use the purpose emoji instead of the keyword table).
      const emojiOf=typeof opts.emojiOf==='function'?opts.emojiOf:(c=>categoryEmoji(c,kind));
      const card=(c,label,g,on,cls='')=>`<button type="button" class="fcard${over(c,g)?' over':''}${cls}" data-ledger="filter" data-key="${esc(key)}" data-value="${esc(c)}" aria-pressed="${on}"${over(c,g)?' title="예산 초과"':''}><i class="cemoji" aria-hidden="true">${esc(c===EXCL?EXCLUDE_EMOJI:c?emojiOf(c):'∑')}</i><span class="fc-name">${label}</span><strong class="fc-sum">${money(g.sum)}</strong></button>`;
      bar=`<div class="fcards" role="group" aria-label="카테고리 필터">${card('','전체',{n:cnt.length,sum:sum(cnt)},!active.size)}${cats.map(([c,g])=>card(c,esc(c),g,active.has(c))).join('')}${excl.length?card(EXCL,EXCLUDE_LABEL,{n:excl.length,sum:sum(excl)},exOn,' excl'):''}</div>`;
    }
    return {html:summary+bar,summary,bar,rows:out,active};
  }
  // --- Monthly goal phrase in the header (kind='goalNote' {month, text}); placeholder when the viewed month has none.
  const GOAL_PLACEHOLDER='이번달 목표를 써주세요', GOAL_MAX=40;
  const goalRecord=()=>records.find(r=>r.kind==='goalNote'&&r.month===month);
  function goalSlot(){const slot=$('#goal-slot');if(!slot)return;if(!email||recovery){slot.innerHTML='';return;}const g=goalRecord(),text=String(g?.text||'').trim();slot.innerHTML=`<button type="button" class="goal-note${text?'':' placeholder'}" data-ledger="goal-edit" title="이번달 목표 (눌러서 수정)" aria-label="이번달 목표">${esc(text||GOAL_PLACEHOLDER)}</button>`;}
  function goalEdit(){const slot=$('#goal-slot');if(!slot)return;const g=goalRecord();slot.innerHTML=`<input id="goal-input" type="text" maxlength="${GOAL_MAX}" value="${esc(g?.text||'')}" placeholder="${GOAL_PLACEHOLDER}" aria-label="이번달 목표" autocomplete="off" enterkeyhint="done">`;const i=$('#goal-input');i.focus();i.select();}
  async function goalSave(input){
    if(input.dataset.done)return;input.dataset.done='1';
    const text=input.value.trim().slice(0,GOAL_MAX), g=goalRecord();
    try{
      if(!text){if(g)await remove(g.id);else goalSlot();}
      else if(!g)await save({kind:'goalNote',month,text});
      else if(g.text!==text)await save({kind:'goalNote',month,text},g.id);
      else goalSlot();
    }catch(e){goalSlot();notify(e.message);}
  }
  function notify(text){ const n=$('#notice'); n.textContent=text; clearTimeout(timer); timer=setTimeout(()=>n.textContent='',4800); }
  function reset(){ revision++; tripId=''; theme=''; tripAddOpen=false; membersOpen=false; email=''; uid=''; nickname=''; nickAsked=false; members.clear(); stale=false; syncing(false); cache.clear(); sheets.reset(); records=[]; writeLog.length=0; page='home'; tab='expense'; signup=false; authNote=''; month=todayISO().slice(0,7); edit=null; delete sheet.dataset.block; sheet.close(); sheet.innerHTML=''; render(); }
  // Data layer (api.js). Any 401 while signed in drops the session, as the old fetch helper did.
  async function call(fn){try{return await fn();}catch(e){if(e.status===401&&email)reset();throw e;}}
  const verbs={POST:(id,data)=>db.createRecord(data),PUT:(id,data)=>db.updateRecord(id,data),DELETE:id=>db.deleteRecord(id)};
  const clearHash=()=>{if(location.hash)history.replaceState(null,'',location.pathname+location.search);};
  function loadError(message){app.innerHTML=panel('가계부를 불러오지 못했어요',`<p>${esc(message)}</p>${btn('reload','다시 불러오기','primary')}`);dock.hidden=true;}
  // Local write log: every save/remove is appended with a sequence number the moment it is applied locally (before its request
  // leaves). A list fetch remembers the sequence at its start and, when its response lands, replays the writes logged after
  // that point (mergeWrites), so a response produced before a write can never hide the new row or bring a deleted one back.
  // Entries are dropped once their request has landed AND no fetch that predates them is still in flight.
  let writeSeq=0, fetching=0; const writeLog=[];
  const writesSince=seq=>writeLog.filter(w=>w.seq>seq);
  function settle(list,seq){ if(!Array.isArray(list))return list; const merged=mergeWrites(list,writesSince(seq)); for(let i=writeLog.length;i--;)if(writeLog[i].seq<=seq&&writeLog[i].done)writeLog.splice(i,1); return merged; }
  const prune=()=>{ if(!fetching) for(let i=writeLog.length;i--;)if(writeLog[i].done)writeLog.splice(i,1); };
  // Every whole-list read goes through here so the write log knows whether a fetch is in flight.
  async function fetchList(){ fetching++; try{ return await call(db.listRecords); } finally{ fetching--; } }
  // Revalidation re-renders only when the merged server list differs from what is on screen (keeps focus in the add row).
  let lastFetchAt=0;
  async function refresh(){ const ver=++revision, seq=writeSeq; const list=await fetchList(); if(ver!==revision)return; if(!Array.isArray(list))throw Error('내역 목록을 읽을 수 없어요.'); const next=settle(list,seq); lastFetchAt=Date.now(); const changed=stale||signature(next)!==signature(records); records=next; stale=false; if(changed)render(); persist(); }
  // Background revalidation: never awaited by UI code. Our own writes are already mirrored locally, so the list is refetched only
  // when something else may have changed it — the tab comes back to the foreground (at most once per REVALIDATE_MS), a write to a
  // shared group (other members' rows), or a caller's explicit `force`. Errors are logged, never shown (nothing the user did failed).
  const REVALIDATE_MS=5*60*1000;
  function revalidate(force=false){ if(!email||stale)return; if(!force&&Date.now()-lastFetchAt<REVALIDATE_MS)return; refresh().catch(e=>console.warn('[donsejam] revalidate failed',e?.status||'',e?.message||e)); }
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')revalidate();});
  // Mirror one mutation into the local list (and the write log). Returns the log entry so the sender can mark it done / swap ids.
  function applyLocal(method,id,result){ if(method==='DELETE'){records=records.filter(r=>String(r.id)!==String(id));const w={seq:++writeSeq,method,id};writeLog.push(w);return w;} if(!result||typeof result!=='object'||result.id==null)return null; const i=records.findIndex(r=>String(r.id)===String(result.id)); if(i<0)records.push(result); else records[i]=result; const w={seq:++writeSeq,method,id:result.id,record:result}; writeLog.push(w); return w; }
  // Optimistic writes. Each op is applied to `records` + the write log BEFORE its request leaves (a POST row gets a temporary id
  // `tmp:<n>`), the UI renders at once, then the requests go out in parallel. A reply swaps the optimistic row for the server's
  // (duplicates fetched meanwhile under the real id are dropped; tripId / selected group / open editor are remapped), a failure
  // rolls that op back and rethrows. Our own writes no longer trigger a blocking refetch: before, 저장 waited for 1 write RTT +
  // the paged list (2 RTTs at ~1400 rows) + 2 renders + the IndexedDB write before the modal closed (≈630 ms at 300 ms RTT locally,
  // ≈1 s in production); now the sheet closes and the row shows in a few ms and the write lands in ≈1 RTT.
  // Resolves with the server's reply per op (the saved record for POST/PUT), so callers can pick up a new row's id.
  let pending=0, tmpSeq=0; const tmpIds=new Map(); // tmp id → Promise<real id> (an edit of a row whose POST is still in flight waits for it)
  const isTmp=id=>String(id).startsWith('tmp:');
  const realId=async id=>isTmp(id)&&tmpIds.has(String(id))?tmpIds.get(String(id)):id;
  const sameRecord=(a,b)=>JSON.stringify(Object.entries(a||{}).sort())===JSON.stringify(Object.entries(b||{}).sort());
  async function batch(ops,opts={}){ pending++; try{ const kinds=new Set(ops.map(([m,id,data])=>data?.kind||records.find(r=>String(r.id)===String(id))?.kind).filter(Boolean));
    const resolvers=new Map();
    const staged=ops.map(([method,id,data])=>{ const prev=records.find(r=>String(r.id)===String(id)); const tmp=method==='POST'?`tmp:${++tmpSeq}`:null; const rec=method==='DELETE'?null:{...data,id:tmp??id};
      const entry=method==='DELETE'?applyLocal('DELETE',id):applyLocal(method,rec.id,rec); if(tmp)tmpIds.set(tmp,new Promise(res=>resolvers.set(tmp,res))); return {method,id,data,prev,tmp,rec,entry}; });
    if(ops.length){render();persist();}
    opts.staged?.(staged.map(s=>s.rec)); // optimistic rows (tmp ids) for callers that select the new row at once
    const commit=(s,res)=>{ if(s.entry)s.entry.done=true; if(s.method==='DELETE')return;
      const rec=res&&typeof res==='object'&&res.id!=null?res:s.rec, optId=String(s.tmp??s.id), real=String(rec.id);
      if(optId!==real)records=records.filter(r=>String(r.id)!==real); const i=records.findIndex(r=>String(r.id)===optId); if(i<0)records.push(rec); else records[i]=rec;
      if(s.entry){s.entry.id=rec.id;s.entry.record=rec;}
      if(s.tmp){resolvers.get(s.tmp)(rec.id);tmpIds.delete(s.tmp);if(tripId===s.tmp)tripId=real;if(edit&&String(edit.id)===s.tmp)edit.id=rec.id;}
      if(optId!==real||!sameRecord(rec,s.rec))render(); };
    const rollback=s=>{ if(s.entry){const i=writeLog.indexOf(s.entry);if(i>=0)writeLog.splice(i,1);} const optId=String(s.tmp??s.id);
      records=records.filter(r=>String(r.id)!==optId); if(s.prev)records.push(s.prev); if(s.tmp){resolvers.get(s.tmp)(s.tmp);tmpIds.delete(s.tmp);} render(); };
    let failed=false;
    const out=await Promise.all(staged.map(async s=>{ try{ const data=s.data&&isTmp(s.data.tripId)?{...s.data,tripId:await realId(s.data.tripId)}:s.data; const id=await realId(s.id); const res=await call(()=>verbs[s.method](id,data)); commit(s,res); return res; }
      catch(e){ failed=true; rollback(s); throw e; } }));
    prune(); persist(); changed(kinds);
    // Rows of a shared group may be edited by its other members: revalidate (non-blocking) after touching one.
    if(!failed&&ops.some(([m,id,data])=>{const t=data?.tripId??records.find(r=>String(r.id)===String(id))?.tripId;return t!=null&&records.find(r=>String(r.id)===String(t))?.shared;}))revalidate(true);
    return out; }finally{pending--;} }
  // Google Sheets auto sync listens for this (sheets.js); one event per record kind touched.
  function changed(kinds){for(const kind of kinds)window.dispatchEvent(new CustomEvent('don:changed',{detail:{kind}}));}
  // Save without the batch bookkeeping (sheetLink): patch the local copy after the reply and re-render.
  async function quiet(payload,id){const data={...payload};delete data.id;const saved=await call(()=>id==null?db.createRecord(data):db.updateRecord(id,data));const rec={...data,...(saved&&typeof saved==='object'?saved:{}),id:saved?.id??id};const w=applyLocal(id==null?'POST':'PUT',rec.id,rec);if(w)w.done=true;prune();render();persist();return rec;}
  async function quietRemove(id){await call(()=>db.deleteRecord(id));const w=applyLocal('DELETE',id);w.done=true;prune();render();persist();}
  const mutate=(method,id,data,opts)=>batch([[method,id,data]],opts);
  const save=(payload,id,opts)=>mutate(id==null?'POST':'PUT',id,payload,opts), remove=id=>mutate('DELETE',id);
  // Boot: (1) if a snapshot exists for the last signed-in user, render it right away (no loading message) and show the small
  // 업데이트 중 dot; (2) session check and records query start together; (3) fresh data re-renders only when it differs.
  // A different user or a dead session wipes the snapshot. A network error while the snapshot is on screen just toasts.
  async function boot(){
    captureJoin();
    const bad=db.urlError();if(bad){clearHash();notify(bad);}
    const ver=++revision; booting=true;
    try{await bootInner(ver);}finally{if(ver===revision)booting=false;}
  }
  // Strip OAuth/magic-link params once supabase-js has consumed them (detectSessionInUrl), so a reload cannot replay them.
  function clearAuthParams(){if(typeof db.hasAuthParams==='function'&&db.hasAuthParams())history.replaceState(null,'',location.pathname);}
  async function bootInner(ver){
    // Session check and records query start first (network / Supabase storage); the snapshot read (IndexedDB) runs
    // alongside and paints as soon as it lands — before the session resolves. Pointer user → optimistic render.
    const seq=writeSeq, meP=db.me(), listP=fetchList(); meP.catch(()=>{}); listP.catch(()=>{});
    const user=cache.lastUser(); const snap=user?await Promise.race([cache.load(user),timeout(1500,null)]):null;
    if(ver!==revision)return;
    if(snap){email=user;records=snap.records;stale=true;render();syncing(true);}
    let me;
    try{me=await meP;}catch(e){
      if(ver!==revision)return;
      clearAuthParams();
      if(e.status===401){reset();return;}
      if(snap){syncing(false);notify(e.message);return;}
      loadError(e.message);return;
    }
    if(ver!==revision)return;
    clearAuthParams();
    if(!me?.email){reset();return;}
    if(snap&&me.email!==user){await cache.clear();email='';records=[];stale=false;syncing(false);app.innerHTML='<p>가계부를 불러오는 중…</p>';}
    email=me.email; uid=String(me.id||(typeof db.currentUserId==='function'?db.currentUserId():'')||''); nickname=String(me.nickname||'').trim();
    try{
      const list=settle(await listP,seq);
      if(ver!==revision)return;
      if(!Array.isArray(list))throw Error('내역 목록을 읽을 수 없어요.');
      const changed=!stale||signature(list)!==signature(records);
      records=list;stale=false;syncing(false);lastFetchAt=Date.now();
      if(changed)render();else autofill().catch(e=>notify(e.message));
      persist();
      // Records are in: modules that parked work across a reload (sheets.js OAuth redirect return) may finish it now.
      window.dispatchEvent(new CustomEvent('don:ready'));
      await joinPending();
      askNickname();
    }catch(e){
      if(ver!==revision)return;
      if(e.status===401){reset();return;}
      if(stale){syncing(false);notify(e.message);return;}
      loadError(e.message);
    }
  }
  // ?join=<token> (captured into sessionStorage by captureJoin): once signed in, accept it, reload the list and land on that trip.
  // Invalid/revoked token → toast only. The token is consumed either way so a reload does not retry it.
  async function joinPending(){
    const token=pendingJoin(); if(!token||!email)return;
    try{sessionStorage.removeItem(JOIN_KEY);}catch{}
    try{
      const {tripId:id}=await db.acceptInvite(token);
      members.delete(String(id)); await refresh();
      page='travel'; tripId=String(id); render(); window.scrollTo(0,0); notify('테마 예산에 참여했어요');
    }catch(e){notify(e.message);}
  }
  // First-run nickname prompt (no user_metadata.nickname yet): a blocking sheet shown once per session; saving → updateUser({data:{nickname}}).
  const NICK_FORM=(id,value='')=>`<form id="${id}" class="nick-form"><label>닉네임<input name="nickname" type="text" required minlength="2" maxlength="12" pattern=".{2,12}" autocomplete="nickname" value="${esc(value)}" placeholder="2~12자"></label><p class="error" role="alert"></p><button class="primary">저장</button></form>`;
  function askNickname(){if(!email||nickname||nickAsked||recovery)return;nickAsked=true;sheet.dataset.block='1';dialog('닉네임을 정해주세요',`<p class="hint">테마 예산을 함께 쓰는 멤버에게 이메일 대신 보여줄 이름이에요.</p>${NICK_FORM('ledger-nick')}`,false);$('#ledger-nick [name=nickname]')?.focus();}
  sheet.addEventListener('cancel',e=>{if(sheet.dataset.block)e.preventDefault();});
  const SPACE='<div class="rings" aria-hidden="true"><svg viewBox="0 0 400 400" width="400" height="400"><g class="orb"><circle cx="200" cy="200" r="72"/><circle cx="200" cy="200" r="114"/><circle cx="200" cy="200" r="158"/></g><path class="moon" d="M236 330a32 32 0 1 1-28-49 26 26 0 0 0 28 49z"/><g class="orbit o1"><circle cx="272" cy="200" r="5" fill-opacity=".7"/></g><g class="orbit o2"><g transform="translate(200,86)"><circle r="7" fill-opacity=".45"/><ellipse rx="14" ry="4" transform="rotate(-24)" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.3"/></g></g><g class="orbit o3"><circle cx="42" cy="200" r="3.5" fill-opacity=".3"/><g transform="translate(300,315)" fill-opacity=".45"><circle r="1.6"/><circle cx="7" cy="-4" r="1.2"/><circle cx="3" cy="7" r="1"/></g></g><g class="orbit o4"><circle cx="200" cy="314" r="9" fill-opacity=".35"/></g><g class="orbit o5"><circle cx="128" cy="200" r="3" fill-opacity=".6"/></g></svg></div>';
  // Legal pages (static/privacy.html, static/terms.html) — linked from the login footer, the signup consent line and the bottom of 설정.
  const LEGAL_LINKS='<a href="./privacy.html">개인정보처리방침</a> · <a href="./terms.html">이용약관</a>', SUPPORT_EMAIL='dmagk33@gmail.com';
  const GOOGLE_G='<svg class="g-mark" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  function auth(){const title=signup?'회원가입':'로그인';return `<section class="welcome"><h1>나의 돈을,<br>한눈에.</h1><p>매일의 지출부터 한 달의 흐름까지<br>돈세잠에 차곡차곡 기록해요.</p>${SPACE}</section><section class="panel auth"><h2>${title}</h2>${pendingJoin()?`<p class="hint join-hint" role="status">${JOIN_HINT}</p>`:''}${btn('google',GOOGLE_G+'<span>Google로 계속하기</span>','google')}<p class="or" aria-hidden="true"><span>또는 이메일로</span></p><form id="ledger-auth"><label>이메일<input name="email" type="email" autocomplete="email" required></label>${signup?'<label>닉네임<input name="nickname" type="text" autocomplete="nickname" required minlength="2" maxlength="12" pattern=".{2,12}" placeholder="멤버에게 보여줄 이름 (2~12자)"></label>':''}<label>비밀번호<input name="password" type="password" autocomplete="${signup?'new':'current'}-password" required></label><p class="error" role="alert"></p><button class="primary">${title}</button>${signup?`<p class="consent">가입하면 <a href="./terms.html">이용약관</a>과 <a href="./privacy.html">개인정보처리방침</a>에 동의한 것으로 봅니다.</p>`:''}</form>${authNote?`<p class="note" role="status">${esc(authNote)}</p>`:''}${btn('auth-mode',signup?'계정이 있나요? 로그인':'처음 오셨나요? 회원가입','text')}${!signup&&db.supportsRecovery?btn('forgot','비밀번호를 잊으셨나요?','text forgot'):''}<p class="legal-links">${LEGAL_LINKS}</p></section>`;}
  // Password recovery: opened from the reset mail (hash type=recovery → Supabase signs the user in); set a new password before using the app.
  function recover(){return `<section class="panel auth"><h2>새 비밀번호 설정</h2><p class="hint">새 비밀번호를 정해 주세요.</p><form id="ledger-recover"><label>새 비밀번호<input name="password" type="password" autocomplete="new-password" minlength="8" required></label><label>새 비밀번호 확인<input name="password2" type="password" autocomplete="new-password" minlength="8" required></label><p class="error" role="alert"></p><button class="primary">비밀번호 바꾸기</button></form>${btn('recover-cancel','취소','text')}</section>`;}
  // One-line transaction row: [emoji] [label] [category pill] … [amount]. The row is a div (role=button) so the pill can be its own
  // button (inline category edit) without nesting buttons; `tag` is extra inline markup (travel payer).
  const pill=(r,text)=>`<button type="button" class="cat-pill" data-ledger="cat-edit" data-value="${esc(r.id)}" title="카테고리 바꾸기" aria-label="카테고리 ${esc(text)} (눌러서 바꾸기)">${esc(text)}</button>`;
  function txn(r,kind=r.kind,tag=''){return `<div class="txn${isExcluded(r)?' excluded':''}" role="button" tabindex="0" data-ledger="edit" data-value="${esc(r.id)}">${icon(r.category,kind)}<span class="details"><b>${esc(r.label||r.category)}</b>${autoTag(r)}${exclTag(r)}${tag}</span>${pill(r,r.category||'기타')}<strong>${money(r.amount)}</strong></div>`;}
  const DOW='일월화수목금토';
  function dayHead(date){const d=String(date||'');const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(d);if(!m)return d||'날짜 없음';const dt=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]));return `${Number(m[2])}월 ${Number(m[3])}일 (${DOW[dt.getDay()]})`;}
  // Rows grouped under slim date headers (newest day first), so the per-row date line can go.
  function rows(list){if(!list.length)return empty('아직 기록이 없어요.');const sorted=list.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));let out='',cur=null;for(const r of sorted){const d=String(r.date||'');if(d!==cur){cur=d;out+=`<div class="day-head">${esc(dayHead(d))}</div>`;}out+=txn(r);}return out;}
  // --- Recurring items (the spreadsheet's fixed list): kind='fixedItem' {label,category,amount,day?,active} and
  // kind='recurringItem' {target:'saving'|'investment',label,contribution,active}, managed in 설정. Every viewed month that is
  // the current month or later gets exactly one row per active item (auto:true until edited); past months are never touched.
  // Keys are case/whitespace-insensitive (category+label for expenses, kind+label for saving/investment) and checked against
  // the FULL list, so legacy duplicates count as "present" and are never multiplied. Deleting a month's row does not bring
  // it back within the session (`generated`); use 중지 in 설정 to stop an item for good.
  const norm=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
  const recMonth=r=>r.kind==='expense'?String(r.date).slice(0,7):String(r.month||'');
  const isRecurring=r=>r.kind==='saving'||r.kind==='investment'||(r.kind==='expense'&&r.flow==='fixed');
  const rowKey=r=>r.kind==='expense'?`e|${norm(r.category)}|${norm(r.label)}`:`${r.kind}|${norm(r.label)}`;
  const itemKey=it=>it.kind==='fixedItem'?`e|${norm(it.category)}|${norm(it.label)}`:`${it.target}|${norm(it.label)}`;
  const isItem=r=>(r.kind==='fixedItem'||r.kind==='recurringItem');
  const activeItems=()=>records.filter(r=>isItem(r)&&r.active!==false);
  const itemDate=it=>{const d=Number(it.day);return month+'-'+String(d>=1&&d<=31?Math.min(d,lastDay(month)):1).padStart(2,'0');};
  // One-time migration: no items yet and no `migration` marker for the kind → derive the list from the most recent month that
  // has rows of that kind (distinct keys), then write the marker so the list is never re-derived once the user edits it.
  function migrateOps(){
    const ops=[];
    for(const target of ['expense','saving','investment']){
      const itemKind=target==='expense'?'fixedItem':'recurringItem';
      if(records.some(r=>r.kind===itemKind&&(target==='expense'||r.target===target))||records.some(r=>r.kind==='migration'&&r.name===target))continue;
      const rows=records.filter(r=>r.kind===target&&isRecurring(r)&&recMonth(r));if(!rows.length)continue;
      const src=rows.reduce((a,r)=>recMonth(r)>a?recMonth(r):a,''), seen=new Set();
      for(const r of rows.filter(r=>recMonth(r)===src)){const k=rowKey(r);if(seen.has(k))continue;seen.add(k);
        ops.push(['POST',null,target==='expense'?{kind:'fixedItem',label:r.label,category:r.category,amount:Number(r.amount)||0,active:true}:{kind:'recurringItem',target,label:r.label,contribution:Number(r.contribution)||0,active:true}]);}
      ops.push(['POST',null,{kind:'migration',name:target,source:src}]);
    }
    return ops;
  }
  const generated=new Set();
  function generateOps(){
    const have=new Set(records.filter(r=>isRecurring(r)&&recMonth(r)===month).map(rowKey)), keys=[], ops=[];
    for(const it of activeItems()){
      const k=itemKey(it), mk=month+'|'+k;
      if(have.has(k)||generated.has(mk))continue;
      have.add(k);keys.push(mk);
      ops.push(['POST',null,it.kind==='fixedItem'
        ?{kind:'expense',flow:'fixed',date:itemDate(it),category:it.category,label:it.label,amount:Number(it.amount)||0,auto:true}
        :{kind:it.target,month,label:it.label,contribution:Number(it.contribution)||0,gain:0,auto:true}]);
    }
    return {ops,keys};
  }
  let recurBusy=false;
  async function autofill(){
    if(!email||stale||recurBusy)return;
    recurBusy=true; let did=false;
    try{
      const mig=migrateOps();if(mig.length){did=true;await batch(mig);}
      if(month>=todayISO().slice(0,7)){const {ops,keys}=generateOps();if(ops.length){did=true;await batch(ops);for(const k of keys)generated.add(k);}}
    }finally{recurBusy=false;}
    // The viewed month may have changed while the writes were in flight (renders during the batch were skipped by the flag).
    if(did)await autofill();
  }
  // --- Entry sheet (modal) for home expense/income. Nothing on the page autofocuses: the keyboard opens only after the round ＋ is
  // tapped. Last used category/date per kind survive; date resets when the viewed month changes.
  const quick={};
  function quickState(kind){const q=quick[kind]||(quick[kind]={});if(q.month!==month){q.month=month;q.date=month===todayISO().slice(0,7)?todayISO():month+'-01';}return q;}
  const CUSTOM_CAT='__custom__';
  // Categories for the picker: variable rows of the kind (+ budget + template categories), most spent first (same order as the filter strip).
  function homeCats(kind){const sums=new Map();const bump=(c,n)=>{if(c)sums.set(c,(sums.get(c)||0)+n);};
    for(const r of records){if(r.kind===kind&&(kind!=='expense'||r.flow!=='fixed'))bump(r.category,Number(r.amount)||0);else if(kind==='expense'&&r.kind==='budget')bump(r.category,0);else if(r.kind==='template'&&r.target===kind)bump(r.category,0);}
    return [...sums].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ko')).map(x=>x[0]);}
  // Radio chips (same look as the travel picker / filter strip) + a ＋ chip that reveals a text input for a new category.
  function catChips(kind,selected,name='category',custom='',extra=[]){const cats=homeCats(kind);for(const c of extra)if(c&&!cats.includes(c))cats.push(c);if(selected&&!cats.includes(selected)&&selected!==CUSTOM_CAT)cats.unshift(selected);
    const chip=(c,label)=>`<label class="cchip"><input type="radio" name="${name}" value="${esc(c)}" required ${c===selected?'checked':''}><span>${label}</span></label>`;
    return `<div class="cat-chips" role="radiogroup" aria-label="카테고리">${cats.map(c=>chip(c,`${esc(categoryEmoji(c,kind))} ${esc(c)}`)).join('')}${chip(CUSTOM_CAT,'＋')}<input class="cat-custom" name="${name}Custom" type="text" maxlength="80" placeholder="새 카테고리" aria-label="새 카테고리" autocomplete="off" value="${esc(custom)}"></div>`;}
  const resolveCat=(fields,name='category')=>String(fields[name]===CUSTOM_CAT?fields[name+'Custom']||'':fields[name]||'').trim().slice(0,80);
  // 빠른 기록: template chips inside the sheet (label · amount); a tap fills the inputs, ✎ edits the template in place.
  const tplRows=kind=>records.filter(r=>r.kind==='template'&&r.target===kind);
  function tplChips(kind){const list=tplRows(kind);if(!list.length)return '';
    return `<div class="tchips" role="group" aria-label="빠른 기록">${list.map(r=>`<span class="tchip-wrap"><button type="button" class="tchip" data-ledger="tpl-fill" data-value="${esc(r.id)}"><span>${esc(categoryEmoji(r.category,kind))} ${esc(r.label)}</span><small>${money(r.amount)}</small></button>${btn('tpl-edit','✎','tpl-edit',r.id)}</span>`).join('')}</div>`;}
  function tplEditor(r){const kind=r.target||'expense';return `<div class="tpl-form" data-id="${esc(r.id)}"><div class="entry-row"><input name="tplLabel" type="text" maxlength="100" required placeholder="내역" aria-label="템플릿 내역" value="${esc(r.label||'')}"><input name="tplAmount" type="number" min="1" step="any" max="9007199254740991" inputmode="numeric" required placeholder="금액" aria-label="템플릿 금액" value="${esc(r.amount??'')}"></div>${catChips(kind,r.category||'','tplCategory')}<div class="entry-actions">${btn('tpl-delete','삭제','danger',r.id)}${btn('tpl-cancel','취소','text')}${btn('tpl-save','템플릿 저장','primary small',r.id)}</div></div>`;}
  const segOf=(name,pairs,v,label)=>`<span class="seg2" role="radiogroup" aria-label="${label}">${pairs.map(([k,l])=>`<label class="seg2-opt"><input type="radio" name="${name}" value="${k}" ${v===k?'checked':''}><span>${l}</span></label>`).join('')}</span>`;
  const flowSeg=v=>segOf('flow',[['variable','변동'],['fixed','고정']],v,'구분');
  // --- Settings item modals (v14): template / fixedItem / recurringItem share one dialog (label · amount · chips/toggles · 삭제/저장) and the
  // categoryIcon modal is an emoji input + quick-pick grid. Rows on the settings page are read-only (extras.js irow → data-ledger=edit).
  const ITEM_TITLES={template:'템플릿',fixedItem:'고정지출 항목',recurringItem:'월 납입 항목'};
  const QUICK_EMOJI=['🍚','🍕','☕','🍻','🛒','🚌','🚕','🏠','💡','📱','💊','👕','🎬','🎁','✈️','🏨','📚','🐶','💄','🎮','💰','📈','🏦','🧾'];
  const fixedCats=()=>records.filter(r=>r.kind==='fixedItem'||(r.kind==='expense'&&r.flow==='fixed')).map(r=>r.category);
  function itemSheet(kind,r={}){
    const isNew=r.id==null; edit={kind,id:isNew?null:r.id,original:isNew?{}:r,item:true};
    const amt=(name,v,label,min)=>`<input name="${name}" type="number" required min="${min}" step="any" max="9007199254740991" inputmode="numeric" placeholder="${label}" aria-label="${label} (원)" value="${esc(v??'')}" enterkeyhint="done">`;
    const label=`<input name="label" type="text" required maxlength="100" placeholder="항목" aria-label="항목 이름" value="${esc(r.label||'')}" enterkeyhint="next">`;
    const active=segOf('active',[['on','사용'],['off','중지']],r.active===false?'off':'on','사용 여부');
    let body='';
    if(kind==='template'){const target=r.target||'expense';body=`<div class="entry-row">${label}${amt('amount',r.amount,'금액',1)}</div><div class="entry-row sub">${segOf('target',[['expense','지출'],['income','수입']],target,'구분')}</div>${catChips(target,r.category||'')}`;}
    else if(kind==='fixedItem')body=`<div class="entry-row">${label}${amt('amount',r.amount,'금액',0)}</div><div class="entry-row sub"><label class="day-field"><span>결제일</span><input name="day" type="number" min="1" max="31" step="1" inputmode="numeric" placeholder="1~31" aria-label="결제일" value="${esc(r.day??'')}"></label>${active}</div>${catChips('expense',r.category||'','category','',fixedCats())}`;
    else body=`<div class="entry-row">${label}${amt('contribution',r.contribution,'월 납입액',0)}</div><div class="entry-row sub">${segOf('target',[['saving','저축'],['investment','투자']],r.target==='investment'?'investment':'saving','종류')}${active}</div>`;
    dialog(ITEM_TITLES[kind]+(isNew?' 추가':' 수정'),`<form id="ledger-entry" class="entry item-form" data-kind="${kind}">${body}<p class="error" role="alert"></p><div class="entry-actions">${isNew?'':btn('delete','삭제','danger',r.id)}<button class="primary">저장</button></div></form>`);
    sheet.classList.add('tall');$('#ledger-entry [name=label]')?.focus();
  }
  // Same validation as the former inline forms: label + category + non-negative safe integer; 결제일 only when 1–31; templates need amount ≥ 1.
  function itemPayload(kind,fields,original){
    const o={...original,kind,label:String(fields.label||'').trim()};delete o.id;
    if(kind==='template'){o.target=fields.target==='income'?'income':'expense';o.category=resolveCat(fields);o.amount=Number(fields.amount);if(!o.label||!o.category||!Number.isSafeInteger(o.amount)||o.amount<1)throw Error('내역, 금액, 카테고리를 확인해 주세요.');return o;}
    o.active=fields.active!=='off';
    if(kind==='fixedItem'){o.category=resolveCat(fields);o.amount=Number(fields.amount);const d=Number(fields.day);if(String(fields.day??'').trim()&&d>=1&&d<=31)o.day=d;else delete o.day;if(!o.label||!o.category||!Number.isSafeInteger(o.amount)||o.amount<0)throw Error('항목 이름, 분류, 금액을 확인해 주세요.');}
    else{o.target=fields.target==='investment'?'investment':'saving';o.contribution=Number(fields.contribution);if(!o.label||!Number.isSafeInteger(o.contribution)||o.contribution<0)throw Error('항목 이름과 납입액을 확인해 주세요.');}
    return o;
  }
  // Category icon modal: current emoji preview + text input + 24 quick picks; blank or the built-in emoji removes the override (same rule as before).
  function iconSheet(category,kind='expense'){
    const cur=records.find(r=>r.kind==='categoryIcon'&&r.category===category), now=categoryEmoji(category,kind);
    edit={icon:true,category,kind,id:cur?.id??null};
    dialog('카테고리 아이콘',`<form id="ledger-entry" class="entry icon-form"><div class="icon-pick"><span class="row-icon big" aria-hidden="true">${esc(now)}</span><span class="icon-cat">${esc(category)}</span><input name="emoji" type="text" maxlength="8" value="${esc(now)}" aria-label="${esc(category)} 아이콘" autocomplete="off" enterkeyhint="done"></div><div class="emoji-grid" role="group" aria-label="자주 쓰는 이모지">${QUICK_EMOJI.map(e=>btn('emoji-pick',e,'ebtn',e)).join('')}</div><p class="error" role="alert"></p><div class="entry-actions">${cur?btn('icon-reset','기본으로','danger',cur.id):''}<button class="primary">저장</button></div></form>`);
  }
  function iconOp(category,kind,v){const cur=records.find(r=>r.kind==='categoryIcon'&&r.category===category);v=String(v||'').trim();if(v.length>8)throw Error('아이콘은 이모지 하나만 넣어 주세요.');
    if(!v||v===builtinEmoji(category,kind))return cur?['DELETE',cur.id]:null;if(!cur)return ['POST',null,{kind:'categoryIcon',category,emoji:v}];return String(cur.emoji).trim()===v?null:['PUT',cur.id,{kind:'categoryIcon',category,emoji:v}];}
  // r.id==null → 추가 (r may carry a prefill: category/date/flow after 저장 후 계속); otherwise 수정 with the row's values.
  function entrySheet(kind,r={}){
    const q=quickState(kind), isNew=r.id==null, active=filters['home:'+kind];
    const pre=r.category||(active&&active.size===1?[...active][0]:q.category||'');
    edit={kind,id:isNew?null:r.id,original:isNew?{}:r,modal:true};
    const date=r.date||q.date, flow=kind==='expense'&&!isNew?flowSeg(r.flow==='fixed'?'fixed':'variable'):'';
    // 제외 (expense only): 합계 포함 | 제외 pill row under the date — excluded rows stay listed but leave every total.
    const excl=kind==='expense'?`<div class="entry-row sub excl-row">${excludeSeg(isExcluded(r),esc)}</div>`:'';
    dialog(names[kind]+(isNew?' 추가':' 수정'),`<form id="ledger-entry" class="entry" data-kind="${kind}">${isNew?tplChips(kind):''}<div class="entry-row"><input name="label" type="text" required maxlength="100" placeholder="내역" aria-label="내역 이름" value="${esc(r.label||'')}" enterkeyhint="next"><input name="amount" type="number" required min="1" step="any" max="9007199254740991" inputmode="numeric" placeholder="금액" aria-label="금액 (원)" value="${esc(r.amount??'')}" enterkeyhint="done"></div><div class="entry-row sub"><input name="date" type="date" required aria-label="날짜" value="${esc(date)}">${flow}</div>${excl}${catChips(kind,pre)}<p class="error" role="alert"></p><div class="entry-actions">${isNew?'<button type="submit" name="continue" value="1" class="text small">저장 후 계속</button>':btn('delete','삭제','danger',r.id)}<button class="primary">저장</button></div></form>`);
    sheet.classList.add('tall');$('#ledger-entry [name=label]')?.focus();
  }
  // Template chip tap → fill label/amount/category in the open sheet (no re-render; editable before save).
  function tplFill(r){const f=$('#ledger-entry');if(!f||!r)return;f.elements.label.value=r.label||'';f.elements.amount.value=r.amount??'';const c=r.category||'';const radio=f.querySelector(`input[name=category][value="${CSS.escape(c)}"]`);if(radio)radio.checked=true;else if(c){f.querySelector(`input[name=category][value="${CUSTOM_CAT}"]`).checked=true;f.elements.categoryCustom.value=c;}f.elements.amount.focus();}
  // --- Budget vs remaining header for the viewed month (spreadsheet '예산 항목 사용' + 일일지출 block).
  function allowance(remaining){const t=todayISO(),cur=t.slice(0,7);if(month<cur)return '—';const days=lastDay(month);const left=month===cur?days-Number(t.slice(8,10))+1:days;return money(Math.floor(Math.max(0,remaining)/Math.max(1,left)));}
  function budgetHead(varRows,active){
    const budgets=records.filter(r=>r.kind==='budget'&&r.month===month), cats=new Set(budgets.map(r=>r.category));
    if(!budgets.length)return `<div class="budget-line none"><small>이달 예산이 없어요</small></div>`;
    const sel=active.size?active:null;
    const limit=sum(sel?budgets.filter(r=>sel.has(r.category)):budgets);
    if(sel&&!limit)return `<div class="budget-line none"><small>${[...sel].map(esc).join(' · ')} · 예산 미설정</small></div>`;
    const used=sum(varRows.filter(r=>sel?sel.has(r.category||'기타'):cats.has(r.category)));
    const other=sel?0:sum(varRows.filter(r=>!cats.has(r.category)));
    const left=limit-used, target=sel?null:budgetTotalOf(month), goal=target&&Number(target.amount)!==limit?`<small class="target">(목표 ${money(target.amount)})</small>`:'';
    return `<div class="budget-line"><span>예산 <b>${money(limit)}</b>${goal}</span><span>잔액 <b class="${left<0?'neg':''}">${money(left)}</b></span><span class="allow">하루 <b>${allowance(left)}</b></span>${other>0?`<span class="other">미예산 <b>${money(other)}</b></span>`:''}</div>`;
  }
  // --- Analysis tab: income split + 12-month trend (shared metrics from extras.js).
  function analysis(){
    const M=window.extras?.metrics; if(typeof M!=='function')return panel('분석',empty('분석 모듈을 불러올 수 없어요.'));
    const m=M(records,month,uid);
    const parts=[['변동지출',m.variable,'s0'],['고정지출',m.fixed,'s1'],['테마 예산 지출',m.travel,'s2'],['저축',m.saving,'s3'],['투자',m.investment,'s4']].filter(p=>p[2]!=='s2'||p[1]>0);
    const spent=parts.reduce((n,p)=>n+p[1],0), rest=m.income-spent, base=m.income||spent;
    const pct=v=>base?Math.round(1000*v/base)/10+'%':'—';
    const segs=[...parts,...(rest>0?[['잔여',rest,'s5']]:[])];
    const stack=`<div class="stack" role="img" aria-label="수입 배분">${segs.filter(s=>s[1]>0).map(([l,v,c])=>`<i class="${c}" style="width:${100*v/base}%" title="${l} ${pct(v)}"></i>`).join('')}</div>`;
    const splitRows=segs.map(([l,v,c])=>`<div class="split-row"><i class="dot ${c}"></i><span>${l}</span><small>${pct(v)}</small><strong>${money(v)}</strong></div>`).join('');
    const note=rest<0?`<p class="muted neg">수입보다 ${money(-rest)} 더 나갔어요.</p>`:!m.income&&spent?`<p class="muted">이달 수입이 없어 지출·저축 비중으로 표시해요.</p>`:'';
    const split=panel('수입 배분',base?`<div class="list-sum"><small>${m.income?'수입 기준':'지출·저축 합계'}</small><strong>${money(base)}</strong></div>`+stack+splitRows+note:empty('수입과 지출을 기록하면 배분을 볼 수 있어요.'));
    const y=Number(month.slice(0,4)), mi=Number(month.slice(5,7))-1;
    const per=Array.from({length:12},(_,i)=>M(records,monthKey(y,i+1),uid));
    const series=[['수입','income','t-inc'],['변동지출','variable','t-var'],['고정지출','fixed','t-fix'],['저축','saving','t-sav'],['투자','investment','t-inv']];
    const any=per.some(r=>series.some(s=>r[s[1]]));
    const max=Math.max(1,...per.flatMap(r=>series.map(s=>r[s[1]])));
    const W=360,H=170,L=8,R=8,T=12,B=22,cw=(W-L-R)/12;
    const x=i=>(L+cw*(i+.5)).toFixed(1), yv=v=>(T+(H-T-B)*(1-Math.max(0,v)/max)).toFixed(1);
    // Lines stop at the last month that has any record, so empty future months don't read as a drop to zero.
    const last=Math.max(mi,...per.map((r,i)=>series.some(s=>r[s[1]])?i:-1));
    const lines=series.map(([,k,c])=>`<polyline class="${c}" points="${per.slice(0,last+1).map((r,i)=>`${x(i)},${yv(r[k])}`).join(' ')}"/>`).join('');
    const dots=series.map(([,k,c])=>`<circle class="${c}" cx="${x(mi)}" cy="${yv(per[mi][k])}" r="3.5"/>`).join('');
    const labels=per.map((_,i)=>`<text x="${x(i)}" y="${H-6}" class="${i===mi?'now':''}">${i+1}</text>`).join('');
    const svg=`<svg class="trend-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${y}년 월별 수입·변동지출·고정지출·저축·투자 추이"><rect class="now-band" x="${(L+cw*mi).toFixed(1)}" y="${T-6}" width="${cw.toFixed(1)}" height="${H-T-B+10}" rx="6"/>${[0,.25,.5,.75].map(f=>`<line class="gridline" x1="${L}" x2="${W-R}" y1="${(T+(H-T-B)*f).toFixed(1)}" y2="${(T+(H-T-B)*f).toFixed(1)}"/>`).join('')}<line class="axis" x1="${L}" x2="${W-R}" y1="${H-B+2}" y2="${H-B+2}"/>${lines}${dots}${labels}</svg>`;
    const legend=`<div class="legend">${series.map(([l,,c])=>`<span><i class="${c}"></i>${l}</span>`).join('')}</div>`;
    const table=`<details class="more"><summary>월별 숫자 보기</summary><div class="table-wrap"><table class="grid"><thead><tr><th>월</th>${series.map(s=>`<th>${s[0]}</th>`).join('')}</tr></thead><tbody>${per.map((r,i)=>`<tr class="${i===mi?'now':''}"><th>${i+1}월</th>${series.map(s=>`<td>${money(r[s[1]])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
    return budgetChart()+split+panel(`${y}년 월별 추이`,any?svg+legend+table:empty('기록이 쌓이면 월별 추이를 볼 수 있어요.'));
  }
  // 예산 대비 지출: one bullet bar per variable category for the viewed month — the full-width track is the budget (light mint), the inner
  // fill is the spend (ink while within budget, coral once over: fill = 100% with a coral cap and the excess shown as '+N'). Spend without a
  // budget = thin track + 예산 없음 tag + coral fill. Sort: spent/budget ratio desc (no-budget spend first). Totals line above, 예산 조정 → sheet.
  function budgetChart(){
    const budgets=new Map(); for(const r of records.filter(r=>r.kind==='budget'&&r.month===month))budgets.set(r.category,(budgets.get(r.category)||0)+(Number(r.amount)||0));
    const spent=new Map(); for(const r of counted(monthly('expense')).filter(r=>r.flow!=='fixed')){const c=r.category||'기타';spent.set(c,(spent.get(c)||0)+(Number(r.amount)||0));}
    const cats=[...new Set([...budgets.keys(),...spent.keys()])].map(c=>({c,b:budgets.get(c)||0,s:spent.get(c)||0,has:budgets.has(c)&&budgets.get(c)>0})).filter(x=>x.has||x.s>0)
      .map(x=>({...x,ratio:x.has?x.s/x.b:(x.s>0?Infinity:0),over:x.has?x.s>x.b:x.s>0}));
    const tools=btn('budgets','예산 조정','text');
    if(!cats.length)return panel('예산 대비 지출',empty('예산이나 지출을 기록하면 카테고리별로 비교해요.'),tools);
    cats.sort((a,b)=>b.ratio-a.ratio||b.s-a.s||a.c.localeCompare(b.c,'ko'));
    const rowsHtml=cats.map(x=>{const pct=x.has?Math.min(100,Math.round(1000*x.s/x.b)/10):(x.s>0?100:0);
      const right=x.has?`<b>${money(x.s)}</b> / ${money(x.b)} <small class="${x.over?'over':'left'}">${x.over?'+'+money(x.s-x.b):money(x.b-x.s)+' 남음'}</small>`:`<b>${money(x.s)}</b>`;
      return `<div class="bullet${x.over?' over':''}${x.has?'':' nob'}" data-cat="${esc(x.c)}" data-budget="${x.b}" data-spent="${x.s}" data-pct="${pct}"><div class="bl-head"><span class="bl-label"><i class="cemoji" aria-hidden="true">${esc(categoryEmoji(x.c))}</i> ${esc(x.c)}${x.has?'':'<em class="nob-tag">예산 없음</em>'}</span><span class="bl-num">${right}</span></div><div class="bl-track" role="img" aria-label="${esc(x.c)} ${x.has?`예산 ${money(x.b)} 중 ${money(x.s)} 사용`:`예산 없이 ${money(x.s)} 사용`}"><i class="bl-fill" style="width:${pct}%"></i></div></div>`;}).join('');
    const A=sum([...budgets.values()].map(v=>({amount:v}))), B=sum([...spent.values()].map(v=>({amount:v}))), C=A-B;
    const foot=`<div class="bvs-foot"><span>예산 합계 <b>${money(A)}</b></span><span>지출 <b>${money(B)}</b></span><span>전체 잔여 <b class="${C<0?'neg':'pos'}">${signed(C)}</b></span></div>`;
    return panel('예산 대비 지출',foot+`<div class="bullets">${rowsHtml}</div>`,tools);
  }
  function home(){const exp=monthly('expense'),inc=monthly('income'),varExp=exp.filter(r=>r.flow!=='fixed'),fixedExp=exp.filter(r=>r.flow==='fixed');
    // 제외 rows stay in the lists but leave every amount: hero, 변동/고정 metrics, budget strip, chips (via opts.excluded) and the fixed summary.
    const expC=counted(exp), varC=counted(varExp), fixedC=counted(fixedExp);
    const M=window.extras?.metrics, m=typeof M==='function'?M(records,month,uid):{income:sum(inc),totalExpense:sum(expC)};
    const tabs=`<div class="segments" aria-label="가계부 보기">${['expense','income','analysis'].map(k=>`<button type="button" data-ledger="tab" data-value="${k}" aria-pressed="${tab===k}">${names[k]}</button>`).join('')}</div>`;
    const metric=(label,value)=>`<div><small>${label}</small><strong>${money(value)}</strong></div>`;
    const hero=`<section class="balance">${SPACE}<h2>${{expense:'이번 달 지출',income:'이번 달 수입',analysis:'수입 − 지출 잔액'}[tab]}</h2><div class="total">${money(tab==='expense'?sum(expC):tab==='income'?sum(inc):m.income-m.totalExpense)}</div><div class="metrics">${tab==='expense'?metric('변동 지출',sum(varC))+metric('고정 지출',sum(fixedC)):tab==='income'?metric(`${month.slice(0,4)}년 총수입`,sum(records.filter(r=>r.kind==='income'&&String(r.date).startsWith(month.slice(0,4)+'-'))))+`<div><small>이달 입금</small><strong>${inc.length}건</strong></div>`:metric('총수입',m.income)+metric('총지출',m.totalExpense)}</div></section>`;
    const head=`<div class="headline"><div><h1>나의 가계부</h1></div><input aria-label="조회 월" class="month" type="month" value="${month}" id="ledger-month"></div>${tabs}${hero}`;
    if(tab==='analysis')return head+analysis();
    const kind=tab==='income'?'income':'expense';
    const budgetMap=kind==='expense'?new Map(records.filter(r=>r.kind==='budget'&&r.month===month).map(r=>[r.category,Number(r.amount)||0])):null;
    const filtered=chips('home:'+kind,kind==='income'?inc:varExp,budgetMap?{budgets:budgetMap,excluded:isExcluded}:{});
    const catActive=new Set([...filtered.active].filter(c=>c!==EXCL));
    const tools=(kind==='expense'?btn('budgets','예산 설정','text'):'')+`<button type="button" class="tadd" data-ledger="new" data-value="${kind}" aria-label="${names[kind]} 추가">＋</button>`;
    // Fixed rows come from the 고정지출 항목 list (설정); the section links there instead of offering a refill.
    const manage=`<p class="fixed-manage">${btn('page','고정지출 항목 관리 ›','text','settings')}</p>`;
    const fixedHtml=fixedExp.length||records.some(r=>r.kind==='fixedItem')?`<details class="more fixed"><summary><span>고정지출 ${fixedExp.length}건 · ${money(sum(fixedC))}</span></summary>${fixedExp.length?rows(fixedExp):empty('이달 고정지출이 없어요.')}${manage}</details>`:'';
    // v16: the rows (and the fixed section) sit in `.list-scroll`, an inner scroller sized by fitLists() so the hero/chips/budget strip stay put.
    const body=filtered.summary+(kind==='expense'?budgetHead(varC,catActive):'')+filtered.bar+`<div class="list-scroll">${rows(filtered.rows)}${fixedHtml}</div>`;
    return head+panel(kind==='income'?'입금 내역':'지출 내역',body,tools);
  }
  // v18 pinned list card: the page scrolls normally until the list CARD (home 지출 내역 / 테마 예산 비용 내역, the `.panel` around `.list-scroll`)
  // reaches the top under the mast (sticky while `body.list-fit`); from there the card is effectively pinned and only the rows inside scroll.
  // The CARD (not the scroller) gets height = innerHeight − mast − dock space and becomes a flex column (`.panel.list-card`), main's bottom
  // padding = dock space (`--dock-space`), so at max page scroll the card bottom meets the dock top. A card whose natural content is shorter
  // than that keeps its natural height (no blank strip). Re-run after every render() and on resize / orientation change.
  let lastPage='';
  const LIST_MIN=320;
  function fitLists(){
    const lists=[...app.querySelectorAll('.list-scroll')]; if(!lists.length){document.body.classList.remove('list-fit');return;}
    const dockRect=dock.hidden?null:dock.getBoundingClientRect();
    const dockSpace=dockRect&&dockRect.height?Math.max(0,Math.round(window.innerHeight-dockRect.top)):0;
    const mastH=document.querySelector('.mast')?.offsetHeight||0;
    document.body.classList.add('list-fit');
    document.body.style.setProperty('--dock-space',dockSpace+'px');
    const h=Math.max(LIST_MIN,Math.floor(window.innerHeight-mastH-dockSpace));
    for(const el of lists){
      const card=el.closest('.panel'); if(!card)continue;
      card.classList.add('list-card'); card.style.height='';
      if(card.offsetHeight>h)card.style.height=h+'px';
    }
  }
  window.addEventListener('resize',fitLists);window.addEventListener('orientationchange',fitLists);
  function render(){if(recovery){app.className='auth-layout';dock.hidden=true;dock.innerHTML='';app.innerHTML=recover();goalSlot();return;}app.className=email?'ledger':'auth-layout';dock.hidden=!email;if(!email){app.innerHTML=auth();dock.innerHTML='';goalSlot();return;}const nr=navRight();dock.innerHTML=btn('page','<span>⌂</span>홈',page==='home'?'active':'','home')+btn('menu','<span class="plus">＋</span>메뉴','menu')+btn('page',`<span>${NAV_RIGHT[nr].glyph}</span>${NAV_RIGHT[nr].label}`,(page===nr?'active':'')+' nav-right',nr);
    // Other pages: the page title and its primary control (조회 월 / 항목 관리) share one headline row (extras.headline), then the body.
    const ctx={records,esc,money,month,today:todayISO(),refresh,save,remove,btn,panel,empty,tripId,theme,chips,categoryEmoji,txn,sheets,me:uid,members,payerName,email,nickname,tripAddOpen,membersOpen,navRight:nr,navRightOptions:NAV_RIGHT_LABELS,bulk,groupMenu};
    const ex=typeof window.extras==='function'?window.extras:null;
    // Inner list scrollers keep their position across re-renders (a row edit must not jump the list back to the top).
    const keepScroll=lastPage===page?[...app.querySelectorAll('.list-scroll')].map(e=>e.scrollTop):[];lastPage=page;
    // 테마 예산 (travel) and 여행 리포트 (report) have no title row: the theme index / the ← link is the first thing on the page.
    app.dataset.page=page;
    app.innerHTML=page==='home'?home():((page==='travel'||page==='report')?'':`<div class="headline"><h1>${names[page]}</h1>${ex?.headline?ex.headline(page,ctx):''}</div>`)+(ex?ex(page,ctx):panel(names[page],empty('이 화면을 아직 불러올 수 없어요.')));
    fitLists();[...app.querySelectorAll('.list-scroll')].forEach((e,i)=>{if(keepScroll[i])e.scrollTop=keepScroll[i];});
    // Group menu: extras renders the <dialog class="group-menu"> while `groupMenu` is set; it is shown modally after every render (innerHTML recreates it).
    { const gm=app.querySelector('dialog.group-menu'); if(gm){if(page!=='travel'||!groupMenu)groupMenu=''; else if(!gm.open)gm.showModal(); if(groupMenu)gm.querySelector('.gm-row[aria-pressed="true"]')?.focus();} else groupMenu=''; }
    goalSlot();
    if(page==='travel'||page==='report'){const t=currentTrip();if(t)loadMembers(t.id);}
    autofill().catch(e=>notify(e.message));
  }
  function dialog(title,html,closable=true){sheet.className='';sheet.innerHTML=`<div class="panel-head"><h2 id="sheet-title">${title}</h2>${closable?btn('close','닫기','text'):''}</div>${html}`;if(!sheet.open)sheet.showModal();}
  // Budget sheet: every variable-expense category with its budget for the viewed month, editable in place.
  // Sticky header = live 총 예산 (sum of inputs) + optional 예산 목표 (record kind 'budgetTotal' {month,amount}) + 배분 잔여 (target − sum);
  // each row shows the month's spend and live 잔액 so leftover can be moved between categories while keeping the total.
  let removedBudgets=new Set();
  const signed=n=>(n<0?'−':'+')+money(Math.abs(n));
  const brow=(c,v,spent=0)=>`<div class="brow" data-cat="${esc(c)}" data-spent="${spent}"><b><span class="bname"><span class="cemoji">${categoryEmoji(c)}</span> ${esc(c)}</span><small class="bspent">지출 ${money(spent)} · 잔액 <i class="bleft">${signed((Number(v)||0)-spent)}</i></small></b><input type="number" min="0" step="any" max="9007199254740991" inputmode="numeric" value="${esc(v)}" aria-label="${esc(c)} 예산" placeholder="0">${btn('brow-remove','✕','icon')}</div>`;
  const budgetTotalOf=mk=>records.find(r=>r.kind==='budgetTotal'&&r.month===mk);
  function budgetLive(){
    const f=$('#ledger-budgets'); if(!f)return;
    let total=0; for(const d of f.querySelectorAll('.brow[data-cat]')){const v=Number(d.querySelector('input').value)||0, spent=Number(d.dataset.spent)||0, left=v-spent; total+=v; const i=d.querySelector('.bleft'); i.textContent=signed(left); i.className='bleft'+(left<0?' neg':'');}
    $('#bsum').textContent=money(total);
    const t=f.elements.total.value, rest=$('#brest'); if(t===''){rest.textContent='목표를 정하면 배분 잔여가 보여요'; rest.className='brest none'; return;}
    const diff=(Number(t)||0)-total; rest.innerHTML=`배분 잔여 · <b>${signed(diff)}</b>`; rest.className='brest '+(diff<0?'neg':'pos');
  }
  function budgetSheet(){
    removedBudgets=new Set();
    const budgets=records.filter(r=>r.kind==='budget'&&r.month===month);
    const varRows=counted(monthly('expense')).filter(r=>r.flow!=='fixed'), spentOf=c=>sum(varRows.filter(r=>(r.category||'기타')===c));
    const cats=[...new Set([...budgets.map(r=>r.category),...records.filter(r=>r.kind==='expense'&&r.flow!=='fixed').map(r=>r.category)].filter(Boolean))];
    const [y,mo]=month.split('-').map(Number);
    const target=budgetTotalOf(month);
    const head=`<div class="bhead"><div class="bh-row"><span>총 예산 <b id="bsum">${money(sum(budgets))}</b></span><label class="bh-target">예산 목표<input name="total" id="btotal" type="number" min="0" step="any" max="9007199254740991" inputmode="numeric" placeholder="미설정" value="${target?esc(target.amount):''}" aria-label="월 예산 목표"></label></div><div id="brest" class="brest none"></div></div>`;
    dialog(`${y}년 ${mo}월 예산 설정`,`<form id="ledger-budgets">${head}<p class="muted">빈칸이나 0은 예산을 지워요. ${btn('budget-prev','지난달 예산 불러오기','link')}</p><div id="brows">${cats.map(c=>brow(c,sum(budgets.filter(b=>b.category===c))||'',spentOf(c))).join('')}</div><div class="bfoot"><div class="brow new"><input id="bnew-cat" type="text" maxlength="80" placeholder="새 카테고리" aria-label="새 카테고리"><input id="bnew-amt" type="number" min="1" step="any" inputmode="numeric" placeholder="금액" aria-label="새 카테고리 예산">${btn('brow-add','추가','text')}</div>${mo<12?`<label class="check"><input type="checkbox" name="rest">${y}년 남은 달(${mo+1}~12월)에도 같은 예산 적용</label>`:''}<p class="error" role="alert"></p><button class="primary">저장</button></div></form>`);
    sheet.classList.add('tall');budgetLive();
  }
  document.addEventListener('input',e=>{if(e.target.closest('#ledger-budgets'))budgetLive();});
  function editor(kind,r={},copy=false){
    if(kind==='expense'||kind==='income')return entrySheet(kind,copy?{...r,id:undefined}:r);
    if(ITEM_TITLES[kind])return itemSheet(kind,r);
    const extra=window.extras?.fields(kind,r,{esc,month,today:todayISO(),records,me:uid,members,tripId:currentTrip()?.id,nickname,categoryEmoji});
    if(extra){
      const original=kind==='tripCost' && r.id==null ? {tripId:currentTrip()?.id} : r;
      edit={kind,id:r.id,original,extra:true};
      // A shared trip's row itself is read-only for members (RLS); only its owner gets 삭제 here. Shared costs stay deletable by every member.
      dialog(extra.title+(r.id==null?' 추가':' 수정'),`<form id="ledger-entry" class="entry${kind==='trip'?' trip-form':''}">${extra.fields}<p class="error" role="alert"></p><div class="entry-actions">${r.id==null?'<button type="submit" name="continue" value="1" class="text small">저장 후 계속</button>':(kind==='trip'&&r.shared)?'':btn('delete','삭제','danger',r.id)}<button class="primary">저장</button></div></form>`);
      if(kind==='trip')sheet.classList.add('tall');
      $('#ledger-entry [name=label]')?.focus();
      return;
    }
    const budget=kind==='budget', target=kind==='template'?(r.target||tab):kind; edit={kind,target,id:copy?null:r.id,original:r}; const input=(label,name,type,v,attrs='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(v)}" ${attrs}></label>`;
    dialog((budget?'예산':kind==='template'?'템플릿':names[kind])+(edit.id==null?' 추가':' 수정'),`<form id="ledger-entry">${input(budget?'예산 월':'날짜',budget?'month':'date',budget?'month':'date',budget?(r.month||month):copy?todayISO():(r.date||(month===todayISO().slice(0,7)?todayISO():month+'-01')),'required')}${budget?'':input('내역 이름','label','text',r.label,'required maxlength="100"')}${input('금액 (원)','amount','number',r.amount,'required min="1" step="any" max="9007199254740991" inputmode="numeric"')}${input('카테고리','category','text',r.category,'required maxlength="80" list="ledger-categories"')}<datalist id="ledger-categories">${[...new Set(records.filter(x=>x.kind===target).map(x=>x.category).filter(Boolean))].map(x=>`<option value="${esc(x)}"></option>`).join('')}</datalist>${budget?'':`<label>구분<select name="flow"><option value="variable">변동</option><option value="fixed" ${r.flow==='fixed'?'selected':''}>고정</option></select></label>${input('메모 (선택)','memo','text',r.memo,'maxlength="500"')}`}<p class="error" role="alert"></p><button class="primary">저장</button>${edit.id==null?'':btn('delete','삭제','danger',edit.id)}</form>`);}
  async function act(action,v,el){if(action.startsWith('sheets-'))return sheets.act(action,v,el);const r=records.find(x=>String(x.id)===v);switch(action){
    case 'reload':return boot();case 'close':return sheet.close();case 'auth-mode':signup=!signup;authNote='';return render();
    // Google OAuth: Supabase redirects the whole tab; a disabled provider only toasts (translate() → '구글 로그인이 아직 준비되지 않았어요').
    case 'google':await db.signInWithGoogle();return;
    // 탈퇴: wipe every record (RLS: own rows only) → sign out → explain how to get the auth account itself removed (needs the operator; no server function here).
    case 'delete-account':{if(!confirm('모든 가계부 기록을 지우고 로그아웃할까요? 되돌릴 수 없어요.'))return;if(!confirm('정말 삭제할까요? 기록 '+records.length+'건이 모두 사라져요.'))return;await call(db.deleteAllRecords);await db.logout().catch(()=>{});reset();authNote='가계부 기록을 모두 삭제하고 로그아웃했어요. 계정(이메일)까지 지우려면 '+SUPPORT_EMAIL+' 로 가입 이메일을 적어 보내 주세요. 확인 후 바로 삭제해 드려요.';render();notify('기록을 모두 삭제했어요.');return;}
    case 'forgot':return dialog('비밀번호 재설정',`<p class="hint">가입한 이메일로 재설정 링크를 보내 드려요.</p><form id="ledger-forgot"><label>이메일<input name="email" type="email" autocomplete="email" required value="${esc($('#ledger-auth')?.elements.email.value||'')}"></label><p class="error" role="alert"></p><button class="primary">재설정 메일 보내기</button></form>`);
    case 'recover-cancel':recovery=false;clearHash();await db.logout().catch(()=>{});reset();return;case 'tab':tab=v;return render();
    // Opening 여행 with a shared trip re-fetches the list (no realtime: this is how the other member's new rows show up).
    case 'page':sheet.close();tripId=(v==='travel'&&page==='report')?tripId:'';page=v;groupMenu='';tripAddOpen=false;membersOpen=false;bulk.clear();render();window.scrollTo(0,0);if(v==='travel'&&records.some(r=>r.shared))refresh().catch(()=>{});return;
    // 여행 리포트 (v17): reached by a right→left swipe on 테마 예산 or the 리포트 › button; `tripId` = the reported group (so ← keeps the selection).
    case 'report':{const t=tripById(v)||currentTrip();if(!t)return;sheet.close();page='report';tripId=String(t.id);tripAddOpen=false;membersOpen=false;bulk.clear();render();window.scrollTo(0,0);return;}
    case 'report-go':{try{localStorage.setItem(REPORT_SEEN+v,'1');}catch{}render();window.scrollTo(0,0);return;}
    case 'report-trip':tripId=v;render();window.scrollTo(0,0);return;
    // Travel tab strip: pick a trip (or 전체); ＋ toggles the inline add form; 👥 N명 toggles the member popover in the header.
    case 'trip-tab':case 'group-pick':if(v==='all'&&groupMenu)theme=groupMenu;groupMenu='';tripId=v;tripAddOpen=false;membersOpen=false;bulk.clear();render();if(v!=='all'&&isSharedTrip(tripById(v)))refresh().catch(()=>{});return;
    case 'group-menu':groupMenu=curThemeName();membersOpen=false;render();return;
    case 'group-close':groupMenu='';render();return;
    // Theme tile: switch theme, default group = the most recent one in it (tripId '' → extras picks it).
    case 'theme-tab':theme=v;tripId='';groupMenu='';tripAddOpen=false;membersOpen=false;bulk.clear();render();return;
    // Bulk selection (테마 예산 costs): toggle / select all shown / clear / 일자 / 분류 / 삭제.
    case 'bulk-toggle':{if(bulk.has(v))bulk.delete(v);else bulk.add(v);render();return;}
    case 'bulk-all':{document.querySelectorAll('.trip-costs .txn[data-value]').forEach(el=>bulk.add(el.dataset.value));render();return;}
    case 'bulk-clear':bulk.clear();render();return;
    case 'bulk-date':{const rows=bulkRows();if(!rows.length)return;const cur=rows.every(r=>r.date===rows[0].date)?String(rows[0].date||''):'';const trip=currentTrip();
      dialog(`일자 바꾸기 · ${rows.length}건`,`<form id="ledger-bulk-date" class="entry"><label>새 일자<input name="date" type="date" required value="${esc(cur||clampDate(todayISO(),trip))}"></label><p class="hint">선택한 ${rows.length}건의 일자가 모두 바뀌어요.</p><p class="error" role="alert"></p><div class="entry-actions"><button class="primary">바꾸기</button></div></form>`);return;}
    case 'bulk-cat':{const rows=bulkRows();if(!rows.length)return;const trip=currentTrip();const used=records.filter(x=>x.kind==='tripCost'&&String(x.tripId)===String(trip?.id)).map(x=>x.category);const cur=rows.every(r=>r.category===rows[0].category)?String(rows[0].category||''):'';
      const tr=window.extras?.travel;dialog(`분류 바꾸기 · ${rows.length}건`,`<form id="ledger-bulk-cat" class="entry">${tr.catPicker(cur,used,categoryEmoji,esc,'',tr.catsFor(trip))}<p class="hint">선택한 ${rows.length}건의 분류가 모두 바뀌어요.</p><p class="error" role="alert"></p><div class="entry-actions"><button class="primary">바꾸기</button></div></form>`);sheet.classList.add('tall');return;}
    case 'bulk-delete':{const rows=bulkRows();if(!rows.length)return;if(!confirm(`선택한 ${rows.length}건을 삭제할까요?`))return;bulk.clear();const p=batch(rows.map(r=>['DELETE',r.id]));notify(`${rows.length}건을 삭제했어요.`);await p;return;}
    // 전체 tab category legend: highlight one category across every trip's stacked bar (no re-render; state lives on the card).
    case 'cat-hl':{const card=el.closest('.panel');if(!card)return;const on=card.dataset.hl===v?'':v;if(on)card.dataset.hl=on;else delete card.dataset.hl;card.querySelectorAll('rect.seg').forEach(n=>n.classList.toggle('hl',!!on&&n.dataset.cat===on));card.querySelectorAll('.lg').forEach(x=>x.setAttribute('aria-pressed',String(!!on&&x.dataset.value===on)));return;}
    // ＋ opens the one-screen create flow as a tall modal (same form as the welcome screen).
    case 'trip-add':return tripCreate(v);
    // 환율 banner (fx.js): country select · live converter · KRW→foreign table · wallpaper PNG export.
    case 'fx':return fx.open(currentTrip()?.label||'');case 'fx-save':return fx.save();
    case 'members-toggle':membersOpen=!membersOpen;render();return;
    // Shared trips (owner): invite link dialog (token reused while active), copy, 링크 리셋 = revoke + new token; member chips ✕. Member: 나가기.
    case 'invite':{const t=tripById(v);if(!t||t.shared)return;const {token}=await call(()=>db.createInvite(v));inviteDialog(v,token);return;}
    case 'invite-copy':{const i=$('#invite-link');const url=i?.value||'';try{await navigator.clipboard.writeText(url);notify('초대 링크를 복사했어요');}catch{i?.select();notify('링크를 길게 눌러 복사해 주세요');}return;}
    case 'invite-reset':{if(!confirm('기존 초대 링크를 무효화하고 새 링크를 만들까요? 이미 참여한 멤버는 그대로 남아요.'))return;await call(()=>db.revokeInvite(v));const {token}=await call(()=>db.createInvite(v));inviteDialog(v,token);notify('새 초대 링크를 만들었어요');return;}
    case 'member-remove':{const t=currentTrip();if(!t||t.shared)return;if(!confirm('이 멤버를 내보낼까요? 그 사람이 기록한 비용은 그대로 남아요.'))return;await call(()=>db.removeMember(t.id,v));await loadMembers(t.id,true);if((members.get(String(t.id))||[]).length<2)membersOpen=false;render();notify('멤버를 내보냈어요');return;}
    case 'leave':{if(!confirm('이 테마 예산에서 나갈까요? 내가 기록한 비용은 그대로 남아요.'))return;await call(()=>db.leaveTrip(v));members.delete(String(v));tripId='';membersOpen=false;await refresh();render();notify('테마 예산에서 나왔어요');return;}
    case 'filter':{const key=el?.dataset.key||'';const set=filters[key]||(filters[key]=new Set());if(!v)set.clear();else if(v===EXCL){const on=set.has(v);set.clear();if(!on)set.add(v);}else{set.delete(EXCL);if(set.has(v))set.delete(v);else set.add(v);}return render();}

    case 'goal-edit':return goalEdit();
    case 'cat-edit':if(r&&el)catEdit(r,el);return;
    // 설정 → 화면: right nav button choice → upsert the 'pref' row (newest wins), re-render dock + menu.
    case 'nav-right':{if(!NAV_RIGHT[v])return;const cur=pref('navRight');if(cur?.value===v)return;const p=save({kind:'pref',key:'navRight',value:v},cur?.id);render();notify(`오른쪽 버튼을 ${NAV_RIGHT_LABELS[v]}(으)로 바꿨어요.`);await p;return;}
    case 'menu':return dialog('전체 메뉴',`<div class="menu-grid menu-icons">${['settings','travel','stats','saving'].filter(k=>k!==navRight()).map(k=>btn('page',`<svg class="tile-ico" viewBox="0 0 24 24" aria-hidden="true">${MENU_ICONS[k]}</svg><small>${names[k]}</small>`,'tile tile-icon',k)).join('')}</div><div class="account"><small>${esc(nickname||'내 계정')}</small>${btn('logout','로그아웃','text')}</div>`);
    case 'template-new':return editor('template',{target:v});case 'new':return editor(v);case 'edit':if(r)editor(r.kind,r);return;case 'budgets':return budgetSheet();
    // 빠른 기록 chips inside the entry sheet: fill the inputs / edit the template in place (label · amount · category chips) / delete it.
    case 'tpl-fill':return tplFill(r);
    case 'tpl-edit':{if(!r)return;const strip=$('#ledger-entry .tchips');if(strip)strip.outerHTML=tplEditor(r);$('#ledger-entry [name=tplLabel]')?.focus();return;}
    case 'tpl-cancel':{const box=$('#ledger-entry .tpl-form'),kind=$('#ledger-entry')?.dataset.kind;if(box&&kind)box.outerHTML=tplChips(kind)||'<div class="tchips"></div>';return;}
    case 'tpl-save':{const f=$('#ledger-entry'),box=f?.querySelector('.tpl-form');if(!r||!box)return;const fields=Object.fromEntries(keypad.formData(f));const p={...r,label:String(fields.tplLabel||'').trim(),amount:Number(fields.tplAmount),category:resolveCat(fields,'tplCategory')};delete p.id;
      if(!p.label||!p.category||!Number.isSafeInteger(p.amount)||p.amount<1)throw Error('내역, 금액, 카테고리를 확인해 주세요.');await quiet(p,r.id);box.outerHTML=tplChips(p.target)||'<div class="tchips"></div>';changed(['template']);notify('템플릿을 저장했어요.');return;}
    case 'tpl-delete':{if(!r||!confirm('이 템플릿을 지울까요?'))return;const box=$('#ledger-entry .tpl-form');await quietRemove(r.id);if(box)box.outerHTML=tplChips(r.target)||'<div class="tchips"></div>';changed(['template']);notify('템플릿을 지웠어요.');return;}
    case 'brow-add':{const c=$('#bnew-cat'),a=$('#bnew-amt'),cat=c.value.trim(),amt=Number(a.value);if(!cat||!(amt>0)||!Number.isSafeInteger(amt))throw Error('카테고리와 금액을 입력해 주세요.');const ex=[...$('#brows').children].find(d=>d.dataset.cat===cat);if(ex)ex.querySelector('input').value=amt;else $('#brows').insertAdjacentHTML('beforeend',brow(cat,amt,sum(monthly('expense').filter(r=>r.flow!=='fixed'&&(r.category||'기타')===cat))));removedBudgets.delete(cat);c.value='';a.value='';c.focus();budgetLive();return;}
    case 'brow-remove':{const row=el.closest('.brow');removedBudgets.add(row.dataset.cat);row.remove();budgetLive();return;}
    // 지난달 예산 불러오기: previous month's category budgets + 목표 fill the inputs (rows added as needed); nothing is saved until 저장.
    case 'budget-prev':{const [y,mo]=month.split('-').map(Number), pm=mo===1?monthKey(y-1,12):monthKey(y,mo-1);const prev=records.filter(r=>r.kind==='budget'&&r.month===pm), pt=budgetTotalOf(pm);if(!prev.length&&!pt){notify('지난달 예산이 없어요.');return;}
      for(const b of prev){const ex=[...$('#brows').children].find(d=>d.dataset.cat===b.category);if(ex)ex.querySelector('input').value=Number(b.amount)||0;else $('#brows').insertAdjacentHTML('beforeend',brow(b.category,Number(b.amount)||0,sum(monthly('expense').filter(r=>r.flow!=='fixed'&&(r.category||'기타')===b.category))));removedBudgets.delete(b.category);}
      if(pt)$('#btotal').value=Number(pt.amount)||0;budgetLive();notify(`${Number(pm.slice(5))}월 예산을 불러왔어요. 저장을 눌러 확정해요.`);return;}
    // 설정 → 카테고리 아이콘: row tap opens the emoji modal; quick pick fills the input; 기본으로 drops the override at once.
    case 'icon-edit':return iconSheet(v,el?.dataset.kind||'expense');
    case 'emoji-pick':{const i=$('#ledger-entry [name=emoji]');if(!i)return;i.value=v;const pv=$('#ledger-entry .row-icon.big');if(pv)pv.textContent=v;i.focus();return;}
    case 'icon-reset':{if(!r)return;const p=remove(r.id);sheet.close();notify('기본 아이콘으로 되돌렸어요.');await p;return;}
    case 'delete':if(r?.kind==='trip'&&r.shared){notify('테마 예산 소유자만 삭제할 수 있어요.');return;}if(r?.kind==='trip' && records.some(c=>c.kind==='tripCost'&&String(c.tripId)===v)){notify('비용 내역을 먼저 삭제해 주세요.');return;}if(!confirm(r&&(r.kind==='fixedItem'||r.kind==='recurringItem')?'이 항목을 지울까요? 이미 기록된 달의 내역은 그대로 남아요.':'이 기록을 삭제할까요? 되돌릴 수 없어요.'))return;if(r?.kind==='trip'){tripId='';members.delete(String(v));}await remove(v);sheet.close();notify('삭제했어요.');return;
    case 'logout':await db.logout();reset();return;
    case 'sw-update':if(swWaiting)swWaiting.postMessage({type:'SKIP_WAITING'});else location.reload();return;
    case 'sw-toast-close':document.getElementById('sw-toast')?.remove();return;
  }}
  // Invite dialog: the link is <this page>?join=<token> (https://fromlilo.com/donsejam/?join=… in production).
  function inviteDialog(id,token){const url=inviteUrl(token,location.origin+location.pathname);dialog('함께 쓸 사람 초대하기',`<p class="hint">링크를 연 사람이 멤버가 되어 비용을 함께 기록해요.</p><div class="invite-row"><input id="invite-link" type="text" readonly value="${esc(url)}" aria-label="초대 링크">${btn('invite-copy','복사','primary')}</div><p class="muted">${btn('invite-reset','링크 리셋','text',id)} · 이전 링크는 더 쓸 수 없어요.</p>`);}
  // 테마 예산 만들기 modal: extras.tripAddForm (목적 · 이름 · 기간 · 예산 · 카테고리 템플릿 · 초대 toggle) in a tall dialog; submit = the ledger-trip-add handler.
  // `purpose` (the selected theme) preselects the 목적 chip — custom themes go through the ＋ 추가 chip + text.
  function tripCreate(purpose=''){const ex=window.extras?.purposes;if(!ex)return;dialog('테마 예산 만들기',ex.tripAddForm({esc,today:todayISO(),emoji:categoryEmoji}));sheet.classList.add('tall');
    const f=$('#ledger-trip-add');if(f&&purpose){const preset=ex.PURPOSE_NAMES.includes(purpose);const radio=f.querySelector(`[name=purpose][value="${preset?purpose:ex.CUSTOM_PURPOSE_VALUE}"]`);if(radio){radio.checked=true;if(!preset)f.elements.purposeCustom.value=purpose;ex.tripFormSync(f,categoryEmoji,esc);}}
    $('#ledger-trip-add [name=label]')?.focus();}
  // Purpose chips in the create/edit form: re-sync hints, date wording and the category template when the purpose changes.
  document.addEventListener('change',e=>{const t=e.target;if((t.name==='purpose'||t.name==='purposeCustom')&&t.closest('form'))window.extras?.purposes?.tripFormSync(t.closest('form'),categoryEmoji,esc);});
  // Budget sheet save: upsert per category for the viewed month (and the rest of the year if asked); blank/0 or ✕ deletes.
  function budgetOps(f,fields){
    const list=[...f.querySelectorAll('.brow[data-cat]')].map(d=>({category:d.dataset.cat,amount:Number(d.querySelector('input').value)||0}));
    if(list.some(x=>x.amount<0||!Number.isSafeInteger(x.amount)))throw Error('금액을 확인해 주세요.');
    const total=fields.total===''||fields.total==null?null:Number(fields.total); if(total!=null&&(total<0||!Number.isSafeInteger(total)))throw Error('예산 목표를 확인해 주세요.');
    const [y,mo]=month.split('-').map(Number), months=fields.rest?Array.from({length:13-mo},(_,i)=>monthKey(y,mo+i)):[month], ops=[];
    for(const mk of months){
      const existing=records.filter(r=>r.kind==='budget'&&r.month===mk);
      for(const x of list){
        const same=existing.filter(b=>b.category===x.category);
        if(x.amount>0){ if(!same.length)ops.push(['POST',null,{kind:'budget',month:mk,category:x.category,amount:x.amount}]); else if(Number(same[0].amount)!==x.amount){const p={...same[0],amount:x.amount};delete p.id;ops.push(['PUT',same[0].id,p]);} for(const d of same.slice(1))ops.push(['DELETE',d.id]); }
        else for(const d of same)ops.push(['DELETE',d.id]);
      }
      for(const b of existing)if(!list.some(x=>x.category===b.category)&&(mk===month||removedBudgets.has(b.category)))ops.push(['DELETE',b.id]);
      // 예산 목표 (budgetTotal): upsert when set, delete when cleared; follows the same months as the category budgets.
      const cur=records.filter(r=>r.kind==='budgetTotal'&&r.month===mk);
      if(total>0){ if(!cur.length)ops.push(['POST',null,{kind:'budgetTotal',month:mk,amount:total}]); else if(Number(cur[0].amount)!==total)ops.push(['PUT',cur[0].id,{kind:'budgetTotal',month:mk,amount:total}]); for(const d of cur.slice(1))ops.push(['DELETE',d.id]); }
      else for(const d of cur)ops.push(['DELETE',d.id]);
    }
    return ops;
  }
  document.addEventListener('click',async e=>{if(e.target.closest('.cat-select,.cat-new'))return;
    // Long-press just armed selection mode / opened the group menu: swallow the click that follows the pointerup.
    if(bulkArmed){bulkArmed=false;e.preventDefault();e.stopPropagation();return;}
    // Group menu: a click on the dialog's backdrop (the dialog element itself, outside its box) closes it.
    if(groupMenu&&e.target instanceof HTMLDialogElement&&e.target.classList.contains('group-menu')){groupMenu='';render();return;}
    const b=e.target.closest('[data-ledger]');if(!b)return;
    // In selection mode a tap ANYWHERE on a cost row (category pill and amount included) toggles it instead of opening the editor / inline select.
    if(bulk.size&&(b.dataset.ledger==='edit'||b.dataset.ledger==='cat-edit')&&b.closest('.trip-costs')){const rowEl=b.closest('.txn[data-value]');if(rowEl){e.preventDefault();const id=rowEl.dataset.value;bulk.has(id)?bulk.delete(id):bulk.add(id);render();return;}}
    if(b.closest('summary'))e.preventDefault();b.disabled=true;try{await act(b.dataset.ledger,b.dataset.value,b);}catch(err){notify(err.message);}finally{b.disabled=false;}});
  // Long-press (≈450 ms, < 8 px travel) on a 테마 예산 cost row enters selection mode with that row selected (the pill included — a plain tap
  // on the pill still opens the inline select); the same gesture on a theme tile opens the group menu for that theme. Mouse right-click/contextmenu
  // is suppressed on those elements so the browser menu never fights the gesture; `window.donBulk` / `window.donGroupMenu` = test hooks (no timers).
  let lp=null;
  const lpCancel=()=>{if(lp){clearTimeout(lp.t);lp=null;}};
  document.addEventListener('pointerdown',e=>{if(e.button>0)return;const row=e.target.closest('.trip-costs .txn[data-value]'), tile=row?null:e.target.closest('.theme-index .theme-tile[data-ledger="theme-tab"]');if(!row&&!tile)return;lpCancel();
    lp={x:e.clientX,y:e.clientY,t:setTimeout(()=>{lp=null;bulkArmed=true;if(row)bulk.add(row.dataset.value);else groupMenu=tile.dataset.value;if(navigator.vibrate)try{navigator.vibrate(10);}catch{}render();},450)};});
  document.addEventListener('pointermove',e=>{if(lp&&Math.hypot(e.clientX-lp.x,e.clientY-lp.y)>8)lpCancel();});
  ['pointerup','pointercancel','scroll'].forEach(t=>document.addEventListener(t,()=>{lpCancel();},{capture:true,passive:true}));
  document.addEventListener('contextmenu',e=>{if(e.target.closest('.trip-costs .txn,.theme-index .theme-tile'))e.preventDefault();});
  window.donBulk={select:id=>{bulk.add(String(id));render();},ids:()=>[...bulk],clear:()=>{bulk.clear();render();}};
  // Group menu (v18, replaces the horizontal group strip): `groupMenu` = the theme whose groups are listed ('' = closed). Opened by a long-press on a
  // theme tile or a tap on the group name (`group-menu` action); `group-pick` selects a group (or 'all' = the analysis page) and closes it.
  const curThemeName=()=>window.extras?.purposes?.resolveTrip?.(records,tripId,theme).curTheme||theme||'';
  window.donGroupMenu={open:t=>{groupMenu=t||curThemeName();render();},close:()=>{groupMenu='';render();},isOpen:()=>!!groupMenu};
  // Escape (dialog `cancel`) on the group menu closes it through state so the next render does not reopen it.
  app.addEventListener('cancel',e=>{if(e.target instanceof HTMLDialogElement&&e.target.classList.contains('group-menu')){e.preventDefault();groupMenu='';render();}},true);
  // v17 swipe right→left on 테마 예산 → 여행 리포트 for the shown group (≥ 70 px, |dy| < 40 px). Pointer events cover touch and mouse; gestures that
  // start in a horizontally scrolling strip, in bulk mode, on the 전체 tab, or in a form control are ignored. `#app[data-page=travel]` has
  // touch-action:pan-y so a horizontal touch swipe keeps firing pointer events instead of being cancelled by the vertical pan.
  const REPORT_SEEN='don:report-seen:'; let swipe=null;
  app.addEventListener('pointerdown',e=>{swipe=null;if(page!=='travel'||bulk.size||e.button>0||e.target.closest('.fcards,.trip-strip,.theme-index,input,select,textarea,dialog'))return;swipe={x:e.clientX,y:e.clientY};},{passive:true});
  app.addEventListener('pointerup',e=>{if(!swipe)return;const dx=e.clientX-swipe.x,dy=e.clientY-swipe.y;swipe=null;if(page!=='travel'||tripId==='all'||bulk.size||dx>-70||Math.abs(dy)>=40)return;const t=currentTrip();if(t)act('report',String(t.id)).catch(err=>notify(err.message));},{passive:true});
  app.addEventListener('pointercancel',()=>{swipe=null;},{passive:true});
  // --- Inline category edit: the row's pill becomes a <select> (categories in use + budget categories + 새 카테고리…); a pick saves at once,
  // 새 카테고리… swaps in a text input (Enter saves). Escape or focusing elsewhere cancels and re-renders the row.
  const NEW_CAT='__new__';
  function catOptions(r){const same=records.filter(x=>x.kind===r.kind).map(x=>x.category), budgets=records.filter(x=>x.kind==='budget').map(x=>x.category);return [...new Set([...same,...budgets].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));}
  function catEdit(r,el){const cur=r.category||'';const sel=document.createElement('select');sel.className='cat-select';sel.dataset.id=String(r.id);sel.setAttribute('aria-label','카테고리 선택');for(const c of catOptions(r))sel.add(new Option(c,c,false,c===cur));sel.add(new Option('새 카테고리…',NEW_CAT));el.replaceWith(sel);sel.focus();}
  async function catSave(r,category){const c=String(category||'').trim().slice(0,80);if(!c||c===(r.category||'')){render();return;}const p={...r,category:c};delete p.id;delete p.auto;try{await save(p,r.id);notify('카테고리를 바꿨어요.');}catch(err){notify(err.message);render();}}
  const catNewInput=id=>{const i=document.createElement('input');i.type='text';i.className='cat-new';i.maxLength=80;i.placeholder='새 카테고리';i.dataset.id=id;i.setAttribute('aria-label','새 카테고리 이름');i.setAttribute('enterkeyhint','done');i.autocomplete='off';return i;};
  const catRecord=t=>records.find(x=>String(x.id)===t.dataset.id);
  document.addEventListener('change',async e=>{const t=e.target;if(!t.classList.contains('cat-select')||t.dataset.done)return;const r=catRecord(t);t.dataset.done='1';if(!r){render();return;}if(t.value===NEW_CAT){const i=catNewInput(t.dataset.id);t.replaceWith(i);i.focus();return;}await catSave(r,t.value);});
  document.addEventListener('keydown',async e=>{const t=e.target;if(!(t instanceof Element))return;
    if(t.id==='goal-input'){if(e.key==='Enter'){e.preventDefault();await goalSave(t);}else if(e.key==='Escape'){e.preventDefault();t.dataset.done='1';goalSlot();}return;}
    if(t.classList.contains('cat-new')){if(e.key==='Enter'){e.preventDefault();if(t.dataset.done)return;t.dataset.done='1';const r=catRecord(t);if(r)await catSave(r,t.value);else render();}else if(e.key==='Escape'){e.preventDefault();t.dataset.done='1';render();}return;}
    if(t.classList.contains('cat-select')&&e.key==='Escape'){e.preventDefault();t.dataset.done='1';render();return;}
    if((t.classList.contains('txn')||t.classList.contains('trip-name'))&&t.getAttribute('role')==='button'&&(e.key==='Enter'||e.key===' ')){e.preventDefault();t.click();}
  });
  document.addEventListener('focusout',e=>{const t=e.target;if(!(t instanceof Element))return;
    if(t.id==='goal-input'){if(!t.dataset.done)goalSave(t);return;}
    if(t.classList.contains('cat-select')||t.classList.contains('cat-new')){if(t.dataset.done)return;t.dataset.done='1';if(t.isConnected)render();}
  });
  document.addEventListener('change',e=>{if(e.target.id==='ledger-month'){if(/^\d{4}-\d{2}$/.test(e.target.value))month=e.target.value;render();}});
  // Template modal: switching 지출/수입 swaps the category chip strip (categories differ per kind); typed label/amount stay.
  document.addEventListener('change',e=>{const t=e.target;if(t.name!=='target'||!t.closest('.item-form[data-kind=template]'))return;const strip=t.closest('form').querySelector('.cat-chips');if(strip)strip.outerHTML=catChips(t.value==='income'?'income':'expense','');});
  // Amount inputs display '12,000' (keypad.js); keypad.formData() reads their raw numbers so `fields.amount` stays a plain number string.
  document.addEventListener('submit',async e=>{const f=e.target;if(!['ledger-entry','ledger-auth','ledger-budgets','ledger-forgot','ledger-recover','ledger-sheet-link','ledger-nick','ledger-nick-inline','ledger-trip-add','ledger-bulk-date','ledger-bulk-cat'].includes(f.id))return;e.preventDefault();if(f.dataset.busy)return;f.dataset.busy='1';keypad.close();const fields=Object.fromEntries(keypad.formData(f));delete fields.continue;const controls=[...f.querySelectorAll('button,input,select')];controls.forEach(x=>x.disabled=true);const err=f.querySelector('.error');err.textContent='';try{
    // Bulk 일자 / 분류 for selected 테마 예산 costs: one PUT per row (optimistic batch), selection cleared, sheet closed first.
    if(f.id==='ledger-bulk-date'||f.id==='ledger-bulk-cat'){const rows=bulkRows();if(!rows.length)throw Error('선택한 항목이 없어요.');let patch;
      if(f.id==='ledger-bulk-date'){const d=String(fields.date||'').trim();if(!/^\d{4}-\d{2}-\d{2}$/.test(d))throw Error('일자를 확인해 주세요.');patch={date:d};}
      else{const tr=window.extras?.travel;let c=String(fields.category||'').trim();if(c===tr.CUSTOM)c=String(fields.categoryCustom||'').trim();if(!c)throw Error('분류를 골라 주세요.');if([...c].length>80)throw Error('분류는 80자 이내로 적어 주세요.');patch={category:c};}
      // Clear the selection BEFORE batch(): batch renders synchronously, so the bar would otherwise survive until the next render.
      const n=rows.length;bulk.clear();const p=batch(rows.map(r=>['PUT',r.id,{...r,...patch}]));sheet.close();notify(`${n}건을 바꿨어요.`);await p;return;}
    if(f.id==='ledger-auth'){const em=fields.email.trim();if(signup){const r=await db.signup(em,fields.password,fields.nickname);if(!r.confirmed){signup=false;authNote=`${em} 주소로 확인 메일을 보냈어요. 메일의 링크를 눌러 가입을 완료한 뒤 로그인해 주세요.`;render();notify('확인 메일을 보냈어요.');return;}}else await db.login(em,fields.password);authNote='';await boot();}
    // Nickname: first-run blocking sheet (ledger-nick) or the inline editor in 설정 → 계정 (ledger-nick-inline). Member caches reload so chips pick the new name up.
    else if(f.id==='ledger-nick'||f.id==='ledger-nick-inline'){const r=await db.updateNickname(fields.nickname);nickname=String(r?.nickname||fields.nickname).trim();members.clear();delete sheet.dataset.block;sheet.close();render();notify('닉네임을 저장했어요.');}
    // 테마 예산 만들기 (welcome screen or ＋ modal): selects the new group; with 함께 쓸 사람 초대 on, the invite link dialog opens right away.
    else if(f.id==='ledger-trip-add'){const invite=!!fields.invite;let opt=null;const p=save(window.extras.payload('trip',fields,{}),undefined,{staged:([r])=>{opt=r;}});tripAddOpen=false;if(opt?.id!=null)tripId=String(opt.id);sheet.close();render();notify('테마 예산을 만들었어요.');const [t]=await p;if(t?.id!=null&&tripId===String(opt?.id))tripId=String(t.id);
      if(invite&&t?.id!=null){try{const {token}=await db.createInvite(t.id);inviteDialog(t.id,token);}catch(ex){notify('초대 링크를 만들지 못했어요: '+ex.message);}}}
    else if(f.id==='ledger-sheet-link'){await sheets.linkExisting(fields.sheet);sheet.close();}
    else if(f.id==='ledger-forgot'){await db.resetPassword(fields.email.trim());sheet.close();notify('재설정 메일을 보냈어요. 메일의 링크를 눌러 주세요.');}
    else if(f.id==='ledger-recover'){if(fields.password.length<8)throw Error('비밀번호는 8자 이상이어야 해요.');if(fields.password!==fields.password2)throw Error('두 비밀번호가 서로 달라요.');await db.updatePassword(fields.password);recovery=false;clearHash();notify('비밀번호를 바꿨어요.');await boot();}
    else if(f.id==='ledger-budgets'){const ops=budgetOps(f,fields);sheet.close();notify(ops.length?'예산을 저장했어요.':'바뀐 내용이 없어요.');if(ops.length)batch(ops).catch(ex=>notify('예산 저장에 실패했어요: '+ex.message));}
    // 설정 item modals: template / fixedItem / recurringItem (itemPayload) and the category icon modal (iconOp) — optimistic like every other save.
    else if(edit?.item){const {kind,id,original}=edit;const payload=itemPayload(kind,fields,original);const p=save(payload,id);sheet.close();notify(kind==='template'?'템플릿을 저장했어요.':id==null?'항목을 추가했어요. 다음 달부터 자동으로 추가돼요.':'항목을 저장했어요. 다음 달부터 새 금액으로 추가돼요.');await p;}
    else if(edit?.icon){const op=iconOp(edit.category,edit.kind,fields.emoji);sheet.close();notify(op?'아이콘을 저장했어요.':'바뀐 내용이 없어요.');if(op)await batch([op]);}
    // 저장 후 계속 (submitter name=continue): save, then reopen the same sheet with label/amount cleared and category/toggles kept.
    else if(edit.extra){const {kind,id,original}=edit;const payload=window.extras.payload(kind,fields,original);const cont=id==null&&e.submitter?.name==='continue';const p=save(payload,id);if(kind==='trip'&&id!=null){tripId=String(id);theme='';}
      if(cont){const keep={tripId:payload.tripId,category:payload.category,timing:payload.timing,method:payload.method,payer:payload.payer,month:payload.month};editor(kind,keep);notify('저장했어요. 이어서 기록해요.');}else{sheet.close();notify('저장했어요.');} await p;}
    else if(edit.modal){const {kind,id,original}=edit;const category=resolveCat(fields);const payload={...original,date:fields.date,label:String(fields.label||'').trim(),category,amount:Number(fields.amount),kind};delete payload.id;delete payload.auto;
      if(kind==='expense')payload.flow=fields.flow==='fixed'?'fixed':(original.flow==='fixed'&&!fields.flow?'fixed':'variable');
      if(fields.exclude==='exclude')payload.exclude=true;else delete payload.exclude;
      if(!payload.label||!/^\d{4}-\d{2}-\d{2}$/.test(String(payload.date)))throw Error('내역과 날짜를 입력해 주세요.');if(!category)throw Error('카테고리를 골라 주세요.');if(!Number.isSafeInteger(payload.amount)||payload.amount<1)throw Error('금액을 확인해 주세요.');
      const q=quickState(kind);q.category=category;q.date=payload.date;const cont=id==null&&e.submitter?.name==='continue';
      const p=save(payload,id);
      if(cont){entrySheet(kind,{category,date:payload.date});notify(`${names[kind]}을 추가했어요. 이어서 기록해요.`);}else{sheet.close();notify(id==null?`${names[kind]}을 추가했어요.`:'저장했어요.');} await p;}
    else {const {kind,target,id,original}=edit;const payload={...(id==null?{}:original),...fields,amount:Number(fields.amount),category:fields.category.trim(),kind};delete payload.id;delete payload.auto;if(!payload.category||(!payload.label?.trim()&&kind!=='budget'))throw Error('내역 이름과 카테고리를 입력해 주세요.');if(kind==='template')payload.target=target;const p=save(payload,id);sheet.close();notify('저장했어요.');await p;}
  }catch(ex){err.textContent=ex.message;if(!f.isConnected||(sheet.contains(f)&&!sheet.open))notify('저장하지 못했어요: '+ex.message);}finally{delete f.dataset.busy;controls.forEach(x=>x.disabled=false);}});
  // App-shell service worker (sw.js beside index.html; scope ./). A waiting worker = a newer deploy: show a small toast whose
  // button tells it to take over, then reload once the controller changes. Skipped where SWs are unavailable (http, old browsers).
  let swWaiting=null;
  function swToast(){if(document.getElementById('sw-toast'))return;const el=document.createElement('div');el.id='sw-toast';el.setAttribute('role','status');el.innerHTML=`<span>새 버전이 있어요</span>${btn('sw-update','새로고침','primary')}${btn('sw-toast-close','✕','text')}`;document.body.appendChild(el);}
  function swTrack(reg){const w=reg.waiting;if(w&&navigator.serviceWorker.controller){swWaiting=w;swToast();}reg.addEventListener('updatefound',()=>{const nw=reg.installing;nw?.addEventListener('statechange',()=>{if(nw.state==='installed'&&navigator.serviceWorker.controller){swWaiting=nw;swToast();}});});}
  function swRegister(){if(!('serviceWorker' in navigator)||window.donNoSW)return;let reloading=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(swWaiting&&!reloading){reloading=true;location.reload();}});navigator.serviceWorker.register('./sw.js',{scope:'./'}).then(swTrack).catch(()=>{});}
  window.donSW={register:swRegister,toast:swToast,waiting:()=>swWaiting};
  sheets.init({records:sheetView,quiet,remove,notify,dialog,render:()=>render()});
  fx.init({dialog,sheet,notify,esc});
  // Test hooks only (tests/submenus.js): re-run boot as a fresh page would, and peek at / seed the snapshot store.
  window.donCache={reboot:()=>{revision++;email='';records=[];stale=false;return boot();},load:u=>cache.load(u),save:(u,l)=>cache.save(u,l),lastUser:()=>cache.lastUser()};
  // Test hooks for the write log / revalidation merge (tests/submenus.js "Autofill OK" block): start a list fetch by hand, save without refresh.
  window.donData={refresh,quiet,pending:()=>pending,writes:()=>writeLog.length,records:()=>records,render:()=>render(),resetGenerated:()=>generated.clear(),uid:()=>uid,members:()=>members,sheetView,payerName};
  // SIGNED_IN also fires when the tab returns from Google with the session in the hash; boot() is usually already running then (booting guard).
  db.onAuthChange(event=>{if(event==='PASSWORD_RECOVERY'&&!recovery){recovery=true;render();}else if(event==='SIGNED_OUT'&&email)reset();else if(event==='SIGNED_IN'&&!email&&!booting&&!recovery&&!$('#ledger-auth')?.dataset.busy)boot();});
  boot();
  if(document.readyState==='complete')swRegister();else window.addEventListener('load',swRegister,{once:true});
})();
