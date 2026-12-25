// ============================================================================
// LOGIKA ANTARMUKA & PROSES WMS LOGISTIK (js/app.js)
// ============================================================================
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toSafeNumber(value, fallback = 0, min = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return num < min ? min : num;
}

const SESSION_USER_KEY = 'wms_map_tcm_session_user';
const SESSION_PAGE_KEY = 'wms_map_tcm_active_page';
const SETTING_ACCOUNTS_STORAGE_KEY = 'wms_map_tcm_accounts_v1';
const SETTING_ROLES_STORAGE_KEY = 'wms_map_tcm_roles_v1';
const DEFAULT_ROLE_LIST = ['SUPERVISOR', 'ADMIN', 'PITSTOP', 'PART RPL', 'MEKANIK'];
const MASTER_VISIBLE_LIMIT = 12;

let currentUser = null;
let activePageId = 'dashboard';
let alertViewMode = 'REORDER_OVER';
let masterCache = [];
let dashboardCache = null;
let dailyStockCache = null;
let cartItems = [];
let soItems = [];
let recapCache = [];
let settingAccountsCache = [];
let pendingTrxSummary = null;
let trxSummaryModalInstance = null;
let printPreviewModalInstance = null;
let editMasterModalInstance = null;
let katalogDetailModalInstance = null;
let barcodeScannerModalInstance = null;
let barcodeScanTarget = null;
let html5QrScannerInstance = null;
let nativeScannerStream = null;
let nativeScannerRafId = null;

let addMasterNewPhotos = [];
let editMasterExistingUrls = [];
let editMasterNewPhotos = [];

function getDefaultKepadaSafe() {
  return (typeof APP_CONFIG !== 'undefined' && APP_CONFIG && APP_CONFIG.DEFAULT_KEPADA)
    ? APP_CONFIG.DEFAULT_KEPADA
    : 'TCM - Melak/MAP81';
}

function isPitStopRole(user) {
  const u = user || currentUser || loadSessionUser();
  const roleStr = String((u && u.role) || '').trim().toUpperCase();
  return ['PIT', 'PITSTOP', 'PIT_STOP', 'GUDANG_TAMBANG', 'TAMBANG', 'PIT_TEAM'].includes(roleStr);
}

function isRplRole(user) {
  const u = user || currentUser || loadSessionUser();
  const roleStr = String((u && u.role) || '').trim().toUpperCase();
  return ['PART RPL', 'PART_RPL', 'RPL', 'MEKANIK', 'MECHANIC'].includes(roleStr);
}

function isSupervisorRole(user) {
  const u = user || currentUser || loadSessionUser();
  const roleStr = String((u && u.role) || '').trim().toUpperCase();
  return ['SUPERVISOR', 'SPV'].includes(roleStr);
}

function getStatusBarang_(item) {
  return String((item && item.statusBarang) || '').toUpperCase() === 'RPL' ? 'RPL' : 'STOCK';
}
function statusBadge_(status) {
  return status === 'RPL' ? '<span class="badge badge-rpl">RPL</span>' : '<span class="badge badge-stock">STOCK</span>';
}
function findMasterByPn_(partNumber) {
  const pn = String(partNumber || '').trim().toUpperCase();
  return masterCache.find(m => String(m.partNumber || '').trim().toUpperCase() === pn);
}
function getStockOnlyList_() { return masterCache.filter(m => getStatusBarang_(m) === 'STOCK'); }
function getRplOnlyList_() { return masterCache.filter(m => getStatusBarang_(m) === 'RPL'); }

function getPitStockValue_(item) {
  if (!item) return 0;
  const candidates = [
    item.stockTambang, item.stokTambang, item.stockPitstop, item.stokPitstop,
    item.stockMutasi, item.stokMutasi, item.pitStop, item.pitstop
  ];
  for (const val of candidates) {
    if (val !== undefined && val !== null && val !== '') {
      const num = Number(val);
      if (!Number.isNaN(num)) return num;
    }
  }
  return 0;
}

function getTotalStockValue_(item) {
  if (!item) return 0;
  const raw = item.stock !== undefined ? item.stock : (item.stok !== undefined ? item.stok : item.total);
  const num = Number(raw);
  return Number.isNaN(num) ? 0 : num;
}

function getIndukStockValue_(item) {
  if (!item) return 0;
  const candidates = [item.stockGudangInduk, item.stokGudangInduk, item.warehouse, item.stockWarehouse];
  for (const val of candidates) {
    if (val !== undefined && val !== null && val !== '') {
      const num = Number(val);
      if (!Number.isNaN(num)) return num;
    }
  }
  return Math.max(0, getTotalStockValue_(item) - getPitStockValue_(item));
}

function isItemInPitstop_(item) {
  const pitStock = getPitStockValue_(item);
  const totalStock = getTotalStockValue_(item);
  if (pitStock > 0) return true;
  const loc = String((item && item.lokasi) || '').toUpperCase();
  return totalStock > 0 && (loc.includes('PIT') || loc.includes('TAMBANG'));
}

function toggleMobileSidebar(forceState) {
  const sidebar = document.getElementById('sidebarCol');
  const backdrop = document.getElementById('sidebarBackdrop');
  if (!sidebar || !backdrop) return;
  const shouldOpen = typeof forceState === 'boolean' ? forceState : !sidebar.classList.contains('mobile-open');
  sidebar.classList.toggle('mobile-open', shouldOpen);
  backdrop.classList.toggle('show', shouldOpen);
}

function syncBottomNav(pageId) {
  document.querySelectorAll('#mobileBottomNav .bottom-nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-nav') === pageId);
  });
}

function applyRolePermissions(user) {
  const pitOnly = isPitStopRole(user);
  const rplOnly = isRplRole(user);
  const supervisor = isSupervisorRole(user);
  const roleLabel = String((user && user.role) || (rplOnly ? 'PART RPL' : (pitOnly ? 'PITSTOP' : 'ADMIN'))).toUpperCase();

  const roleBadge = document.getElementById('roleBadge');
  if (roleBadge) roleBadge.innerText = roleLabel;
  const mobileRoleBadge = document.getElementById('mobileRoleBadge');
  if (mobileRoleBadge) mobileRoleBadge.innerText = roleLabel;
  const mobileSub = document.getElementById('mobileRoleSubtitle');
  if (mobileSub) {
    mobileSub.innerText = rplOnly ? 'Workspace RPL • Site TCM' : (pitOnly ? 'Pitstop Tambang • Site TCM' : 'Gudang Induk • Site TCM');
  }

  const dashNote = document.getElementById('dashboardRoleNote');
  if (dashNote) {
    dashNote.innerText = pitOnly
      ? 'Mode Pitstop Tambang: Pemakaian Part Unit, Katalog Mutasi Pitstop, dan Stock Opname'
      : 'Ringkasan stok & pergerakan barang PT Mitra Alam Persada';
  }

  const visibleForPit = ['katalog', 'kasir', 'opname'];
  const allMenuIds = ['dashboard', 'dailystock', 'kasir', 'master', 'katalog', 'rpl', 'totalfisik', 'alert', 'opname', 'recap', 'setting'];
  const rplNavGroup = document.getElementById('rplRoleNavGroup');

  if (rplOnly) {
    allMenuIds.forEach(id => document.getElementById('menu-' + id)?.classList.add('d-none'));
    rplNavGroup?.classList.remove('d-none');
    document.querySelectorAll('#mobileBottomNav .bottom-nav-item').forEach(btn => {
      btn.classList.toggle('d-none', btn.getAttribute('data-nav') !== 'katalog');
    });
  } else {
    rplNavGroup?.classList.add('d-none');
    allMenuIds.forEach(id => {
      const menuEl = document.getElementById('menu-' + id);
      if (!menuEl) return;
      if (id === 'setting') menuEl.classList.toggle('d-none', !supervisor);
      else if (pitOnly) menuEl.classList.toggle('d-none', !visibleForPit.includes(id));
      else menuEl.classList.remove('d-none');
    });

    document.querySelectorAll('#mobileBottomNav .bottom-nav-item').forEach(btn => {
      const navKey = btn.getAttribute('data-nav');
      if (pitOnly) btn.classList.toggle('d-none', !visibleForPit.includes(navKey));
      else btn.classList.remove('d-none');
    });
  }

  const menuKasirSpan = document.querySelector('#menu-kasir span');
  const menuKatalogSpan = document.querySelector('#menu-katalog span');
  if (menuKasirSpan) menuKasirSpan.innerText = pitOnly ? 'Keluar Part Unit' : 'Transaksi / Kasir';
  if (menuKatalogSpan) menuKatalogSpan.innerText = pitOnly ? 'Katalog Pitstop' : 'Katalog Barang Stock';

  const katalogTitle = document.getElementById('katalogPageTitle');
  const katalogSub = document.getElementById('katalogPageSubtitle');
  if (katalogTitle && katalogSub) {
    katalogTitle.innerText = pitOnly ? 'Katalog Barang Pitstop Tambang (Hasil Mutasi)' : 'Katalog Barang Stock';
    katalogSub.innerText = pitOnly
      ? 'Barang yang sudah dimutasi ke Pitstop • Pengeluaran part akan memotong stok total & tercatat di sistem utama'
      : 'Cari barang, cek stok, dan lihat foto sparepart';
  }

  const kasirTitle = document.getElementById('kasirPageTitle');
  const kasirSub = document.getElementById('kasirPageSubtitle');
  const trxTipe = document.getElementById('trxTipe');
  const trxKepada = document.getElementById('trxKepada');

  if (pitOnly) {
    if (kasirTitle) kasirTitle.innerText = 'Transaksi Keluar Pemakaian Part Unit — Pitstop Tambang';
    if (kasirSub) kasirSub.innerText = 'Khusus pengeluaran part ke unit tambang • Mengurangi stok total & tercatat otomatis di histori sistem utama';
    if (trxTipe) {
      trxTipe.innerHTML = '<option value="PIT_OUT">KELUAR PEMAKAIAN UNIT (POTONG STOK &amp; CATAT KE SISTEM UTAMA)</option>';
      trxTipe.value = 'PIT_OUT';
    }
    if (trxKepada && !trxKepada.value.trim()) trxKepada.placeholder = 'Wajib isi No. Lambung / Unit (Contoh: HD465-05, PC500-02)';
  } else {
    if (kasirTitle) kasirTitle.innerText = 'Transaksi Barang Masuk / Keluar / Mutasi (Kasir)';
    if (kasirSub) kasirSub.innerText = 'Kelola keluar/masuk barang dan cetak form Barang Keluar';
    if (trxTipe && trxTipe.options.length === 1) {
      trxTipe.innerHTML = `
        <option value="OUT">BARANG KELUAR (OUT / ISSUE)</option>
        <option value="IN">BARANG MASUK (IN / RECEIVING)</option>
        <option value="MUTASI">MUTASI KE WORKSHOP TAMBANG (STOK UTAMA TETAP)</option>
        <option value="PAKAI_MUTASI">PEMAKAIAN UNIT DARI MUTASI TAMBANG (POTONG STOK)</option>
      `;
    }
    if (trxKepada) trxKepada.placeholder = 'Contoh: TCM - Melak / Gudang Tambang';
  }

  document.getElementById('trxJenisWrap')?.classList.toggle('d-none', pitOnly);

  const opnameTitle = document.getElementById('opnamePageTitle');
  const opnameSub = document.getElementById('opnamePageSubtitle');
  const soSistemHeader = document.getElementById('soSistemHeader');
  const soModeEl = document.getElementById('soMode');
  if (pitOnly) {
    if (opnameTitle) opnameTitle.innerText = 'Stock Opname Pitstop Tambang';
    if (opnameSub) opnameSub.innerText = 'Pengecekan & penyesuaian bila stok fisik Pitstop berbeda dengan stok sistem';
    if (soSistemHeader) soSistemHeader.innerText = 'Stok Sistem Pitstop';
    if (soModeEl) {
      soModeEl.innerHTML = '<option value="PIT_BALANCE">PIT BALANCE - Penyesuaian Stok Pitstop</option>';
      soModeEl.value = 'PIT_BALANCE';
    }
  } else {
    if (opnameTitle) opnameTitle.innerText = 'Stock Opname & Berita Acara';
    if (opnameSub) opnameSub.innerText = 'Hitung fisik barang dan sesuaikan selisih stok';
    if (soSistemHeader) soSistemHeader.innerText = 'Stock Sistem';
    if (soModeEl && soModeEl.options.length === 1) {
      soModeEl.innerHTML = `
        <option value="FULL">FULL - Gudang Induk</option>
        <option value="PIT_BALANCE">PIT BALANCE - Gudang Tambang</option>
      `;
    }
  }
}

function showAppError(err) {
  const msg = (err && err.message) ? err.message : String(err || 'Terjadi kesalahan sistem.');
  alert('Error Sistem: ' + msg);
}

function formatLocalDateInput(dateObj) {
  const d = dateObj instanceof Date ? dateObj : new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function saveSessionUser(user) {
  try {
    if (user) sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(user));
    else sessionStorage.removeItem(SESSION_USER_KEY);
  } catch (e) {}
}

function loadSessionUser() {
  try {
    const raw = sessionStorage.getItem(SESSION_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveActivePage(pageId) {
  activePageId = pageId || 'dashboard';
  try { sessionStorage.setItem(SESSION_PAGE_KEY, activePageId); } catch (e) {}
}

function loadSavedPage() {
  try { return sessionStorage.getItem(SESSION_PAGE_KEY) || 'dashboard'; } catch (e) { return 'dashboard'; }
}

function registerBackToDashboardReload_() {
  try {
    if (!window.history.state || !window.history.state.wmsGuard) {
      window.history.replaceState({ wmsGuard: true, page: 'dashboard' }, '', window.location.href);
      window.history.pushState({ wmsGuard: true, page: 'app' }, '', window.location.href);
    }
  } catch (e) {}

  window.addEventListener('popstate', function() {
    const activeUser = currentUser || loadSessionUser();
    if (!activeUser) return;
    stopBarcodeScanner();
    if (isRplRole(activeUser)) {
      switchPage('rpl', null, true);
    } else if (!isPitStopRole(activeUser)) {
      switchPage('dashboard', null, true);
      refreshDashboard();
      loadMasterCache();
    } else {
      switchPage('katalog', null, true);
      loadMasterCache();
    }
    try { window.history.pushState({ wmsGuard: true, page: 'app' }, '', window.location.href); } catch (e) {}
  });
}

function activateMainAppUI(user, targetPage) {
  currentUser = user;
  applyRolePermissions(currentUser);
  const userDisp = document.getElementById('userDisplay');
  if (userDisp) userDisp.innerText = currentUser.nama || currentUser.username || 'User';
  loadSidebarPhoto_();
  document.getElementById('loginSection').classList.add('d-none');
  document.getElementById('mainApp').classList.remove('d-none');

  const rplOnly = isRplRole(currentUser);
  const pitOnly = isPitStopRole(currentUser);
  const supervisor = isSupervisorRole(currentUser);
  let pageToShow = targetPage || loadSavedPage() || (rplOnly ? 'rpl' : (pitOnly ? 'katalog' : 'dashboard'));
  if (rplOnly && !['rpl', 'rpl_dashboard', 'rpl_cart'].includes(pageToShow)) pageToShow = 'rpl';
  if (pitOnly && !['katalog', 'kasir', 'opname'].includes(pageToShow)) pageToShow = 'katalog';
  if (pageToShow === 'setting' && !supervisor) pageToShow = rplOnly ? 'rpl' : (pitOnly ? 'katalog' : 'dashboard');

  const navEl = document.querySelector(`.nav-link-custom[onclick*="'${pageToShow}'"]`);
  switchPage(pageToShow, navEl || null, true);
  initAppData();
}

document.addEventListener('DOMContentLoaded', function() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  registerBackToDashboardReload_();
  renderMasterPhotoDrafts('add');
  const scannerModalEl = document.getElementById('barcodeScannerModal');
  if (scannerModalEl) scannerModalEl.addEventListener('hidden.bs.modal', stopBarcodeScanner);
  const savedUser = loadSessionUser();
  if (savedUser && (savedUser.nama || savedUser.username)) activateMainAppUI(savedUser, loadSavedPage());
});

// ============================================================================
// MENU SETTING AKUN & ROLE (KHUSUS SUPERVISOR - SINKRON SUPABASE app_users)
// ============================================================================
function loadRoleList() {
  let roles = DEFAULT_ROLE_LIST.slice();
  try {
    const raw = localStorage.getItem(SETTING_ROLES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        roles = parsed.map(r => String(r || '').trim().toUpperCase()).filter(Boolean);
      }
    }
  } catch (e) {}

  settingAccountsCache.forEach(acc => {
    const r = String(acc.role || '').trim().toUpperCase();
    if (r && !roles.includes(r)) roles.push(r);
  });

  return Array.from(new Set(roles));
}

function saveRoleList(roles) {
  const clean = Array.from(new Set((roles || []).map(r => String(r || '').trim().toUpperCase()).filter(Boolean)));
  try { localStorage.setItem(SETTING_ROLES_STORAGE_KEY, JSON.stringify(clean)); } catch (e) {}
  syncRoleSelectOptions(clean);
  renderRoleChips(clean);
}

function syncRoleSelectOptions(roles) {
  const selectEl = document.getElementById('setAccRole');
  if (!selectEl) return;
  const currentVal = String(selectEl.value || 'ADMIN').toUpperCase();
  const list = roles || loadRoleList();
  selectEl.innerHTML = list.map(r => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('');
  if (list.includes(currentVal)) selectEl.value = currentVal;
}

function renderRoleChips(roles) {
  const wrap = document.getElementById('settingRoleChips');
  if (!wrap) return;
  const list = roles || loadRoleList();
  const counts = {};
  settingAccountsCache.forEach(acc => {
    const r = String(acc.role || '').trim().toUpperCase();
    counts[r] = (counts[r] || 0) + 1;
  });

  wrap.innerHTML = list.map(role => `
    <span class="badge rounded-pill bg-light text-dark border px-3 py-2">
      <strong>${escapeHtml(role)}</strong>
      <span class="text-muted ms-1">(${counts[role] || 0} akun)</span>
    </span>
  `).join('');
}

function addCustomRoleOption() {
  if (!isSupervisorRole(currentUser)) return alert('Akses ditolak: hanya Supervisor yang bisa menambah role.');
  const input = document.getElementById('newRoleNameInput');
  const val = String(input?.value || '').trim().toUpperCase();
  if (!val) return alert('Masukkan nama role terlebih dahulu.');
  const next = loadRoleList();
  if (!next.includes(val)) next.push(val);
  saveRoleList(next);
  renderSettingAccountsTable();
  if (input) input.value = '';
}

function loadSettingAccounts() {
  try {
    const raw = localStorage.getItem(SETTING_ACCOUNTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        settingAccountsCache = parsed;
        return settingAccountsCache;
      }
    }
  } catch (e) {}
  settingAccountsCache = [];
  return settingAccountsCache;
}

function saveSettingAccountsToStorage(list) {
  settingAccountsCache = Array.isArray(list) ? list : [];
  try { localStorage.setItem(SETTING_ACCOUNTS_STORAGE_KEY, JSON.stringify(settingAccountsCache)); } catch (e) {}
}

async function refreshSettingAccountsFromDb() {
  if (!window.WmsDb || typeof window.WmsDb.getAccountSettings !== 'function') {
    renderSettingAccountsTable();
    return;
  }

  try {
    const remote = await window.WmsDb.getAccountSettings();
    saveSettingAccountsToStorage(Array.isArray(remote) ? remote : []);
  } catch (err) {
    showAppError(err);
  }

  await refreshAccountPhotos_();
  renderSettingAccountsTable();
}

function renderSettingAccountsTable() {
  const tbody = document.getElementById('settingAccountTableBody');
  if (!tbody) return;

  const list = settingAccountsCache.length ? settingAccountsCache : loadSettingAccounts();
  const roles = loadRoleList();
  syncRoleSelectOptions(roles);
  renderRoleChips(roles);

  tbody.innerHTML = list.length
    ? list.map((acc, idx) => {
        const currentRole = String(acc.role || 'ADMIN').toUpperCase();
        const roleOptions = Array.from(new Set([currentRole, ...roles]))
          .map(r => `<option value="${escapeHtml(r)}" ${r === currentRole ? 'selected' : ''}>${escapeHtml(r)}</option>`)
          .join('');
        return `
          <tr>
            <td class="fw-semibold"><div class="d-flex align-items-center gap-2"><span class="account-photo">${accountPhotoHtml_(acc.username)}</span><span>${escapeHtml(acc.nama || '')}</span></div></td>
            <td>${escapeHtml(acc.username || '')}</td>
            <td>
              <select class="form-select form-select-sm" style="min-width:135px" onchange="inlineUpdateAccountRole(${idx}, this.value)">
                ${roleOptions}
              </select>
            </td>
            <td class="text-center text-nowrap">
              <button type="button" class="btn btn-sm btn-outline-primary py-0 px-2" title="Edit Akun" onclick="editSettingAccount(${idx})"><i class="bi bi-pencil"></i></button>
              <button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" title="Hapus Akun" onclick="deleteSettingAccount(${idx})"><i class="bi bi-trash"></i></button>
            </td>
          </tr>
        `;
      }).join('')
    : '<tr><td colspan="4" class="text-center text-muted py-3">Belum ada akun terdaftar di Supabase.</td></tr>';
}

async function inlineUpdateAccountRole(index, newRole) {
  if (!isSupervisorRole(currentUser)) return alert('Akses ditolak: hanya Supervisor yang bisa mengubah role.');
  const acc = settingAccountsCache[index];
  if (!acc) return;

  const roleUpper = String(newRole || '').trim().toUpperCase();

  try {
    const apiRes = await window.WmsDb.saveAccountSetting({
      id: acc.id || null,
      nama: acc.nama,
      username: acc.username,
      role: roleUpper
    });
    if (apiRes && apiRes.success === false) {
      await refreshSettingAccountsFromDb();
      return alert(apiRes.message || 'Gagal memperbarui role di Supabase.');
    }
    saveRoleList([...loadRoleList(), roleUpper]);
    await refreshSettingAccountsFromDb();
  } catch (err) {
    await refreshSettingAccountsFromDb();
    showAppError(err);
  }
}

// ===== Foto akun =====
let accountPhotoMap = {};
let accountPhotoDraft = null; // null = tidak diubah, '' = hapus, data URL = foto baru

function photoKey_(username) { return String(username || '').trim().toLowerCase(); }

function showPhotoIn_(elementId, src) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.innerHTML = '';
  if (src) {
    const img = document.createElement('img');
    img.src = src; img.alt = 'Foto akun';
    el.appendChild(img);
  } else {
    el.innerHTML = '<i class="bi bi-person-fill"></i>';
  }
}

function accountPhotoHtml_(username) {
  const src = accountPhotoMap[photoKey_(username)];
  return src ? `<img src="${escapeHtml(src)}" alt="">` : '<i class="bi bi-person-fill"></i>';
}

async function loadSidebarPhoto_() {
  const key = photoKey_(currentUser?.username);
  showPhotoIn_('sidebarAvatar', '');
  if (!key || !window.WmsDb?.getUserPhotos) return;
  try {
    const map = await window.WmsDb.getUserPhotos(key);
    if (photoKey_(currentUser?.username) === key) showPhotoIn_('sidebarAvatar', map[key] || '');
  } catch (e) {}
}

async function refreshAccountPhotos_() {
  try { accountPhotoMap = await window.WmsDb.getUserPhotos(); } catch (e) { accountPhotoMap = {}; }
}

function showPhotoDraft_(src) {
  showPhotoIn_('setAccFotoPreview', src);
  document.getElementById('btnRemoveAccFoto')?.classList.toggle('d-none', !src);
}

// Foto dipotong persegi 256px agar ringan
function resizeAccountPhoto_(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const size = 256, side = Math.min(img.width, img.height);
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('File foto tidak bisa dibaca. Gunakan JPG atau PNG.')); };
    img.src = url;
  });
}

async function handleAccountPhotoSelected(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  try {
    accountPhotoDraft = await resizeAccountPhoto_(file);
    showPhotoDraft_(accountPhotoDraft);
  } catch (err) {
    event.target.value = '';
    alert(err.message);
  }
}

function removeAccountPhoto() {
  accountPhotoDraft = '';
  const input = document.getElementById('setAccFoto');
  if (input) input.value = '';
  showPhotoDraft_('');
}

async function saveAccountPhotoDraft_(username) {
  if (accountPhotoDraft === null) return;
  if (accountPhotoDraft) await window.WmsDb.saveUserPhoto(username, accountPhotoDraft);
  else await window.WmsDb.deleteUserPhoto(username);
  if (photoKey_(username) === photoKey_(currentUser?.username)) showPhotoIn_('sidebarAvatar', accountPhotoDraft);
}

function resetSettingAccountForm() {
  const form = document.getElementById('formSettingAccount');
  if (form) form.reset();
  accountPhotoDraft = null;
  showPhotoDraft_('');
}

function editSettingAccount(index) {
  if (!isSupervisorRole(currentUser)) return alert('Akses ditolak: menu Setting hanya untuk Supervisor.');
  const acc = settingAccountsCache[index];
  if (!acc) return;
  syncRoleSelectOptions(loadRoleList());
  document.getElementById('setAccNama').value = acc.nama || '';
  document.getElementById('setAccUsername').value = acc.username || '';
  document.getElementById('setAccPassword').value = '';
  document.getElementById('setAccRole').value = String(acc.role || 'ADMIN').toUpperCase();
  accountPhotoDraft = null;
  const fotoInput = document.getElementById('setAccFoto');
  if (fotoInput) fotoInput.value = '';
  showPhotoDraft_(accountPhotoMap[photoKey_(acc.username)] || '');
}

async function deleteSettingAccount(index) {
  if (!isSupervisorRole(currentUser)) return alert('Akses ditolak: menu Setting hanya untuk Supervisor.');
  const acc = settingAccountsCache[index];
  if (!acc) return;
  if (!confirm(`Hapus akun "${acc.username}" dari Supabase?`)) return;

  try {
    const apiRes = await window.WmsDb.deleteAccountSetting({ id: acc.id || null, username: acc.username });
    if (apiRes && apiRes.success === false) {
      return alert(apiRes.message || 'Gagal menghapus akun di Supabase.');
    }
    await window.WmsDb.deleteUserPhoto(acc.username);
    await refreshSettingAccountsFromDb();
  } catch (err) {
    showAppError(err);
  }
}

async function handleSaveSettingAccount(e) {
  e.preventDefault();
  if (!isSupervisorRole(currentUser)) return alert('Akses ditolak: hanya role Supervisor yang dapat mengubah Setting akun/role.');

  const nama = String(document.getElementById('setAccNama')?.value || '').trim();
  const username = String(document.getElementById('setAccUsername')?.value || '').trim();
  const password = String(document.getElementById('setAccPassword')?.value || '');
  const role = String(document.getElementById('setAccRole')?.value || 'ADMIN').trim().toUpperCase();

  if (!nama || !username || !role) return alert('Nama, Username, dan Role wajib diisi.');

  const existing = settingAccountsCache.find(
    a => String(a.username || '').toLowerCase() === username.toLowerCase()
  );
  if (!existing && !password) {
    return alert('Password wajib diisi untuk akun baru.');
  }

  const btn = document.getElementById('btnSaveSettingAccount');
  if (btn) { btn.disabled = true; btn.innerText = 'Menyimpan...'; }

  try {
    const apiRes = await window.WmsDb.saveAccountSetting({
      id: existing ? existing.id : null,
      nama,
      username,
      password,
      role
    });
    if (!apiRes || apiRes.success === false) {
      return alert((apiRes && apiRes.message) || 'Gagal menyimpan ke Supabase.');
    }

    saveRoleList([...loadRoleList(), role]);
    let photoError = '';
    try { await saveAccountPhotoDraft_(username); } catch (e) { photoError = e.message; }
    await refreshSettingAccountsFromDb();
    resetSettingAccountForm();
    if (photoError) return alert('Akun tersimpan, tetapi ' + photoError);
    alert(apiRes.message || 'Data akun & role berhasil disimpan ke Supabase.');
  } catch (err) {
    showAppError(err);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="bi bi-check-circle me-1"></i> Simpan Akun'; }
  }
}

// ============================================================================
// SCAN BARCODE / QR
// ============================================================================
let zxingCodeReaderInstance = null;
let zxingScanTimerId = null;
let zxingDecodeBusy = false;

function setBarcodeStatus(msg) {
  const el = document.getElementById('barcodeScannerStatus');
  if (el) el.innerText = msg;
}

function handleScannedCode(decodedText) {
  const cleanCode = String(decodedText || '').trim().toUpperCase();
  if (!cleanCode) return;

  const target = barcodeScanTarget;
  stopBarcodeScanner();
  if (barcodeScannerModalInstance) barcodeScannerModalInstance.hide();

  if (target === 'kasir') {
    const inputEl = document.getElementById('kasirSearchInput');
    if (inputEl) inputEl.value = cleanCode;
    if (typeof addPartByExactCode === 'function') addPartByExactCode();
  } else if (target === 'opname') {
    const inputEl = document.getElementById('soSearchInput');
    if (inputEl) inputEl.value = cleanCode;
    if (typeof addPartToOpname === 'function') addPartToOpname(cleanCode);
  } else if (target === 'master_add') {
    const inputEl = document.getElementById('mPartNum');
    if (inputEl) { inputEl.value = cleanCode; inputEl.focus(); }
  } else if (target === 'master_search') {
    const inputEl = document.getElementById('masterSearchInput');
    if (inputEl) inputEl.value = cleanCode;
    if (typeof filterMasterTable === 'function') filterMasterTable(cleanCode);
  } else if (target === 'katalog') {
    const inputEl = document.getElementById('katalogSearchInput');
    if (inputEl) inputEl.value = cleanCode;
    if (typeof renderKatalog === 'function') renderKatalog(cleanCode);
  }
}

async function startCameraStream_(videoEl) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Browser tidak mendukung akses kamera (getUserMedia).');
  }
  videoEl.setAttribute('playsinline', '');
  videoEl.setAttribute('webkit-playsinline', '');
  videoEl.setAttribute('autoplay', '');
  videoEl.muted = true;

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
  } catch (errEnv) {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }

  try {
    const track = stream.getVideoTracks()[0];
    if (track && typeof track.getCapabilities === 'function' && typeof track.applyConstraints === 'function') {
      const caps = track.getCapabilities();
      if (caps && Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
      }
    }
  } catch (e) {}

  return stream;
}

async function waitForVideoReady_(videoEl, timeoutMs = 1500) {
  if (!videoEl) return;
  if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) return;
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      videoEl.removeEventListener('loadedmetadata', finish);
      videoEl.removeEventListener('canplay', finish);
      resolve();
    };
    videoEl.addEventListener('loadedmetadata', finish, { once: true });
    videoEl.addEventListener('canplay', finish, { once: true });
    setTimeout(finish, timeoutMs);
  });
}

function buildZxingReader_() {
  if (!window.ZXing || !window.ZXing.BrowserMultiFormatReader) return null;
  const hints = new Map();
  if (window.ZXing.DecodeHintType && window.ZXing.BarcodeFormat) {
    hints.set(window.ZXing.DecodeHintType.POSSIBLE_FORMATS, [
      window.ZXing.BarcodeFormat.QR_CODE, window.ZXing.BarcodeFormat.CODE_128,
      window.ZXing.BarcodeFormat.CODE_39, window.ZXing.BarcodeFormat.CODE_93,
      window.ZXing.BarcodeFormat.EAN_13, window.ZXing.BarcodeFormat.EAN_8,
      window.ZXing.BarcodeFormat.UPC_A, window.ZXing.BarcodeFormat.UPC_E,
      window.ZXing.BarcodeFormat.ITF, window.ZXing.BarcodeFormat.CODABAR,
      window.ZXing.BarcodeFormat.DATA_MATRIX
    ]);
    hints.set(window.ZXing.DecodeHintType.TRY_HARDER, true);
  }
  return new window.ZXing.BrowserMultiFormatReader(hints);
}

async function startBarcodeDetectorLoop_(videoEl) {
  if (!('BarcodeDetector' in window)) return false;
  let activeFormats = ['qr_code', 'code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'codabar', 'data_matrix'];
  try {
    if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const filtered = activeFormats.filter((f) => supported.includes(f));
      if (filtered.length > 0) activeFormats = filtered;
    }
  } catch (e) {}

  let detector;
  try { detector = new window.BarcodeDetector({ formats: activeFormats }); } catch (err) { return false; }

  const cropCanvas = document.createElement('canvas');
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
  setBarcodeStatus('Kamera aktif — arahkan QR atau barcode ke tengah layar...');

  let lastDetectTime = 0;
  const scanFrame = async (now = 0) => {
    if (!nativeScannerStream) return;
    if (videoEl.readyState < 2 || videoEl.videoWidth <= 0 || now - lastDetectTime < 120) {
      nativeScannerRafId = requestAnimationFrame(scanFrame);
      return;
    }
    lastDetectTime = now;
    try {
      let codes = await detector.detect(videoEl);
      if ((!codes || codes.length === 0) && cropCtx) {
        const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
        const cropW = Math.floor(vw * 0.9), cropH = Math.floor(vh * 0.45);
        cropCanvas.width = cropW; cropCanvas.height = cropH;
        cropCtx.drawImage(videoEl, Math.floor((vw - cropW) / 2), Math.floor((vh - cropH) / 2), cropW, cropH, 0, 0, cropW, cropH);
        codes = await detector.detect(cropCanvas);
      }
      if (codes && codes.length > 0 && codes[0].rawValue) { handleScannedCode(codes[0].rawValue); return; }
    } catch (e) {}
    nativeScannerRafId = requestAnimationFrame(scanFrame);
  };
  nativeScannerRafId = requestAnimationFrame(scanFrame);
  return true;
}

async function startZxingLoop_(videoEl) {
  const reader = buildZxingReader_();
  if (!reader) return false;
  zxingCodeReaderInstance = reader;

  const fullCanvas = document.createElement('canvas');
  const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
  const tempImg = new Image();

  const decodeDataUrlWithZxing = (dataUrl) => new Promise((resolve) => {
    tempImg.onload = async () => {
      try {
        const res = await reader.decodeFromImageElement(tempImg);
        resolve((res && typeof res.getText === 'function') ? res.getText() : (res && res.text) || '');
      } catch (e) { resolve(''); }
    };
    tempImg.onerror = () => resolve('');
    tempImg.src = dataUrl;
  });

  setBarcodeStatus('Kamera aktif — arahkan QR atau barcode ke tengah layar...');

  const tick = async () => {
    if (!nativeScannerStream || !zxingCodeReaderInstance) return;
    if (!zxingDecodeBusy && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0 && fullCtx) {
      zxingDecodeBusy = true;
      try {
        const targetW = Math.max(1024, videoEl.videoWidth);
        fullCanvas.width = targetW;
        fullCanvas.height = Math.round(videoEl.videoHeight * (targetW / videoEl.videoWidth));
        fullCtx.drawImage(videoEl, 0, 0, fullCanvas.width, fullCanvas.height);
        const decoded = await decodeDataUrlWithZxing(fullCanvas.toDataURL('image/png'));
        if (decoded) { zxingDecodeBusy = false; handleScannedCode(decoded); return; }
      } finally { zxingDecodeBusy = false; }
    }
    zxingScanTimerId = setTimeout(tick, 220);
  };
  zxingScanTimerId = setTimeout(tick, 250);
  return true;
}

async function startHtml5QrcodeFallback_() {
  if (typeof window.Html5Qrcode !== 'function') return false;
  const videoEl = document.getElementById('nativeBarcodeVideo');
  const qrBox = document.getElementById('qr-reader');
  if (!qrBox) return false;
  if (videoEl) videoEl.classList.add('d-none');
  qrBox.classList.remove('d-none');
  qrBox.innerHTML = '';

  try {
    const html5Qr = new window.Html5Qrcode('qr-reader');
    html5QrScannerInstance = html5Qr;
    await html5Qr.start({ facingMode: 'environment' }, { fps: 12, qrbox: { width: 260, height: 160 } },
      (decodedText) => { if (decodedText) handleScannedCode(decodedText); }, () => {});
    setBarcodeStatus('Kamera aktif — arahkan QR atau barcode ke kotak pemindai...');
    return true;
  } catch (err) {
    html5QrScannerInstance = null;
    qrBox.classList.add('d-none');
    return false;
  }
}

async function startNativeBarcodeFallback(videoEl) {
  if (!videoEl) { setBarcodeStatus('Elemen video scanner tidak ditemukan.'); return; }
  try {
    videoEl.classList.remove('d-none');
    videoEl.style.cssText = 'display:block;width:100%;min-height:240px;max-height:60vh;object-fit:cover;background:#000;';
    nativeScannerStream = await startCameraStream_(videoEl);
    videoEl.srcObject = nativeScannerStream;
    await waitForVideoReady_(videoEl, 1500);
    try { await videoEl.play(); } catch (playErr) { videoEl.muted = true; await videoEl.play(); }

    if (await startBarcodeDetectorLoop_(videoEl)) return;
    if (await startZxingLoop_(videoEl)) return;
    stopBarcodeScanner();
    if (!(await startHtml5QrcodeFallback_())) setBarcodeStatus('Kamera aktif, tetapi decoder barcode tidak tersedia di browser ini.');
  } catch (err) {
    if (!(await startHtml5QrcodeFallback_())) {
      setBarcodeStatus('Gagal mengakses kamera: ' + (err && err.message ? err.message : 'Izin kamera ditolak atau kamera tidak tersedia.'));
    }
  }
}

async function openBarcodeScanner(target) {
  stopBarcodeScanner();
  barcodeScanTarget = target;
  const modalEl = document.getElementById('barcodeScannerModal');
  const titleEl = document.getElementById('barcodeScannerTitle');
  const qrBox = document.getElementById('qr-reader');
  const videoEl = document.getElementById('nativeBarcodeVideo');

  if (titleEl) {
    titleEl.innerHTML = target === 'opname'
      ? '<i class="bi bi-qr-code-scan me-1"></i> Scan Barcode Stock Opname'
      : (target === 'master_add' || target === 'master_search')
        ? '<i class="bi bi-qr-code-scan me-1"></i> Scan Barcode Master Barang'
        : target === 'katalog'
          ? '<i class="bi bi-qr-code-scan me-1"></i> Scan Barcode Katalog'
          : '<i class="bi bi-qr-code-scan me-1"></i> Scan Barcode Kasir / Transaksi';
  }
  if (qrBox) { qrBox.innerHTML = ''; qrBox.classList.add('d-none'); }
  if (videoEl) videoEl.classList.add('d-none');
  setBarcodeStatus('Menyiapkan kamera...');

  if (modalEl && window.bootstrap && bootstrap.Modal) {
    barcodeScannerModalInstance = bootstrap.Modal.getOrCreateInstance(modalEl);
    barcodeScannerModalInstance.show();
  }
  await startNativeBarcodeFallback(videoEl);
}

function stopBarcodeScanner() {
  if (zxingScanTimerId) { clearTimeout(zxingScanTimerId); zxingScanTimerId = null; }
  zxingDecodeBusy = false;
  if (zxingCodeReaderInstance) {
    try { if (typeof zxingCodeReaderInstance.reset === 'function') zxingCodeReaderInstance.reset(); } catch (e) {}
    zxingCodeReaderInstance = null;
  }
  if (nativeScannerRafId) { cancelAnimationFrame(nativeScannerRafId); nativeScannerRafId = null; }
  if (nativeScannerStream) {
    try { nativeScannerStream.getTracks().forEach((track) => track.stop()); } catch (e) {}
    nativeScannerStream = null;
  }
  const videoEl = document.getElementById('nativeBarcodeVideo');
  if (videoEl) { try { videoEl.pause(); } catch (e) {} videoEl.srcObject = null; videoEl.classList.add('d-none'); }
  const qrBox = document.getElementById('qr-reader');
  if (qrBox) qrBox.classList.remove('d-none');
  if (html5QrScannerInstance) {
    const inst = html5QrScannerInstance;
    html5QrScannerInstance = null;
    Promise.resolve().then(() => inst.stop()).then(() => inst.clear()).catch(() => {});
  }
}

// ============================================================================
// AUTHENTICATION & NAVIGATION
// ============================================================================
async function handleLogin(e) {
  e.preventDefault();
  const u = document.getElementById('loginUser').value;
  const p = document.getElementById('loginPass').value;
  const btn = document.getElementById('btnLogin');
  btn.disabled = true;
  btn.innerText = 'Memverifikasi...';

  try {
    const res = await window.WmsDb.loginUser(u, p);
    btn.disabled = false;
    btn.innerHTML = 'MASUK SISTEM <i class="bi bi-arrow-right ms-1"></i>';
    if (res && res.success) {
      saveSessionUser(res.user);
      const defaultPage = isRplRole(res.user) ? 'rpl' : (isPitStopRole(res.user) ? 'katalog' : 'dashboard');
      saveActivePage(defaultPage);
      activateMainAppUI(res.user, defaultPage);
    } else {
      alert((res && res.message) || 'Login gagal.');
    }
  } catch (err) {
    btn.disabled = false;
    btn.innerHTML = 'MASUK SISTEM <i class="bi bi-arrow-right ms-1"></i>';
    showAppError(err);
  }
}

function logout() {
  stopBarcodeScanner();
  toggleMobileSidebar(false);
  try { sessionStorage.removeItem(SESSION_USER_KEY); sessionStorage.removeItem(SESSION_PAGE_KEY); } catch (e) {}
  currentUser = null; cartItems = []; soItems = []; pendingTrxSummary = null;
  showPhotoIn_('sidebarAvatar', '');
  resetSettingAccountForm();
  document.getElementById('mainApp')?.classList.add('d-none');
  document.getElementById('loginSection')?.classList.remove('d-none');
  document.getElementById('loginForm')?.reset();
  document.getElementById('loginUser')?.focus();
}

function switchPage(pageId, el, skipDataReload) {
  toggleMobileSidebar(false);
  const rplOnly = isRplRole(currentUser);
  const pitOnly = isPitStopRole(currentUser);
  const supervisor = isSupervisorRole(currentUser);
  let safePage = pageId;

  if (rplOnly) {
    if (!['rpl', 'rpl_dashboard', 'rpl_cart'].includes(safePage)) safePage = 'rpl';
  } else if (pitOnly && !['katalog', 'kasir', 'opname'].includes(safePage)) {
    safePage = 'katalog';
  }
  if (safePage === 'setting' && !supervisor) safePage = rplOnly ? 'rpl' : (pitOnly ? 'katalog' : 'dashboard');

  if (!rplOnly && (safePage === 'rpl_dashboard' || safePage === 'rpl_cart')) safePage = 'rpl';

  saveActivePage(safePage);
  syncBottomNav(safePage);

  document.querySelectorAll('.app-page').forEach(p => p.classList.add('d-none'));

  if (safePage === 'rpl' || safePage === 'rpl_dashboard' || safePage === 'rpl_cart') {
    document.getElementById('rplWorkspaceSection')?.classList.remove('d-none');
    if (window.initRplModule) window.initRplModule(currentUser, rplViewFor_(safePage));
  } else {
    document.getElementById('page-' + safePage)?.classList.remove('d-none');
  }

  document.querySelectorAll('.nav-link-custom').forEach(n => n.classList.remove('active'));
  const activeNav = (el && el.classList && el.classList.contains('nav-link-custom'))
    ? el : (rplOnly && safePage === 'rpl' ? document.getElementById('menu-rpl-katalog') : document.querySelector(`.nav-link-custom[onclick*="'${safePage}'"]`));
  if (activeNav) activeNav.classList.add('active');

  if (safePage === 'kasir') handleTrxTipeChange();
  if (safePage === 'totalfisik') renderTotalFisikBreakdown();
  if (safePage === 'alert') applyAlertViewMode();
  if (safePage === 'setting') { renderSettingAccountsTable(); refreshSettingAccountsFromDb(); }
  if (!skipDataReload) {
    if (safePage === 'dashboard' || safePage === 'alert') refreshDashboard();
    if (safePage === 'dailystock') loadDailyStock();
    if (safePage === 'katalog') renderKatalog(document.getElementById('katalogSearchInput')?.value || '');
    if (safePage === 'recap') loadRecap();
  }
}

function rplViewFor_(pageId) {
  return pageId === 'rpl_cart' ? 'cart' : (pageId === 'rpl_dashboard' ? 'dashboard' : 'catalog');
}

// Klik kartu RPL di dashboard -> Katalog Barang RPL dengan filter terkait
function openRplCatalog(filter) {
  window.WmsRpl?.setFilter(filter);
  switchPage('rpl');
}

function renderRplDashboardKpi() {
  if (!window.WmsRpl || !window.WmsRpl.summarize) return;
  const sum = window.WmsRpl.summarize(masterCache);
  const map = { dashRplTotal: sum.total, dashRplTransit: sum.transit, dashRplNew: sum.baru, dashRplAging: sum.aging };
  Object.keys(map).forEach(id => { const el = document.getElementById(id); if (el) el.innerText = map[id]; });
}

function openAlertFocus(mode, el) {
  alertViewMode = mode === 'DEAD' ? 'DEAD' : 'REORDER_OVER';
  switchPage('alert', el || document.getElementById('menu-alert'), false);
  applyAlertViewMode();
}

function applyAlertViewMode() {
  const reorderOverGroup = document.getElementById('alertReorderOverGroup');
  const deadGroup = document.getElementById('alertDeadGroup');
  const titleEl = document.getElementById('alertPageTitle');
  const subEl = document.getElementById('alertPageSubtitle');
  const showAllBtn = document.getElementById('btnAlertShowAll');

  if (alertViewMode === 'DEAD') {
    reorderOverGroup?.classList.add('d-none'); deadGroup?.classList.remove('d-none');
    if (titleEl) titleEl.innerText = 'Dead Stock';
    if (subEl) subEl.innerText = 'Menampilkan khusus data barang Dead Stock.';
    showAllBtn?.classList.remove('d-none');
  } else {
    reorderOverGroup?.classList.remove('d-none'); deadGroup?.classList.add('d-none');
    if (titleEl) titleEl.innerText = 'Alert Stok (Reorder & Over Stock)';
    if (subEl) subEl.innerText = 'Pantau barang Reorder dan Over Stock.';
    showAllBtn?.classList.add('d-none');
  }
  renderAlertPageTables();
}

async function initAppData() {
  const rplOnly = isRplRole(currentUser);
  const pitOnly = isPitStopRole(currentUser);
  const supervisor = isSupervisorRole(currentUser);
  if (supervisor) { loadSettingAccounts(); refreshSettingAccountsFromDb(); }
  await loadMasterCache();
  if (rplOnly && window.initRplModule) {
    window.initRplModule(currentUser, rplViewFor_(activePageId));
    return;
  }
  handleTrxTipeChange();
  if (!pitOnly) { refreshDashboard(); loadDailyStock(); resetRecapFilter(); }
}

function renderTfGroup_(prefix, list, tone) {
  let grandTotal = 0;
  const jenisMap = {};
  list.forEach(item => {
    const total = getTotalStockValue_(item);
    const jenis = String(item.jenisPart || 'General').trim() || 'General';
    grandTotal += total;
    if (!jenisMap[jenis]) jenisMap[jenis] = { label: jenis, count: 0, total: 0 };
    jenisMap[jenis].count += 1; jenisMap[jenis].total += total;
  });
  const jenisSorted = Object.values(jenisMap).sort((a, b) => b.total - a.total || b.count - a.count);
  const setText = (suffix, val) => { const el = document.getElementById(prefix + suffix); if (el) el.innerText = val; };
  setText('GrandTotal', grandTotal);
  setText('JenisCount', jenisSorted.length);
  setText('ItemCount', list.length);

  const maxJenisVal = Math.max(1, ...jenisSorted.map(x => x.total));
  const chartListEl = document.getElementById(prefix + 'JenisChartList');
  if (chartListEl) {
    chartListEl.innerHTML = jenisSorted.length
      ? jenisSorted.map(j => `<div class="mb-3"><div class="d-flex justify-content-between small fw-bold mb-1"><span>${escapeHtml(j.label)} <span class="text-muted fw-normal">(${j.count} item)</span></span><span>${j.total}</span></div><div class="chart-bar-track"><div class="chart-bar-fill tf-fill-${tone}" style="width:${Math.round((j.total / maxJenisVal) * 100)}%;"></div></div></div>`).join('')
      : '<div class="text-muted small">Belum ada data kategori jenis part.</div>';
  }
  const tableBodyEl = document.getElementById(prefix + 'JenisTableBody');
  if (tableBodyEl) {
    tableBodyEl.innerHTML = jenisSorted.length
      ? jenisSorted.map(j => `<tr><td class="fw-bold">${escapeHtml(j.label)}</td><td class="text-center">${j.count}</td><td class="text-end fw-bold">${j.total}</td></tr>`).join('')
      : '<tr><td colspan="3" class="text-center text-muted">Tidak ada data.</td></tr>';
  }
  return grandTotal;
}

function renderTotalFisikBreakdown() {
  const stock = renderTfGroup_('tf', getStockOnlyList_(), 'stock');
  const rpl = renderTfGroup_('tfRpl', getRplOnlyList_(), 'rpl');
  const all = stock + rpl;
  const stockPct = all > 0 ? Math.round((stock / all) * 100) : 0;
  const rplPct = all > 0 ? 100 - stockPct : 0;
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.innerText = val; };
  set('tfSplitStockText', `Part Stock: ${stock} (${stockPct}%)`);
  set('tfSplitRplText', `Part RPL: ${rpl} (${rplPct}%)`);
  const s = document.getElementById('tfSplitStock'), r = document.getElementById('tfSplitRpl');
  if (s) s.style.width = stockPct + '%';
  if (r) r.style.width = rplPct + '%';
}

// ============================================================================
// DAILY STOCK RENDERER & KALKULASI OTOMATIS (54 ITEM LENGKAP)
// ============================================================================
const DS_LEFT_GROUPS = ['SPRING CMT', 'CMT', 'TOOTH'];
const DS_RIGHT_GROUPS = ['TYRE', 'OLI', 'REFILL'];
const DS_DEFAULT_MASTER_LIST = [
  { group: 'SPRING CMT', partNumber: '4110002083001', item: 'Front Leaf Spring No.1', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110002083002', item: 'Front Leaf Spring No.2', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110002083003', item: 'Front Leaf Spring No.3', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110002083004', item: 'Front Leaf Spring No.4', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110702278005', item: 'Front Leaf Spring No.5', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110702278006', item: 'Front Leaf Spring No.6', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110702278007', item: 'Front Leaf Spring No. 7', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110702278008', item: 'Front Leaf Spring No.8', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110702278009', item: 'Front Leaf Spring No.9', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110702278010', item: 'Front Leaf Spring No.10', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110702278011', item: 'Front Leaf Spring No.11', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110702278012', item: 'Front Leaf Spring No.12', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'SPRING CMT', partNumber: '4110702278013', item: 'Front Leaf Spring No.13', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'CMT', partNumber: '4110706152014', item: 'CENTER SPRING FR', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'CMT', partNumber: '4110001448020', item: 'CENTER SPRING RR', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'CMT', partNumber: '27120115611', item: 'UBOLT FR', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'CMT', partNumber: '27120116781-B', item: 'UBOLT RR', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'CMT', partNumber: '4110705633020', item: 'FRICTION PIECE', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'CMT', partNumber: '4110705633019', item: 'FRICTION PIECE', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'CMT', partNumber: '4110705633018', item: 'RIVET', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TOOTH', partNumber: 'P120T (1007)', item: 'PC 1250K (1)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TOOTH', partNumber: 'XS115RC (1006)', item: 'PC 1250K (1)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TOOTH', partNumber: 'SBC07SP', item: 'PC 890H(1)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TOOTH', partNumber: 'V61VYHPB', item: 'PC 870H(4)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TOOTH', partNumber: 'SBC04SP', item: 'PC 550(2)H', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TOOTH', partNumber: 'XS50TV', item: 'PC 500K(3)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TOOTH', partNumber: 'SBC03SP', item: 'PC 350( H )', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TOOTH', partNumber: 'XS40TV', item: 'PC 300 ( K 3)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TOOTH', partNumber: '205-70-19570', item: 'PC 200K(1)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TOOTH', partNumber: '-', item: 'PC 210H(1)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TYRE', partNumber: '', item: 'CMT NEW', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TYRE', partNumber: '', item: 'CMT REPAIR', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TYRE', partNumber: '', item: 'HD', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TYRE', partNumber: '', item: 'DT 1200-R24', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TYRE', partNumber: '', item: 'DT 1100-R20', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TYRE', partNumber: '', item: 'DT 1200-R20', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'TYRE', partNumber: '', item: 'GD', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'TELLUS HO46(IBC)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: '15W-40 RIMULA (IBC)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'S4 CX 30', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'SA 85W140', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'OLI ATF668', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'GREASE', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'COOLANT (IBC)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'HTCCI4 FOTON', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'HTC46TP HYD FOTON', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'MOHD80W90D Foton', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'HAPDH1 ENGINE FOTON', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'ADDBLUE(QSTR U5)', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'ENGINE HITACHI', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'OLI', partNumber: '', item: 'OLI ATF TOTAL', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'REFILL', partNumber: '', item: 'OKSIGEN', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'REFILL', partNumber: '', item: 'ACETYLENE', warehouse: 0, pitstop: 0, maxStock: 10 },
  { group: 'REFILL', partNumber: '', item: 'NITROGEN', warehouse: 0, pitstop: 0, maxStock: 10 }
];

function dsEscape_(val) { return escapeHtml(val); }

function dsGetShiftAndDateText_() {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hour = now.getHours();
  const isShift1 = hour >= 7 && hour < 19;
  return {
    dateSlash: `${dd}/${mm}/${yyyy}`,
    dateDash: `${dd}-${mm}-${yyyy}`,
    shiftLabel: `${isShift1 ? 'SHIFT 1' : 'SHIFT 2'} ${isShift1 ? '(07:00 - 19:00)' : '(19:00 - 07:00)'}`
  };
}

function dsNormalizeKey_(txt) { return String(txt || '').trim().toUpperCase().replace(/\s+/g, ' '); }

function dsFindLiveStockPool_() {
  if (Array.isArray(masterCache) && masterCache.length > 0) return getStockOnlyList_();
  return [];
}

function fetchDailyStockSourceRows_() {
  const livePool = dsFindLiveStockPool_();
  const byPartNumber = new Map();
  const byItemName = new Map();
  livePool.forEach((rec) => {
    const pn = dsNormalizeKey_(rec.partNumber ?? rec.part_number ?? '');
    const nm = dsNormalizeKey_(rec.item ?? rec.namaPart ?? '');
    if (pn && pn !== '-') byPartNumber.set(pn, rec);
    if (nm) byItemName.set(nm, rec);
  });

  return DS_DEFAULT_MASTER_LIST.map((base) => {
    const pnKey = dsNormalizeKey_(base.partNumber);
    const nmKey = dsNormalizeKey_(base.item);
    const matched = (pnKey && pnKey !== '-' && byPartNumber.get(pnKey)) || byItemName.get(nmKey) || null;
    if (!matched) return { ...base, isOverExplicit: false };

    const totalVal = Number(matched.stock ?? matched.stok ?? matched.total ?? 0) || 0;
    const rawPs = matched.pitstop ?? matched.stockTambang ?? null;
    const rawWh = matched.warehouse ?? matched.stockGudangInduk ?? null;
    let ps = rawPs !== null && rawPs !== undefined && rawPs !== '' ? (Number(rawPs) || 0) : 0;
    let wh = rawWh !== null && rawWh !== undefined && rawWh !== '' ? (Number(rawWh) || 0) : Math.max(0, totalVal - ps);
    if ((rawWh === null || rawWh === '') && (rawPs === null || rawPs === '') && totalVal > 0) { wh = totalVal; ps = 0; }
    const maxVal = matched.maxStock ?? base.maxStock;
    return {
      group: base.group, partNumber: base.partNumber, item: base.item, warehouse: wh, pitstop: ps,
      maxStock: maxVal !== null && maxVal !== '' && !Number.isNaN(Number(maxVal)) ? Number(maxVal) : base.maxStock,
      isOverExplicit: Boolean(matched.overStock ?? matched.isOver ?? false)
    };
  });
}

function dsTotalClass_(row, total) {
  if (total === 0) return 'ds-tot-zero';
  if (row.isOverExplicit || (row.maxStock !== null && !Number.isNaN(row.maxStock) && total > row.maxStock)) return 'ds-tot-over';
  return 'ds-tot-normal';
}

function buildDsSideRows_(rows, groups, includePartNumber) {
  let html = '';
  groups.forEach((groupName) => {
    const matched = rows.filter((r) => r.group === groupName);
    if (!matched.length) return;
    matched.forEach((row, idx) => {
      const total = row.warehouse + row.pitstop;
      html += '<tr>';
      if (idx === 0) html += `<td rowspan="${matched.length}" class="ds-cat-cell">${dsEscape_(groupName)}</td>`;
      if (includePartNumber) {
        const pnText = row.partNumber || '-';
        html += `<td class="${pnText === '-' ? 'ds-center-cell' : 'ds-text-cell'}">${dsEscape_(pnText)}</td>`;
      }
      html += `<td class="ds-text-cell">${dsEscape_(row.item)}</td><td class="ds-qty-cell">${row.warehouse}</td><td class="ds-qty-cell">${row.pitstop}</td><td class="${dsTotalClass_(row, total)}">${total}</td></tr>`;
    });
  });
  return html;
}

function renderDailyStockOldStyle() {
  const rows = fetchDailyStockSourceRows_();
  const timeInfo = dsGetShiftAndDateText_();
  let totalWh = 0, totalPs = 0, kosongCount = 0, overCount = 0;
  rows.forEach((r) => {
    const tot = r.warehouse + r.pitstop;
    totalWh += r.warehouse; totalPs += r.pitstop;
    if (tot === 0) kosongCount += 1;
    if (dsTotalClass_(r, tot) === 'ds-tot-over') overCount += 1;
  });
  dailyStockCache = { rows, totalWh, totalPs, grandTotal: totalWh + totalPs, kosongCount, overCount };
  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val); };
  setText('dsKpiTotalItem', rows.length); setText('dsKpiWarehouse', totalWh); setText('dsKpiPitstop', totalPs); setText('dsKpiGrandTotal', totalWh + totalPs);
  setText('dsMetaText', `Tanggal: ${timeInfo.dateSlash} • ${timeInfo.shiftLabel} | Sumber: "Daily_Stock_List" (Kosong: ${kosongCount} | Over: ${overCount})`);
  setText('dsYellowBanner', `DAILY STOK ${timeInfo.dateDash} ${timeInfo.shiftLabel}`);
  const leftBody = document.getElementById('dsLeftTableBody');
  const rightBody = document.getElementById('dsRightTableBody');
  if (leftBody) leftBody.innerHTML = buildDsSideRows_(rows, DS_LEFT_GROUPS, true);
  if (rightBody) rightBody.innerHTML = buildDsSideRows_(rows, DS_RIGHT_GROUPS, false);
}

async function loadDailyStock(forceMasterSync = false) {
  try {
    if (forceMasterSync && window.WmsDb && typeof window.WmsDb.getAllMasterBarang === 'function') {
      const latestMaster = await window.WmsDb.getAllMasterBarang();
      if (Array.isArray(latestMaster)) masterCache = latestMaster;
    }
    renderDailyStockOldStyle();
    return dailyStockCache;
  } catch (err) {
    renderDailyStockOldStyle();
    return dailyStockCache;
  }
}

function exportDailyStockCsv() {
  const rows = fetchDailyStockSourceRows_();
  const timeInfo = dsGetShiftAndDateText_();
  const lines = [['Section', 'Category', 'Part Number', 'Item', 'Warehouse', 'Pitstop', 'Total'].join(',')];
  rows.forEach((r) => {
    const isRight = DS_RIGHT_GROUPS.includes(r.group);
    const csvRow = [isRight ? 'PART_NON_PN' : 'STOCK_PN', r.group, isRight ? '' : (r.partNumber || '-'), r.item, r.warehouse, r.pitstop, r.warehouse + r.pitstop]
      .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`);
    lines.push(csvRow.join(','));
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `Daily_Stock_${timeInfo.dateDash}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

window.loadDailyStock = loadDailyStock;
window.renderDailyStockOldStyle = renderDailyStockOldStyle;
window.exportDailyStockCsv = exportDailyStockCsv;

// ============================================================================
// DASHBOARD, ALERT PAGE, MASTER, KATALOG, KASIR, OPNAME & RECAP
// ============================================================================
function renderAlertPageTables() {
  const rBody = document.getElementById('alertReorderBody');
  const oBody = document.getElementById('alertOverBody');
  const dBody = document.getElementById('alertDeadBody');
  const data = dashboardCache || {};

  if (rBody) rBody.innerHTML = (data.reorderList && data.reorderList.length)
    ? data.reorderList.map(i => `<tr><td class="fw-bold">${escapeHtml(i.partNumber)}</td><td><span class="badge bg-secondary">${escapeHtml(i.lokasi)}</span></td><td class="text-danger fw-bold">${i.stock}</td><td>${i.minStock}</td></tr>`).join('')
    : '<tr><td colspan="4" class="text-center text-muted py-3">Tidak ada item reorder</td></tr>';
  if (oBody) oBody.innerHTML = (data.overStockList && data.overStockList.length)
    ? data.overStockList.map(i => `<tr><td class="fw-bold">${escapeHtml(i.partNumber)}</td><td><span class="badge bg-secondary">${escapeHtml(i.lokasi)}</span></td><td class="text-info fw-bold">${i.stock}</td><td>${i.maxStock}</td></tr>`).join('')
    : '<tr><td colspan="4" class="text-center text-muted py-3">Tidak ada item over stock</td></tr>';
  if (dBody) dBody.innerHTML = (data.deadStockList && data.deadStockList.length)
    ? data.deadStockList.map(i => `<tr><td class="fw-bold">${escapeHtml(i.partNumber)}</td><td>${i.stock}</td><td>${i.lastUpdate}</td></tr>`).join('')
    : '<tr><td colspan="3" class="text-center text-muted py-3">Tidak ada item dead stock</td></tr>';
}

async function refreshDashboard() {
  try {
    const data = await window.WmsDb.getDashboardData();
    if (!data) return;
    dashboardCache = data;
    const mapIds = {
      dashTotalItem: data.totalItem || 0, dashTotalStock: data.totalStock || 0,
      dashReorderOver: `${data.reorderCount || 0} / ${data.overStockCount || 0}`,
      dashDeadStock: data.deadStockCount || 0, dashFastCount: data.fastMovingCount || 0, dashSlowCount: data.slowMovingCount || 0
    };
    Object.keys(mapIds).forEach(id => { const el = document.getElementById(id); if (el) el.innerText = mapIds[id]; });
    renderAlertPageTables();
  } catch (err) { showAppError(err); }
}

function openMovementPopup(type) {
  const isFast = String(type || '').trim().toUpperCase() === 'FAST';
  const cache = dashboardCache || {};
  const list = isFast ? (cache.fastMovingList || []) : (cache.slowMovingList || []);
  const header = document.getElementById('movementModalHeader');
  if (header) header.className = `modal-header text-white ${isFast ? 'bg-info' : 'bg-primary'}`;
  if (document.getElementById('movementModalTitle')) document.getElementById('movementModalTitle').innerText = isFast ? 'FAST MOVING (3 Hari Terakhir)' : 'SLOW MOVING (7 Hari Terakhir)';
  const bodyEl = document.getElementById('movementTableBody');
  if (bodyEl) bodyEl.innerHTML = list.length
    ? list.map(m => `<tr><td class="fw-bold text-primary">${escapeHtml(m.partNumber)}</td><td>${escapeHtml(m.namaPart)}</td><td><span class="badge bg-dark">${escapeHtml(m.lokasi)}</span></td><td>${toSafeNumber(m.trxCount, 0, 0)}x</td><td class="fw-bold">${toSafeNumber(m.totalMovedQty, 0, 0)} ${escapeHtml(m.satuan || 'Pcs')}</td><td class="fw-bold text-success">${toSafeNumber(m.stock, 0, 0)} ${escapeHtml(m.satuan || 'Pcs')}</td></tr>`).join('')
    : `<tr><td colspan="6" class="text-center text-muted py-3">${dashboardCache ? 'Belum ada data pergerakan.' : 'Data dashboard belum dimuat.'}</td></tr>`;
  const modalEl = document.getElementById('movementModal');
  if (modalEl && window.bootstrap && bootstrap.Modal) bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

async function loadMasterCache() {
  try {
    const list = await window.WmsDb.getAllMasterBarang();
    masterCache = Array.isArray(list) ? list : [];
    renderMasterTable(masterCache);
    renderKatalog(document.getElementById('katalogSearchInput')?.value || '');
    renderTotalFisikBreakdown();
    renderDailyStockOldStyle();
    renderRplDashboardKpi();
  } catch (err) { showAppError(err); }
}

function extractNoLambung(text) {
  const tokens = String(text || '').trim().split(/[\s/,;|()]+/);
  for (const tok of tokens) {
    const clean = tok.trim().toUpperCase();
    if (/^[A-Z]{2,6}[-_]?\d{1,4}[A-Z0-9-]*$/.test(clean) && /\d/.test(clean)) return clean;
  }
  return '';
}

function handleTrxTipeChange() {
  const pitOnly = isPitStopRole(currentUser);
  const trxTipe = document.getElementById('trxTipe');
  if (pitOnly && trxTipe) {
    trxTipe.innerHTML = '<option value="PIT_OUT">KELUAR PEMAKAIAN UNIT (POTONG STOK &amp; CATAT KE SISTEM UTAMA)</option>';
    trxTipe.value = 'PIT_OUT';
  }
  const infoEl = document.getElementById('trxMutasiInfo');
  const tipe = trxTipe ? trxTipe.value : 'OUT';
  if (infoEl) {
    if (pitOnly || tipe === 'PIT_OUT') {
      infoEl.className = 'alert alert-warning py-2 px-2 small mt-3 mb-0 text-dark';
      infoEl.innerHTML = '<strong>PEMAKAIAN UNIT PITSTOP:</strong> Mengurangi total stok sistem &amp; mencatat histori transaksi otomatis agar terbaca di sistem utama (Gudang Induk).';
    } else if (tipe === 'MUTASI') {
      infoEl.className = 'alert alert-warning py-2 px-2 small mt-3 mb-0 text-dark';
      infoEl.innerHTML = '<strong>MUTASI KE TAMBANG:</strong> Stok sistem utama tetap, saldo <em>Stok Mutasi Tambang</em> bertambah.';
    } else if (tipe === 'PAKAI_MUTASI') {
      infoEl.className = 'alert alert-danger py-2 px-2 small mt-3 mb-0';
      infoEl.innerHTML = '<strong>PEMAKAIAN UNIT (DARI MUTASI):</strong> Memotong stok sistem utama &amp; saldo <em>Stok Mutasi Tambang</em>.';
    } else if (tipe === 'IN') {
      infoEl.className = 'alert alert-success py-2 px-2 small mt-3 mb-0';
      infoEl.innerHTML = '<strong>BARANG MASUK (IN):</strong> Menambah stok gudang induk sesuai Qty Diterima.';
    } else {
      infoEl.className = 'alert alert-info py-2 px-2 small mt-3 mb-0';
      infoEl.innerHTML = '<strong>BARANG KELUAR (OUT):</strong> Memotong stok gudang induk langsung ke pemakaian.';
    }
  }
  renderCart();
}

function getJenisBarangKasir_() {
  return document.getElementById('trxJenis')?.value === 'RPL' ? 'RPL' : 'STOCK';
}

// Satu transaksi hanya untuk satu jenis barang
function handleTrxJenisChange() {
  const jenis = getJenisBarangKasir_();
  if (cartItems.some(c => getStatusBarang_(c) !== jenis)) {
    if (!confirm('Keranjang berisi jenis barang lain. Kosongkan keranjang?')) {
      document.getElementById('trxJenis').value = jenis === 'RPL' ? 'STOCK' : 'RPL';
      return;
    }
    cartItems = [];
  }
  const input = document.getElementById('kasirSearchInput');
  if (input) input.value = '';
  const drop = document.getElementById('kasirSearchDropdown');
  if (drop) drop.innerHTML = '';
  renderCart();
}

// Tombol keranjang dari katalog: jenis barang mengikuti part bila keranjang masih kosong
function addPartFromCatalog(partNumber) {
  const item = findMasterByPn_(partNumber);
  const select = document.getElementById('trxJenis');
  if (item && select && cartItems.length === 0) select.value = getStatusBarang_(item);
  addPartToCart(partNumber);
}

function getPoolForKasir_() {
  const pitOnly = isPitStopRole(currentUser);
  const tipe = document.getElementById('trxTipe')?.value || 'OUT';
  if (pitOnly || tipe === 'PIT_OUT') {
    const inPit = masterCache.filter(i => isItemInPitstop_(i));
    return inPit.length > 0 ? inPit : masterCache.filter(i => getTotalStockValue_(i) > 0);
  }
  return getJenisBarangKasir_() === 'RPL' ? getRplOnlyList_() : getStockOnlyList_();
}

function searchPartForKasir(kw) {
  const drop = document.getElementById('kasirSearchDropdown');
  if (!drop) return;
  if (!kw.trim()) { drop.innerHTML = ''; return; }
  const q = kw.toLowerCase();
  const tipe = document.getElementById('trxTipe')?.value || 'OUT';
  const pitOnly = isPitStopRole(currentUser);
  const matches = getPoolForKasir_()
    .filter(i => String(i.partNumber || '').toLowerCase().includes(q) || String(i.namaPart || '').toLowerCase().includes(q))
    .slice(0, 8);
  drop.innerHTML = matches.map(m => {
    const stokTambang = toSafeNumber(getPitStockValue_(m), 0, 0);
    const stokTotal = toSafeNumber(getTotalStockValue_(m), 0, 0);
    const stokInduk = toSafeNumber(getIndukStockValue_(m), 0, 0);
    const safePartAttr = escapeHtml(String(m.partNumber || '').replace(/'/g, ''));
    const badgeText = (pitOnly || tipe === 'PIT_OUT') ? `Pitstop: ${stokTambang} | Total: ${stokTotal} ${m.satuan || 'Pcs'}` : `Induk: ${stokInduk} | Pit: ${stokTambang}`;
    return `<button type="button" class="list-group-item list-group-item-action py-1 small" onclick="addPartToCart('${safePartAttr}')"><strong>${escapeHtml(m.partNumber)}</strong> - ${escapeHtml(m.namaPart)} <span class="badge bg-info text-dark float-end">${escapeHtml(badgeText)}</span></button>`;
  }).join('');
}

function addPartByExactCode() {
  const val = document.getElementById('kasirSearchInput')?.value.trim().toUpperCase();
  if (val) addPartToCart(val);
}

function addPartToCart(partNumber) {
  const pnUpper = String(partNumber || '').trim().toUpperCase();
  const item = masterCache.find(i => String(i.partNumber || '').toUpperCase() === pnUpper);
  if (!item) return alert(`Part Number ${pnUpper} tidak ada di Master!`);
  const pitOnly = isPitStopRole(currentUser);
  const tipe = document.getElementById('trxTipe')?.value || 'OUT';
  if ((pitOnly || tipe === 'PIT_OUT') && getTotalStockValue_(item) <= 0) return alert(`Stok total untuk ${item.partNumber} sudah 0.`);

  if (!pitOnly && getStatusBarang_(item) !== getJenisBarangKasir_()) {
    return alert(`${item.partNumber} adalah part ${getStatusBarang_(item)}. Ubah pilihan Jenis Barang menjadi ${getStatusBarang_(item)} terlebih dahulu.`);
  }

  const existing = cartItems.find(c => c.partNumber === item.partNumber);
  if (existing) existing.qty += 1;
  else cartItems.push({ ...item, stockTambang: getPitStockValue_(item), stock: getTotalStockValue_(item), stockGudangInduk: getIndukStockValue_(item), qty: 1, noPo: '' });

  if (document.getElementById('kasirSearchInput')) document.getElementById('kasirSearchInput').value = '';
  if (document.getElementById('kasirSearchDropdown')) document.getElementById('kasirSearchDropdown').innerHTML = '';
  renderCart();
}

function renderCart() {
  const tbody = document.getElementById('cartTableBody');
  if (!tbody) return;
  const tipe = document.getElementById('trxTipe')?.value || 'OUT';
  const pitOnly = isPitStopRole(currentUser);

  tbody.innerHTML = cartItems.map((c, idx) => {
    const stokTotal = toSafeNumber(getTotalStockValue_(c), 0, 0);
    const stokTambang = toSafeNumber(getPitStockValue_(c), 0, 0);
    const stokInduk = toSafeNumber(getIndukStockValue_(c), 0, 0);
    const satuanStr = escapeHtml(c.satuan || 'Pcs');
    const stokDisplay = (pitOnly || tipe === 'PIT_OUT')
      ? `<div class="fw-bold text-primary">Pitstop: ${stokTambang} ${satuanStr}</div><div class="small text-danger fw-semibold">Total Stok: ${stokTotal} ${satuanStr}</div>`
      : tipe === 'MUTASI'
        ? `<div class="fw-bold text-primary">Siap Mutasi: ${stokInduk} ${satuanStr}</div><div class="small text-muted">Pit: ${stokTambang} | Total: ${stokTotal}</div>`
        : `<div class="fw-bold">Induk: ${stokInduk} ${satuanStr}</div><div class="small text-muted">Pit: ${stokTambang} | Total: ${stokTotal}</div>`;
    return `<tr><td><div class="fw-bold">${escapeHtml(c.partNumber)} ${statusBadge_(getStatusBarang_(c))}</div><div class="small text-muted">${escapeHtml(c.namaPart)}</div></td><td><span class="badge bg-secondary">${escapeHtml(c.lokasi || '-')}</span></td><td>${stokDisplay}</td><td><input type="number" min="1" class="form-control form-control-sm" value="${toSafeNumber(c.qty, 1, 1)}" oninput="cartItems[${idx}].qty = toSafeNumber(this.value, 1, 1)"></td><td style="height:36px;"></td><td style="height:36px;"></td><td><button type="button" class="btn btn-sm btn-outline-danger" onclick="cartItems.splice(${idx},1); renderCart()"><i class="bi bi-trash"></i></button></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="text-center text-muted py-3">Keranjang masih kosong</td></tr>';
}

function buildOutboundFormHtml(trx) {
  const safeTrx = trx || {};
  const itemList = Array.isArray(safeTrx.items) ? safeTrx.items : [];
  const tujuanText = safeTrx.kepada || getDefaultKepadaSafe();
  const itemRows = itemList.map((item, idx) => {
    const masterMatch = masterCache.find(m => String(m.partNumber || '').trim().toUpperCase() === String(item.partNumber || '').trim().toUpperCase());
    return `<tr><td class="text-center">${idx + 1}</td><td class="fw-bold text-nowrap">${escapeHtml(item.partNumber || '-')}</td><td>${escapeHtml(item.namaPart || '-')}</td><td class="text-center text-nowrap">${escapeHtml(item.lokasi || (masterMatch && masterMatch.lokasi) || '-')}</td><td class="text-center fw-bold">${toSafeNumber(item.qty, 0, 0)}</td><td></td><td></td><td class="text-center">${escapeHtml(item.satuan || 'Pcs')}</td><td>${escapeHtml(item.keteranganItem || item.keterangan || safeTrx.keterangan || '-')}</td></tr>`;
  }).join('');
  const blankRows = Array.from({ length: itemList.length < 8 ? (8 - itemList.length) : 0 }, () => `<tr class="print-empty-row"><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>`).join('');
  return `<div class="print-form-sheet"><div class="print-header-grid"><div><div class="print-company-title">PT. Mitra Alam Persada</div><table class="print-meta-table"><tr><td class="print-meta-label">Untuk Alamat</td><td class="print-meta-sep">:</td><td>${escapeHtml(tujuanText)}</td></tr><tr><td class="print-meta-label">Nomor</td><td class="print-meta-sep">:</td><td><strong>${escapeHtml(safeTrx.noTransaksi || '-')}</strong></td></tr><tr><td class="print-meta-label">Tanggal</td><td class="print-meta-sep">:</td><td>${escapeHtml(safeTrx.tanggal || safeTrx.waktu || new Date().toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-'))}</td></tr><tr><td class="print-meta-label">Status</td><td class="print-meta-sep">:</td><td>${escapeHtml(safeTrx.statusLabel || safeTrx.tipe || 'OUT')}</td></tr><tr><td class="print-meta-label">Keterangan</td><td class="print-meta-sep">:</td><td>${escapeHtml(safeTrx.keterangan || '-')}</td></tr></table></div><div style="padding-top:22px;"><table class="print-meta-table"><tr><td class="print-meta-label">Kepada</td><td class="print-meta-sep">:</td><td>${escapeHtml(tujuanText)}</td></tr><tr><td class="print-meta-label">Karyawan</td><td class="print-meta-sep">:</td><td>${escapeHtml(safeTrx.karyawan || '-')}</td></tr></table></div></div><table class="print-main-table"><thead><tr><th style="width:4.6%">No</th><th style="width:17.8%">Part Number</th><th style="width:16.2%">Deskripsi Part</th><th style="width:10.3%">Lokasi</th><th style="width:6.9%">Qty</th><th style="width:11.1%">Qty Diterima</th><th style="width:7.8%">Selisih</th><th style="width:8.2%">Satuan</th><th style="width:17.1%">Keterangan</th></tr></thead><tbody>${itemRows}${blankRows}</tbody></table><table class="print-footer-table"><thead><tr><th rowspan="2" class="print-footer-note-cell"><div class="fw-bold mb-1">Catatan:</div></th><th class="print-footer-sign-head">Picker</th><th class="print-footer-sign-head">Pembukuan</th><th class="print-footer-sign-head">Pengirim</th><th class="print-footer-sign-head">Penerima</th></tr><tr><td class="print-footer-sign-body">(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)</td><td class="print-footer-sign-body">(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)</td><td class="print-footer-sign-body">(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)</td><td class="print-footer-sign-body">(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)</td></tr></thead></table></div>`;
}

function openTrxSummaryModal(trxData) {
  pendingTrxSummary = trxData;
  if (document.getElementById('trxSummaryTitle')) document.getElementById('trxSummaryTitle').innerText = (trxData.tipe === 'OUT' || trxData.tipe === 'PIT_OUT') ? 'List Barang Keluar' : 'Ringkasan Transaksi';
  if (document.getElementById('trxSummaryCode')) document.getElementById('trxSummaryCode').innerText = `No. Trx: ${trxData.noTransaksi || '-'}`;
  if (document.getElementById('trxSumTujuan')) document.getElementById('trxSumTujuan').innerText = trxData.kepada || getDefaultKepadaSafe();
  if (document.getElementById('trxSumPenerima')) document.getElementById('trxSumPenerima').innerText = trxData.karyawan || '-';
  if (document.getElementById('trxSumKet')) document.getElementById('trxSumKet').innerText = trxData.keterangan || '-';
  const tbody = document.getElementById('trxSummaryListBody');
  if (tbody) tbody.innerHTML = (trxData.items || []).map(item => `<tr><td><div class="fw-semibold">${escapeHtml(item.partNumber || '')}</div><div class="text-muted small">${escapeHtml(item.namaPart || '')}</div></td><td class="text-center fw-bold">${toSafeNumber(item.qty, 0, 0)}</td><td class="text-center">${escapeHtml(item.satuan || 'Pcs')}</td></tr>`).join('') || '<tr><td colspan="3" class="text-center text-muted">Tidak ada item</td></tr>';
  const modalEl = document.getElementById('trxSummaryModal');
  if (modalEl) { trxSummaryModalInstance = bootstrap.Modal.getOrCreateInstance(modalEl); trxSummaryModalInstance.show(); }
}

function cancelTrxSummary() { pendingTrxSummary = null; trxSummaryModalInstance?.hide(); }

function saveAndPrintTrxSummary() {
  if (!pendingTrxSummary) return;
  const htmlForm = buildOutboundFormHtml(pendingTrxSummary);
  if (document.getElementById('printPreviewContent')) document.getElementById('printPreviewContent').innerHTML = htmlForm;
  if (document.getElementById('printArea')) document.getElementById('printArea').innerHTML = htmlForm;
  trxSummaryModalInstance?.hide();
  const modalEl = document.getElementById('printPreviewModal');
  if (modalEl) { printPreviewModalInstance = bootstrap.Modal.getOrCreateInstance(modalEl); printPreviewModalInstance.show(); }
}

// Saat dicetak hanya form picking list yang keluar di kertas
function triggerActualPrint() {
  document.body.classList.add('printing-picklist');
  document.getElementById('printPreviewModal')?.addEventListener('hidden.bs.modal', () => document.body.classList.remove('printing-picklist'), { once: true });
  window.print();
}

function applyLocalStockDeltaToCache_(tipe, items) {
  if (!Array.isArray(masterCache) || !Array.isArray(items)) return;
  items.forEach((it) => {
    const target = masterCache.find(m => dsNormalizeKey_(m.partNumber) === dsNormalizeKey_(it.partNumber));
    const qty = Number(it.qty) || 0;
    if (!target || qty <= 0) return;
    const curTotal = getTotalStockValue_(target), curPs = getPitStockValue_(target), curWh = getIndukStockValue_(target);
    if (tipe === 'IN') { target.warehouse = curWh + qty; target.stockGudangInduk = curWh + qty; target.stock = curTotal + qty; target.stok = curTotal + qty; }
    else if (tipe === 'OUT' || tipe === 'PIT_OUT') { target.warehouse = Math.max(0, curWh - qty); target.stockGudangInduk = Math.max(0, curWh - qty); target.stock = Math.max(0, curTotal - qty); target.stok = Math.max(0, curTotal - qty); }
    else if (tipe === 'MUTASI') { const moved = Math.min(curWh, qty); target.warehouse = Math.max(0, curWh - moved); target.stockGudangInduk = Math.max(0, curWh - moved); target.pitstop = curPs + moved; target.stockTambang = curPs + moved; }
    else if (tipe === 'PAKAI_MUTASI') { target.pitstop = Math.max(0, curPs - qty); target.stockTambang = Math.max(0, curPs - qty); target.stock = Math.max(0, curTotal - qty); target.stok = Math.max(0, curTotal - qty); }
  });
}

async function processCheckout() {
  if (cartItems.length === 0) return alert('Keranjang masih kosong!');
  const activeUser = currentUser || loadSessionUser();
  if (!activeUser) return alert('Sesi pengguna tidak ditemukan, silakan login ulang.');
  const pitOnly = isPitStopRole(activeUser);
  const tipeDipilih = pitOnly ? 'PIT_OUT' : (document.getElementById('trxTipe')?.value || 'OUT');
  const kepadaVal = String(document.getElementById('trxKepada')?.value || '').trim();
  const ketVal = String(document.getElementById('trxKeterangan')?.value || '').trim();
  const karyawanVal = String(document.getElementById('trxKaryawan')?.value || '').trim();
  if (pitOnly && !kepadaVal && !ketVal) return alert('Untuk pemakaian unit di Pitstop, isi Tujuan atau Keterangan terlebih dahulu.');
  const detectedLambung = extractNoLambung(`${kepadaVal} ${ketVal}`);
  const finalKepada = kepadaVal || (pitOnly ? (detectedLambung || 'Unit Pitstop Tambang') : getDefaultKepadaSafe());
  const finalKet = pitOnly ? (ketVal ? `[PITSTOP] ${ketVal}` : `[PITSTOP] Pemakaian Unit ${finalKepada}`) : (tipeDipilih === 'MUTASI' ? (ketVal || 'stock gudang tambang') : ketVal);

  const payload = {
    tipe: tipeDipilih, source: pitOnly ? 'PITSTOP' : 'MAIN', isPitStop: pitOnly, keterangan: finalKet,
    kepada: finalKepada, unit: detectedLambung || finalKepada, noLambung: detectedLambung, karyawan: karyawanVal,
    user: activeUser.nama || activeUser.username,
    items: cartItems.map(c => ({ partNumber: c.partNumber, namaPart: c.namaPart, lokasi: c.lokasi || '-', satuan: c.satuan || 'Pcs', qty: toSafeNumber(c.qty, 1, 1), qtyDiterima: toSafeNumber(c.qty, 1, 1), selisihManual: '', noPo: c.noPo || '', noLambung: detectedLambung, unit: detectedLambung || finalKepada, keteranganItem: finalKet }))
  };

  try {
    const res = await window.WmsDb.submitTransaction(payload);
    if (res && res.success) {
      applyLocalStockDeltaToCache_(tipeDipilih, payload.items);
      const mergedItems = ((res.items && res.items.length) ? res.items : payload.items).map((it, i) => ({ ...payload.items[i], ...it, lokasi: it.lokasi || (payload.items[i] && payload.items[i].lokasi) || '-', keteranganItem: (payload.items[i] && payload.items[i].keteranganItem) || finalKet }));
      cartItems = []; renderCart();
      if (document.getElementById('trxKeterangan')) document.getElementById('trxKeterangan').value = '';
      if (document.getElementById('trxKaryawan')) document.getElementById('trxKaryawan').value = '';
      if (pitOnly && document.getElementById('trxKepada')) document.getElementById('trxKepada').value = '';
      await loadMasterCache();
      if (!pitOnly) { await loadDailyStock(true); refreshDashboard(); loadRecap(); }
      openTrxSummaryModal({ ...payload, ...res, keterangan: finalKet, items: mergedItems });
    } else alert('Gagal: ' + ((res && res.message) || 'Transaksi gagal diproses.'));
  } catch (err) { showAppError(err); }
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
}
function triggerCameraCapture(mode) { const el = document.getElementById(mode === 'edit' ? 'editFotoCamera' : 'mFotoCamera'); if (el) { el.value = ''; el.click(); } }
function renderMasterPhotoDrafts(mode) {
  const isEdit = mode === 'edit';
  const container = document.getElementById(isEdit ? 'editFotoPreviewList' : 'mFotoPreviewList');
  if (!container) return;
  const existingHtml = (isEdit ? editMasterExistingUrls : []).map((url, idx) => `<div class="photo-draft-thumb"><img src="${escapeHtml(url)}" alt="Foto"><button type="button" class="photo-draft-remove" onclick="removeMasterExistingPhoto(${idx})">&times;</button></div>`).join('');
  const newHtml = (isEdit ? editMasterNewPhotos : addMasterNewPhotos).map((photo, idx) => `<div class="photo-draft-thumb"><img src="${escapeHtml(photo.base64)}" alt="Foto"><button type="button" class="photo-draft-remove" onclick="removeMasterNewPhoto('${isEdit ? 'edit' : 'add'}', ${idx})">&times;</button></div>`).join('');
  container.innerHTML = (existingHtml + newHtml) || '<small class="text-muted">Belum ada foto dipilih.</small>';
}
function removeMasterExistingPhoto(idx) { editMasterExistingUrls.splice(idx, 1); renderMasterPhotoDrafts('edit'); }
function removeMasterNewPhoto(mode, idx) { if (mode === 'edit') editMasterNewPhotos.splice(idx, 1); else addMasterNewPhotos.splice(idx, 1); renderMasterPhotoDrafts(mode); }
async function handleMasterPhotosSelected(e, mode) {
  const files = Array.from((e && e.target && e.target.files) || []);
  const targetArr = mode === 'edit' ? editMasterNewPhotos : addMasterNewPhotos;
  for (let i = 0; i < files.length; i++) {
    if (files[i] && files[i].type && files[i].type.startsWith('image/')) targetArr.push({ base64: await readFileAsBase64(files[i]), name: files[i].name });
  }
  renderMasterPhotoDrafts(mode);
}
function getItemPhotoUrls_(item) {
  if (!item) return [];
  if (Array.isArray(item.fotoUrls) && item.fotoUrls.length > 0) return item.fotoUrls.filter(Boolean);
  if (!item.fotoUrl) return [];
  const raw = String(item.fotoUrl).trim();
  if (raw.startsWith('[')) { try { const p = JSON.parse(raw); if (Array.isArray(p)) return p.filter(Boolean); } catch (e) {} }
  return [raw];
}

async function handleSaveMaster(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSaveMaster');
  if (btn) { btn.disabled = true; btn.innerText = 'Menyimpan...'; }
  try {
    const firstPhoto = addMasterNewPhotos[0] || { base64: '', name: '' };
    const res = await window.WmsDb.saveMasterBarang({
      partNumber: document.getElementById('mPartNum').value, namaPart: document.getElementById('mNama').value,
      statusBarang: document.getElementById('mStatus')?.value || 'STOCK',
      typeUnit: document.getElementById('mUnit').value, jenisPart: document.getElementById('mJenis').value,
      lokasi: document.getElementById('mLokasi').value, satuan: document.getElementById('mSatuan').value,
      minStock: document.getElementById('mMinStock').value, maxStock: document.getElementById('mMaxStock').value,
      initialStock: document.getElementById('mInitStock').value, dimensi: document.getElementById('mDimensi').value,
      deskripsi: document.getElementById('mDeskripsi').value, fotoBase64: firstPhoto.base64, fotoName: firstPhoto.name, fotoList: addMasterNewPhotos.slice()
    });
    alert(res.message || 'Selesai');
    if (res.success) {
      document.getElementById('formMaster').reset(); addMasterNewPhotos = []; renderMasterPhotoDrafts('add');
      await loadMasterCache(); refreshDashboard(); await loadDailyStock(true);
    }
  } catch (err) { showAppError(err); } finally { if (btn) { btn.disabled = false; btn.innerHTML = '<i class="bi bi-save me-1"></i> Simpan Part'; } }
}

let masterStatusFilter = 'ALL';
function selectMasterStatus(value, btnEl) {
  masterStatusFilter = value;
  document.querySelectorAll('#masterStatusChips .filter-chip').forEach(b => b.classList.toggle('active', b === btnEl));
  filterMasterTable(document.getElementById('masterSearchInput')?.value || '');
}

function renderMasterTable(list) {
  const tbody = document.getElementById('masterTableBody');
  const noteEl = document.getElementById('masterLimitNote');
  if (!tbody) return;
  const items = (Array.isArray(list) ? list : []).filter(m => masterStatusFilter === 'ALL' || getStatusBarang_(m) === masterStatusFilter);
  if (noteEl) noteEl.innerText = items.length > MASTER_VISIBLE_LIMIT ? `Tampil ${MASTER_VISIBLE_LIMIT} baris pertama di layar dari ${items.length} data • Scroll ke bawah untuk lainnya` : `Menampilkan ${items.length} data master barang`;
  tbody.innerHTML = items.length ? items.map(m => {
    const editIdx = Math.max(0, masterCache.findIndex(item => item.partNumber === m.partNumber));
    const stokVal = toSafeNumber(getTotalStockValue_(m), 0, 0), minVal = toSafeNumber(m.minStock, 0, 0), maxVal = toSafeNumber(m.maxStock, 0, 0);
    let badge = '<span class="badge bg-success">Aman</span>';
    if (stokVal <= minVal) badge = '<span class="badge bg-warning text-dark">Reorder</span>';
    if (maxVal > 0 && stokVal > maxVal) badge = '<span class="badge bg-info text-dark">Over</span>';
    return `<tr><td class="fw-bold text-primary">${escapeHtml(m.partNumber)}</td><td>${escapeHtml(m.namaPart)}</td><td>${escapeHtml(m.typeUnit)}</td><td><span class="badge bg-secondary">${escapeHtml(m.lokasi)}</span></td><td class="fw-bold">${stokVal} ${escapeHtml(m.satuan)}</td><td>${minVal}</td><td>${maxVal > 0 ? maxVal : '-'}</td><td>${badge}</td><td>${statusBadge_(getStatusBarang_(m))}</td><td class="text-center"><button type="button" class="btn btn-sm btn-outline-primary py-0 px-2" onclick="openEditMasterModal(${editIdx})"><i class="bi bi-pencil-square"></i></button></td></tr>`;
  }).join('') : '<tr><td colspan="10" class="text-center text-muted py-3">Belum ada data</td></tr>';
}

function filterMasterTable(kw) {
  const q = String(kw || '').toLowerCase().trim();
  if (!q) return renderMasterTable(masterCache);
  renderMasterTable(masterCache.filter(m => [m.partNumber, m.namaPart, m.typeUnit, m.jenisPart, m.lokasi].some(v => String(v || '').toLowerCase().includes(q))));
}

function openEditMasterModal(index) {
  const item = masterCache[index];
  if (!item) return;
  document.getElementById('editOrigPartNum').value = item.partNumber; document.getElementById('editRowNum').value = item.row || '';
  document.getElementById('editPartNum').value = item.partNumber; document.getElementById('editNama').value = item.namaPart;
  document.getElementById('editUnit').value = item.typeUnit; document.getElementById('editJenis').value = item.jenisPart;
  document.getElementById('editLokasi').value = item.lokasi; document.getElementById('editSatuan').value = item.satuan;
  document.getElementById('editMinStock').value = item.minStock; document.getElementById('editMaxStock').value = item.maxStock;
  document.getElementById('editStock').value = getTotalStockValue_(item); document.getElementById('editDimensi').value = item.dimensi;
  document.getElementById('editDeskripsi').value = item.deskripsi; document.getElementById('editFoto').value = '';
  if (document.getElementById('editStatus')) document.getElementById('editStatus').value = getStatusBarang_(item);
  editMasterExistingUrls = getItemPhotoUrls_(item); editMasterNewPhotos = []; renderMasterPhotoDrafts('edit');
  editMasterModalInstance = bootstrap.Modal.getOrCreateInstance(document.getElementById('editMasterModal'));
  editMasterModalInstance.show();
}

async function handleUpdateMaster(e) {
  e.preventDefault();
  const btn = document.getElementById('btnUpdateMaster');
  if (btn) { btn.disabled = true; btn.innerText = 'Menyimpan...'; }
  try {
    const firstPhoto = editMasterNewPhotos[0] || { base64: '', name: '' };
    const res = await window.WmsDb.updateMasterBarang({
      originalPartNumber: document.getElementById('editOrigPartNum').value, row: document.getElementById('editRowNum').value,
      partNumber: document.getElementById('editPartNum').value, namaPart: document.getElementById('editNama').value,
      statusBarang: document.getElementById('editStatus')?.value || '',
      typeUnit: document.getElementById('editUnit').value, jenisPart: document.getElementById('editJenis').value,
      lokasi: document.getElementById('editLokasi').value, satuan: document.getElementById('editSatuan').value,
      minStock: document.getElementById('editMinStock').value, maxStock: document.getElementById('editMaxStock').value,
      stock: document.getElementById('editStock').value, dimensi: document.getElementById('editDimensi').value,
      deskripsi: document.getElementById('editDeskripsi').value, fotoBase64: firstPhoto.base64, fotoName: firstPhoto.name,
      existingFotoUrls: editMasterExistingUrls.slice(), fotoList: editMasterNewPhotos.slice()
    });
    alert(res.message || 'Selesai');
    if (res.success) {
      editMasterModalInstance?.hide(); editMasterExistingUrls = []; editMasterNewPhotos = []; renderMasterPhotoDrafts('edit');
      await loadMasterCache(); refreshDashboard(); await loadDailyStock(true);
    }
  } catch (err) { showAppError(err); } finally { if (btn) { btn.disabled = false; btn.innerText = 'Simpan Perubahan'; } }
}

function openKatalogDetailModal(partNumber) {
  const item = masterCache.find(m => String(m.partNumber || '').trim().toUpperCase() === String(partNumber || '').trim().toUpperCase());
  if (!item) return;
  const photos = getItemPhotoUrls_(item);
  const displayPhotos = photos.length > 0 ? photos : ['https://placehold.co/600x360/e2e8f0/475569?text=No+Image'];
  if (document.getElementById('katDetailTitle')) document.getElementById('katDetailTitle').innerText = item.namaPart || '-';
  if (document.getElementById('katDetailPartNum')) document.getElementById('katDetailPartNum').innerText = `Part Number: ${item.partNumber || '-'}`;
  if (document.getElementById('katDetailPhotoCount')) document.getElementById('katDetailPhotoCount').innerText = `${displayPhotos.length} Foto`;
  const trackEl = document.getElementById('katDetailSwipeTrack');
  if (trackEl) { trackEl.innerHTML = displayPhotos.map((src, idx) => `<div class="catalog-swipe-slide"><img src="${escapeHtml(src)}" alt="Foto ${idx + 1}"></div>`).join(''); trackEl.scrollLeft = 0; }
  document.getElementById('katDetailUnit').innerText = item.typeUnit || '-';
  document.getElementById('katDetailJenis').innerText = item.jenisPart || '-';
  document.getElementById('katDetailLokasi').innerText = item.lokasi || '-';
  document.getElementById('katDetailStok').innerText = `${toSafeNumber(getTotalStockValue_(item), 0, 0)} ${item.satuan || 'Pcs'} (Pit: ${toSafeNumber(getPitStockValue_(item), 0, 0)})`;
  document.getElementById('katDetailMinMax').innerText = `${toSafeNumber(item.minStock, 0, 0)} / ${item.maxStock > 0 ? item.maxStock : '-'}`;
  document.getElementById('katDetailDimensi').innerText = item.dimensi || '-';
  document.getElementById('katDetailDeskripsi').innerText = item.deskripsi || '-';
  const addBtn = document.getElementById('katDetailAddCartBtn');
  if (addBtn) addBtn.onclick = () => { katalogDetailModalInstance?.hide(); addPartFromCatalog(item.partNumber); switchPage('kasir'); };
  katalogDetailModalInstance = bootstrap.Modal.getOrCreateInstance(document.getElementById('katalogDetailModal'));
  katalogDetailModalInstance.show();
}

function selectKatalogChip(chipVal, btnEl) {
  document.querySelectorAll('#katalogFilterChips .filter-chip').forEach(b => b.classList.remove('active'));
  btnEl?.classList.add('active');
  if (document.getElementById('katalogSearchInput')) document.getElementById('katalogSearchInput').value = chipVal || '';
  renderKatalog(chipVal || '');
}

function renderKatalog(kw) {
  const grid = document.getElementById('katalogGrid');
  if (!grid) return;
  const q = String(kw || '').toLowerCase().trim();
  const pitOnly = isPitStopRole(currentUser);
  const pool = pitOnly ? masterCache.filter(m => isItemInPitstop_(m)) : getStockOnlyList_();
  const filtered = q ? pool.filter(m => [m.partNumber, m.namaPart, m.typeUnit, m.jenisPart, m.lokasi].some(v => String(v || '').toLowerCase().includes(q))) : pool;
  grid.innerHTML = filtered.slice(0, 60).map(m => {
    const photos = getItemPhotoUrls_(m);
    const imgSrc = photos[0] || 'https://placehold.co/400x200/e2e8f0/475569?text=No+Image';
    const stokPit = toSafeNumber(getPitStockValue_(m), 0, 0), stokTotal = toSafeNumber(getTotalStockValue_(m), 0, 0);
    const safePartAttr = escapeHtml(String(m.partNumber || '').replace(/'/g, ''));
    const stokInfo = pitOnly ? `<span class="badge bg-info text-dark">Pit: ${stokPit} | Total: ${stokTotal} ${escapeHtml(m.satuan || 'Pcs')}</span>` : `<span class="badge bg-primary">Stok: ${stokTotal} ${escapeHtml(m.satuan || 'Pcs')}</span>`;
    return `<div class="col-sm-6 col-md-4 col-lg-3"><div class="card catalog-card h-100 bg-white"><div class="position-relative" style="cursor:pointer;" onclick="openKatalogDetailModal('${safePartAttr}')"><img src="${escapeHtml(imgSrc)}" class="card-img-top catalog-img" alt="${escapeHtml(m.namaPart)}" loading="lazy">${photos.length > 1 ? `<span class="badge bg-dark bg-opacity-75 position-absolute top-0 end-0 m-2"><i class="bi bi-images me-1"></i>${photos.length}</span>` : ''}</div><div class="card-body d-flex flex-column justify-content-between"><div style="cursor:pointer;" onclick="openKatalogDetailModal('${safePartAttr}')"><div class="d-flex justify-content-between align-items-start gap-1 mb-1"><span class="fw-bold text-primary small">${escapeHtml(m.partNumber)}</span><span class="badge bg-secondary">${escapeHtml(m.lokasi || '-')}</span></div><h6 class="fw-bold mb-1">${escapeHtml(m.namaPart)}</h6><div class="small text-muted mb-2">${escapeHtml(m.typeUnit || '-')} • ${escapeHtml(m.jenisPart || '-')}</div></div><div class="d-flex justify-content-between align-items-center pt-2 border-top gap-1">${stokInfo}<button type="button" class="btn btn-sm btn-outline-success" onclick="addPartFromCatalog('${safePartAttr}'); switchPage('kasir')">${pitOnly ? '<i class="bi bi-box-arrow-up-right me-1"></i> Pakai' : '<i class="bi bi-cart-plus"></i>'}</button></div></div></div></div>`;
  }).join('') || `<div class="col-12 text-center text-muted py-4">${escapeHtml(pitOnly ? 'Belum ada barang hasil mutasi di Pitstop Tambang.' : 'Tidak ada barang yang cocok.')}</div>`;
}

function searchPartForOpname(kw) {
  const drop = document.getElementById('soSearchDropdown');
  if (!drop) return;
  if (!kw.trim()) { drop.innerHTML = ''; return; }
  const q = kw.toLowerCase();
  const pitOnly = isPitStopRole(currentUser);
  const pool = pitOnly ? masterCache.filter(i => isItemInPitstop_(i) || getTotalStockValue_(i) > 0) : masterCache;
  drop.innerHTML = pool.filter(i => String(i.partNumber || '').toLowerCase().includes(q) || String(i.namaPart || '').toLowerCase().includes(q)).slice(0, 8)
    .map(m => `<button type="button" class="list-group-item list-group-item-action py-1 small" onclick="addPartToOpname('${escapeHtml(String(m.partNumber || '').replace(/'/g, ''))}')"><strong>${escapeHtml(m.partNumber)}</strong> - ${escapeHtml(m.namaPart)} <span class="badge bg-secondary float-end">Pit: ${toSafeNumber(getPitStockValue_(m), 0, 0)} | Total: ${toSafeNumber(getTotalStockValue_(m), 0, 0)}</span></button>`).join('');
}

function addPartToOpname(partNumber) {
  const item = masterCache.find(i => String(i.partNumber || '').toUpperCase() === String(partNumber || '').trim().toUpperCase());
  if (!item) return alert(`Part Number ${partNumber} tidak ditemukan.`);
  if (soItems.some(s => s.partNumber === item.partNumber)) return alert('Part sudah ada di daftar Stock Opname.');
  const pitMode = isPitStopRole(currentUser) || document.getElementById('soMode')?.value === 'PIT_BALANCE';
  const sistemVal = toSafeNumber(pitMode ? getPitStockValue_(item) : getTotalStockValue_(item), 0, 0);
  soItems.push({ partNumber: item.partNumber, namaPart: item.namaPart, lokasi: item.lokasi, satuan: item.satuan || 'Pcs', sistem: sistemVal, fisik: sistemVal });
  if (document.getElementById('soSearchInput')) document.getElementById('soSearchInput').value = '';
  if (document.getElementById('soSearchDropdown')) document.getElementById('soSearchDropdown').innerHTML = '';
  renderOpnameTable();
}

function renderOpnameTable() {
  const tbody = document.getElementById('soTableBody');
  if (!tbody) return;
  tbody.innerHTML = soItems.map((s, idx) => {
    const sistemNum = toSafeNumber(s.sistem, 0, 0), fisikNum = toSafeNumber(s.fisik, 0, 0), selisih = fisikNum - sistemNum;
    const selisihText = selisih === 0 ? '<span class="badge bg-success-subtle text-success">Sesuai (0)</span>' : (selisih > 0 ? `<span class="badge bg-primary-subtle text-primary">Selisih +${selisih} (Lebih)</span>` : `<span class="badge bg-danger-subtle text-danger">Selisih ${selisih} (Kurang)</span>`);
    return `<tr><td><div class="fw-bold">${escapeHtml(s.partNumber)}</div><div class="small text-muted">${escapeHtml(s.namaPart)}</div></td><td><span class="badge bg-secondary">${escapeHtml(s.lokasi || '-')}</span></td><td class="fw-bold">${sistemNum} ${escapeHtml(s.satuan)}</td><td><input type="number" min="0" class="form-control form-control-sm" value="${fisikNum}" oninput="soItems[${idx}].fisik = toSafeNumber(this.value, 0, 0); renderOpnameTable()"></td><td>${selisihText}</td><td><button type="button" class="btn btn-sm btn-outline-danger" onclick="soItems.splice(${idx},1); renderOpnameTable()"><i class="bi bi-trash"></i></button></td></tr>`;
  }).join('') || '<tr><td colspan="6" class="text-center text-muted">Belum ada barang dipilih</td></tr>';
}

async function processStockOpname() {
  if (soItems.length === 0) return alert('Daftar Stock Opname masih kosong!');
  const activeUser = currentUser || loadSessionUser();
  if (!activeUser) return alert('Sesi pengguna tidak ditemukan.');
  const pitOnly = isPitStopRole(activeUser);
  const rawCatatan = String(document.getElementById('soCatatan')?.value || '').trim();
  try {
    const res = await window.WmsDb.submitStockOpname({
      mode: pitOnly ? 'PIT_BALANCE' : (document.getElementById('soMode')?.value || 'FULL'),
      source: pitOnly ? 'PITSTOP' : 'MAIN',
      catatan: pitOnly ? (rawCatatan ? `[PITSTOP OPNAME] ${rawCatatan}` : '[PITSTOP OPNAME] Penyesuaian Stok Fisik Pitstop') : rawCatatan,
      user: activeUser.nama || activeUser.username,
      items: soItems.map(s => ({ partNumber: s.partNumber, fisik: toSafeNumber(s.fisik, 0, 0) }))
    });
    if (res && res.success) {
      alert(`Stock Opname berhasil disimpan! No. BA: ${res.noBeritaAcara || '-'}`);
      soItems = []; renderOpnameTable();
      if (document.getElementById('soCatatan')) document.getElementById('soCatatan').value = '';
      await loadMasterCache();
      if (!pitOnly) { await loadDailyStock(true); refreshDashboard(); loadRecap(); }
    } else alert('Gagal: ' + ((res && res.message) || 'Stock Opname gagal.'));
  } catch (err) { showAppError(err); }
}

function resolveRowUnitLabel(row) {
  if (row && row.noLambung && String(row.noLambung).trim() !== '-') return String(row.noLambung).trim().toUpperCase();
  if (row && row.unit && String(row.unit).trim() !== '-') return String(row.unit).trim().toUpperCase();
  const fromText = extractNoLambung(`${(row && row.kepada) || ''} ${(row && row.keterangan) || ''}`);
  if (fromText) return fromText;
  const masterMatch = masterCache.find(m => String(m.partNumber || '').trim().toUpperCase() === String((row && row.partNumber) || '').trim().toUpperCase());
  return masterMatch && masterMatch.typeUnit ? String(masterMatch.typeUnit).trim().toUpperCase() : '-';
}

function buildUnitTrackSummaryHtml(rawUnitText, items) {
  const safeItems = Array.isArray(items) ? items : [];
  const totalQty = safeItems.reduce((acc, item) => acc + toSafeNumber(item.qty, 0, 0), 0);
  const partMap = {};
  safeItems.forEach(item => {
    const pn = String(item.partNumber || '-').trim() || '-', satuan = String(item.satuan || 'Pcs').trim() || 'Pcs', key = `${pn}__${satuan}`;
    if (!partMap[key]) partMap[key] = { partNumber: pn, namaPart: String(item.namaPart || '').trim(), satuan, qty: 0 };
    partMap[key].qty += toSafeNumber(item.qty, 0, 0);
  });
  const partRowsHtml = Object.values(partMap).sort((a, b) => b.qty - a.qty).map(p => `<div class="d-flex justify-content-between align-items-center py-1 border-top"><div class="pe-2 text-truncate"><span class="fw-semibold">${escapeHtml(p.partNumber)}</span>${p.namaPart ? `<span class="text-muted">• ${escapeHtml(p.namaPart)}</span>` : ''}</div><span class="badge bg-primary-subtle text-primary border text-nowrap">${toSafeNumber(p.qty, 0, 0)} ${escapeHtml(p.satuan)}</span></div>`).join('');
  return `<div class="d-flex justify-content-between align-items-center mb-1"><strong class="text-primary">Track: ${escapeHtml(rawUnitText)}</strong><span class="badge bg-dark">${safeItems.length} trx • Total ${totalQty}</span></div><div style="max-height:110px;overflow-y:auto;">${partRowsHtml || '<div class="text-muted">Tidak ada part pada unit ini</div>'}</div>`;
}

function resetRecapFilter() {
  const todayStr = formatLocalDateInput(new Date());
  if (document.getElementById('recapStartDate')) document.getElementById('recapStartDate').value = todayStr;
  if (document.getElementById('recapEndDate')) document.getElementById('recapEndDate').value = todayStr;
  if (document.getElementById('recapTipe')) document.getElementById('recapTipe').value = 'ALL';
  if (document.getElementById('recapStatus')) document.getElementById('recapStatus').value = 'ALL';
  if (document.getElementById('recapUnit')) document.getElementById('recapUnit').value = '';
  if (document.getElementById('recapKeyword')) document.getElementById('recapKeyword').value = '';
  const summaryEl = document.getElementById('recapUnitSummary');
  if (summaryEl) { summaryEl.className = 'small text-muted mt-1'; summaryEl.innerHTML = ''; }
  loadRecap();
}

async function loadRecap() {
  const tbody = document.getElementById('recapTableBody');
  const summaryEl = document.getElementById('recapUnitSummary');
  if (!tbody) return;
  try {
    if (!masterCache || masterCache.length === 0) await loadMasterCache();
    const rawUnitInput = String(document.getElementById('recapUnit')?.value || '').trim();
    const unitTokens = rawUnitInput.toLowerCase().split(/[\s/,;|]+/).map(t => t.trim()).filter(Boolean);
    const rows = await window.WmsDb.getRecapTransactions({
      startDate: document.getElementById('recapStartDate')?.value || '',
      endDate: document.getElementById('recapEndDate')?.value || '',
      tipe: document.getElementById('recapTipe')?.value || 'ALL',
      keyword: document.getElementById('recapKeyword')?.value || ''
    });
    let list = (Array.isArray(rows) ? rows : []).map(r => ({
      ...r,
      unitLabel: resolveRowUnitLabel(r),
      statusBarang: r.statusBarang || getStatusBarang_(findMasterByPn_(r.partNumber))
    }));
    const statusFilter = document.getElementById('recapStatus')?.value || 'ALL';
    if (statusFilter !== 'ALL') list = list.filter(r => r.statusBarang === statusFilter);
    if (unitTokens.length > 0) {
      list = list.filter(r => {
        const masterMatch = masterCache.find(m => String(m.partNumber || '').trim().toUpperCase() === String(r.partNumber || '').trim().toUpperCase());
        const combined = [r.unitLabel, r.noLambung, r.unit, r.kepada, r.keterangan, masterMatch?.typeUnit].map(v => String(v || '').toLowerCase()).join(' ');
        return unitTokens.every(token => combined.includes(token));
      });
    }
    recapCache = list;
    if (summaryEl) {
      summaryEl.className = unitTokens.length > 0 ? 'mt-2 px-2 py-1 rounded bg-light border small text-dark' : 'small text-muted mt-1';
      summaryEl.innerHTML = unitTokens.length > 0 ? buildUnitTrackSummaryHtml(rawUnitInput, recapCache) : '';
    }
    tbody.innerHTML = recapCache.length ? recapCache.map(r => `<tr><td class="fw-bold text-nowrap">${escapeHtml(r.noTrx)}</td><td class="text-nowrap">${escapeHtml(r.waktu)}</td><td><span class="badge bg-primary">${escapeHtml(r.tipe)}</span></td><td>${statusBadge_(r.statusBarang)}</td><td class="fw-bold">${escapeHtml(r.partNumber)}</td><td>${escapeHtml(r.namaPart)}</td><td><span class="badge bg-light text-dark border">${escapeHtml(r.unitLabel)}</span></td><td>${escapeHtml(r.lokasi)}</td><td class="text-end">${toSafeNumber(r.qty, 0, 0)}</td><td class="text-end">${toSafeNumber(r.qtyDiterima, 0, 0)}</td><td class="text-end">${toSafeNumber(r.selisihTerima, 0, 0)}</td><td>${escapeHtml(r.satuan)}</td><td class="text-end">${toSafeNumber(r.stockSebelum, 0, 0)}</td><td class="text-end fw-bold">${toSafeNumber(r.stockSesudah, 0, 0)}</td><td>${escapeHtml(r.keterangan)}</td><td>${escapeHtml(r.user)}</td></tr>`).join('') : '<tr><td colspan="16" class="text-center text-muted py-3">Tidak ada data transaksi pada filter ini.</td></tr>';
  } catch (err) { showAppError(err); }
}

function exportRecapExcel() {
  if (!recapCache || recapCache.length === 0) return alert('Belum ada data recap untuk diunduh.');
  const ws = XLSX.utils.json_to_sheet(recapCache.map(r => ({ No_Transaksi: r.noTrx, Waktu: r.waktu, Tipe: r.tipe, Status: r.statusBarang, Part_Number: r.partNumber, Nama_Part: r.namaPart, No_Lambung_Unit: r.unitLabel || resolveRowUnitLabel(r), Lokasi: r.lokasi, Qty: r.qty, Qty_Diterima: r.qtyDiterima, Selisih_Terima: r.selisihTerima, Satuan: r.satuan, Stock_Sebelum: r.stockSebelum, Stock_Sesudah: r.stockSesudah, Keterangan: r.keterangan, User: r.user })));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Recap_Transaksi');
  XLSX.writeFile(wb, `Recap_WMS_MAP_TCM_${formatLocalDateInput(new Date())}.xlsx`);
}

function exportRecapPDF() {
  if (!recapCache || recapCache.length === 0) return alert('Belum ada data recap untuk diunduh.');
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) return alert('Library jsPDF belum termuat.');
  const doc = new jsPDF({ orientation: 'landscape' });
  doc.setFontSize(13);
  doc.text('RECAP TRANSAKSI WMS - PT MITRA ALAM PERSADA (SITE TCM)', 14, 14);
  doc.autoTable({ startY: 20, head: [['No. Trx', 'Waktu', 'Tipe', 'Status', 'Part Number', 'Nama Part', 'No. Lambung', 'Lokasi', 'Qty', 'Terima', 'Selisih', 'Sebelum', 'Sesudah', 'Keterangan', 'User']], body: recapCache.map(r => [r.noTrx, r.waktu, r.tipe, r.statusBarang, r.partNumber, r.namaPart, r.unitLabel || resolveRowUnitLabel(r), r.lokasi, r.qty, r.qtyDiterima, r.selisihTerima, r.stockSebelum, r.stockSesudah, r.keterangan, r.user]), styles: { fontSize: 7.5 } });
  doc.save(`Recap_WMS_MAP_TCM_${formatLocalDateInput(new Date())}.pdf`);
}

function exportAlertExcel(mode) {
  if (!dashboardCache) return alert('Data alert belum dimuat.');
  let rows = mode === 'REORDER' ? (dashboardCache.reorderList || []) : mode === 'DEAD' ? (dashboardCache.deadStockList || []) : [...(dashboardCache.reorderList || []), ...(dashboardCache.overStockList || []), ...(dashboardCache.deadStockList || [])];
  if (!rows.length) return alert('Tidak ada item alert untuk mode ini.');
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Alert_Stok');
  XLSX.writeFile(wb, `Alert_WMS_MAP_TCM_${mode}_${formatLocalDateInput(new Date())}.xlsx`);
}