// Data layer core: maps the app's flat records ({id, kind, ...fields}) onto the
// Supabase table public.records(id, owner, kind, payload jsonb) and wraps a
// supabase-js v2 client. Pure module (no imports) so it can be unit-tested with a
// mocked client; api.js wires in the real client.

export const TABLE = 'records';
export const COLUMNS = 'id,owner,kind,payload';
/** Page size for listRecords(); must not exceed the project's PostgREST max-rows (Supabase default 1000). */
export const PAGE = 1000;
/** Kinds another user may see through a shared trip (supabase/sharing.sql). Anything else from a foreign owner is dropped client-side too. */
export const SHARED_KINDS = ['trip', 'tripCost'];
export const MEMBER_TABLE = 'trip_members', INVITE_TABLE = 'trip_invites';
export const INVITE_INVALID = '초대 링크가 유효하지 않거나 만료됐어요.';
/** Build the join link the owner shares (fromlilo.com/donsejam/?join=<token>). */
export const inviteUrl = (token, base = 'https://fromlilo.com/donsejam/') => `${base}?join=${encodeURIComponent(token)}`;
/** Shared-trip guard for a flattened list: rows owned by someone else survive only as trip/tripCost. */
export const scopeShared = list => list.filter(r => !r.shared || SHARED_KINDS.includes(r.kind));

/**
 * Replay local writes that happened AFTER a list fetch started onto that (possibly stale) list, so a
 * background refresh can never make a just-saved row disappear or resurrect a just-deleted one.
 * writes: [{method:'POST'|'PUT'|'DELETE', id, record}] in commit order. Returns a new array; keeps order,
 * appends unknown ids at the end (ids are compared as strings).
 */
export function mergeWrites(list, writes) {
  if (!Array.isArray(writes) || !writes.length) return list;
  let out = list.slice();
  for (const w of writes) {
    if (!w) continue;
    const id = String(w.method === 'DELETE' ? w.id : w.record?.id ?? w.id);
    if (w.method === 'DELETE') { out = out.filter(r => String(r.id) !== id); continue; }
    if (!w.record || typeof w.record !== 'object' || w.record.id == null) continue;
    const i = out.findIndex(r => String(r.id) === id);
    if (i < 0) out.push(w.record); else out[i] = w.record;
  }
  return out;
}

const GENERIC = '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.';
const OFFLINE = '연결하지 못했어요. 네트워크를 확인해 주세요.';
export const GOOGLE_UNAVAILABLE = '구글 로그인이 아직 준비되지 않았어요';
/** Nickname rule shared by signup, the first-run prompt and the account panel: 2–12 characters after trimming (any script). */
export const NICK_MIN = 2, NICK_MAX = 12, NICK_INVALID = '닉네임은 2~12자로 정해 주세요.';
export function checkNickname(value) {
  const n = String(value ?? '').trim().replace(/\s+/g, ' ');
  if ([...n].length < NICK_MIN || [...n].length > NICK_MAX) throw fail(NICK_INVALID, 400);
  return n;
}

/**
 * DB row → app record. Flat fields come from payload; kind/id win over payload copies.
 * With `me` (the signed-in user's id) a row owned by someone else is marked {shared:true, ownerId} so the UI can tell
 * a shared trip from my own; my own rows carry neither key (snapshot signatures stay stable).
 */
export function flatten(row, me = '') {
  const payload = row && typeof row.payload === 'object' && row.payload !== null && !Array.isArray(row.payload) ? row.payload : {};
  const out = { ...payload, kind: row.kind, id: row.id };
  delete out.shared; delete out.ownerId;
  if (me && row.owner && String(row.owner) !== String(me)) { out.shared = true; out.ownerId = String(row.owner); }
  return out;
}

/** App record → DB columns. id/kind are columns, everything else goes to payload (client-only shared/ownerId marks are dropped). */
export function unflatten(record) {
  if (!record || typeof record !== 'object') throw fail('입력 내용을 확인해 주세요.', 400);
  const { id, kind, shared, ownerId, ...payload } = record;
  if (typeof kind !== 'string' || !kind.trim() || kind.length > 128) throw fail('입력 내용을 확인해 주세요.', 400);
  return { kind, payload };
}

export function fail(message, status, cause) {
  const e = Error(message);
  e.status = status;
  if (cause) e.cause = cause;
  return e;
}

/** Translate a supabase-js error (auth or PostgREST) into the app's Korean errors with .status. */
export function translate(error, context = '') {
  if (!error) return fail(GENERIC, 500);
  const msg = String(error.message || '').toLowerCase();
  const status = Number(error.status) || 0;
  const code = String(error.code || '');
  if (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('load failed') || msg.includes('network request failed')) return fail(OFFLINE, 0, error);
  if (context === 'login' && (msg.includes('invalid login credentials') || status === 400 || status === 401)) {
    if (msg.includes('email not confirmed')) return fail('이메일 인증이 아직 안 됐어요. 받은 메일의 링크를 눌러 주세요.', 403, error);
    return fail('이메일과 비밀번호를 확인해 주세요.', 401, error);
  }
  if (context === 'signup') {
    if (msg.includes('already registered') || msg.includes('already been registered') || status === 422 && msg.includes('exists')) return fail('이미 가입한 이메일이에요.', 409, error);
    if (msg.includes('password')) return fail('비밀번호는 8자 이상이어야 해요.', 400, error);
    if (msg.includes('rate limit') || status === 429) return fail('잠시 후 다시 시도해 주세요.', 429, error);
  }
  if (context === 'password' && msg.includes('same password')) return fail('이전과 다른 비밀번호를 입력해 주세요.', 400, error);
  if (context === 'password' && msg.includes('password')) return fail('비밀번호는 8자 이상이어야 해요.', 400, error);
  // OAuth provider switched off in the Supabase dashboard ("Unsupported provider: provider is not enabled", 400).
  if (context === 'oauth' && (msg.includes('provider') || status === 400 || status === 422)) return fail(GOOGLE_UNAVAILABLE, 400, error);
  if (status === 401 || code === 'PGRST301' || msg.includes('jwt') || msg.includes('not authenticated') || msg.includes('session')) return fail('다시 로그인해 주세요.', 401, error);
  if (status === 404 || code === 'PGRST116') return fail('요청한 항목을 찾을 수 없어요.', 404, error);
  if (status === 400 || code.startsWith('22') || code.startsWith('23')) return fail('입력 내용을 확인해 주세요.', 400, error);
  if (status === 403 || code === '42501') return fail('권한이 없어요. 다시 로그인해 주세요.', 403, error);
  if (status === 429) return fail('잠시 후 다시 시도해 주세요.', 429, error);
  return fail(GENERIC, status || 500, error);
}

/** Cheap change detector for a records list: length + FNV-1a over the JSON. Same data → same string. */
export function signature(list) {
  const s = JSON.stringify(list);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return list.length + ':' + (h >>> 0).toString(36);
}

/**
 * Per-user snapshot of the records list for stale-while-revalidate boot (render from the last
 * list immediately, then refresh in the background). IndexedDB when available, localStorage
 * otherwise; a localStorage pointer remembers which user the snapshot belongs to so boot can
 * decide synchronously. Never holds more than one user's data: save() replaces, clear() wipes.
 */
export const CACHE_DB = 'donsejam-cache', CACHE_STORE = 'snapshots', CACHE_USER_KEY = 'don:cacheUser', CACHE_LS_PREFIX = 'don:snapshot:';
export function createCache(env = {}) {
  const idb = env.indexedDB !== undefined ? env.indexedDB : (typeof indexedDB !== 'undefined' ? indexedDB : null);
  const ls = env.localStorage !== undefined ? env.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
  const safe = fn => { try { return fn(); } catch { return undefined; } };
  let dbp;
  function open() {
    if (!idb) return Promise.resolve(null);
    return dbp || (dbp = new Promise(resolve => {
      try {
        const req = idb.open(CACHE_DB, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(CACHE_STORE); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = req.onblocked = () => resolve(null);
      } catch { resolve(null); }
    }));
  }
  function tx(mode, run) {
    return open().then(d => d ? new Promise(resolve => {
      try {
        const t = d.transaction(CACHE_STORE, mode), store = t.objectStore(CACHE_STORE), req = run(store);
        t.oncomplete = () => resolve(req && 'result' in req ? req.result : true);
        t.onerror = t.onabort = () => resolve(undefined);
      } catch { resolve(undefined); }
    }) : null);
  }
  const lastUser = () => safe(() => ls?.getItem(CACHE_USER_KEY)) || '';
  async function load(user) {
    if (!user || lastUser() !== user) return null;
    let snap = await tx('readonly', s => s.get(user));
    if (snap === null) snap = safe(() => JSON.parse(ls?.getItem(CACHE_LS_PREFIX + user) || 'null'));
    return snap && snap.user === user && Array.isArray(snap.records) ? snap : null;
  }
  async function save(user, records) {
    if (!user || !Array.isArray(records)) return false;
    const snap = { user, records, ts: Date.now() };
    const prev = lastUser();
    if (prev && prev !== user) await clear();
    safe(() => ls?.setItem(CACHE_USER_KEY, user));
    const ok = await tx('readwrite', s => { s.clear(); s.put(snap, user); });
    if (ok === null) return !!ls && !!safe(() => { ls.setItem(CACHE_LS_PREFIX + user, JSON.stringify(snap)); return true; });
    return !!ok;
  }
  async function clear() {
    const prev = lastUser();
    safe(() => { ls?.removeItem(CACHE_USER_KEY); if (prev) ls?.removeItem(CACHE_LS_PREFIX + prev); });
    await tx('readwrite', s => s.clear());
    return true;
  }
  return { lastUser, load, save, clear };
}

/**
 * Build the API surface from a supabase-js client.
 * All functions are async and either resolve with app-shaped data or throw Error{message, status}.
 */
export function createApi(client, options = {}) {
  const redirectTo = () => options.redirectTo ? options.redirectTo() : (typeof location !== 'undefined' ? location.origin + location.pathname : undefined);

  async function session() {
    const { data, error } = await client.auth.getSession();
    if (error) throw translate(error);
    return data?.session || null;
  }

  /** Nickname lives in auth user_metadata.nickname (set at signUp via options.data, or later via updateNickname). */
  const nicknameOf = user => String(user?.user_metadata?.nickname ?? '').trim();
  async function me() {
    const s = await session();
    if (!s?.user?.email) throw fail('다시 로그인해 주세요.', 401);
    uid = String(s.user.id || '');
    return { email: s.user.email, id: uid, nickname: nicknameOf(s.user) };
  }
  // Signed-in user id (auth.users.id), remembered from the last session read; refreshed on every me()/listRecords().
  let uid = '';
  async function userId() { if (!uid) { const s = await session().catch(() => null); uid = String(s?.user?.id || ''); } return uid; }
  const currentUserId = () => uid;

  async function login(email, password) {
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw translate(error, 'login');
    if (!data?.session?.user?.email) throw fail('이메일과 비밀번호를 확인해 주세요.', 401);
    return { email: data.session.user.email };
  }

  /** Resolves {email, confirmed}. confirmed=false → Supabase sent a confirmation mail; no session yet. nickname → user_metadata. */
  async function signup(email, password, nickname = '') {
    const n = checkNickname(nickname);
    const { data, error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo(), data: { nickname: n } } });
    if (error) throw translate(error, 'signup');
    // With "Confirm email" on, Supabase answers an already-registered address with a
    // user stub that has no identities instead of an error.
    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) throw fail('이미 가입한 이메일이에요.', 409);
    return { email: data?.user?.email || email, confirmed: !!data?.session };
  }

  async function logout() {
    const { error } = await client.auth.signOut();
    if (error) throw translate(error);
    return { ok: true };
  }

  /** Google OAuth (implicit flow): the browser leaves for accounts.google.com and comes back to redirectTo with the session in the hash. */
  async function signInWithGoogle() {
    const { data, error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo() } });
    if (error) throw translate(error, 'oauth');
    return { url: data?.url || '' };
  }

  /** Delete every row the signed-in user owns. Used by 탈퇴. Explicit owner filter: shared-trip RLS would otherwise let this reach other members' cost rows. */
  async function deleteAllRecords() {
    const who = await userId();
    const { data, error } = await client.from(TABLE).delete().gte('id', 0).eq('owner', who).select('id');
    if (error) throw translate(error);
    return { deleted: Array.isArray(data) ? data.length : 0 };
  }

  async function resetPassword(email) {
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
    if (error) throw translate(error, 'reset');
    return { ok: true };
  }

  async function updatePassword(password) {
    const { data, error } = await client.auth.updateUser({ password });
    if (error) throw translate(error, 'password');
    return { email: data?.user?.email || '' };
  }

  /** Set/replace the nickname (2–12 chars) in user_metadata — shown to trip members instead of the email. */
  async function updateNickname(nickname) {
    const n = checkNickname(nickname);
    const { data, error } = await client.auth.updateUser({ data: { nickname: n } });
    if (error) throw translate(error);
    return { nickname: nicknameOf(data?.user) || n };
  }

  function onAuthChange(handler) {
    const { data } = client.auth.onAuthStateChange((event, s) => handler(event, s));
    return () => data?.subscription?.unsubscribe?.();
  }

  /**
   * Whole list, paged. PostgREST caps every response at the project's max-rows (Supabase default 1000) and
   * supabase-js does NOT follow up, so a single select() silently drops the newest rows once the account
   * passes 1000 records — the exact "saved but the row never shows up" symptom. Page 1 asks for the exact total
   * (Prefer: count=exact) so the remaining ranges are fetched CONCURRENTLY (≈1 RTT for any size instead of one RTT
   * per page); when no count comes back, fall back to sequential .range() pages until a short page.
   */
  async function listRecords() {
    const who = await userId();
    const query = (from, withCount) => client.from(TABLE).select(COLUMNS, withCount ? { count: 'exact' } : undefined).order('id', { ascending: true }).range(from, from + PAGE - 1);
    const check = ({ data, error }) => { if (error) throw translate(error); if (!Array.isArray(data)) throw fail('내역 목록을 읽을 수 없어요.', 500); return data; };
    const first = await query(0, true);
    const pages = [check(first)];
    const total = Number.isInteger(first.count) ? first.count : null;
    if (total != null) {
      const rest = []; for (let from = PAGE; from < total; from += PAGE) rest.push(query(from, false));
      for (const r of await Promise.all(rest)) pages.push(check(r));
    } else {
      for (let from = PAGE; pages.at(-1).length === PAGE; from += PAGE) pages.push(check(await query(from, false)));
    }
    const out = []; for (const page of pages) for (const row of page) out.push(flatten(row, who));
    return scopeShared(out);
  }

  async function createRecord(record) {
    const row = unflatten(record);
    const { data, error } = await client.from(TABLE).insert(row).select(COLUMNS).single();
    if (error) throw translate(error);
    return flatten(data, uid);
  }

  async function updateRecord(id, record) {
    const row = unflatten(record);
    const { data, error } = await client.from(TABLE).update(row).eq('id', id).select(COLUMNS).maybeSingle();
    if (error) throw translate(error);
    if (!data) throw fail('요청한 항목을 찾을 수 없어요.', 404);
    return flatten(data, uid);
  }

  async function deleteRecord(id) {
    const { data, error } = await client.from(TABLE).delete().eq('id', id).select('id');
    if (error) throw translate(error);
    if (Array.isArray(data) && data.length === 0) throw fail('요청한 항목을 찾을 수 없어요.', 404);
    return { ok: true };
  }

  // --- Shared trips (supabase/sharing.sql). Owner-only operations are enforced by RLS on trip_invites / trip_members;
  // the frontend only hides buttons. Tokens are opaque; the link is inviteUrl(token).
  /** Owner: reuse the trip's active invite token or create one. */
  async function createInvite(tripId) {
    const id = Number(tripId);
    const cur = await client.from(INVITE_TABLE).select('token').eq('trip_id', id).eq('revoked', false).order('created_at', { ascending: false }).range(0, 0);
    if (cur.error) throw translate(cur.error);
    if (Array.isArray(cur.data) && cur.data[0]?.token) return { token: cur.data[0].token };
    const ins = await client.from(INVITE_TABLE).insert({ trip_id: id }).select('token').single();
    if (ins.error) throw translate(ins.error);
    if (!ins.data?.token) throw fail('초대 링크를 만들지 못했어요.', 500);
    return { token: ins.data.token };
  }
  /** Owner: revoke every active token of the trip (링크 리셋 = revokeInvite + createInvite). */
  async function revokeInvite(tripId) {
    const { error } = await client.from(INVITE_TABLE).update({ revoked: true }).eq('trip_id', Number(tripId)).eq('revoked', false);
    if (error) throw translate(error);
    return { ok: true };
  }
  /** Invitee: join the trip behind a token → { tripId }. Unknown/revoked token → INVITE_INVALID (404). */
  async function acceptInvite(token) {
    const { data, error } = await client.rpc('accept_invite', { p_token: String(token || '') });
    if (error) { if (error.code === 'P0002' || Number(error.status) === 404) throw fail(INVITE_INVALID, 404, error); throw translate(error); }
    if (data == null) throw fail(INVITE_INVALID, 404);
    return { tripId: String(data) };
  }
  /** Owner + members of a trip: [{member, displayName, isOwner}], owner first. */
  async function tripMembers(tripId) {
    const { data, error } = await client.rpc('trip_members_of', { p_trip: Number(tripId) });
    if (error) throw translate(error);
    return (Array.isArray(data) ? data : []).map(m => ({ member: String(m.member), displayName: String(m.display_name || ''), isOwner: !!m.is_owner }));
  }
  /** Owner removes a member (RLS also lets a member remove themself = leaveTrip). */
  async function removeMember(tripId, memberId) {
    const { error } = await client.from(MEMBER_TABLE).delete().eq('trip_id', Number(tripId)).eq('member', String(memberId));
    if (error) throw translate(error);
    return { ok: true };
  }
  async function leaveTrip(tripId) { return removeMember(tripId, await userId()); }

  /**
   * Compatibility shim with the old fetch('/api/…') helper:
   * request('records') · request('records','POST',data) · request('records/<id>','PUT',data)
   * request('records/<id>','DELETE') · request('me') · request('login'|'signup','POST',{email,password}) · request('logout','POST').
   */
  async function request(path, method = 'GET', data) {
    const [head, rawId] = String(path).split('/');
    const id = rawId === undefined ? undefined : decodeURIComponent(rawId);
    if (head === 'records') {
      if (method === 'GET' && id === undefined) return listRecords();
      if (method === 'POST' && id === undefined) return createRecord(data);
      if (method === 'PUT' && id !== undefined) return updateRecord(id, data);
      if (method === 'DELETE' && id !== undefined) return deleteRecord(id);
    }
    if (head === 'me' && method === 'GET') return me();
    if (head === 'logout' && method === 'POST') return logout();
    if (head === 'login' && method === 'POST') return login(data.email, data.password);
    if (head === 'signup' && method === 'POST') return signup(data.email, data.password);
    throw fail('요청한 항목을 찾을 수 없어요.', 404);
  }

  return { me, login, signup, logout, signInWithGoogle, resetPassword, updatePassword, updateNickname, onAuthChange, listRecords, createRecord, updateRecord, deleteRecord, deleteAllRecords, request, session,
    currentUserId, createInvite, revokeInvite, acceptInvite, tripMembers, removeMember, leaveTrip };
}
