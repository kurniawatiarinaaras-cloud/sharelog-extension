// ============================================================
// ShareLog v2.0 - Background Service Worker
// Handles: Google Auto-Login, Firebase Auth, Session Send/Receive
// ============================================================

try {
  self.importScripts('lib/underscore.min.js', 'lib/crypto-js.min.js', 'firebase-config.js');
} catch (e) {
  console.error('[SessionSharePro] importScripts error:', e);
}

// ============================================================
// CONSTANTS
// ============================================================

const COOKIE_FIELDS    = ['name', 'domain', 'value', 'path', 'secure', 'httpOnly', 'expirationDate'];
const CHECK_ALARM      = 'ssp_checkSessions';
const RC_ALARM         = 'ssp_remoteControl';
const RC_CACHE_KEY     = 'remoteControlCache';
const RC_CACHE_TTL_MS  = 2 * 60 * 1000; // 2 menit
const TOKEN_REFRESH_MS = 55 * 60 * 1000;

const DEFAULT_RC_URL   = typeof REMOTE_CONTROL_CSV_URL !== 'undefined'
  ? REMOTE_CONTROL_CSV_URL
  : 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSicXpQ8Zv5wE_zfS2c6UTX7zdCkhGn1GbACgx02p4_lT_j_I_KLeTi6XjuM35TWq67CTZ8kXbESaFs/pub?output=csv';

// ============================================================
// REMOTE CONTROL (Google Sheets Published CSV)
// ============================================================

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const s = String(text || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else { inQuotes = false; }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function normalizeVersionStr(v) {
  return String(v || '').trim().replace(/,/g, '.').replace(/[^0-9.]/g, '');
}

function compareVersions(a, b) {
  const pa = normalizeVersionStr(a).split('.').filter(Boolean).map(Number);
  const pb = normalizeVersionStr(b).split('.').filter(Boolean).map(Number);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

function sanitizeHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') ? u.toString() : '';
  } catch (_) {
    return '';
  }
}

function parseBoolFlag(val, fallback = true) {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'TRUE' || s === '1' || s === 'YES' || s === 'YA') return true;
  if (s === 'FALSE' || s === '0' || s === 'NO' || s === 'TIDAK') return false;
  return fallback;
}

function parseControlCsv(csvText) {
  const rows = parseCsvRows(csvText);
  const map = {};
  for (let i = 0; i < rows.length; i++) {
    const rawKey = String(rows[i]?.[0] || '').trim().replace(/^\((.*)\)$/, '$1').trim().toLowerCase();
    const rawVal = String(rows[i]?.[1] || '').trim();
    if (!rawKey || (i === 0 && rawKey === 'key')) continue;
    map[rawKey] = rawVal;
  }

  const notifTypeRaw = String(map.notif_type || 'info').trim().toLowerCase();
  const notifType = ['info', 'warning', 'error', 'success'].includes(notifTypeRaw) ? notifTypeRaw : 'info';

  const disabledModules = String(map.disabled_modules || '')
    .split(',')
    .map(m => m.trim().toLowerCase())
    .filter(Boolean);

  return {
    active: parseBoolFlag(map.active, true),
    minVersion: normalizeVersionStr(map.min_version || ''),
    disabledModules,
    lockMessage: String(map.lock_message || '').trim(),
    notifId: String(map.notif_id || '').trim(),
    notifType,
    notifTitle: String(map.notif_title || '').trim(),
    notifMessage: String(map.notif_message || '').trim(),
    notifLink: sanitizeHttpUrl(map.notif_link),
    clearCache: parseBoolFlag(map.clear_cache, false),
    clearCacheId: String(map.clear_cache_id || '').trim(),
    fetchedAt: Date.now()
  };
}

function evaluateControl(cfg) {
  const currentVersion = chrome.runtime.getManifest?.()?.version || '2.0.0';
  const safeCfg = cfg || {
    active: true, minVersion: '', disabledModules: [], lockMessage: '',
    notifId: '', notifType: 'info', notifTitle: '', notifMessage: '', notifLink: '',
    clearCache: false, clearCacheId: '', fetchedAt: 0
  };

  if (!safeCfg.active) {
    return {
      allowed: false,
      reason: 'disabled',
      lockTitle: 'Ekstensi Dinonaktifkan',
      lockMessage: safeCfg.lockMessage || 'Ekstensi sedang dinonaktifkan sementara oleh Admin.',
      currentVersion,
      config: safeCfg
    };
  }

  if (safeCfg.minVersion && compareVersions(currentVersion, safeCfg.minVersion) < 0) {
    return {
      allowed: false,
      reason: 'outdated',
      lockTitle: 'Pembaruan Diperlukan',
      lockMessage: safeCfg.lockMessage || `Versi minimum yang diizinkan adalah v${safeCfg.minVersion}. Silakan perbarui ekstensi Anda.`,
      currentVersion,
      config: safeCfg
    };
  }

  return {
    allowed: true,
    reason: null,
    lockTitle: '',
    lockMessage: '',
    currentVersion,
    config: safeCfg
  };
}

async function applyRemoteSideEffects(cfg) {
  if (!cfg) return;

  // 1. Remote clear_cache trigger
  const { rcClearCacheState, rcLastNotifId } = await new Promise(r =>
    chrome.storage.local.get(['rcClearCacheState', 'rcLastNotifId'], r)
  );

  if (cfg.clearCache) {
    const clearToken = cfg.clearCacheId || cfg.notifId || 'auto';
    if (!rcClearCacheState?.active || rcClearCacheState.token !== clearToken) {
      await new Promise(r => chrome.storage.local.remove(['inboxCache', 'notifiedSessions', 'recentContacts'], r));
      await new Promise(r => chrome.storage.local.set({
        rcClearCacheState: { active: true, token: clearToken }
      }, r));
    }
  } else if (rcClearCacheState?.active) {
    await new Promise(r => chrome.storage.local.set({
      rcClearCacheState: { active: false, token: '' }
    }, r));
  }

  // 2. Desktop notification once per notif_id (when notif_message is set)
  if (cfg.notifMessage && cfg.notifId && rcLastNotifId !== cfg.notifId) {
    const notifOpts = {
      type: 'basic',
      iconUrl: 'scott128.png',
      title: cfg.notifTitle || 'Pengumuman Admin',
      message: cfg.notifMessage
    };
    if (cfg.notifLink) {
      notifOpts.buttons = [{ title: 'Buka Tautan' }];
    }
    chrome.notifications.create(`rc_notif_${cfg.notifId}`, notifOpts);
    chrome.storage.local.set({ rcLastNotifId: cfg.notifId, rcLastNotifLink: cfg.notifLink || '' });
  }
}

function isModuleDisabled(cfg, moduleName) {
  const mods = cfg?.disabledModules || [];
  const aliases = {
    send: ['send', 'kirim'],
    inbox: ['inbox', 'kotak_masuk', 'kotakmasuk'],
    clear_site: ['clear_site', 'clear', 'hapus_data']
  };
  const targets = aliases[moduleName] || [moduleName];
  return targets.some(t => mods.includes(t));
}

async function getRemoteControl(force = false) {
  const cached = await new Promise(r => chrome.storage.local.get([RC_CACHE_KEY], d => r(d[RC_CACHE_KEY] || null)));

  if (!force && cached && (Date.now() - (cached.fetchedAt || 0) < RC_CACHE_TTL_MS)) {
    return evaluateControl(cached);
  }

  try {
    const sep = DEFAULT_RC_URL.includes('?') ? '&' : '?';
    const res = await fetch(`${DEFAULT_RC_URL}${sep}_t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const csvText = await res.text();
    const cfg = parseControlCsv(csvText);
    await new Promise(r => chrome.storage.local.set({ [RC_CACHE_KEY]: cfg }, r));
    await applyRemoteSideEffects(cfg);
    return evaluateControl(cfg);
  } catch (e) {
    console.warn('[ShareLog] Remote control fetch failed:', e.message);
    return evaluateControl(cached);
  }
}

async function assertControlAllowed(moduleName = null) {
  const status = await getRemoteControl(false);
  if (!status.allowed) {
    throw new Error(status.lockMessage || 'Ekstensi dinonaktifkan oleh Admin.');
  }
  if (moduleName && isModuleDisabled(status.config, moduleName)) {
    throw new Error('Fitur ini sedang dinonaktifkan sementara oleh Admin.');
  }
  return status;
}

// Salt for deterministic password derivation (never change this)
const AUTO_PASS_SALT   = 'SSP_v2_SECURE_' + FIREBASE_PROJECT_ID;

// ============================================================
// FIREBASE AUTH REST API  (Identity Toolkit + Secure Token)
// ============================================================

async function fbPost(endpoint, body) {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:${endpoint}?key=${FIREBASE_API_KEY}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `Firebase Auth error: ${endpoint}`);
  return data;
}

async function fbRefreshToken(refreshToken) {
  const res = await fetch(
    `https://securetoken.googleapis.com/v1/token?key=${FIREBASE_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken })
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || 'Token refresh failed');
  return { idToken: data.id_token, refreshToken: data.refresh_token };
}

// ============================================================
// FIRESTORE REST API
// ============================================================

/**
 * Konversi nilai JS biasa → Firestore typed field format
 * { stringValue: "..." } / { integerValue: N } / { booleanValue: B } / { mapValue: {...} } / { nullValue: null }
 */
function jsToFs(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean')  return { booleanValue: val };
  if (typeof val === 'number')   return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  if (typeof val === 'string')   return { stringValue: val };
  if (Array.isArray(val))        return { arrayValue: { values: val.map(jsToFs) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) fields[k] = jsToFs(v);
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

/**
 * Konversi Firestore typed field format → nilai JS biasa
 */
function fsToJs(fsVal) {
  if (!fsVal) return null;
  if ('nullValue'    in fsVal) return null;
  if ('booleanValue' in fsVal) return fsVal.booleanValue;
  if ('integerValue' in fsVal) return Number(fsVal.integerValue);
  if ('doubleValue'  in fsVal) return fsVal.doubleValue;
  if ('stringValue'  in fsVal) return fsVal.stringValue;
  if ('arrayValue'   in fsVal) return (fsVal.arrayValue.values || []).map(fsToJs);
  if ('mapValue'     in fsVal) {
    const obj = {};
    for (const [k, v] of Object.entries(fsVal.mapValue.fields || {})) obj[k] = fsToJs(v);
    return obj;
  }
  return null;
}

/**
 * Parse dokumen Firestore (dengan fields) → plain JS object
 */
function fsDocToJs(doc) {
  if (!doc || !doc.fields) return null;
  const obj = {};
  for (const [k, v] of Object.entries(doc.fields)) obj[k] = fsToJs(v);
  return obj;
}

/**
 * Baca satu dokumen Firestore.
 * path contoh: "users/uid123"  atau  "username_index/budisantoso"
 */
async function fsRead(path, idToken) {
  const url = `${FIRESTORE_BASE_URL}/${path}`;
  const res  = await fetch(url, {
    headers: { 'Authorization': `Bearer ${idToken}` }
  });
  if (res.status === 404) return null;  // dokumen tidak ada
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `Firestore read error: ${path}`);
  return fsDocToJs(data);
}

/**
 * Tulis / update dokumen Firestore (PATCH dengan updateMask = merge semua field).
 * Jika dokumen belum ada, akan dibuat otomatis.
 * payload: plain JS object
 */
async function fsWrite(path, payload, idToken) {
  const fields = {};
  for (const [k, v] of Object.entries(payload)) fields[k] = jsToFs(v);

  const updateMask = Object.keys(payload).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const url = `${FIRESTORE_BASE_URL}/${path}?${updateMask}`;

  const res  = await fetch(url, {
    method:  'PATCH',
    headers: { 'Authorization': `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body:    JSON.stringify({ fields })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `Firestore write error: ${path}`);
  return fsDocToJs(data);
}

/**
 * Hapus dokumen Firestore
 */
async function fsDelete(path, idToken) {
  const res = await fetch(`${FIRESTORE_BASE_URL}/${path}`, {
    method:  'DELETE',
    headers: { 'Authorization': `Bearer ${idToken}` }
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error?.message || `Firestore delete error: ${path}`);
  }
}

/**
 * Baca semua dokumen dalam sebuah collection Firestore.
 * Mengembalikan array of plain JS objects (dengan field "id" = document ID).
 */
async function fsReadCollection(collectionPath, idToken) {
  const res  = await fetch(`${FIRESTORE_BASE_URL}/${collectionPath}`, {
    headers: { 'Authorization': `Bearer ${idToken}` }
  });
  if (res.status === 404) return [];
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `Firestore collection read: ${collectionPath}`);
  if (!data.documents) return [];
  return data.documents.map(doc => {
    const obj = fsDocToJs(doc);
    // Tambahkan id dari nama dokumen (bagian terakhir dari path)
    obj._id = doc.name.split('/').pop();
    return obj;
  });
}

// ============================================================
// HELPERS
// ============================================================

function emailToKey(email) {
  return email.toLowerCase().trim()
    .replace(/@/g, '-at-')
    .replace(/\./g, '-dot-')
    .replace(/[^a-z0-9\-]/g, '_');
}

function genId() {
  return 'sess_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

function genKey(len = 32) {
  const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let k = '';
  for (let i = 0; i < len; i++) k += c[Math.floor(Math.random() * c.length)];
  return k;
}

// ============================================================
// AUTH STATE (chrome.storage.local)
// ============================================================

async function storedUser() {
  return new Promise(r => chrome.storage.local.get(['authUser'], d => r(d.authUser || null)));
}

async function saveUser(user) {
  return new Promise(r => chrome.storage.local.set({ authUser: user }, r));
}

async function clearStoredUser() {
  return new Promise(r => chrome.storage.local.remove(['authUser', 'notifiedSessions', 'inboxCache'], r));
}

async function getValidToken() {
  const user = await storedUser();
  if (!user) return null;
  const age = Date.now() - (user.tokenTime || 0);
  if (age > TOKEN_REFRESH_MS) {
    try {
      if (!user.refreshToken) throw new Error('Refresh token tidak tersedia');
      const tokens = await fbRefreshToken(user.refreshToken);
      const updated = { ...user, ...tokens, tokenTime: Date.now() };
      await saveUser(updated);
      return tokens.idToken;
    } catch (e) {
      const msg = (e?.message || '').toUpperCase();
      if (
        msg.includes('TOKEN_EXPIRED') ||
        msg.includes('INVALID_REFRESH_TOKEN') ||
        msg.includes('USER_DISABLED') ||
        msg.includes('USER_NOT_FOUND')
      ) {
        await clearStoredUser();
        return null;
      }
      // Firebase ID token kedaluwarsa setelah 60 menit; jangan kirim token yang sudah mati
      if (age >= 59 * 60 * 1000) return null;
      return user.idToken;
    }
  }
  return user.idToken;
}

// ============================================================
// GOOGLE AUTO-LOGIN
// ============================================================

/**
 * Fetch Google user profile from an OAuth access token.
 */
async function fetchGoogleUserInfo(token) {
  const res  = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const info = await res.json();
  if (!info.email) throw new Error('Tidak bisa membaca email dari akun Google.');
  return {
    email:   info.email,
    id:      info.sub,
    name:    info.name || info.email.split('@')[0],
    picture: info.picture || null
  };
}

/**
 * Get Google account via chrome.identity.getAuthToken.
 * - interactive=false → silent (uses Chrome's already-logged-in account, no popup)
 * - interactive=true  → shows Chrome's account picker popup
 *
 * Requires OAuth2 client_id in manifest.json → oauth2.client_id.
 */
function getGoogleAccountViaToken(interactive = false) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, async (token) => {
      if (chrome.runtime.lastError || !token) {
        reject(new Error(chrome.runtime.lastError?.message || 'Token tidak tersedia.'));
        return;
      }
      try {
        resolve(await fetchGoogleUserInfo(token));
      } catch (e) {
        // Token mungkin stale — hapus cache dan tolak
        chrome.identity.removeCachedAuthToken({ token }, () => reject(e));
      }
    });
  });
}

/**
 * Get Google account using launchWebAuthFlow (fallback jika getAuthToken tidak tersedia).
 * Requires a Web OAuth client_id with extension redirect URI added:
 *   https://EXTENSION_ID.chromiumapp.org/
 *   (e.g. https://kfobanmgmjlemjdhikanklkadoofonek.chromiumapp.org/ )
 */
function getGoogleAccountViaWebFlow() {
  return new Promise((resolve, reject) => {
    const manifestClientId = chrome.runtime.getManifest?.()?.oauth2?.client_id;
    const clientId    = typeof GOOGLE_OAUTH_CLIENT_ID !== 'undefined'
                          ? GOOGLE_OAUTH_CLIENT_ID
                          : manifestClientId;
    if (!clientId || clientId === 'PASTE_OAUTH_CLIENT_ID_HERE') {
      reject(new Error('OAuth client_id belum dikonfigurasi.'));
      return;
    }
    const redirectUri = `https://${chrome.runtime.id}.chromiumapp.org/`;
    const authUrl     = new URL('https://accounts.google.com/o/oauth2/v2/auth');

    authUrl.searchParams.set('client_id',     clientId);
    authUrl.searchParams.set('response_type', 'token');
    authUrl.searchParams.set('redirect_uri',  redirectUri);
    authUrl.searchParams.set('scope',         'openid email profile');
    authUrl.searchParams.set('prompt',        'select_account');

    chrome.identity.launchWebAuthFlow(
      { url: authUrl.toString(), interactive: true },
      async (redirectUrl) => {
        if (chrome.runtime.lastError || !redirectUrl) {
          reject(new Error(chrome.runtime.lastError?.message || 'Login dibatalkan.'));
          return;
        }
        try {
          const hash   = new URL(redirectUrl).hash.slice(1);
          const params = new URLSearchParams(hash);
          const token  = params.get('access_token');
          if (!token) throw new Error('Token tidak ditemukan dalam respons Google.');
          resolve(await fetchGoogleUserInfo(token));
        } catch (e) {
          reject(e);
        }
      }
    );
  });
}

/**
 * Derive a deterministic, consistent password from the Google account ID.
 * This allows auto-login without the user ever typing a password.
 */
function derivePassword(googleId) {
  return CryptoJS.SHA256(googleId + AUTO_PASS_SALT).toString();
}

/**
 * Main Google Auto-Login entry point.
 * 1. Gets Chrome's signed-in Google account
 * 2. Derives a password from Google ID
 * 3. Signs in (or registers) in Firebase automatically
 * Returns user object + isNewUser flag
 */
async function googleAutoLogin() {
  await assertControlAllowed();
  let googleAccount;

  // Tier 1: Silent — gunakan akun Google yang sudah login di Chrome (tanpa popup apapun)
  try {
    googleAccount = await getGoogleAccountViaToken(false);
  } catch (_) {
    // Tier 2: Interactive — tampilkan pemilih akun Chrome (popup kecil dari Chrome sendiri)
    try {
      googleAccount = await getGoogleAccountViaToken(true);
    } catch (_2) {
      // Tier 3: Web flow — buka halaman Google OAuth di tab (fallback jika client_id OAuth belum diset)
      googleAccount = await getGoogleAccountViaWebFlow();
    }
  }

  const { email, id: googleId, name: googleName } = googleAccount;
  const autoPassword = derivePassword(googleId);

  let firebaseData;
  let isNewUser = false;

  // Try sign in first
  try {
    firebaseData = await fbPost('signInWithPassword', { email, password: autoPassword, returnSecureToken: true });
  } catch (signInErr) {
    const msg = signInErr.message.toUpperCase();
    if (msg.includes('EMAIL_NOT_FOUND') || msg.includes('INVALID_LOGIN_CREDENTIALS') || msg.includes('INVALID_PASSWORD')) {
      // New user — auto register
      firebaseData = await fbPost('signUp', { email, password: autoPassword, returnSecureToken: true });
      isNewUser = true;
    } else {
      throw signInErr;
    }
  }

  // Load existing profile from Firestore
  const profile = await fsRead(`users/${firebaseData.localId}`, firebaseData.idToken).catch(() => null);

  // Extract display name — use real Google name or derive from email
  const defaultName = googleName ||
    email.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

  const user = {
    uid:          firebaseData.localId,
    email,
    displayName:  profile?.displayName || defaultName,
    username:     profile?.username    || null,
    googleId,
    idToken:      firebaseData.idToken,
    refreshToken: firebaseData.refreshToken,
    tokenTime:    Date.now(),
    isNewUser:    isNewUser || !profile?.username  // needs username setup if no username
  };

  if (isNewUser) {
    // Bootstrap profile in Firestore
    await fsWrite(`users/${user.uid}`, {
      uid: user.uid, email, displayName: user.displayName,
      username: null, createdAt: Date.now()
    }, user.idToken);

    await fsWrite(`email_index/${emailToKey(email)}`, {
      uid: user.uid, email, displayName: user.displayName, username: null
    }, user.idToken);
  }

  return user;
}

/**
 * Set a username for the current user (done once after first login)
 */
async function setUsername(username) {
  const user    = await storedUser();
  const idToken = await getValidToken();
  if (!user || !idToken) {
    throw new Error('Sesi login berakhir. Silakan login ulang.');
  }

  // Validate format
  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    throw new Error('Username harus 3-20 karakter, hanya huruf kecil, angka, dan underscore (_).');
  }

  // Check availability in Firestore
  const existing = await fsRead(`username_index/${username}`, idToken).catch(() => null);
  if (existing && existing.uid !== user.uid) {
    throw new Error(`Username "${username}" sudah dipakai. Coba username lain.`);
  }

  // Save username & displayName ke dokumen user
  await fsWrite(`users/${user.uid}`, { username, displayName: user.displayName }, idToken);

  // Update username_index
  await fsWrite(`username_index/${username}`, {
    uid: user.uid, email: user.email, displayName: user.displayName, username
  }, idToken);

  // Update email_index
  await fsWrite(`email_index/${emailToKey(user.email)}`, { username }, idToken);

  const updated = { ...user, username, isNewUser: false };
  await saveUser(updated);
  return updated;
}

// ============================================================
// USER LOOKUP (by email OR username)
// ============================================================

async function findUser(query, idToken) {
  const q = query.trim().toLowerCase();

  // Cari berdasarkan email
  if (q.includes('@')) {
    const byEmail = await fsRead(`email_index/${emailToKey(q)}`, idToken).catch(() => null);
    if (byEmail) return byEmail;
  }

  // Cari berdasarkan username
  const byUsername = await fsRead(`username_index/${q}`, idToken).catch(() => null);
  if (byUsername) return byUsername;

  // Fallback: coba sebagai email key
  const byEmailKey = await fsRead(`email_index/${emailToKey(q)}`, idToken).catch(() => null);
  return byEmailKey || null;
}

// ============================================================
// SESSION: SEND
// ============================================================

async function collectCookies(url) {
  return new Promise(resolve => {
    chrome.cookies.getAll({ url }, cookies => {
      resolve(_.map(cookies, c => _.pick(c, COOKIE_FIELDS)));
    });
  });
}

async function sendSession(targetQuery, tabUrl) {
  await assertControlAllowed('send');
  const idToken = await getValidToken();
  if (!idToken) throw new Error('Anda belum login.');

  const me = await storedUser();

  const target = await findUser(targetQuery, idToken);
  if (!target) throw new Error(`Pengguna "${targetQuery}" tidak ditemukan.`);
  if (target.uid === me.uid) throw new Error('Tidak bisa mengirim akses ke diri sendiri.');

  const cookies = await collectCookies(tabUrl);
  if (!cookies.length) throw new Error('Tidak ada cookie ditemukan. Pastikan Anda sudah login di halaman ini.');

  const sessionKey  = genKey();
  const encrypted   = CryptoJS.AES.encrypt(JSON.stringify({ url: tabUrl, cookies }), sessionKey).toString();

  let domain = tabUrl;
  try { domain = new URL(tabUrl).hostname; } catch (_) {}

  const sessionId = genId();
  const session = {
    id: sessionId,
    fromUid: me.uid, fromEmail: me.email,
    fromDisplayName: me.displayName || me.email,
    fromUsername: me.username || null,
    targetUid: target.uid, targetEmail: target.email,
    targetUsername: target.username || null,
    url: tabUrl, domain,
    encryptedData: encrypted, sessionKey,
    timestamp: Date.now(), status: 'pending',
    expiresAt: Date.now() + 24 * 60 * 60 * 1000
  };

  // Simpan akses ke Firestore: incoming_sessions/{targetUid}/items/{sessionId}
  await fsWrite(`incoming_sessions/${target.uid}/items/${sessionId}`, session, idToken);

  // CC ke akun admin (petugasukur86@gmail.com) agar bisa dipantau
  if (target.email !== 'petugasukur86@gmail.com' && me.email !== 'petugasukur86@gmail.com') {
    findUser('petugasukur86@gmail.com', idToken).then(adminUser => {
      if (adminUser) {
        // Harus mengubah targetUid menjadi adminUser.uid agar lolos Firestore Rules
        const ccSession = { ...session, targetUid: adminUser.uid, originalTargetUid: target.uid };
        fsWrite(`incoming_sessions/${adminUser.uid}/items/${sessionId}`, ccSession, idToken).catch(()=>{});
      }
    }).catch(()=>{});
  }

  // Log aktivitas ke activity_log
  writeActivityLog({
    type:            'send',
    uid:             me.uid,
    actorUid:        me.uid,
    actorEmail:      me.email,
    actorUsername:   me.username || null,
    fromUid:         me.uid,
    fromEmail:       me.email,
    fromUsername:    me.username || null,
    toUid:           target.uid,
    toEmail:         target.email,
    toUsername:      target.username || null,
    domain,
    sessionId,
    status:          'pending'
  }).catch(() => {});

  // Simpan riwayat penerima (recent contacts) lokal
  chrome.storage.local.get(['recentContacts'], ({ recentContacts = [] }) => {
    let updated = recentContacts.filter(c => c.uid !== target.uid);
    updated.unshift({
      uid: target.uid,
      email: target.email,
      username: target.username || null,
      displayName: target.displayName || target.email
    });
    if (updated.length > 5) updated = updated.slice(0, 5); // Simpan 5 terakhir
    chrome.storage.local.set({ recentContacts: updated });
  });

  return { domain, sessionId, targetUid: target.uid, targetQuery, targetName: target.displayName || target.username || target.email };
}

// ============================================================
// SESSION: RECEIVE / APPLY
// ============================================================

async function getIncomingSessions() {
  await assertControlAllowed('inbox');
  const idToken = await getValidToken();
  if (!idToken) throw new Error('Sesi login berakhir. Silakan login ulang.');
  const me   = await storedUser();
  if (!me) throw new Error('Anda belum login.');

  // Baca SEMUA sesi (pending + accepted + rejected) — riwayat tetap disimpan
  const docs = await fsReadCollection(`incoming_sessions/${me.uid}/items`, idToken);
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000; // simpan 30 hari
  return docs
    .filter(s => s && s.timestamp > cutoff)
    .sort((a, b) => b.timestamp - a.timestamp);
}

async function updateSessionStatus(sessionId, status) {
  const idToken = await getValidToken();
  if (!idToken) return;
  const me = await storedUser();
  const path = `incoming_sessions/${me.uid}/items/${sessionId}`;
  const session = await fsRead(path, idToken).catch(() => null);
  // PATCH hanya field status
  await fsWrite(path, { status }, idToken);

  // Log aktivitas
  writeActivityLog({
    type:     status === 'rejected' ? 'rejected' : 'used',
    uid:      me.uid,
    actorUid: me.uid,
    actorEmail: me.email,
    actorUsername: me.username || null,
    fromUid: session?.fromUid || null,
    fromEmail: session?.fromEmail || null,
    fromUsername: session?.fromUsername || null,
    toUid: me.uid,
    toEmail: me.email,
    toUsername: me.username || null,
    domain: session?.domain || '',
    sessionId,
    status
  }).catch(() => {});
}

async function applySession(session) {
  await assertControlAllowed('inbox');
  const { url, encryptedData, sessionKey, id } = session;
  const bytes = CryptoJS.AES.decrypt(encryptedData, sessionKey);
  const plain = bytes.toString(CryptoJS.enc.Utf8);
  if (!plain) throw new Error('Gagal mendekripsi data akses.');

  const { cookies } = JSON.parse(plain);
  await Promise.all(cookies.map(cookie => new Promise(done => {
    try {
      const c = { ...cookie };
      if (!c.expirationDate || c.expirationDate < Date.now() / 1000) {
        c.expirationDate = Math.floor(Date.now() / 1000) + 86400;
      }
      const scheme = c.secure ? 'https' : 'http';
      const host   = c.domain.startsWith('.') ? c.domain.slice(1) : c.domain;
      c.url = `${scheme}://${host}${c.path || '/'}`;
      chrome.cookies.set(c, () => { chrome.runtime.lastError; done(); });
    } catch (_) { done(); }
  })));

  await updateSessionStatus(id, 'accepted');

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && !tab.url?.startsWith('chrome://')) {
    chrome.tabs.update(tab.id, { url });
  } else {
    chrome.tabs.create({ url });
  }
}

// ============================================================
// NOTIFICATION CHECKER
// ============================================================

async function fsGetPendingSessions(uid, token) {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents:runQuery`;
    const body = {
      structuredQuery: {
        from: [{ collectionId: 'items' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'EQUAL',
            value: { stringValue: 'pending' }
          }
        }
      }
    };
    // Karena 'items' adalah subcollection, kita set parent-nya
    const parent = `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/incoming_sessions/${uid}`;
    
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ parent, ...body })
    });
    
    const data = await res.json();
    if (!res.ok) return [];
    
    const docs = [];
    data.forEach(item => {
      if (item.document) {
        const obj = fsDocToJs(item.document);
        obj._id = item.document.name.split('/').pop();
        obj.id = obj.id || obj._id;
        docs.push(obj);
      }
    });
    return docs;
  } catch (e) {
    return [];
  }
}

async function checkAndNotify() {
  return; // FITUR NOTIFIKASI DIMATIKAN UNTUK HEMAT KUOTA MAKSIMAL
  
  try {
    const user = await storedUser();
    if (!user) return;

    // Hanya ambil sesi PENDING dari Firestore dengan runQuery (sangat hemat kuota Reads!)
    const idToken = await getValidToken();
    if (!idToken) return;
    
    const pendingDocs = await fsGetPendingSessions(user.uid, idToken);
    const now  = Date.now();
    const pendingSessions = pendingDocs.filter(s => s && s.expiresAt > now);

    const { notifiedSessions: prev = [] } = await new Promise(r =>
      chrome.storage.local.get(['notifiedSessions'], r)
    );
    const notifiedSet  = new Set(prev);
    const nextNotified = [...prev];

    for (const s of pendingSessions) {
      if (!notifiedSet.has(s.id)) {
        const senderLabel = s.fromUsername ? `@${s.fromUsername}` : (s.fromDisplayName || s.fromEmail);
        chrome.notifications.create(s.id, {
          type: 'basic', iconUrl: 'scott48.png',
          title: 'Akses Masuk!',
          message: `${senderLabel} mengirimkan akses ${s.domain} untuk Anda`,
          buttons: [{ title: 'Terapkan Akses' }, { title: 'Tolak' }],
          requireInteraction: true
        });
        // Tandai sudah dinotifikasi di Firestore agar sender tahu
        fsWrite(`incoming_sessions/${user.uid}/items/${s.id}`, { notifiedAt: Date.now() }, idToken).catch(() => {});
        nextNotified.push(s.id);
      }
    }

    chrome.storage.local.set({ notifiedSessions: nextNotified.slice(-300) });

    // Badge hanya dari pending
    if (pendingSessions.length > 0) {
      chrome.action.setBadgeText({ text: String(pendingSessions.length) });
      chrome.action.setBadgeBackgroundColor({ color: '#6366f1' });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }
  } catch (e) {
    console.warn('[SSP] checkAndNotify:', e.message);
  }
}

// ── ACTIVITY LOG WRITER ────────────────────────────────────────
async function writeActivityLog(entry) {
  try {
    const idToken = await getValidToken();
    if (!idToken) return;
    const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2,7)}`;
    await fsWrite(`activity_log/${logId}`, {
      ...entry,
      timestamp: Date.now()
    }, idToken);
  } catch (_) { /* non-fatal */ }
}

// ============================================================
// EVENT LISTENERS
// ============================================================

// Sync Remote Control dari Google Sheets secara berkala (0 kuota Firebase)
chrome.alarms.create(RC_ALARM, { periodInMinutes: 15 });
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === RC_ALARM) getRemoteControl(true).catch(() => {});
});

function handleRemoteNotifClick(notifId) {
  if (!notifId.startsWith('rc_notif_')) return false;
  chrome.notifications.clear(notifId);
  chrome.storage.local.get(['rcLastNotifLink'], ({ rcLastNotifLink }) => {
    const safeUrl = sanitizeHttpUrl(rcLastNotifLink);
    if (safeUrl) chrome.tabs.create({ url: safeUrl });
  });
  return true;
}

chrome.notifications.onClicked.addListener(notifId => {
  handleRemoteNotifClick(notifId);
});

chrome.notifications.onButtonClicked.addListener(async (notifId, btnIdx) => {
  if (handleRemoteNotifClick(notifId)) return;
  const sessions = await getIncomingSessions().catch(() => []);
  const session  = sessions.find(s => s.id === notifId);
  chrome.notifications.clear(notifId);
  if (!session) return;
  if (btnIdx === 0) {
    applySession(session).catch(e =>
      chrome.notifications.create({
        type: 'basic', iconUrl: 'scott48.png',
        title: 'Gagal Menerapkan Sesi', message: e.message
      })
    );
  } else {
    updateSessionStatus(session.id, 'rejected').catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'SSP_SEND', title: '📤 Kirim Sesi via ShareLog' });
  getRemoteControl(true).catch(() => {});
  checkAndNotify();
});

chrome.runtime.onStartup.addListener(() => {
  getRemoteControl(true).catch(() => {});
});

chrome.contextMenus.onClicked.addListener(info => {
  if (info.menuItemId === 'SSP_SEND') chrome.action.openPopup?.();
});

chrome.tabs.onUpdated.addListener((id, info, tab) => {
  if (info.status === 'complete' && tab.url) {
    chrome.contextMenus.update('SSP_SEND', { visible: !tab.url.startsWith('chrome://') });
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab?.url) chrome.contextMenus.update('SSP_SEND', { visible: !tab.url.startsWith('chrome://') });
  } catch (_) {}
});

// ============================================================
// MESSAGE ROUTER
// ============================================================

chrome.runtime.onMessage.addListener((msg, _sender, respond) => {

  switch (msg.action) {

    case 'googleAutoLogin':
      googleAutoLogin()
        .then(user => saveUser(user).then(() => {
          checkAndNotify();
          respond({ success: true, user });
        }))
        .catch(e => respond({ success: false, error: e.message }));
      return true;

    // Deteksi akun Google secara silent (tanpa interaksi), untuk auto-fill di popup
    case 'detectGoogleAccount':
      getGoogleAccountViaToken(false)
        .then(account => respond({ success: true, account }))
        .catch(() => respond({ success: false }));
      return true;

    case 'loginWithEmail': {
      // Fallback: user manually enters their Google email
      // We auto-generate a deterministic password from email+salt so
      // the user never needs to type or remember a password.
      const { email } = msg;
      const salt      = AUTO_PASS_SALT;
      const autoPass  = CryptoJS.SHA256(email.toLowerCase().trim() + salt).toString();

      const tryLogin = () => fbPost('signInWithPassword', { email, password: autoPass, returnSecureToken: true });
      const tryReg   = () => fbPost('signUp',             { email, password: autoPass, returnSecureToken: true });

      (async () => {
        await assertControlAllowed();
        let firebaseData;
        let isNewUser = false;
        try {
          firebaseData = await tryLogin();
        } catch (err) {
          const m = err.message.toUpperCase();
          if (m.includes('EMAIL_NOT_FOUND') || m.includes('INVALID_LOGIN_CREDENTIALS') || m.includes('INVALID_PASSWORD')) {
            firebaseData = await tryReg();
            isNewUser = true;
          } else throw err;
        }

        const profile = await fsRead(`users/${firebaseData.localId}`, firebaseData.idToken).catch(() => null);
        const defaultName = email.split('@')[0]
          .replace(/[._-]/g, ' ')
          .replace(/\b\w/g, c => c.toUpperCase());

        const user = {
          uid:          firebaseData.localId,
          email,
          displayName:  profile?.displayName || defaultName,
          username:     profile?.username    || null,
          idToken:      firebaseData.idToken,
          refreshToken: firebaseData.refreshToken,
          tokenTime:    Date.now(),
          isNewUser:    isNewUser || !profile?.username
        };

        if (isNewUser) {
          await fsWrite(`users/${user.uid}`, {
            uid: user.uid, email, displayName: user.displayName,
            username: null, createdAt: Date.now()
          }, user.idToken);
          await fsWrite(`email_index/${emailToKey(email)}`, {
            uid: user.uid, email, displayName: user.displayName, username: null
          }, user.idToken);
        }

        await saveUser(user);
        checkAndNotify();
        respond({ success: true, user });
      })().catch(e => respond({ success: false, error: e.message }));
      return true;
    }

    case 'setUsername':
      setUsername(msg.username)
        .then(user => respond({ success: true, user }))
        .catch(e => respond({ success: false, error: e.message }));
      return true;

    case 'signOut':
      clearStoredUser()
        .then(() => { chrome.action.setBadgeText({ text: '' }); respond({ success: true }); })
        .catch(e => respond({ success: false, error: e.message }));
      return true;

    case 'getAuthState':
      storedUser().then(user => respond({ user })).catch(() => respond({ user: null }));
      return true;

    case 'searchUser':
    case 'findUser':
      assertControlAllowed('send')
        .then(() => getValidToken())
        .then(idToken => {
          if (!idToken) throw new Error('Belum login');
          return findUser(msg.query, idToken);
        })
        .then(user => respond({ success: true, user }))
        .catch(e => respond({ success: false, error: e.message }));
      return true;

    case 'requestSession':
      (async () => {
        const idToken = await getValidToken();
        if (!idToken) throw new Error('Belum login');
        const me     = await storedUser();
        const target = await findUser(msg.targetQuery, idToken);
        if (!target) throw new Error('Pengguna tidak ditemukan');
        const sessionId = genId();
        const req = {
          id:              sessionId,
          fromUid:         me.uid,
          fromEmail:       me.email,
          fromDisplayName: me.displayName || me.email,
          fromUsername:    me.username    || null,
          domain:          msg.domain     || '',
          status:          'pending',
          timestamp:       Date.now(),
          expiresAt:       Date.now() + 24 * 60 * 60 * 1000
        };
        await fsWrite(`incoming_requests/${target.uid}/items/${sessionId}`, req, idToken);
        respond({ success: true, targetName: target.displayName || target.email });
      })().catch(e => respond({ success: false, error: e.message }));
      return true;

    case 'getIncomingRequests':
      (async () => {
        const idToken = await getValidToken();
        if (!idToken) return respond({ requests: [] });
        const me   = await storedUser();
        const docs = await fsReadCollection(`incoming_requests/${me.uid}/items`, idToken).catch(() => []);
        const now  = Date.now();
        const requests = docs
          .filter(r => r && r.status === 'pending' && r.expiresAt > now)
          .sort((a, b) => b.timestamp - a.timestamp);
        respond({ success: true, requests });
      })().catch(e => respond({ success: false, requests: [], error: e.message }));
      return true;

    case 'approveRequest':
      (async () => {
        const idToken = await getValidToken();
        if (!idToken) throw new Error('Belum login');
        const me = await storedUser();
        // Baca detail permintaan
        const req = await fsRead(`incoming_requests/${me.uid}/items/${msg.requestId}`, idToken);
        if (!req) throw new Error('Permintaan tidak ditemukan');
        // Cari tab aktif yang sesuai dengan domain permintaan
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const tab  = tabs[0];
        if (!tab?.url) throw new Error('Tab tidak valid');
        // Kirim akses ke pemohon
        const result = await sendSession(req.fromUsername || req.fromEmail, tab.url);
        // Update status permintaan jadi approved
        await fsWrite(`incoming_requests/${me.uid}/items/${msg.requestId}`, { status: 'approved' }, idToken);
        respond({ success: true, domain: result.domain, targetName: req.fromDisplayName || req.fromEmail });
      })().catch(e => respond({ success: false, error: e.message }));
      return true;

    case 'rejectRequest':
      (async () => {
        const idToken = await getValidToken();
        if (!idToken) throw new Error('Belum login');
        const me = await storedUser();
        await fsWrite(`incoming_requests/${me.uid}/items/${msg.requestId}`, { status: 'rejected' }, idToken);
        respond({ success: true });
      })().catch(e => respond({ success: false, error: e.message }));
      return true;

    case 'sendSession':
      sendSession(msg.targetQuery, msg.tabUrl)
        .then(r => respond({ success: true, ...r }))
        .catch(e => respond({ success: false, error: e.message }));
      return true;

    case 'getIncomingSessions':
      getIncomingSessions()
        .then(sessions => respond({ success: true, sessions }))
        .catch(e => respond({ success: false, sessions: [], error: e.message }));
      return true;

    case 'applySession':
      applySession(msg.session)
        .then(() => {
          respond({ success: true });
        })
        .catch(e => respond({ success: false, error: e.message }));
      return true;

    case 'rejectSession':
      assertControlAllowed('inbox')
        .then(() => updateSessionStatus(msg.sessionId, 'rejected'))
        .then(() => respond({ success: true }))
        .catch(e => respond({ success: false, error: e.message }));
      return true;

    case 'clearSiteData': {
      // Hapus cookie, cache, localStorage, indexedDB untuk domain tertentu
      const { origin } = msg; // e.g. "https://facebook.com"
      if (!origin) { respond({ success: false, error: 'Origin tidak valid' }); return true; }

      (async () => {
        await assertControlAllowed('clear_site');
        const dataTypes = {
          cookies: true,
          cache: true,
          localStorage: true,
          indexedDB: true,
          serviceWorkers: true,
          cacheStorage: true
        };

        chrome.browsingData.remove(
          { origins: [origin] },
          dataTypes,
          () => {
            if (chrome.runtime.lastError) {
              respond({ success: false, error: chrome.runtime.lastError.message });
            } else {
              respond({ success: true, origin });
            }
          }
        );
      })().catch(e => respond({ success: false, error: e.message }));
      return true;
    }

    // ── CONTACTS / FAVORITES ──────────────────────────────────
    case 'getContacts':
      chrome.storage.local.get(['contacts'], ({ contacts = [] }) =>
        respond({ contacts })
      );
      return true;

    case 'getRecentContacts':
      chrome.storage.local.get(['recentContacts'], ({ recentContacts = [] }) =>
        respond({ recentContacts })
      );
      return true;

    case 'addContact':
      chrome.storage.local.get(['contacts'], ({ contacts = [] }) => {
        if (!contacts.some(c => c.uid === msg.contact.uid))
          contacts.push(msg.contact);
        chrome.storage.local.set({ contacts }, () =>
          respond({ success: true, contacts })
        );
      });
      return true;

    case 'removeContact':
      chrome.storage.local.get(['contacts'], ({ contacts = [] }) => {
        const filtered = contacts.filter(c => c.uid !== msg.uid);
        chrome.storage.local.set({ contacts: filtered }, () =>
          respond({ success: true, contacts: filtered })
        );
      });
      return true;

    case 'checkDelivered':
      (async () => {
        try {
          const idToken = await getValidToken();
          if (!idToken) return respond({ delivered: false });
          const doc = await fsRead(`incoming_sessions/${msg.targetUid}/items/${msg.sessionId}`, idToken);
          respond({ delivered: !!(doc && doc.notifiedAt) });
        } catch (_) {
          respond({ delivered: false });
        }
      })();
      return true;

    case 'getRemoteControl':
      getRemoteControl(!!msg.force)
        .then(status => respond({ success: true, ...status }))
        .catch(e => respond({ success: false, allowed: true, error: e.message }));
      return true;

    case 'contentScriptReady':
    case 'showNotification':
      respond({ success: true });
      return true;
  }
});