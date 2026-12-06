// ============================================================
// ShareLog v2.0 — Popup Script (clean)
// ============================================================

let currentUser  = null;
let currentTab   = null;
let foundUser    = null;
let sessions     = [];
let remoteConfig = null;

// ── UTILS ────────────────────────────────────────────────────

function sendMsg(msg) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, res => {
      if (chrome.runtime.lastError)
        reject(new Error(chrome.runtime.lastError.message));
      else
        resolve(res || {});
    });
  });
}

function getInitials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2);
}

function timeAgo(ts) {
  const d = Date.now() - ts, m = Math.floor(d / 60000);
  if (m < 1)  return 'baru saja';
  if (m < 60) return `${m} mnt lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}

function toast(text, type = 'inf', ms = 3000) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.className = `toast ${type} show`;
  setTimeout(() => el.classList.remove('show'), ms);
}

function note(id, text, type = 'err') {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.className = `note ${type} show`;
}

function clearNote(id) {
  const el = document.getElementById(id);
  if (el) el.className = 'note';
}

function setLoading(id, on, label = '') {
  const btn = document.getElementById(id);
  if (!btn) return;
  btn.disabled = on;
  if (on) btn.innerHTML = '<span class="spin"></span> Memproses...';
  else    btn.innerHTML = label;
}

function esc(s) {
  return String(s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

// ── SCREEN 1 · LOGIN ─────────────────────────────────────────

let detectedAccount = null;

function loginState(s) {
  ['detect-state','detected-account','manual-login'].forEach(id =>
    document.getElementById(id).classList.add('hidden'));
  if (s === 'detecting') document.getElementById('detect-state').classList.remove('hidden');
  else if (s === 'detected') document.getElementById('detected-account').classList.remove('hidden');
  else document.getElementById('manual-login').classList.remove('hidden');
}

function fillAccountCard(acc) {
  const first = (acc.name || acc.email).split(' ')[0];
  const picEl = document.getElementById('account-pic');
  if (acc.picture) {
    picEl.innerHTML = `<img src="${esc(acc.picture)}" alt="${esc(acc.name||'')}"
      onerror="this.parentElement.textContent='${getInitials(acc.name||acc.email)}'">`;
  } else {
    picEl.textContent = getInitials(acc.name || acc.email);
  }
  document.getElementById('account-name').textContent  = acc.name  || acc.email;
  document.getElementById('account-email').textContent = acc.email;
  document.getElementById('continue-name').textContent = first;
}

async function autoDetect() {
  loginState('detecting');
  clearNote('login-msg');
  try {
    const res = await sendMsg({ action: 'detectGoogleAccount' });
    if (res.success && res.account) {
      detectedAccount = res.account;
      fillAccountCard(res.account);
      loginState('detected');
    } else {
      loginState('manual');
    }
  } catch (_) {
    loginState('manual');
  }
}

async function doLogin(res) {
  if (res.success) {
    currentUser = res.user;
    if (!currentUser.username) showSetupScreen();
    else await enterMain();
  } else {
    loginState('manual');
    note('login-msg', res.error || 'Login gagal. Coba lagi.');
  }
}

document.getElementById('continue-btn').addEventListener('click', async () => {
  const btn = document.getElementById('continue-btn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> Memproses...';
  clearNote('login-msg');
  try {
    await doLogin(await sendMsg({ action: 'googleAutoLogin' }));
  } catch (e) {
    loginState('manual');
    note('login-msg', 'Error: ' + e.message);
  }
  btn.disabled = false;
  const n = (detectedAccount?.name || 'Anda').split(' ')[0];
  btn.innerHTML = `Lanjutkan sebagai <span id="continue-name">${esc(n)}</span>`;
});

document.getElementById('switch-btn').addEventListener('click', async () => {
  loginState('detecting');
  clearNote('login-msg');
  try {
    await doLogin(await sendMsg({ action: 'googleAutoLogin' }));
  } catch (e) {
    loginState('manual');
    note('login-msg', 'Login dibatalkan atau gagal.');
  }
});

document.getElementById('google-login-btn').addEventListener('click', async () => {
  const btn = document.getElementById('google-login-btn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> Memproses...';
  clearNote('login-msg');
  try {
    await doLogin(await sendMsg({ action: 'googleAutoLogin' }));
  } catch (e) {
    note('login-msg', 'Error: ' + e.message);
  }
  btn.disabled = false;
  btn.innerHTML = '<div class="google-icon"></div> Masuk dengan Google';
});

// ── SCREEN 2 · USERNAME SETUP ─────────────────────────────────

function showSetupScreen() {
  document.getElementById('setup-avatar').textContent =
    getInitials(currentUser.displayName || currentUser.email);
  document.getElementById('setup-name').textContent =
    currentUser.displayName || 'Selamat Datang!';
  document.getElementById('setup-email').textContent = currentUser.email;
  showScreen('username-screen');
}

document.getElementById('username-input').addEventListener('input', e => {
  const v = e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '');
  e.target.value = v;
  document.getElementById('username-preview').textContent = v ? `@${v}` : '';
  clearNote('username-msg');
});

document.getElementById('save-username-btn').addEventListener('click', async () => {
  const username = document.getElementById('username-input').value.trim();
  if (!username) { note('username-msg', 'Masukkan username terlebih dahulu.'); return; }
  setLoading('save-username-btn', true);
  try {
    const res = await sendMsg({ action: 'setUsername', username });
    if (res.success) {
      currentUser = res.user;
      toast(`Username @${username} tersimpan!`, 'ok');
      await enterMain();
    } else {
      note('username-msg', res.error || 'Gagal menyimpan username.');
    }
  } catch (e) {
    note('username-msg', 'Error: ' + e.message);
  }
  setLoading('save-username-btn', false, 'Simpan &amp; Lanjutkan');
});

// ── SCREEN 3 · MAIN ──────────────────────────────────────────

function fillHeader() {
  document.getElementById('header-avatar').textContent =
    getInitials(currentUser.displayName || currentUser.email);
  document.getElementById('header-name').textContent =
    currentUser.displayName || currentUser.email;
  document.getElementById('header-tag').textContent =
    currentUser.username ? `@${currentUser.username}` : currentUser.email;

  if (currentUser.email === 'petugasukur86@gmail.com') {
    document.body.classList.add('admin-mode');
  } else {
    document.body.classList.remove('admin-mode');
  }
}

// ── FAVORITES STATE ──────────────────────────────────────────
let contacts = [];

async function loadFavorites() {
  try {
    const res = await sendMsg({ action: 'getContacts' });
    contacts = res.contacts || [];
  } catch (_) { contacts = []; }
  renderFavorites();
}

function renderFavorites() {
  const row     = document.getElementById('fav-row');
  const section = document.getElementById('fav-section');
  if (!row) return;
  row.innerHTML = '';
  if (!contacts.length) { section.classList.add('hidden'); return; }
  section.classList.remove('hidden');

  contacts.forEach(c => {
    const chip = document.createElement('div');
    chip.className = 'fav-chip';
    chip.title = c.displayName || c.email;
    chip.innerHTML = `
      <div class="av av-34">${getInitials(c.displayName || c.email)}</div>
      <div class="fav-chip-name">${esc((c.username ? '@' + c.username : (c.displayName || c.email)).split(' ')[0])}</div>
      <button class="remove-fav" data-uid="${c.uid}" title="Hapus dari favorit">&#10005;</button>`;

    // Klik chip → isi foundUser langsung (tidak perlu search)
    chip.addEventListener('click', e => {
      if (e.target.classList.contains('remove-fav')) return;
      foundUser = c;
      document.getElementById('result-avatar').textContent = getInitials(c.displayName || c.email);
      document.getElementById('result-name').textContent   = c.displayName || c.email;
      document.getElementById('result-sub').textContent    = c.username ? `@${c.username}  ·  ${c.email}` : c.email;
      document.getElementById('star-btn').innerHTML        = '&#9733;';
      document.getElementById('star-btn').style.color     = '#f6c90e';
      document.getElementById('star-btn').dataset.saved   = '1';
      document.getElementById('user-result').classList.remove('hidden');
      clearNote('send-msg');
    });

    // X chip → hapus dari favorit
    chip.querySelector('.remove-fav').addEventListener('click', async e => {
      e.stopPropagation();
      await sendMsg({ action: 'removeContact', uid: c.uid }).catch(() => {});
      await loadFavorites();
      // Jika sedang ditampilkan user ini, reset star btn
      if (foundUser?.uid === c.uid) {
        document.getElementById('star-btn').innerHTML      = '&#9734;';
        document.getElementById('star-btn').style.color   = '';
        document.getElementById('star-btn').dataset.saved = '0';
      }
    });

    row.appendChild(chip);
  });
}

// ── RECENT CONTACTS STATE ────────────────────────────────────
let recentContacts = [];

async function loadRecents() {
  try {
    const res = await sendMsg({ action: 'getRecentContacts' });
    recentContacts = res.recentContacts || [];
  } catch (_) { recentContacts = []; }
  renderRecents();
}

function renderRecents() {
  const row     = document.getElementById('recent-row');
  const section = document.getElementById('recent-section');
  if (!row) return;
  row.innerHTML = '';
  if (!recentContacts.length) { section.classList.add('hidden'); return; }
  
  // Sembunyikan riwayat jika kontak sudah ada di favorit
  const favUids = new Set(contacts.map(c => c.uid));
  const filteredRecents = recentContacts.filter(c => !favUids.has(c.uid));
  
  if (!filteredRecents.length) { section.classList.add('hidden'); return; }
  
  section.classList.remove('hidden');

  filteredRecents.forEach(c => {
    const chip = document.createElement('div');
    chip.className = 'fav-chip';
    chip.title = c.displayName || c.email;
    chip.innerHTML = `
      <div class="av av-34" style="background:var(--s2); font-size:12px;">${getInitials(c.displayName || c.email)}</div>
      <div class="fav-chip-name">${esc((c.username ? '@' + c.username : (c.displayName || c.email)).split(' ')[0])}</div>
    `;

    chip.addEventListener('click', () => {
      foundUser = c;
      document.getElementById('result-avatar').textContent = getInitials(c.displayName || c.email);
      document.getElementById('result-name').textContent   = c.displayName || c.email;
      document.getElementById('result-sub').textContent    = c.username ? `@${c.username}  ·  ${c.email}` : c.email;
      document.getElementById('star-btn').innerHTML        = '&#9734;';
      document.getElementById('star-btn').style.color     = '';
      document.getElementById('star-btn').dataset.saved   = '0';
      document.getElementById('user-result').classList.remove('hidden');
      clearNote('send-msg');
    });

    row.appendChild(chip);
  });
}

async function enterMain() {
  fillHeader();
  applyModulesAndBanner();
  showScreen('main-screen');
  await loadTab();
  await loadFavorites();
  await loadRecents();
  await hydrateInboxFromCache();
}

// Logout
document.getElementById('logout-btn').addEventListener('click', async () => {
  stopRealtime();
  await sendMsg({ action: 'signOut' }).catch(() => {});
  currentUser = null; foundUser = null; sessions = []; contacts = []; recentContacts = [];
  document.getElementById('user-result').classList.add('hidden');
  document.getElementById('fav-section').classList.add('hidden');
  if (document.getElementById('recent-section')) document.getElementById('recent-section').classList.add('hidden');
  document.getElementById('target-query').value = '';
  showScreen('login-screen');
  autoDetect();
});

// ── REALTIME INBOX POLLING ────────────────────────────────────
let realtimeTimer = null;

function startRealtime() {
  if (realtimeTimer) return;
  const dot = document.getElementById('rt-dot');
  if (dot) dot.style.display = 'inline-block';
  realtimeTimer = setInterval(async () => {
    const prevCount = sessions.filter(s => s.status === 'pending').length;
    await loadInbox(false, true); // refresh tanpa spinner, paksa bypass cache
    const newCount = sessions.filter(s => s.status === 'pending').length;
    if (newCount > prevCount) {
      // ada akses baru masuk!
      toast(`${newCount - prevCount} akses baru masuk!`, 'ok', 3000);
    }
  }, 60000); // diubah ke 60 detik untuk menghemat kuota Firestore
}

function stopRealtime() {
  if (realtimeTimer) { clearInterval(realtimeTimer); realtimeTimer = null; }
  const dot = document.getElementById('rt-dot');
  if (dot) dot.style.display = 'none';
}

// Tab switching
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`${tab.dataset.tab}-panel`).classList.add('active');
    if (tab.dataset.tab === 'inbox') { loadInbox(true, false); startRealtime(); }
    else stopRealtime();
  });
});

// ── SEND PANEL ───────────────────────────────────────────────

async function loadTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab;
    const fav = document.getElementById('page-favicon');
    const dom = document.getElementById('page-domain');
    const url = document.getElementById('page-url');

    if (tab?.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('chrome-extension://')) {
      let domain = '';
      try { domain = new URL(tab.url).hostname; } catch (_) {}
      dom.textContent = domain || tab.title || 'Halaman ini';
      url.textContent = tab.url;
      if (tab.favIconUrl) fav.src = tab.favIconUrl;
    } else {
      dom.textContent = 'Halaman Internal Chrome';
      url.textContent = 'Akses tidak bisa dikirim dari halaman ini';
    }
  } catch (_) {
    document.getElementById('page-domain').textContent = 'Tidak dapat memuat tab';
  }
}

// Tombol "Hapus Cookie & Data Situs" untuk tab aktif
document.getElementById('clear-site-btn').addEventListener('click', async () => {
  if (!currentTab?.url || currentTab.url.startsWith('chrome://') || currentTab.url.startsWith('chrome-extension://')) {
    toast('Tidak bisa dihapus dari halaman internal.', 'err');
    return;
  }

  let origin;
  try { origin = new URL(currentTab.url).origin; } catch (_) {
    toast('URL tidak valid.', 'err');
    return;
  }

  const btn = document.getElementById('clear-site-btn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin dark" style="width:12px;height:12px;"></span>';

  try {
    const res = await sendMsg({ action: 'clearSiteData', origin });
    if (res.success) {
      toast(`Cookie & data ${new URL(origin).hostname} dihapus!`, 'ok');
      // Reload tab agar efek langsung terasa
      chrome.tabs.reload(currentTab.id);
    } else {
      toast(res.error || 'Gagal menghapus data.', 'err');
    }
  } catch (e) {
    toast('Error: ' + e.message, 'err');
  }

  btn.disabled = false;
  btn.innerHTML = '🗑️';
});

const searchBtn = document.getElementById('search-btn');

async function doSearch() {
  const q = document.getElementById('target-query').value.trim();
  if (!q) return;
  searchBtn.innerHTML = '<span class="spin"></span>';
  searchBtn.disabled  = true;
  document.getElementById('user-result').classList.add('hidden');
  clearNote('send-msg');
  foundUser = null;

  try {
    const res = await sendMsg({ action: 'findUser', query: q });
    if (res.success && res.user) {
      foundUser = res.user;
      document.getElementById('result-avatar').textContent =
        getInitials(res.user.displayName || res.user.email);
      document.getElementById('result-name').textContent =
        res.user.displayName || res.user.email;
      document.getElementById('result-sub').textContent =
        res.user.username ? `@${res.user.username}  ·  ${res.user.email}` : res.user.email;

      // Set bintang: kuning jika sudah favorit, kosong jika belum
      const starBtn = document.getElementById('star-btn');
      const isFav   = contacts.some(c => c.uid === res.user.uid);
      starBtn.innerHTML      = isFav ? '&#9733;' : '&#9734;';
      starBtn.style.color    = isFav ? '#f6c90e' : '';
      starBtn.dataset.saved  = isFav ? '1' : '0';

      document.getElementById('user-result').classList.remove('hidden');
    } else {
      note('send-msg', `Pengguna "${q}" tidak ditemukan.`);
    }
  } catch (e) {
    note('send-msg', 'Error: ' + e.message);
  }
  searchBtn.innerHTML = '&#128269;';
  searchBtn.disabled  = false;
}

searchBtn.addEventListener('click', doSearch);
document.getElementById('target-query').addEventListener('keydown', e => {
  if (e.key === 'Enter') doSearch();
});

// ⭐ Star button — simpan / hapus dari favorit
document.getElementById('star-btn').addEventListener('click', async () => {
  if (!foundUser) return;
  const starBtn = document.getElementById('star-btn');
  const isSaved = starBtn.dataset.saved === '1';

  if (isSaved) {
    // Hapus dari favorit
    await sendMsg({ action: 'removeContact', uid: foundUser.uid }).catch(() => {});
    starBtn.innerHTML     = '&#9734;';
    starBtn.style.color   = '';
    starBtn.dataset.saved = '0';
    toast('Dihapus dari favorit.', 'inf', 2000);
  } else {
    // Simpan ke favorit
    const contact = {
      uid: foundUser.uid, email: foundUser.email,
      displayName: foundUser.displayName || foundUser.email,
      username: foundUser.username || null
    };
    await sendMsg({ action: 'addContact', contact }).catch(() => {});
    starBtn.innerHTML     = '&#9733;';
    starBtn.style.color   = '#f6c90e';
    starBtn.dataset.saved = '1';
    toast('Disimpan ke favorit!', 'ok', 2000);
  }
  await loadFavorites();
});


document.getElementById('send-btn').addEventListener('click', async () => {
  if (!foundUser) return;

  if (!currentTab?.url || currentTab.url.startsWith('chrome://') || currentTab.url.startsWith('chrome-extension://')) {
    note('send-msg', 'Tidak bisa mengirim akses dari halaman internal Chrome.');
    return;
  }

  const label = foundUser.username ? `@${foundUser.username}` : foundUser.email;
  setLoading('send-btn', true);
  clearNote('send-msg');

  try {
    const res = await sendMsg({
      action: 'sendSession',
      targetQuery: foundUser.username || foundUser.email,
      tabUrl: currentTab.url
    });

    if (res.success) {
      toast(`Akses berhasil dikirim ke ${label}!`, 'ok', 4000);
      document.getElementById('user-result').classList.add('hidden');
      document.getElementById('target-query').value = '';
      foundUser = null;
      await loadRecents();
    } else {
      note('send-msg', res.error || 'Gagal mengirim akses.');
    }
  } catch (e) {
    note('send-msg', 'Error: ' + e.message);
  }

  setLoading('send-btn', false, '&#128228; Kirim Akses Sekarang');
});

// ── INBOX PANEL ──────────────────────────────────────────────

const INBOX_CACHE_KEY    = 'inboxCache';
const INBOX_CACHE_TTL_MS = 2 * 60 * 1000; // 2 menit

async function getInboxCache() {
  return new Promise(resolve => {
    chrome.storage.local.get([INBOX_CACHE_KEY], d => {
      const cache = d[INBOX_CACHE_KEY];
      if (
        cache &&
        currentUser?.uid &&
        cache.uid === currentUser.uid &&
        Array.isArray(cache.sessions) &&
        Date.now() - (cache.ts || 0) < INBOX_CACHE_TTL_MS
      ) {
        resolve(cache);
      } else {
        resolve(null);
      }
    });
  });
}

async function saveInboxCache(list) {
  if (!currentUser?.uid) return;
  return new Promise(resolve => {
    chrome.storage.local.set({
      [INBOX_CACHE_KEY]: { uid: currentUser.uid, ts: Date.now(), sessions: list }
    }, resolve);
  });
}

async function hydrateInboxFromCache() {
  const cache = await getInboxCache();
  if (cache) {
    sessions = cache.sessions;
    renderInbox();
  }
}

async function loadInbox(spinner = true, force = false) {
  const loadEl  = document.getElementById('inbox-loading');
  const listEl  = document.getElementById('sessions-list');
  const emptyEl = document.getElementById('empty-inbox');

  if (!force) {
    const cache = await getInboxCache();
    if (cache) {
      sessions = cache.sessions;
      if (loadEl) loadEl.classList.add('hidden');
      renderInbox();
      return;
    }
  }

  if (spinner) {
    if (loadEl)  loadEl.classList.remove('hidden');
    if (listEl)  listEl.innerHTML = '';
    if (emptyEl) emptyEl.classList.add('hidden');
  }
  try {
    const res = await sendMsg({ action: 'getIncomingSessions' });
    if (res.success === false) {
      throw new Error(res.error || 'Gagal memuat kotak masuk');
    }
    sessions = res.sessions || [];
    await saveInboxCache(sessions);
  } catch (e) {
    if (spinner) {
      sessions = [];
      toast('Koneksi bermasalah: ' + e.message, 'err', 3500);
    }
  } finally {
    if (loadEl) loadEl.classList.add('hidden');
  }
  renderInbox();
}

function renderInbox() {
  const list  = document.getElementById('sessions-list');
  const empty = document.getElementById('empty-inbox');
  const badge = document.getElementById('inbox-badge');
  if (!list) return;

  list.innerHTML = '';

  if (!sessions.length) {
    if (empty) empty.classList.remove('hidden');
    if (badge) badge.classList.add('hidden');
    return;
  }

  if (empty) empty.classList.add('hidden');

  // Hitung hanya akses pending untuk badge
  const pendingCount = sessions.filter(s => s.status === 'pending').length;
  if (badge) {
    if (pendingCount > 0) {
      badge.textContent = pendingCount;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  sessions.forEach(s => {
    const from   = s.fromUsername ? `@${esc(s.fromUsername)}` : esc(s.fromEmail);
    const isPending  = s.status === 'pending';
    const isAccepted = s.status === 'accepted';
    const isAdmin = currentUser && currentUser.email === 'petugasukur86@gmail.com';

    // Status badge
    const statusBadge = isPending
      ? `<span class="s-badge pending">Baru</span>`
      : isAccepted
        ? `<span class="s-badge accepted">&#10003; Dipakai</span>`
        : `<span class="s-badge rejected">&#10005; Ditolak</span>`;

    // Action buttons
    const actions = isPending
      ? `<div class="scard-actions">
          <button class="btn btn-green apply-btn"      data-id="${s.id}">&#10003; Terapkan</button>
          <button class="btn btn-red-ghost reject-btn" data-id="${s.id}">&#10005; Tolak</button>
        </div>`
      : `<div class="scard-actions reuse">
          <button class="btn btn-reuse reapply-btn" data-id="${s.id}">&#8635; Pakai Lagi</button>
        </div>`;

    const card = document.createElement('div');
    card.className = `scard${isPending ? '' : ' scard-done'}`;
    
    if (isAdmin) {
      const to = s.targetUsername ? `@${esc(s.targetUsername)}` : esc(s.targetEmail || s.originalTargetUid || '?');
      card.innerHTML = `
        <div class="at-header">
          <div class="at-id">SESI #${s.id.substring(0,8).toUpperCase()}</div>
          ${statusBadge}
        </div>
        <div class="at-body">
          <div class="at-route">
            <div class="at-node">
              <div class="av av-26">${getInitials(s.fromDisplayName || s.fromEmail)}</div>
              <div class="at-info">
                <div class="at-nm">${esc(s.fromDisplayName || s.fromEmail)}</div>
                <div class="at-em">${from}</div>
              </div>
            </div>
            <div class="at-path"></div>
            <div class="at-node">
              <div class="av av-26" style="background:var(--green);">${getInitials(s.targetEmail || '?')}</div>
              <div class="at-info">
                <div class="at-nm">${esc(s.targetEmail || '?')}</div>
                <div class="at-em">${to}</div>
              </div>
            </div>
          </div>
          <div class="at-meta-grid">
             <div class="at-meta-item">
                <span class="at-ml">DOMAIN AKSES</span>
                <span class="at-mv domain" title="${esc(s.domain)}">&#127760; ${esc(s.domain)}</span>
             </div>
             <div class="at-meta-item">
                <span class="at-ml">DIKIRIM PADA</span>
                <span class="at-mv">&#128336; ${timeAgo(s.timestamp)}</span>
             </div>
          </div>
        </div>
        ${actions}`;
    } else {
      card.innerHTML = `
        <div class="scard-meta">
          <div class="av av-26">${getInitials(s.fromDisplayName || s.fromEmail)}</div>
          <div class="scard-from">
            <div class="scard-nm">${esc(s.fromDisplayName || s.fromEmail)}</div>
            <div class="scard-tag">${from}</div>
          </div>
          <div class="scard-right">
            ${statusBadge}
            <div class="scard-time">${timeAgo(s.timestamp)}</div>
          </div>
        </div>
        <div class="scard-site">&#127760; ${esc(s.domain)}</div>
        ${actions}`;
    }
    list.appendChild(card);
  });

  list.querySelectorAll('.apply-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const session = sessions.find(s => s.id === id);
      if (!session) return;
      btn.disabled = true;
      btn.innerHTML = '<span class="spin"></span>';
      try {
        const res = await sendMsg({ action: 'applySession', session });
        if (res.success) {
          toast('Akses diterapkan!', 'ok');
          // Update status lokal tanpa hapus dari daftar
          const idx = sessions.findIndex(s => s.id === id);
          if (idx !== -1) sessions[idx].status = 'accepted';
          saveInboxCache(sessions);
          renderInbox();
          setTimeout(() => window.close(), 1200);
        } else {
          toast(res.error || 'Gagal menerapkan', 'err');
          btn.disabled = false;
          btn.innerHTML = '&#10003; Terapkan';
        }
      } catch (e) {
        toast('Error: ' + e.message, 'err');
        btn.disabled = false;
        btn.innerHTML = '&#10003; Terapkan';
      }
    });
  });

  list.querySelectorAll('.reject-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      btn.disabled = true;
      btn.innerHTML = '<span class="spin"></span>';
      try {
        await sendMsg({ action: 'rejectSession', sessionId: id });
        const idx = sessions.findIndex(s => s.id === id);
        if (idx !== -1) sessions[idx].status = 'rejected';
        saveInboxCache(sessions);
        renderInbox();
        toast('Akses ditolak.', 'inf');
      } catch (e) {
        toast('Gagal: ' + e.message, 'err');
        btn.disabled = false;
        btn.innerHTML = '&#10005; Tolak';
      }
    });
  });

  // Tombol "Pakai Lagi" — re-apply akses yang sudah pernah dipakai/ditolak
  list.querySelectorAll('.reapply-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id      = btn.dataset.id;
      const session = sessions.find(s => s.id === id);
      if (!session) return;

      btn.disabled = true;
      btn.innerHTML = '<span class="spin"></span>';

      try {
        const res = await sendMsg({ action: 'applySession', session });
        if (res.success) {
          toast('Akses diterapkan kembali!!', 'ok');
          const idx = sessions.findIndex(s => s.id === id);
          if (idx !== -1) sessions[idx].status = 'accepted';
          saveInboxCache(sessions);
          renderInbox();
          setTimeout(() => window.close(), 1200);
        } else {
          toast(res.error || 'Gagal menerapkan', 'err');
          btn.disabled = false;
          btn.innerHTML = '&#8635; Pakai Lagi';
        }
      } catch (e) {
        toast('Error: ' + e.message, 'err');
        btn.disabled = false;
        btn.innerHTML = '&#8635; Pakai Lagi';
      }
    });
  });
}


// Refresh button
document.getElementById('refresh-inbox-btn').addEventListener('click', async () => {
  const btn = document.getElementById('refresh-inbox-btn');
  btn.classList.add('spin-it');
  btn.disabled = true;
  await loadInbox(true, true);
  setTimeout(() => { btn.classList.remove('spin-it'); btn.disabled = false; }, 500);
});

// ── REMOTE CONTROL (Google Sheets) ───────────────────────────

function hasDisabledModule(cfg, moduleName) {
  const mods = cfg?.disabledModules || [];
  const aliases = {
    send: ['send', 'kirim'],
    inbox: ['inbox', 'kotak_masuk', 'kotakmasuk'],
    clear_site: ['clear_site', 'clear', 'hapus_data']
  };
  const targets = aliases[moduleName] || [moduleName];
  return targets.some(t => mods.includes(t));
}

function applyModulesAndBanner() {
  const cfg = remoteConfig || {};
  const sendDisabled  = hasDisabledModule(cfg, 'send');
  const inboxDisabled = hasDisabledModule(cfg, 'inbox');
  const clearDisabled = hasDisabledModule(cfg, 'clear_site');

  const sendTab   = document.querySelector('.tab[data-tab="send"]');
  const inboxTab  = document.querySelector('.tab[data-tab="inbox"]');
  const sendPanel = document.getElementById('send-panel');
  const inboxPanel= document.getElementById('inbox-panel');
  const clearBtn  = document.getElementById('clear-site-btn');
  const tabsWrap  = document.getElementById('main-tabs');
  const allDisEl  = document.getElementById('all-modules-disabled');

  if (clearBtn) clearBtn.classList.toggle('hidden', clearDisabled);
  if (sendTab)  sendTab.classList.toggle('hidden', sendDisabled);
  if (inboxTab) inboxTab.classList.toggle('hidden', inboxDisabled);

  if (sendDisabled && inboxDisabled) {
    stopRealtime();
    if (tabsWrap)   tabsWrap.classList.add('hidden');
    if (sendPanel)  sendPanel.classList.remove('active');
    if (inboxPanel) inboxPanel.classList.remove('active');
    if (allDisEl)   allDisEl.classList.remove('hidden');
  } else {
    if (tabsWrap) tabsWrap.classList.remove('hidden');
    if (allDisEl) allDisEl.classList.add('hidden');

    if (sendDisabled && sendPanel?.classList.contains('active')) {
      sendTab?.classList.remove('active');
      sendPanel.classList.remove('active');
      inboxTab?.classList.add('active');
      inboxPanel?.classList.add('active');
      loadInbox(true, false);
      startRealtime();
    } else if (inboxDisabled && inboxPanel?.classList.contains('active')) {
      stopRealtime();
      inboxTab?.classList.remove('active');
      inboxPanel.classList.remove('active');
      sendTab?.classList.add('active');
      sendPanel?.classList.add('active');
    }
  }

  // Announcement banner
  const banner = document.getElementById('rc-banner');
  if (banner) {
    if (cfg.notifMessage) {
      chrome.storage.local.get(['rcDismissedNotifId'], ({ rcDismissedNotifId }) => {
        if (cfg.notifId && rcDismissedNotifId === cfg.notifId) {
          banner.classList.add('hidden');
          return;
        }
        banner.className = `rc-banner ${cfg.notifType || 'info'}`;
        document.getElementById('rc-banner-title').textContent = cfg.notifTitle || 'Pengumuman Admin';
        document.getElementById('rc-banner-msg').textContent   = cfg.notifMessage;
        const linkBtn = document.getElementById('rc-banner-link');
        if (linkBtn) {
          if (cfg.notifLink) {
            linkBtn.classList.remove('hidden');
            linkBtn.dataset.url = cfg.notifLink;
          } else {
            linkBtn.classList.add('hidden');
            delete linkBtn.dataset.url;
          }
        }
        banner.classList.remove('hidden');
      });
    } else {
      banner.classList.add('hidden');
    }
  }
}

async function applyRemoteControl(force = false) {
  try {
    const res = await sendMsg({ action: 'getRemoteControl', force });
    remoteConfig = res.config || null;

    if (res.allowed === false) {
      stopRealtime();
      document.getElementById('lock-icon').textContent    = res.reason === 'outdated' ? '⬆️' : '🔒';
      document.getElementById('lock-title').textContent   = res.lockTitle || 'Ekstensi Dinonaktifkan';
      document.getElementById('lock-message').textContent = res.lockMessage || 'Ekstensi sedang dinonaktifkan sementara oleh Admin.';
      const minVerText = remoteConfig?.minVersion ? ` · Min: v${remoteConfig.minVersion}` : '';
      document.getElementById('lock-version').textContent = `Versi terpasang: v${res.currentVersion || '2.0.0'}${minVerText}`;
      showScreen('lock-screen');
      return false;
    }

    return true;
  } catch (_) {
    return true;
  }
}

document.getElementById('rc-banner-close')?.addEventListener('click', () => {
  const banner = document.getElementById('rc-banner');
  if (banner) banner.classList.add('hidden');
  if (remoteConfig?.notifId) {
    chrome.storage.local.set({ rcDismissedNotifId: remoteConfig.notifId });
  }
});

document.getElementById('rc-banner-link')?.addEventListener('click', e => {
  const url = e.currentTarget?.dataset?.url;
  if (url) chrome.tabs.create({ url });
});

async function bootstrapApp() {
  const allowed = await applyRemoteControl(false);
  if (!allowed) return;

  try {
    const res = await sendMsg({ action: 'getAuthState' });
    if (res.user) {
      currentUser = res.user;
      if (!currentUser.username) showSetupScreen();
      else await enterMain();
    } else {
      showScreen('login-screen');
      autoDetect();
    }
  } catch (_) {
    showScreen('login-screen');
    autoDetect();
  }
}

document.getElementById('lock-retry-btn')?.addEventListener('click', async () => {
  setLoading('lock-retry-btn', true);
  const allowed = await applyRemoteControl(true);
  setLoading('lock-retry-btn', false, '↻ Cek Ulang Status');
  if (allowed) {
    await bootstrapApp();
  } else {
    toast('Masih terkunci oleh pengaturan Admin.', 'err', 2500);
  }
});

// ── INIT ─────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', bootstrapApp);

