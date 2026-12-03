// Data layer core: maps the app's flat records ({id, kind, ...fields}) onto the
// Supabase table public.records(id, owner, kind, payload jsonb) and wraps a
// supabase-js v2 client. Pure module (no imports) so it can be unit-tested with a
// mocked client; api.js wires in the real client.

export const TABLE = 'records';
export const COLUMNS = 'id,kind,payload';
/** Page size for listRecords(); must not exceed the project's PostgREST max-rows (Supabase default 1000). */
export const PAGE = 1000;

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

/** DB row → app record. Flat fields come from payload; kind/id win over payload copies. */
export function flatten(row) {
  const payload = row && typeof row.payload === 'object' && row.payload !== null && !Array.isArray(row.payload) ? row.payload : {};
  const out = { ...payload, kind: row.kind, id: row.id };
  return out;
}

/** App record → DB columns. id/kind are columns, everything else goes to payload. */
export function unflatten(record) {
  if (!record || typeof record !== 'object') throw fail('입력 내용을 확인해 주세요.', 400);
  const { id, kind, ...payload } = record;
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

  async function me() {
    const s = await session();
    if (!s?.user?.email) throw fail('다시 로그인해 주세요.', 401);
    return { email: s.user.email };
  }

  async function login(email, password) {
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw translate(error, 'login');
    if (!data?.session?.user?.email) throw fail('이메일과 비밀번호를 확인해 주세요.', 401);
    return { email: data.session.user.email };
  }

  /** Resolves {email, confirmed}. confirmed=false → Supabase sent a confirmation mail; no session yet. */
  async function signup(email, password) {
    const { data, error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo() } });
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

  /** Delete every row the signed-in user owns (RLS scopes the statement to owner = auth.uid()). Used by 탈퇴. */
  async function deleteAllRecords() {
    const { data, error } = await client.from(TABLE).delete().gte('id', 0).select('id');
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

  function onAuthChange(handler) {
    const { data } = client.auth.onAuthStateChange((event, s) => handler(event, s));
    return () => data?.subscription?.unsubscribe?.();
  }

  /**
   * Whole list, paged. PostgREST caps every response at the project's max-rows (Supabase default 1000) and
   * supabase-js does NOT follow up, so a single select() silently drops the newest rows once the account
   * passes 1000 records — the exact "saved but the row never shows up" symptom. Page with .range() until a
   * short page comes back.
   */
  async function listRecords() {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client.from(TABLE).select(COLUMNS).order('id', { ascending: true }).range(from, from + PAGE - 1);
      if (error) throw translate(error);
      if (!Array.isArray(data)) throw fail('내역 목록을 읽을 수 없어요.', 500);
      for (const row of data) out.push(flatten(row));
      if (data.length < PAGE) break;
    }
    return out;
  }

  async function createRecord(record) {
    const row = unflatten(record);
    const { data, error } = await client.from(TABLE).insert(row).select(COLUMNS).single();
    if (error) throw translate(error);
    return flatten(data);
  }

  async function updateRecord(id, record) {
    const row = unflatten(record);
    const { data, error } = await client.from(TABLE).update(row).eq('id', id).select(COLUMNS).maybeSingle();
    if (error) throw translate(error);
    if (!data) throw fail('요청한 항목을 찾을 수 없어요.', 404);
    return flatten(data);
  }

  async function deleteRecord(id) {
    const { data, error } = await client.from(TABLE).delete().eq('id', id).select('id');
    if (error) throw translate(error);
    if (Array.isArray(data) && data.length === 0) throw fail('요청한 항목을 찾을 수 없어요.', 404);
    return { ok: true };
  }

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

  return { me, login, signup, logout, signInWithGoogle, resetPassword, updatePassword, onAuthChange, listRecords, createRecord, updateRecord, deleteRecord, deleteAllRecords, request, session };
}
