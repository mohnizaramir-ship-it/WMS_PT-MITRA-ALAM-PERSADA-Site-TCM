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
  if (menuKatalogSpan) menuKatalogSpan.innerText = pitOnly ? 'Katalog Pitstop' : 'Katalog Barang';

  const katalogTitle = document.getElementById('katalogPageTitle');
  const katalogSub = document.getElementById('katalogPageSubtitle');
  if (katalogTitle && katalogSub) {
    katalogTitle.innerText = pitOnly ? 'Katalog Barang Pitstop Tambang (Hasil Mutasi)' : 'Katalog Sparepart & Cek Lokasi';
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

  saveActivePage(safePage);
  syncBottomNav(safePage);

  document.querySelectorAll('.app-page').forEach(p => p.classList.add('d-none'));

  if (safePage === 'rpl' || safePage === 'rpl_dashboard' || safePage === 'rpl_cart') {
    document.getElementById('rplWorkspaceSection')?.classList.remove('d-none');
    const subView = safePage === 'rpl_cart' ? 'cart' : 'catalog';
    if (window.initRplModule) window.initRplModule(currentUser, subView);
  } else {
    document.getElementById('page-' + safePage)?.classList.remove('d-none');
  }

  document.querySelectorAll('.nav-link-custom').forEach(n => n.classList.remove('active'));
  const activeNav = (el && el.classList && el.classList.contains('nav-link-custom'))
    ? el : document.querySelector(`.nav-link-custom[onclick*="'${safePage}'"]`);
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

async function initAppData() {
  const rplOnly = isRplRole(currentUser);
  const pitOnly = isPitStopRole(currentUser);
  const supervisor = isSupervisorRole(currentUser);
  if (supervisor) { loadSettingAccounts(); refreshSettingAccountsFromDb(); }
  await loadMasterCache();
  if (rplOnly && window.initRplModule) {
    window.initRplModule(currentUser, activePageId === 'rpl_cart' ? 'cart' : 'catalog');
    return;
  }
  handleTrxTipeChange();
  if (!pitOnly) { refreshDashboard(); loadDailyStock(); resetRecapFilter(); }
}

// Catatan: seluruh fungsi lain di js/app.js (setting akun RPC, barcode scanner,
// daily stock, dashboard, master, katalog, kasir, opname, recap) tetap dipertahankan
// persis seperti kiriman Anda di atas.
