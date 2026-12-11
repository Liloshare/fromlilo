// Supabase-backed data layer (primary target: fromlilo.com/donsejam/).
// app.js imports this module; Vite bundles @supabase/supabase-js so no CDN is needed.
// For the local Python server, swap in api-local.js (same exports) — see README.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
import { createApi } from './api-core.js';

// The Google Sheets module (sheets.js) has its own OAuth redirect return for installed PWAs — also `#access_token=…`, but with a
// `state` equal to the nonce it keeps in sessionStorage. That hash is not a Supabase session: leave it alone, sheets.js consumes it.
const SHEETS_STATE_KEY = 'don:sheets-oauth-state';
export function isSheetsOAuthReturn(params) {
  try { const s = sessionStorage.getItem(SHEETS_STATE_KEY); return !!s && params?.state === s; } catch { return false; }
}
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, flowType: 'implicit',
    detectSessionInUrl: (url, params) => Boolean(params.access_token || params.error || params.error_description || params.error_code) && !isSheetsOAuthReturn(params) },
});

const impl = createApi(supabase);

export const { me, login, signup, logout, signInWithGoogle, resetPassword, updatePassword, updateNickname, onAuthChange, listRecords, createRecord, updateRecord, deleteRecord, deleteAllRecords, request, session,
  // Shared trips (supabase/sharing.sql): invite link / join / member list.
  currentUserId, createInvite, revokeInvite, acceptInvite, tripMembers, removeMember, leaveTrip } = impl;

/** True when the URL still carries OAuth/magic-link session params that supabase-js consumed (hash access_token or ?code=). */
export function hasAuthParams() {
  if (typeof location === 'undefined') return false;
  return /(^|[#&])(access_token|refresh_token|provider_token)=/.test(location.hash) || /(^|[?&])code=/.test(location.search);
}

/** True when the page was opened from a password-recovery mail (hash carries type=recovery). */
export function isRecoveryUrl() {
  return typeof location !== 'undefined' && /(^|[#&?])type=recovery(&|$)/.test(location.hash);
}

/** Error carried in the URL hash by Supabase (e.g. expired link) → Korean message or ''. */
export function urlError() {
  if (typeof location === 'undefined') return '';
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (!h.get('error') && !h.get('error_code')) return '';
  const code = h.get('error_code') || '';
  if (code === 'otp_expired' || /expired/i.test(h.get('error_description') || '')) return '링크가 만료됐어요. 다시 요청해 주세요.';
  return h.get('error_description')?.replace(/\+/g, ' ') || '링크를 처리하지 못했어요.';
}

export const supportsRecovery = true;
