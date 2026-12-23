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
const DEFAULT_ROLE_LIST = ['SUPERVISOR', 'ADMIN', 'PITSTOP', 'PART RPL'];
const MASTER_VISIBLE_LIMIT = 12;

let currentUser = null;
let activePageId = 'dashboard';
let alertViewMode = 'REORDER_OVER'; // 'REORDER_OVER' | 'DEAD'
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

// Draft foto untuk Master Barang (Tambah & Edit)
let addMasterNewPhotos = []; // [{ base64, name }]
let editMasterExistingUrls = []; // [url]
let editMasterNewPhotos = []; // [{ base64, name }]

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

function isSupervisorRole(user) {
  const u = user || currentUser || loadSessionUser();
  const roleStr = String((u && u.role) || '').trim().toUpperCase();
  return ['SUPERVISOR', 'SPV'].includes(roleStr);
}

function getPitStockValue_(item) {
  if (!item) return 0;
  const candidates = [
    item.stockTambang,
    item.stokTambang,
    item.stockPitstop,
    item.stokPitstop,
    item.stockMutasi,
    item.stokMutasi,
    item.pitStop,
    item.pitstop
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
  const candidates = [
    item.stockGudangInduk,
    item.stokGudangInduk,
    item.warehouse,
    item.stockWarehouse
  ];
  for (const val of candidates) {
    if (val !== undefined && val !== null && val !== '') {
      const num = Number(val);
      if (!Number.isNaN(num)) return num;
    }
  }
  const total = getTotalStockValue_(item);
  const pit = getPitStockValue_(item);
  return Math.max(0, total - pit);
}

function isItemInPitstop_(item) {
  const pitStock = getPitStockValue_(item);
  const totalStock = getTotalStockValue_(item);
  if (pitStock > 0) return true;
  const loc = String((item && item.lokasi) || '').toUpperCase();
  if (totalStock > 0 && (loc.includes('PIT') || loc.includes('TAMBANG'))) return true;
  return false;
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
  const supervisor = isSupervisorRole(user);
  const roleLabel = String((user && user.role) || (pitOnly ? 'PITSTOP' : 'ADMIN')).toUpperCase();

  const roleBadge = document.getElementById('roleBadge');
  if (roleBadge) roleBadge.innerText = roleLabel;

  const mobileRoleBadge = document.getElementById('mobileRoleBadge');
  if (mobileRoleBadge) mobileRoleBadge.innerText = roleLabel;

  const mobileSub = document.getElementById('mobileRoleSubtitle');
  if (mobileSub) mobileSub.innerText = pitOnly ? 'Pitstop Tambang • Site TCM' : 'Gudang Induk • Site TCM';

  const dashNote = document.getElementById('dashboardRoleNote');
  if (dashNote) {
    dashNote.innerText = pitOnly
      ? 'Mode Pitstop Tambang: Pemakaian Part Unit, Katalog Mutasi Pitstop, dan Stock Opname'
      : 'Ringkasan stok & pergerakan barang PT Mitra Alam Persada';
  }

  const visibleForPit = ['katalog', 'kasir', 'opname'];
  const allMenuIds = ['dashboard', 'dailystock', 'kasir', 'master', 'katalog', 'totalfisik', 'alert', 'opname', 'recap', 'setting'];

  allMenuIds.forEach(id => {
    const menuEl = document.getElementById('menu-' + id);
    if (!menuEl) return;
    if (id === 'setting') {
      menuEl.classList.toggle('d-none', !supervisor);
    } else if (pitOnly) {
      menuEl.classList.toggle('d-none', !visibleForPit.includes(id));
    } else {
      menuEl.classList.remove('d-none');
    }
  });

  document.querySelectorAll('#mobileBottomNav .bottom-nav-item').forEach(btn => {
    const navKey = btn.getAttribute('data-nav');
    if (pitOnly) {
      btn.classList.toggle('d-none', !visibleForPit.includes(navKey));
    } else {
      btn.classList.remove('d-none');
    }
  });

  const menuKasirSpan = document.querySelector('#menu-kasir span');
  const menuKatalogSpan = document.querySelector('#menu-katalog span');
  if (menuKasirSpan) {
    menuKasirSpan.innerText = pitOnly ? 'Keluar Part Unit' : 'Transaksi / Kasir';
  }
  if (menuKatalogSpan) {
    menuKatalogSpan.innerText = pitOnly ? 'Katalog Pitstop' : 'Katalog Barang';
  }

  const katalogTitle = document.getElementById('katalogPageTitle');
  const katalogSub = document.getElementById('katalogPageSubtitle');
  if (katalogTitle && katalogSub) {
    katalogTitle.innerText = pitOnly
      ? 'Katalog Barang Pitstop Tambang (Hasil Mutasi)'
      : 'Katalog Sparepart & Cek Lokasi';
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
    if (trxKepada && !trxKepada.value.trim()) {
      trxKepada.placeholder = 'Wajib isi No. Lambung / Unit (Contoh: HD465-05, PC500-02)';
    }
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
    if (trxKepada) {
      trxKepada.placeholder = 'Contoh: TCM - Melak / Gudang Tambang';
    }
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
  try {
    sessionStorage.setItem(SESSION_PAGE_KEY, activePageId);
  } catch (e) {}
}

function loadSavedPage() {
  try {
    return sessionStorage.getItem(SESSION_PAGE_KEY) || 'dashboard';
  } catch (e) {
    return 'dashboard';
  }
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
    if (!isPitStopRole(activeUser)) {
      switchPage('dashboard', null, true);
      refreshDashboard();
      loadMasterCache();
    } else {
      switchPage('katalog', null, true);
      loadMasterCache();
    }
    try {
      window.history.pushState({ wmsGuard: true, page: 'app' }, '', window.location.href);
    } catch (e) {}
  });
}

function activateMainAppUI(user, targetPage) {
  currentUser = user;
  applyRolePermissions(currentUser);
  const userDisp = document.getElementById('userDisplay');
  if (userDisp) userDisp.innerText = currentUser.nama || currentUser.username || 'User';
  document.getElementById('loginSection').classList.add('d-none');
  document.getElementById('mainApp').classList.remove('d-none');

  const pitOnly = isPitStopRole(currentUser);
  const supervisor = isSupervisorRole(currentUser);
  let pageToShow = targetPage || loadSavedPage() || (pitOnly ? 'katalog' : 'dashboard');
  if (pitOnly && !['katalog', 'kasir', 'opname'].includes(pageToShow)) {
    pageToShow = 'katalog';
  }
  if (pageToShow === 'setting' && !supervisor) {
    pageToShow = pitOnly ? 'katalog' : 'dashboard';
  }

  const navEl = document.querySelector(`.nav-link-custom[onclick*="'${pageToShow}'"]`);
  switchPage(pageToShow, navEl || null, true);
  initAppData();
}

document.addEventListener('DOMContentLoaded', function() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  registerBackToDashboardReload_();
  renderMasterPhotoDrafts('add');
  const scannerModalEl = document.getElementById('barcodeScannerModal');
  if (scannerModalEl) {
    scannerModalEl.addEventListener('hidden.bs.modal', stopBarcodeScanner);
  }
  const savedUser = loadSessionUser();
  if (savedUser && (savedUser.nama || savedUser.username)) {
    activateMainAppUI(savedUser, loadSavedPage());
  }
});

// ============================================================================
// MENU SETTING AKUN & ROLE (KHUSUS SUPERVISOR)
// ============================================================================
function getDefaultAccountsList_() {
  return [
    { nama: 'Supervisor Site', username: 'supervisor', role: 'SUPERVISOR' },
    { nama: 'Admin Gudang', username: 'admin', role: 'ADMIN' },
    { nama: 'Pitstop Tambang', username: 'pitstop', role: 'PITSTOP' },
    { nama: 'Part RPL', username: 'rpl', role: 'PART RPL' }
  ];
}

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
  const clean = Array.from(new Set(
    (roles || []).map(r => String(r || '').trim().toUpperCase()).filter(Boolean)
  ));
  try {
    localStorage.setItem(SETTING_ROLES_STORAGE_KEY, JSON.stringify(clean));
  } catch (e) {}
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
  if (!isSupervisorRole(currentUser)) {
    return alert('Akses ditolak: hanya Supervisor yang bisa menambah role.');
  }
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
      if (Array.isArray(parsed) && parsed.length > 0) {
        settingAccountsCache = parsed;
        return settingAccountsCache;
      }
    }
  } catch (e) {}

  settingAccountsCache = getDefaultAccountsList_();
  if (currentUser && currentUser.username) {
    const exists = settingAccountsCache.some(
      a => String(a.username || '').toLowerCase() === String(currentUser.username || '').toLowerCase()
    );
    if (!exists) {
      settingAccountsCache.unshift({
        nama: currentUser.nama || currentUser.username,
        username: currentUser.username,
        role: String(currentUser.role || 'ADMIN').toUpperCase()
      });
    }
  }
  return settingAccountsCache;
}

function saveSettingAccountsToStorage(list) {
  settingAccountsCache = Array.isArray(list) ? list : [];
  try {
    localStorage.setItem(SETTING_ACCOUNTS_STORAGE_KEY, JSON.stringify(settingAccountsCache));
  } catch (e) {}
}

async function refreshSettingAccountsFromDb() {
  if (!window.WmsDb || typeof window.WmsDb.getAccountSettings !== 'function') {
    renderSettingAccountsTable();
    return;
  }

  try {
    const remote = await window.WmsDb.getAccountSettings();
    if (Array.isArray(remote) && remote.length > 0) {
      const local = loadSettingAccounts();
      const merged = new Map();
      [...remote, ...local].forEach(acc => {
        const key = String(acc.username || acc.nama || '').toLowerCase();
        if (!key) return;
        merged.set(key, { ...merged.get(key), ...acc });
      });
      saveSettingAccountsToStorage(Array.from(merged.values()));
    }
  } catch (e) {}

  renderSettingAccountsTable();
}

function renderSettingAccountsTable() {
  const tbody = document.getElementById('settingAccountTableBody');
  if (!tbody) return;

  const list = loadSettingAccounts();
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
            <td class="fw-semibold">${escapeHtml(acc.nama || '')}</td>
            <td>${escapeHtml(acc.username || '')}</td>
            <td>
              <select class="form-select form-select-sm" style="min-width:135px" onchange="inlineUpdateAccountRole(${idx}, this.value)">
                ${roleOptions}
              </select>
            </td>
            <td class="text-center text-nowrap">
              <button type="button" class="btn btn-sm btn-outline-primary py-0 px-2" title="Edit Akun" onclick="editSettingAccount(${idx})">
                <i class="bi bi-pencil"></i>
              </button>
              <button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" title="Hapus Akun" onclick="deleteSettingAccount(${idx})">
                <i class="bi bi-trash"></i>
              </button>
            </td>
          </tr>
        `;
      }).join('')
    : '<tr><td colspan="4" class="text-center text-muted py-3">Belum ada akun terdaftar.</td></tr>';
}

async function inlineUpdateAccountRole(index, newRole) {
  if (!isSupervisorRole(currentUser)) {
    return alert('Akses ditolak: hanya Supervisor yang bisa mengubah role.');
  }
  const list = loadSettingAccounts().slice();
  const acc = list[index];
  if (!acc) return;

  const roleUpper = String(newRole || '').trim().toUpperCase();
  acc.role = roleUpper;
  saveSettingAccountsToStorage(list);
  saveRoleList([...loadRoleList(), roleUpper]);

  try {
    if (window.WmsDb && typeof window.WmsDb.saveAccountSetting === 'function') {
      const apiRes = await window.WmsDb.saveAccountSetting({
        id: acc.id || null,
        nama: acc.nama,
        username: acc.username,
        role: roleUpper
      });
      if (apiRes && apiRes.success === false) {
        alert(apiRes.message || 'Gagal memperbarui role di database.');
      }
    }
  } catch (err) {
    showAppError(err);
  }
  renderSettingAccountsTable();
}

function resetSettingAccountForm() {
  const form = document.getElementById('formSettingAccount');
  if (form) form.reset();
}

function editSettingAccount(index) {
  if (!isSupervisorRole(currentUser)) {
    return alert('Akses ditolak: menu Setting hanya untuk Supervisor.');
  }
  const acc = settingAccountsCache[index];
  if (!acc) return;
  syncRoleSelectOptions(loadRoleList());
  document.getElementById('setAccNama').value = acc.nama || '';
  document.getElementById('setAccUsername').value = acc.username || '';
  document.getElementById('setAccPassword').value = '';
  document.getElementById('setAccRole').value = String(acc.role || 'ADMIN').toUpperCase();
}

async function deleteSettingAccount(index) {
  if (!isSupervisorRole(currentUser)) {
    return alert('Akses ditolak: menu Setting hanya untuk Supervisor.');
  }
  const acc = settingAccountsCache[index];
  if (!acc) return;
  if (!confirm(`Hapus akun "${acc.username}"?`)) return;

  try {
    if (window.WmsDb && typeof window.WmsDb.deleteAccountSetting === 'function') {
      await window.WmsDb.deleteAccountSetting({ id: acc.id || null, username: acc.username });
    }
  } catch (err) {
    showAppError(err);
  }

  const nextList = settingAccountsCache.filter((_, i) => i !== index);
  saveSettingAccountsToStorage(nextList);
  renderSettingAccountsTable();
}

async function handleSaveSettingAccount(e) {
  e.preventDefault();
  if (!isSupervisorRole(currentUser)) {
    return alert('Akses ditolak: hanya role Supervisor yang dapat mengubah Setting akun/role.');
  }

  const nama = String(document.getElementById('setAccNama')?.value || '').trim();
  const username = String(document.getElementById('setAccUsername')?.value || '').trim();
  const password = String(document.getElementById('setAccPassword')?.value || '');
  const role = String(document.getElementById('setAccRole')?.value || 'ADMIN').trim().toUpperCase();

  if (!nama || !username || !role) {
    return alert('Nama, Username, dan Role wajib diisi.');
  }

  const btn = document.getElementById('btnSaveSettingAccount');
  if (btn) {
    btn.disabled = true;
    btn.innerText = 'Menyimpan...';
  }

  try {
    if (window.WmsDb && typeof window.WmsDb.saveAccountSetting === 'function') {
      const apiRes = await window.WmsDb.saveAccountSetting({ nama, username, password, role });
      if (apiRes && apiRes.success === false) {
        alert(apiRes.message || 'Gagal menyimpan ke database.');
      }
    }

    const list = loadSettingAccounts().slice();
    const existingIdx = list.findIndex(
      a => String(a.username || '').toLowerCase() === username.toLowerCase()
    );
    const record = { ...(existingIdx >= 0 ? list[existingIdx] : {}), nama, username, role };
    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.push(record);
    }

    saveSettingAccountsToStorage(list);
    saveRoleList([...loadRoleList(), role]);
    renderSettingAccountsTable();
    resetSettingAccountForm();
    alert('Data akun & role berhasil disimpan.');
  } catch (err) {
    showAppError(err);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="bi bi-check-circle me-1"></i> Simpan Akun';
    }
  }
}

// ============================================================================
// SCAN BARCODE / QR (KASIR, OPNAME, MASTER BARANG & KATALOG)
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
  if (barcodeScannerModalInstance) {
    barcodeScannerModalInstance.hide();
  }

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
    if (inputEl) {
      inputEl.value = cleanCode;
      inputEl.focus();
    }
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
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: false
    });
  } catch (errEnv) {
    stream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: false
    });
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
  if (!window.ZXing || !window.ZXing.BrowserMultiFormatReader) {
    return null;
  }

  const hints = new Map();
  if (window.ZXing.DecodeHintType && window.ZXing.BarcodeFormat) {
    hints.set(window.ZXing.DecodeHintType.POSSIBLE_FORMATS, [
      window.ZXing.BarcodeFormat.QR_CODE,
      window.ZXing.BarcodeFormat.CODE_128,
      window.ZXing.BarcodeFormat.CODE_39,
      window.ZXing.BarcodeFormat.CODE_93,
      window.ZXing.BarcodeFormat.EAN_13,
      window.ZXing.BarcodeFormat.EAN_8,
      window.ZXing.BarcodeFormat.UPC_A,
      window.ZXing.BarcodeFormat.UPC_E,
      window.ZXing.BarcodeFormat.ITF,
      window.ZXing.BarcodeFormat.CODABAR,
      window.ZXing.BarcodeFormat.DATA_MATRIX
    ]);
    hints.set(window.ZXing.DecodeHintType.TRY_HARDER, true);
  }

  return new window.ZXing.BrowserMultiFormatReader(hints);
}

async function startBarcodeDetectorLoop_(videoEl) {
  if (!('BarcodeDetector' in window)) {
    return false;
  }

  let activeFormats = [
    'qr_code',
    'code_128',
    'code_39',
    'code_93',
    'ean_13',
    'ean_8',
    'upc_a',
    'upc_e',
    'itf',
    'codabar',
    'data_matrix'
  ];
  try {
    if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const filtered = activeFormats.filter((f) => supported.includes(f));
      if (filtered.length > 0) {
        activeFormats = filtered;
      }
    }
  } catch (e) {}

  let detector;
  try {
    detector = new window.BarcodeDetector({ formats: activeFormats });
  } catch (err) {
    return false;
  }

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
        const vw = videoEl.videoWidth;
        const vh = videoEl.videoHeight;
        const cropW = Math.floor(vw * 0.9);
        const cropH = Math.floor(vh * 0.45);
        const sx = Math.floor((vw - cropW) / 2);
        const sy = Math.floor((vh - cropH) / 2);

        cropCanvas.width = cropW;
        cropCanvas.height = cropH;
        cropCtx.drawImage(videoEl, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
        codes = await detector.detect(cropCanvas);
      }

      if (codes && codes.length > 0 && codes[0].rawValue) {
        handleScannedCode(codes[0].rawValue);
        return;
      }
    } catch (e) {}

    nativeScannerRafId = requestAnimationFrame(scanFrame);
  };

  nativeScannerRafId = requestAnimationFrame(scanFrame);
  return true;
}

async function startZxingLoop_(videoEl) {
  const reader = buildZxingReader_();
  if (!reader) {
    return false;
  }

  zxingCodeReaderInstance = reader;

  const fullCanvas = document.createElement('canvas');
  const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
  const tempImg = new Image();

  const decodeDataUrlWithZxing = (dataUrl) => new Promise((resolve) => {
    tempImg.onload = async () => {
      try {
        const res = await reader.decodeFromImageElement(tempImg);
        const text = (res && typeof res.getText === 'function') ? res.getText() : (res && res.text) || '';
        resolve(text);
      } catch (e) {
        resolve('');
      }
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
        const scale = targetW / videoEl.videoWidth;
        fullCanvas.width = targetW;
        fullCanvas.height = Math.round(videoEl.videoHeight * scale);
        fullCtx.drawImage(videoEl, 0, 0, fullCanvas.width, fullCanvas.height);

        const dataUrl = fullCanvas.toDataURL('image/png');
        const decoded = await decodeDataUrlWithZxing(dataUrl);
        if (decoded) {
          zxingDecodeBusy = false;
          handleScannedCode(decoded);
          return;
        }
      } finally {
        zxingDecodeBusy = false;
      }
    }

    zxingScanTimerId = setTimeout(tick, 220);
  };

  zxingScanTimerId = setTimeout(tick, 250);
  return true;
}

async function startHtml5QrcodeFallback_() {
  if (typeof window.Html5Qrcode !== 'function') {
    return false;
  }

  const videoEl = document.getElementById('nativeBarcodeVideo');
  const qrBox = document.getElementById('qr-reader');
  if (!qrBox) return false;

  if (videoEl) {
    videoEl.classList.add('d-none');
  }
  qrBox.classList.remove('d-none');
  qrBox.innerHTML = '';

  try {
    const html5Qr = new window.Html5Qrcode('qr-reader');
    html5QrScannerInstance = html5Qr;

    await html5Qr.start(
      { facingMode: 'environment' },
      {
        fps: 12,
        qrbox: { width: 260, height: 160 }
      },
      (decodedText) => {
        if (decodedText) {
          handleScannedCode(decodedText);
        }
      },
      () => {}
    );

    setBarcodeStatus('Kamera aktif — arahkan QR atau barcode ke kotak pemindai...');
    return true;
  } catch (err) {
    html5QrScannerInstance = null;
    qrBox.classList.add('d-none');
    return false;
  }
}

async function startNativeBarcodeFallback(videoEl) {
  if (!videoEl) {
    setBarcodeStatus('Elemen video scanner tidak ditemukan.');
    return;
  }

  try {
    videoEl.classList.remove('d-none');
    videoEl.style.display = 'block';
    videoEl.style.width = '100%';
    videoEl.style.minHeight = '240px';
    videoEl.style.maxHeight = '60vh';
    videoEl.style.objectFit = 'cover';
    videoEl.style.backgroundColor = '#000';

    nativeScannerStream = await startCameraStream_(videoEl);
    videoEl.srcObject = nativeScannerStream;
    await waitForVideoReady_(videoEl, 1500);

    try {
      await videoEl.play();
    } catch (playErr) {
      videoEl.muted = true;
      await videoEl.play();
    }

    const usedNative = await startBarcodeDetectorLoop_(videoEl);
    if (usedNative) return;

    const usedZxing = await startZxingLoop_(videoEl);
    if (usedZxing) return;

    stopBarcodeScanner();
    const usedHtml5 = await startHtml5QrcodeFallback_();
    if (!usedHtml5) {
      setBarcodeStatus('Kamera aktif, tetapi decoder barcode tidak tersedia di browser ini.');
    }
  } catch (err) {
    const usedHtml5 = await startHtml5QrcodeFallback_();
    if (!usedHtml5) {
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
    if (target === 'opname') {
      titleEl.innerHTML = '<i class="bi bi-qr-code-scan me-1"></i> Scan Barcode Stock Opname';
    } else if (target === 'master_add' || target === 'master_search') {
      titleEl.innerHTML = '<i class="bi bi-qr-code-scan me-1"></i> Scan Barcode Master Barang';
    } else if (target === 'katalog') {
      titleEl.innerHTML = '<i class="bi bi-qr-code-scan me-1"></i> Scan Barcode Katalog';
    } else {
      titleEl.innerHTML = '<i class="bi bi-qr-code-scan me-1"></i> Scan Barcode Kasir / Transaksi';
    }
  }

  if (qrBox) {
    qrBox.innerHTML = '';
    qrBox.classList.add('d-none');
  }
  if (videoEl) {
    videoEl.classList.add('d-none');
  }
  setBarcodeStatus('Menyiapkan kamera...');

  if (modalEl && window.bootstrap && bootstrap.Modal) {
    barcodeScannerModalInstance = bootstrap.Modal.getOrCreateInstance(modalEl);
    barcodeScannerModalInstance.show();
  }

  await startNativeBarcodeFallback(videoEl);
}

function stopBarcodeScanner() {
  if (zxingScanTimerId) {
    clearTimeout(zxingScanTimerId);
    zxingScanTimerId = null;
  }
  zxingDecodeBusy = false;

  if (zxingCodeReaderInstance) {
    try {
      if (typeof zxingCodeReaderInstance.reset === 'function') {
        zxingCodeReaderInstance.reset();
      }
    } catch (e) {}
    zxingCodeReaderInstance = null;
  }

  if (nativeScannerRafId) {
    cancelAnimationFrame(nativeScannerRafId);
    nativeScannerRafId = null;
  }

  if (nativeScannerStream) {
    try {
      nativeScannerStream.getTracks().forEach((track) => track.stop());
    } catch (e) {}
    nativeScannerStream = null;
  }

  const videoEl = document.getElementById('nativeBarcodeVideo');
  if (videoEl) {
    try {
      videoEl.pause();
    } catch (e) {}
    videoEl.srcObject = null;
    videoEl.classList.add('d-none');
  }

  const qrBox = document.getElementById('qr-reader');
  if (qrBox) {
    qrBox.classList.remove('d-none');
  }

  if (html5QrScannerInstance) {
    const inst = html5QrScannerInstance;
    html5QrScannerInstance = null;
    Promise.resolve()
      .then(() => inst.stop())
      .then(() => inst.clear())
      .catch(() => {});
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
      const defaultPage = isPitStopRole(res.user) ? 'katalog' : 'dashboard';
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
  try {
    sessionStorage.removeItem(SESSION_USER_KEY);
    sessionStorage.removeItem(SESSION_PAGE_KEY);
  } catch (e) {}
  currentUser = null;
  cartItems = [];
  soItems = [];
  pendingTrxSummary = null;

  const mainApp = document.getElementById('mainApp');
  const loginSection = document.getElementById('loginSection');
  if (mainApp) mainApp.classList.add('d-none');
  if (loginSection) loginSection.classList.remove('d-none');

  const loginForm = document.getElementById('loginForm');
  if (loginForm) loginForm.reset();
  const loginUserEl = document.getElementById('loginUser');
  if (loginUserEl) loginUserEl.focus();
}

function switchPage(pageId, el, skipDataReload) {
  toggleMobileSidebar(false);

  const pitOnly = isPitStopRole(currentUser);
  const supervisor = isSupervisorRole(currentUser);
  let safePage = pageId;
  if (pitOnly && !['katalog', 'kasir', 'opname'].includes(safePage)) {
    safePage = 'katalog';
  }
  if (safePage === 'setting' && !supervisor) {
    safePage = pitOnly ? 'katalog' : 'dashboard';
  }

  saveActivePage(safePage);
  syncBottomNav(safePage);

  document.querySelectorAll('.app-page').forEach(p => p.classList.add('d-none'));
  const targetPage = document.getElementById('page-' + safePage);
  if (targetPage) targetPage.classList.remove('d-none');

  document.querySelectorAll('.nav-link-custom').forEach(n => n.classList.remove('active'));
  const activeNav = (el && el.classList && el.classList.contains('nav-link-custom'))
    ? el
    : document.querySelector(`.nav-link-custom[onclick*="'${safePage}'"]`);
  if (activeNav) activeNav.classList.add('active');

  if (safePage === 'kasir') handleTrxTipeChange();
  if (safePage === 'totalfisik') renderTotalFisikBreakdown();
  if (safePage === 'alert') applyAlertViewMode();
  if (safePage === 'setting') {
    renderSettingAccountsTable();
    refreshSettingAccountsFromDb();
  }
  if (!skipDataReload) {
    if (safePage === 'dashboard' || safePage === 'alert') refreshDashboard();
    if (safePage === 'dailystock') loadDailyStock();
    if (safePage === 'katalog') renderKatalog(document.getElementById('katalogSearchInput')?.value || '');
    if (safePage === 'recap') loadRecap();
  }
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
    if (reorderOverGroup) reorderOverGroup.classList.add('d-none');
    if (deadGroup) deadGroup.classList.remove('d-none');
    if (titleEl) titleEl.innerText = 'Dead Stock';
    if (subEl) subEl.innerText = 'Menampilkan khusus data barang Dead Stock.';
    if (showAllBtn) showAllBtn.classList.remove('d-none');
  } else {
    if (reorderOverGroup) reorderOverGroup.classList.remove('d-none');
    if (deadGroup) deadGroup.classList.add('d-none');
    if (titleEl) titleEl.innerText = 'Alert Stok (Reorder & Over Stock)';
    if (subEl) subEl.innerText = 'Pantau barang Reorder dan Over Stock.';
    if (showAllBtn) showAllBtn.classList.add('d-none');
  }

  renderAlertPageTables();
}

async function initAppData() {
  const pitOnly = isPitStopRole(currentUser);
  const supervisor = isSupervisorRole(currentUser);
  if (supervisor) {
    loadSettingAccounts();
    refreshSettingAccountsFromDb();
  }
  await loadMasterCache();
  handleTrxTipeChange();
  if (!pitOnly) {
    refreshDashboard();
    loadDailyStock();
    resetRecapFilter();
  }
}

// ============================================================================
// RINCIAN TOTAL FISIK
// ============================================================================
function renderTotalFisikBreakdown() {
  const list = Array.isArray(masterCache) ? masterCache : [];
  let grandTotal = 0;
  const jenisMap = {};

  list.forEach(item => {
    const total = getTotalStockValue_(item);
    const jenis = String(item.jenisPart || 'General').trim() || 'General';
    grandTotal += total;

    if (!jenisMap[jenis]) {
      jenisMap[jenis] = { label: jenis, count: 0, total: 0 };
    }
    jenisMap[jenis].count += 1;
    jenisMap[jenis].total += total;
  });

  const jenisSorted = Object.values(jenisMap).sort((a, b) => b.total - a.total || b.count - a.count);

  const gtEl = document.getElementById('tfGrandTotal');
  const jcEl = document.getElementById('tfJenisCount');
  if (gtEl) gtEl.innerText = grandTotal;
  if (jcEl) jcEl.innerText = jenisSorted.length;

  const maxJenisVal = Math.max(1, ...jenisSorted.map(x => x.total));
  const barColors = ['bg-primary', 'bg-success', 'bg-info', 'bg-warning', 'bg-danger', 'bg-dark'];

  const chartListEl = document.getElementById('tfJenisChartList');
  if (chartListEl) {
    chartListEl.innerHTML = jenisSorted.length
      ? jenisSorted.map((j, idx) => {
          const pct = Math.round((j.total / maxJenisVal) * 100);
          const color = barColors[idx % barColors.length];
          return `
            <div class="mb-3">
              <div class="d-flex justify-content-between small fw-bold mb-1">
                <span>${escapeHtml(j.label)} <span class="text-muted fw-normal">(${j.count} item)</span></span>
                <span>${j.total}</span>
              </div>
              <div class="chart-bar-track">
                <div class="chart-bar-fill ${color}" style="width: ${pct}%;"></div>
              </div>
            </div>
          `;
        }).join('')
      : '<div class="text-muted small">Belum ada data kategori jenis part.</div>';
  }

  const tableBodyEl = document.getElementById('tfJenisTableBody');
  if (tableBodyEl) {
    tableBodyEl.innerHTML = jenisSorted.length
      ? jenisSorted.map(j => `
          <tr>
            <td class="fw-bold">${escapeHtml(j.label)}</td>
            <td class="text-center">${j.count}</td>
            <td class="text-end fw-bold text-primary">${j.total}</td>
          </tr>
        `).join('')
      : '<tr><td colspan="3" class="text-center text-muted">Tidak ada data.</td></tr>';
  }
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

function dsEscape_(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function dsGetShiftAndDateText_() {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hour = now.getHours();

  const isShift1 = hour >= 7 && hour < 19;
  const shiftCode = isShift1 ? 'SHIFT 1' : 'SHIFT 2';
  const shiftRange = isShift1 ? '(07:00 - 19:00)' : '(19:00 - 07:00)';

  return {
    dateSlash: `${dd}/${mm}/${yyyy}`,
    dateDash: `${dd}-${mm}-${yyyy}`,
    shiftLabel: `${shiftCode} ${shiftRange}`
  };
}

function dsNormalizeKey_(txt) {
  return String(txt || '').trim().toUpperCase().replace(/\s+/g, ' ');
}

function dsFindLiveStockPool_() {
  if (Array.isArray(masterCache) && masterCache.length > 0) {
    return masterCache;
  }

  const globalNames = [
    'dailyStockList',
    'dailyStockData',
    'dailyStockItems',
    'masterBarang',
    'masterParts',
    'masterData',
    'inventoryData',
    'stockData',
    'partsList',
    'itemsList'
  ];

  for (const key of globalNames) {
    if (typeof window[key] !== 'undefined' && Array.isArray(window[key]) && window[key].length > 0) {
      return window[key];
    }
  }

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (/stock|barang|part|daily|inventory|master/i.test(k)) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object') {
          return parsed;
        }
        if (parsed && typeof parsed === 'object') {
          for (const val of Object.values(parsed)) {
            if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'object') {
              return val;
            }
          }
        }
      }
    }
  } catch (e) {}

  return [];
}

function fetchDailyStockSourceRows_() {
  const livePool = dsFindLiveStockPool_();

  const byPartNumber = new Map();
  const byItemName = new Map();

  livePool.forEach((rec) => {
    const pn = dsNormalizeKey_(rec.partNumber ?? rec.part_number ?? rec.partNo ?? rec.kode ?? '');
    const nm = dsNormalizeKey_(rec.item ?? rec.namaPart ?? rec.namaBarang ?? rec.nama_barang ?? rec.nama ?? rec.name ?? '');
    if (pn && pn !== '-') byPartNumber.set(pn, rec);
    if (nm) byItemName.set(nm, rec);
  });

  return DS_DEFAULT_MASTER_LIST.map((base) => {
    const pnKey = dsNormalizeKey_(base.partNumber);
    const nmKey = dsNormalizeKey_(base.item);
    const matched = (pnKey && pnKey !== '-' && byPartNumber.get(pnKey)) || byItemName.get(nmKey) || null;

    if (!matched) {
      return { ...base, isOverExplicit: false };
    }

    const totalVal = Number(matched.stock ?? matched.stok ?? matched.total ?? 0) || 0;
    const rawPs = matched.pitstop ?? matched.ps ?? matched.stockTambang ?? matched.stokTambang ?? matched.stockPitstop ?? matched.stokPitstop ?? null;
    const rawWh = matched.warehouse ?? matched.wh ?? matched.stockGudangInduk ?? matched.stokGudangInduk ?? matched.gudangUtama ?? null;

    let ps = rawPs !== null && rawPs !== undefined && rawPs !== '' ? (Number(rawPs) || 0) : 0;
    let wh = rawWh !== null && rawWh !== undefined && rawWh !== '' ? (Number(rawWh) || 0) : Math.max(0, totalVal - ps);

    if (
      (rawWh === null || rawWh === undefined || rawWh === '') &&
      (rawPs === null || rawPs === undefined || rawPs === '') &&
      totalVal > 0
    ) {
      wh = totalVal;
      ps = 0;
    }

    const maxVal = matched.maxStock ?? matched.max ?? matched.batasMax ?? matched.max_stock ?? base.maxStock;

    return {
      group: base.group,
      partNumber: base.partNumber,
      item: base.item,
      warehouse: wh,
      pitstop: ps,
      maxStock: maxVal !== null && maxVal !== '' && !Number.isNaN(Number(maxVal)) ? Number(maxVal) : base.maxStock,
      isOverExplicit: Boolean(matched.overStock ?? matched.isOver ?? false)
    };
  });
}

function dsTotalClass_(row, total) {
  if (total === 0) return 'ds-tot-zero';
  if (row.isOverExplicit || (row.maxStock !== null && !Number.isNaN(row.maxStock) && total > row.maxStock)) {
    return 'ds-tot-over';
  }
  return 'ds-tot-normal';
}

function buildDsSideRows_(rows, groups, includePartNumber) {
  let html = '';

  groups.forEach((groupName) => {
    const matched = rows.filter((r) => r.group === groupName);
    if (!matched.length) return;

    matched.forEach((row, idx) => {
      const total = row.warehouse + row.pitstop;
      const totClass = dsTotalClass_(row, total);

      html += '<tr>';
      if (idx === 0) {
        html += `<td rowspan="${matched.length}" class="ds-cat-cell">${dsEscape_(groupName)}</td>`;
      }
      if (includePartNumber) {
        const pnText = row.partNumber || '-';
        const pnClass = pnText === '-' ? 'ds-center-cell' : 'ds-text-cell';
        html += `<td class="${pnClass}">${dsEscape_(pnText)}</td>`;
      }
      html += `<td class="ds-text-cell">${dsEscape_(row.item)}</td>`;
      html += `<td class="ds-qty-cell">${row.warehouse}</td>`;
      html += `<td class="ds-qty-cell">${row.pitstop}</td>`;
      html += `<td class="${totClass}">${total}</td>`;
      html += '</tr>';
    });
  });

  return html;
}

function renderDailyStockOldStyle() {
  const rows = fetchDailyStockSourceRows_();
  const timeInfo = dsGetShiftAndDateText_();

  let totalWh = 0;
  let totalPs = 0;
  let kosongCount = 0;
  let overCount = 0;

  rows.forEach((r) => {
    const tot = r.warehouse + r.pitstop;
    totalWh += r.warehouse;
    totalPs += r.pitstop;
    if (tot === 0) kosongCount += 1;
    if (dsTotalClass_(r, tot) === 'ds-tot-over') overCount += 1;
  });

  const grandTotal = totalWh + totalPs;
  dailyStockCache = { rows, totalWh, totalPs, grandTotal, kosongCount, overCount };

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };

  setText('dsKpiTotalItem', rows.length);
  setText('dsKpiWarehouse', totalWh);
  setText('dsKpiPitstop', totalPs);
  setText('dsKpiGrandTotal', grandTotal);

  setText(
    'dsMetaText',
    `Tanggal: ${timeInfo.dateSlash} • ${timeInfo.shiftLabel} | Sumber: "Daily_Stock_List" (Kosong: ${kosongCount} | Over: ${overCount})`
  );
  setText(
    'dsYellowBanner',
    `DAILY STOK ${timeInfo.dateDash} ${timeInfo.shiftLabel}`
  );

  const leftBody = document.getElementById('dsLeftTableBody');
  const rightBody = document.getElementById('dsRightTableBody');

  if (leftBody) {
    leftBody.innerHTML = buildDsSideRows_(rows, DS_LEFT_GROUPS, true);
  }
  if (rightBody) {
    rightBody.innerHTML = buildDsSideRows_(rows, DS_RIGHT_GROUPS, false);
  }
}

async function loadDailyStock(forceMasterSync = false) {
  try {
    if (forceMasterSync && window.WmsDb && typeof window.WmsDb.getAllMasterBarang === 'function') {
      const latestMaster = await window.WmsDb.getAllMasterBarang();
      if (Array.isArray(latestMaster)) {
        masterCache = latestMaster;
      }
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
  const lines = [
    ['Section', 'Category', 'Part Number', 'Item', 'Warehouse', 'Pitstop', 'Total'].join(',')
  ];

  rows.forEach((r) => {
    const isRight = DS_RIGHT_GROUPS.includes(r.group);
    const sec = isRight ? 'PART_NON_PN' : 'STOCK_PN';
    const tot = r.warehouse + r.pitstop;
    const csvRow = [
      sec,
      r.group,
      isRight ? '' : (r.partNumber || '-'),
      r.item,
      r.warehouse,
      r.pitstop,
      tot
    ].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`);
    lines.push(csvRow.join(','));
  });

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Daily_Stock_${timeInfo.dateDash}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

window.loadDailyStock = loadDailyStock;
window.renderDailyStockOldStyle = renderDailyStockOldStyle;
window.exportDailyStockCsv = exportDailyStockCsv;

// ============================================================================
// DASHBOARD, ALERT PAGE & MOVING POPUP
// ============================================================================
function renderAlertPageTables() {
  const rBody = document.getElementById('alertReorderBody');
  const oBody = document.getElementById('alertOverBody');
  const dBody = document.getElementById('alertDeadBody');

  const data = dashboardCache || {};

  if (rBody) {
    rBody.innerHTML = (data.reorderList && data.reorderList.length)
      ? data.reorderList.map(i => `
          <tr><td class="fw-bold">${escapeHtml(i.partNumber)}</td><td><span class="badge bg-secondary">${escapeHtml(i.lokasi)}</span></td><td class="text-danger fw-bold">${i.stock}</td><td>${i.minStock}</td></tr>
        `).join('')
      : '<tr><td colspan="4" class="text-center text-muted py-3">Tidak ada item reorder</td></tr>';
  }

  if (oBody) {
    oBody.innerHTML = (data.overStockList && data.overStockList.length)
      ? data.overStockList.map(i => `
          <tr><td class="fw-bold">${escapeHtml(i.partNumber)}</td><td><span class="badge bg-secondary">${escapeHtml(i.lokasi)}</span></td><td class="text-info fw-bold">${i.stock}</td><td>${i.maxStock}</td></tr>
        `).join('')
      : '<tr><td colspan="4" class="text-center text-muted py-3">Tidak ada item over stock</td></tr>';
  }

  if (dBody) {
    dBody.innerHTML = (data.deadStockList && data.deadStockList.length)
      ? data.deadStockList.map(i => `
          <tr><td class="fw-bold">${escapeHtml(i.partNumber)}</td><td>${i.stock}</td><td>${i.lastUpdate}</td></tr>
        `).join('')
      : '<tr><td colspan="3" class="text-center text-muted py-3">Tidak ada item dead stock</td></tr>';
  }
}

async function refreshDashboard() {
  try {
    const data = await window.WmsDb.getDashboardData();
    if (!data) return;
    dashboardCache = data;
    const mapIds = {
      dashTotalItem: data.totalItem || 0,
      dashTotalStock: data.totalStock || 0,
      dashReorderOver: `${data.reorderCount || 0} / ${data.overStockCount || 0}`,
      dashDeadStock: data.deadStockCount || 0,
      dashFastCount: data.fastMovingCount || 0,
      dashSlowCount: data.slowMovingCount || 0
    };
    Object.keys(mapIds).forEach(id => {
      const el = document.getElementById(id);
      if (el) el.innerText = mapIds[id];
    });

    renderAlertPageTables();
  } catch (err) {
    showAppError(err);
  }
}

function openMovementPopup(type) {
  const normalized = String(type || '').trim().toUpperCase();
  const isFast = normalized === 'FAST';
  const cache = dashboardCache || {};
  const list = isFast ? (cache.fastMovingList || []) : (cache.slowMovingList || []);

  const header = document.getElementById('movementModalHeader');
  if (header) header.className = `modal-header text-white ${isFast ? 'bg-info' : 'bg-primary'}`;

  const titleEl = document.getElementById('movementModalTitle');
  if (titleEl) {
    titleEl.innerText = isFast
      ? 'FAST MOVING (3 Hari Terakhir)'
      : 'SLOW MOVING (7 Hari Terakhir)';
  }

  const bodyEl = document.getElementById('movementTableBody');
  if (bodyEl) {
    bodyEl.innerHTML = list.length
      ? list.map(m => `
          <tr>
            <td class="fw-bold text-primary">${escapeHtml(m.partNumber)}</td>
            <td>${escapeHtml(m.namaPart)}</td>
            <td><span class="badge bg-dark">${escapeHtml(m.lokasi)}</span></td>
            <td>${toSafeNumber(m.trxCount, 0, 0)}x</td>
            <td class="fw-bold">${toSafeNumber(m.totalMovedQty, 0, 0)} ${escapeHtml(m.satuan || 'Pcs')}</td>
            <td class="fw-bold text-success">${toSafeNumber(m.stock, 0, 0)} ${escapeHtml(m.satuan || 'Pcs')}</td>
          </tr>
        `).join('')
      : `<tr><td colspan="6" class="text-center text-muted py-3">${dashboardCache ? 'Belum ada data pergerakan.' : 'Data dashboard belum dimuat.'}</td></tr>`;
  }

  const modalEl = document.getElementById('movementModal');
  if (modalEl && window.bootstrap && bootstrap.Modal) {
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
}

async function loadMasterCache() {
  try {
    const list = await window.WmsDb.getAllMasterBarang();
    masterCache = Array.isArray(list) ? list : [];
    renderMasterTable(masterCache);
    renderKatalog(document.getElementById('katalogSearchInput')?.value || '');
    renderTotalFisikBreakdown();
    renderDailyStockOldStyle();
  } catch (err) {
    showAppError(err);
  }
}

// ============================================================================
// KASIR IN / OUT / MUTASI / PAKAI_MUTASI / PIT_OUT & FORM CETAK
// ============================================================================
function extractNoLambung(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';

  const tokens = raw.split(/[\s/,;|()]+/);
  for (const tok of tokens) {
    const clean = tok.trim().toUpperCase();
    if (/^[A-Z]{2,6}[-_]?\d{1,4}[A-Z0-9-]*$/.test(clean) && /\d/.test(clean)) {
      return clean;
    }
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
      infoEl.innerHTML = '<strong>MUTASI KE TAMBANG:</strong> Stok sistem utama tetap, saldo <em>Stok Mutasi Tambang</em> bertambah. Keterangan disimpan sesuai input (default: <em>stock gudang tambang</em>).';
    } else if (tipe === 'PAKAI_MUTASI') {
      infoEl.className = 'alert alert-danger py-2 px-2 small mt-3 mb-0';
      infoEl.innerHTML = '<strong>PEMAKAIAN UNIT (DARI MUTASI):</strong> Memotong stok sistem utama &amp; saldo <em>Stok Mutasi Tambang</em> saat barang terpakai ke unit.';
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

function getPoolForKasir_() {
  const pitOnly = isPitStopRole(currentUser);
  const tipe = document.getElementById('trxTipe')?.value || 'OUT';
  if (pitOnly || tipe === 'PIT_OUT') {
    const inPit = masterCache.filter(i => isItemInPitstop_(i));
    return inPit.length > 0 ? inPit : masterCache.filter(i => getTotalStockValue_(i) > 0);
  }
  return masterCache;
}

function searchPartForKasir(kw) {
  const drop = document.getElementById('kasirSearchDropdown');
  if (!drop) return;
  if (!kw.trim()) { drop.innerHTML = ''; return; }
  const q = kw.toLowerCase();
  const tipe = document.getElementById('trxTipe')?.value || 'OUT';
  const pitOnly = isPitStopRole(currentUser);

  const pool = getPoolForKasir_();
  const matches = pool
    .filter(i => String(i.partNumber || '').toLowerCase().includes(q) || String(i.namaPart || '').toLowerCase().includes(q))
    .slice(0, 8);

  drop.innerHTML = matches.map(m => {
    const stokTambang = toSafeNumber(getPitStockValue_(m), 0, 0);
    const stokTotal = toSafeNumber(getTotalStockValue_(m), 0, 0);
    const stokInduk = toSafeNumber(getIndukStockValue_(m), 0, 0);
    const safePartAttr = escapeHtml(String(m.partNumber || '').replace(/'/g, ''));
    const badgeText = (pitOnly || tipe === 'PIT_OUT')
      ? `Pitstop: ${stokTambang} | Total: ${stokTotal} ${m.satuan || 'Pcs'}`
      : `Induk: ${stokInduk} | Pit: ${stokTambang}`;
    return `
      <button type="button" class="list-group-item list-group-item-action py-1 small" onclick="addPartToCart('${safePartAttr}')">
        <strong>${escapeHtml(m.partNumber)}</strong> - ${escapeHtml(m.namaPart)} <span class="badge bg-info text-dark float-end">${escapeHtml(badgeText)}</span>
      </button>
    `;
  }).join('');
}

function addPartByExactCode() {
  const val = document.getElementById('kasirSearchInput')?.value.trim().toUpperCase();
  if (val) addPartToCart(val);
}

function addPartToCart(partNumber) {
  const pnUpper = String(partNumber || '').trim().toUpperCase();
  const item = masterCache.find(i => String(i.partNumber || '').toUpperCase() === pnUpper);
  if (!item) { alert(`Part Number ${pnUpper} tidak ada di Master!`); return; }

  const pitOnly = isPitStopRole(currentUser);
  const tipe = document.getElementById('trxTipe')?.value || 'OUT';
  if ((pitOnly || tipe === 'PIT_OUT') && getTotalStockValue_(item) <= 0) {
    alert(`Stok total untuk ${item.partNumber} sudah 0, tidak dapat dikeluarkan.`);
    return;
  }

  const existing = cartItems.find(c => c.partNumber === item.partNumber);
  if (existing) {
    existing.qty += 1;
  } else {
    cartItems.push({
      ...item,
      stockTambang: getPitStockValue_(item),
      stock: getTotalStockValue_(item),
      stockGudangInduk: getIndukStockValue_(item),
      qty: 1,
      noPo: ''
    });
  }
  const searchEl = document.getElementById('kasirSearchInput');
  const dropEl = document.getElementById('kasirSearchDropdown');
  if (searchEl) searchEl.value = '';
  if (dropEl) dropEl.innerHTML = '';
  renderCart();
}

function renderCart() {
  const tbody = document.getElementById('cartTableBody');
  if (!tbody) return;
  const tipe = document.getElementById('trxTipe') ? document.getElementById('trxTipe').value : 'OUT';
  const pitOnly = isPitStopRole(currentUser);

  tbody.innerHTML = cartItems.map((c, idx) => {
    const stokTotal = toSafeNumber(getTotalStockValue_(c), 0, 0);
    const stokTambang = toSafeNumber(getPitStockValue_(c), 0, 0);
    const stokInduk = toSafeNumber(getIndukStockValue_(c), 0, 0);
    const minVal = toSafeNumber(c.minStock, 0, 0);
    const maxVal = toSafeNumber(c.maxStock, 0, 0);
    const qtyVal = toSafeNumber(c.qty, 1, 1);
    const satuanStr = escapeHtml(c.satuan || 'Pcs');

    let stokDisplay = `${stokTotal} ${satuanStr}`;
    if (pitOnly || tipe === 'PIT_OUT') {
      stokDisplay = `<div class="fw-bold text-primary">Pitstop: ${stokTambang} ${satuanStr}</div><div class="small text-danger fw-semibold">Total Stok: ${stokTotal} ${satuanStr}</div>`;
    } else if (tipe === 'MUTASI') {
      stokDisplay = `<div class="fw-bold text-primary">Siap Mutasi: ${stokInduk} ${satuanStr}</div><div class="small text-muted">Pit: ${stokTambang} | Total: ${stokTotal}</div>`;
    } else {
      stokDisplay = `<div class="fw-bold">Induk: ${stokInduk} ${satuanStr}</div><div class="small text-muted">Pit: ${stokTambang} | Total: ${stokTotal}</div>`;
    }

    return `
      <tr>
        <td>
          <div class="fw-bold">${escapeHtml(c.partNumber)}</div>
          <div class="small text-muted">${escapeHtml(c.namaPart)}</div>
        </td>
        <td>
          <span class="badge bg-secondary">${escapeHtml(c.lokasi || '-')}</span>
          <div class="small text-muted">Min:${minVal} / Max:${maxVal > 0 ? maxVal : '-'}</div>
        </td>
        <td>${stokDisplay}</td>
        <td><input type="number" min="1" class="form-control form-control-sm" value="${qtyVal}" oninput="cartItems[${idx}].qty = toSafeNumber(this.value, 1, 1)"></td>
        <td style="height: 36px;"></td>
        <td style="height: 36px;"></td>
        <td><button type="button" class="btn btn-sm btn-outline-danger" onclick="cartItems.splice(${idx},1); renderCart()"><i class="bi bi-trash"></i></button></td>
      </tr>
    `;
  }).join('') || '<tr><td colspan="7" class="text-center text-muted py-3">Keranjang masih kosong</td></tr>';
}

function buildOutboundFormHtml(trx) {
  const safeTrx = trx || {};
  const itemList = Array.isArray(safeTrx.items) ? safeTrx.items : [];
  const tujuanText = safeTrx.kepada || getDefaultKepadaSafe();

  const itemRows = itemList.map((item, idx) => {
    const pnClean = String(item.partNumber || '').trim();
    const masterMatch = masterCache.find(
      m => String(m.partNumber || '').trim().toUpperCase() === pnClean.toUpperCase()
    );
    const lokasiVal = item.lokasi || (masterMatch && masterMatch.lokasi) || '-';
    const ketItem = item.keteranganItem || item.keterangan || safeTrx.keterangan || '-';

    return `
      <tr>
        <td class="text-center">${idx + 1}</td>
        <td class="fw-bold text-nowrap">${escapeHtml(pnClean || '-')}</td>
        <td>${escapeHtml(item.namaPart || '-')}</td>
        <td class="text-center text-nowrap">${escapeHtml(lokasiVal)}</td>
        <td class="text-center fw-bold">${toSafeNumber(item.qty, 0, 0)}</td>
        <td></td>
        <td></td>
        <td class="text-center">${escapeHtml(item.satuan || 'Pcs')}</td>
        <td>${escapeHtml(ketItem)}</td>
      </tr>
    `;
  }).join('');

  const extraBlankCount = itemList.length < 8 ? (8 - itemList.length) : 0;
  const blankRows = Array.from({ length: extraBlankCount }, () => `
    <tr class="print-empty-row">
      <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>
    </tr>
  `).join('');

  return `
    <div class="print-form-sheet">
      <div class="print-header-grid">
        <div>
          <div class="print-company-title">PT. Mitra Alam Persada</div>
          <table class="print-meta-table">
            <tr><td class="print-meta-label">Untuk Alamat</td><td class="print-meta-sep">:</td><td>${escapeHtml(tujuanText)}</td></tr>
            <tr><td class="print-meta-label">Nomor</td><td class="print-meta-sep">:</td><td><strong>${escapeHtml(safeTrx.noTransaksi || '-')}</strong></td></tr>
            <tr><td class="print-meta-label">Tanggal</td><td class="print-meta-sep">:</td><td>${escapeHtml(safeTrx.tanggal || safeTrx.waktu || '-')}</td></tr>
            <tr><td class="print-meta-label">Status</td><td class="print-meta-sep">:</td><td>${escapeHtml(safeTrx.statusLabel || safeTrx.tipe || 'OUT')}</td></tr>
            <tr><td class="print-meta-label">Keterangan</td><td class="print-meta-sep">:</td><td>${escapeHtml(safeTrx.keterangan || '-')}</td></tr>
          </table>
        </div>
        <div style="padding-top: 22px;">
          <table class="print-meta-table">
            <tr><td class="print-meta-label">Kepada</td><td class="print-meta-sep">:</td><td>${escapeHtml(tujuanText)}</td></tr>
            <tr><td class="print-meta-label">Karyawan</td><td class="print-meta-sep">:</td><td>${escapeHtml(safeTrx.karyawan || '-')}</td></tr>
          </table>
        </div>
      </div>

      <table class="print-main-table">
        <thead>
          <tr>
            <th style="width:32px">No</th><th style="width:125px">Part Number</th><th>Deskripsi Part</th>
            <th style="width:72px">Lokasi</th><th style="width:48px">Qty</th><th style="width:78px">Qty Diterima</th>
            <th style="width:55px">Selisih</th><th style="width:58px">Satuan</th><th style="width:120px">Keterangan</th>
          </tr>
        </thead>
        <tbody>${itemRows}${blankRows}</tbody>
      </table>

      <table class="print-footer-table">
        <thead>
          <tr>
            <th rowspan="2" class="print-footer-note-cell"><div class="fw-bold mb-1">Catatan:</div></th>
            <th class="print-footer-sign-head">Picker</th><th class="print-footer-sign-head">Pembukuan</th>
            <th class="print-footer-sign-head">Pengirim</th><th class="print-footer-sign-head">Penerima</th>
          </tr>
          <tr>
            <td class="print-footer-sign-body">(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)</td>
            <td class="print-footer-sign-body">(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)</td>
            <td class="print-footer-sign-body">(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)</td>
            <td class="print-footer-sign-body">(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)</td>
          </tr>
        </thead>
      </table>
    </div>
  `;
}

function openTrxSummaryModal(trxData) {
  pendingTrxSummary = trxData;

  const titleEl = document.getElementById('trxSummaryTitle');
  const codeEl = document.getElementById('trxSummaryCode');
  const tujuanEl = document.getElementById('trxSumTujuan');
  const penerimaEl = document.getElementById('trxSumPenerima');
  const ketEl = document.getElementById('trxSumKet');
  const tbody = document.getElementById('trxSummaryListBody');

  if (titleEl) titleEl.innerText = trxData.tipe === 'OUT' || trxData.tipe === 'PIT_OUT' ? 'List Barang Keluar' : 'Ringkasan Transaksi';
  if (codeEl) codeEl.innerText = `No. Trx: ${trxData.noTransaksi || '-'}`;
  if (tujuanEl) tujuanEl.innerText = trxData.kepada || getDefaultKepadaSafe();
  if (penerimaEl) penerimaEl.innerText = trxData.karyawan || '-';
  if (ketEl) ketEl.innerText = trxData.keterangan || '-';

  if (tbody) {
    tbody.innerHTML = (trxData.items || []).map(item => `
      <tr>
        <td>
          <div class="fw-semibold">${escapeHtml(item.partNumber || '')}</div>
          <div class="text-muted small">${escapeHtml(item.namaPart || '')}</div>
        </td>
        <td class="text-center fw-bold">${toSafeNumber(item.qty, 0, 0)}</td>
        <td class="text-center">${escapeHtml(item.satuan || 'Pcs')}</td>
      </tr>
    `).join('') || '<tr><td colspan="3" class="text-center text-muted">Tidak ada item</td></tr>';
  }

  const modalEl = document.getElementById('trxSummaryModal');
  if (modalEl) {
    trxSummaryModalInstance = bootstrap.Modal.getOrCreateInstance(modalEl);
    trxSummaryModalInstance.show();
  }
}

function cancelTrxSummary() {
  pendingTrxSummary = null;
  if (trxSummaryModalInstance) {
    trxSummaryModalInstance.hide();
  }
}

function saveAndPrintTrxSummary() {
  if (!pendingTrxSummary) return;

  const htmlForm = buildOutboundFormHtml(pendingTrxSummary);
  const previewContent = document.getElementById('printPreviewContent');
  const printArea = document.getElementById('printArea');
  if (previewContent) previewContent.innerHTML = htmlForm;
  if (printArea) printArea.innerHTML = htmlForm;

  if (trxSummaryModalInstance) {
    trxSummaryModalInstance.hide();
  }

  const previewModalEl = document.getElementById('printPreviewModal');
  if (previewModalEl) {
    printPreviewModalInstance = bootstrap.Modal.getOrCreateInstance(previewModalEl);
    printPreviewModalInstance.show();
  }
}

function triggerActualPrint() {
  window.print();
}

function applyLocalStockDeltaToCache_(tipe, items) {
  if (!Array.isArray(masterCache) || !Array.isArray(items)) return;

  items.forEach((it) => {
    const pnKey = dsNormalizeKey_(it.partNumber);
    const qty = Number(it.qty) || 0;
    if (!pnKey || qty <= 0) return;

    const target = masterCache.find(m => dsNormalizeKey_(m.partNumber) === pnKey);
    if (!target) return;

    const curTotal = getTotalStockValue_(target);
    const curPs = getPitStockValue_(target);
    const curWh = getIndukStockValue_(target);

    if (tipe === 'IN') {
      const nextWh = curWh + qty;
      const nextTotal = curTotal + qty;
      target.warehouse = nextWh; target.stockGudangInduk = nextWh; target.stock = nextTotal; target.stok = nextTotal;
    } else if (tipe === 'OUT' || tipe === 'PIT_OUT') {
      const nextTotal = Math.max(0, curTotal - qty);
      const nextWh = Math.max(0, curWh - qty);
      target.warehouse = nextWh; target.stockGudangInduk = nextWh; target.stock = nextTotal; target.stok = nextTotal;
    } else if (tipe === 'MUTASI') {
      const moved = Math.min(curWh, qty);
      const nextWh = Math.max(0, curWh - moved);
      const nextPs = curPs + moved;
      target.warehouse = nextWh; target.stockGudangInduk = nextWh; target.pitstop = nextPs; target.stockTambang = nextPs;
    } else if (tipe === 'PAKAI_MUTASI') {
      const nextPs = Math.max(0, curPs - qty);
      const nextTotal = Math.max(0, curTotal - qty);
      target.pitstop = nextPs; target.stockTambang = nextPs; target.stock = nextTotal; target.stok = nextTotal;
    }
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

  if (pitOnly && !kepadaVal && !ketVal) {
    return alert('Untuk pemakaian unit di Pitstop, isi Tujuan atau Keterangan terlebih dahulu.');
  }

  const detectedLambung = extractNoLambung(`${kepadaVal} ${ketVal}`);
  const finalKepada = kepadaVal || (pitOnly ? (detectedLambung || 'Unit Pitstop Tambang') : getDefaultKepadaSafe());

  let finalKet = ketVal;
  if (pitOnly) {
    finalKet = ketVal ? `[PITSTOP] ${ketVal}` : `[PITSTOP] Pemakaian Unit ${finalKepada}`;
  } else if (tipeDipilih === 'MUTASI') {
    finalKet = ketVal || 'stock gudang tambang';
  }

  const payload = {
    tipe: tipeDipilih,
    source: pitOnly ? 'PITSTOP' : 'MAIN',
    isPitStop: pitOnly,
    keterangan: finalKet,
    kepada: finalKepada,
    unit: detectedLambung || finalKepada,
    noLambung: detectedLambung,
    karyawan: karyawanVal,
    user: activeUser.nama || activeUser.username,
    items: cartItems.map(c => {
      const qtyNum = toSafeNumber(c.qty, 1, 1);
      return {
        partNumber: c.partNumber,
        namaPart: c.namaPart,
        lokasi: c.lokasi || '-',
        satuan: c.satuan || 'Pcs',
        qty: qtyNum,
        qtyDiterima: qtyNum,
        selisihManual: '',
        noPo: c.noPo || '',
        noLambung: detectedLambung,
        unit: detectedLambung || finalKepada,
        keteranganItem: finalKet
      };
    })
  };

  try {
    const res = await window.WmsDb.submitTransaction(payload);
    if (res && res.success) {
      applyLocalStockDeltaToCache_(tipeDipilih, payload.items);

      const mergedItems = ((res.items && res.items.length) ? res.items : payload.items).map((it, i) => ({
        ...payload.items[i],
        ...it,
        lokasi: it.lokasi || (payload.items[i] && payload.items[i].lokasi) || '-',
        keteranganItem: (payload.items[i] && payload.items[i].keteranganItem) || finalKet
      }));
      const summaryData = { ...payload, ...res, keterangan: finalKet, items: mergedItems };
      cartItems = [];
      renderCart();
      const ketEl = document.getElementById('trxKeterangan');
      const karEl = document.getElementById('trxKaryawan');
      const kepEl = document.getElementById('trxKepada');
      if (ketEl) ketEl.value = '';
      if (karEl) karEl.value = '';
      if (pitOnly && kepEl) kepEl.value = '';

      await loadMasterCache();
      if (!pitOnly) {
        await loadDailyStock(true);
        refreshDashboard();
        loadRecap();
      }
      openTrxSummaryModal(summaryData);
    } else {
      alert('Gagal: ' + ((res && res.message) || 'Transaksi gagal diproses.'));
    }
  } catch (err) {
    showAppError(err);
  }
}

// ============================================================================
// MASTER BARANG (MULTI-FOTO & KAMERA) & KATALOG (GALERI GESER)
// ============================================================================
function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function triggerCameraCapture(mode) {
  const camInput = document.getElementById(mode === 'edit' ? 'editFotoCamera' : 'mFotoCamera');
  if (camInput) {
    camInput.value = '';
    camInput.click();
  }
}

function renderMasterPhotoDrafts(mode) {
  const isEdit = mode === 'edit';
  const container = document.getElementById(isEdit ? 'editFotoPreviewList' : 'mFotoPreviewList');
  if (!container) return;

  const existingList = isEdit ? editMasterExistingUrls : [];
  const newList = isEdit ? editMasterNewPhotos : addMasterNewPhotos;

  const existingHtml = existingList.map((url, idx) => `
    <div class="photo-draft-thumb" title="Foto tersimpan">
      <img src="${escapeHtml(url)}" alt="Foto tersimpan ${idx + 1}">
      <button type="button" class="photo-draft-remove" onclick="removeMasterExistingPhoto(${idx})" title="Hapus foto">&times;</button>
    </div>
  `).join('');

  const newHtml = newList.map((photo, idx) => `
    <div class="photo-draft-thumb" title="${escapeHtml(photo.name || 'Foto baru')}">
      <img src="${escapeHtml(photo.base64)}" alt="Foto baru ${idx + 1}">
      <button type="button" class="photo-draft-remove" onclick="removeMasterNewPhoto('${isEdit ? 'edit' : 'add'}', ${idx})" title="Hapus foto">&times;</button>
    </div>
  `).join('');

  container.innerHTML = (existingHtml + newHtml) || '<small class="text-muted">Belum ada foto dipilih.</small>';
}

function removeMasterExistingPhoto(idx) {
  editMasterExistingUrls.splice(idx, 1);
  renderMasterPhotoDrafts('edit');
}

function removeMasterNewPhoto(mode, idx) {
  if (mode === 'edit') {
    editMasterNewPhotos.splice(idx, 1);
    renderMasterPhotoDrafts('edit');
  } else {
    addMasterNewPhotos.splice(idx, 1);
    renderMasterPhotoDrafts('add');
  }
}

async function handleMasterPhotosSelected(e, mode) {
  const files = Array.from((e && e.target && e.target.files) || []);
  if (!files.length) return;

  const isEdit = mode === 'edit';
  const targetArr = isEdit ? editMasterNewPhotos : addMasterNewPhotos;

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (!f || !f.type || !f.type.startsWith('image/')) continue;
    const base64 = await readFileAsBase64(f);
    targetArr.push({ base64, name: f.name || `kamera_${Date.now()}_${i + 1}.jpg` });
  }

  renderMasterPhotoDrafts(mode);
}

function getItemPhotoUrls_(item) {
  if (!item) return [];
  if (Array.isArray(item.fotoUrls) && item.fotoUrls.length > 0) return item.fotoUrls.filter(Boolean);
  if (!item.fotoUrl) return [];
  const raw = String(item.fotoUrl).trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
    } catch (e) {}
  }
  if (raw.includes('\n') || raw.includes(',')) {
    const parts = raw.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    if (parts.length > 1) return parts;
  }
  return [raw];
}

async function handleSaveMaster(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSaveMaster');
  if (btn) { btn.disabled = true; btn.innerText = 'Menyimpan...'; }

  try {
    const fileInput = document.getElementById('mFoto');
    if (fileInput && fileInput.files && fileInput.files.length > 0 && addMasterNewPhotos.length === 0) {
      for (let i = 0; i < fileInput.files.length; i++) {
        const f = fileInput.files[i];
        if (f && f.type && f.type.startsWith('image/')) {
          addMasterNewPhotos.push({ base64: await readFileAsBase64(f), name: f.name });
        }
      }
    }

    const firstPhoto = addMasterNewPhotos[0] || { base64: '', name: '' };

    const payload = {
      partNumber: document.getElementById('mPartNum').value,
      namaPart: document.getElementById('mNama').value,
      typeUnit: document.getElementById('mUnit').value,
      jenisPart: document.getElementById('mJenis').value,
      lokasi: document.getElementById('mLokasi').value,
      satuan: document.getElementById('mSatuan').value,
      minStock: document.getElementById('mMinStock').value,
      maxStock: document.getElementById('mMaxStock').value,
      initialStock: document.getElementById('mInitStock').value,
      dimensi: document.getElementById('mDimensi').value,
      deskripsi: document.getElementById('mDeskripsi').value,
      fotoBase64: firstPhoto.base64,
      fotoName: firstPhoto.name,
      fotoList: addMasterNewPhotos.slice()
    };

    const res = await window.WmsDb.saveMasterBarang(payload);
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="bi bi-save me-1"></i> Simpan Part'; }
    alert(res.message || 'Selesai');
    if (res.success) {
      document.getElementById('formMaster').reset();
      addMasterNewPhotos = [];
      renderMasterPhotoDrafts('add');
      await loadMasterCache();
      refreshDashboard();
      await loadDailyStock(true);
    }
  } catch (err) {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="bi bi-save me-1"></i> Simpan Part'; }
    showAppError(err);
  }
}

function renderMasterTable(list) {
  const tbody = document.getElementById('masterTableBody');
  const noteEl = document.getElementById('masterLimitNote');
  if (!tbody) return;

  const items = Array.isArray(list) ? list : [];
  if (noteEl) {
    noteEl.innerText = items.length > MASTER_VISIBLE_LIMIT
      ? `Tampil ${MASTER_VISIBLE_LIMIT} baris pertama di layar dari ${items.length} data • Scroll ke bawah untuk lainnya`
      : `Menampilkan ${items.length} data master barang`;
  }

  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted py-3">Belum ada data</td></tr>';
    return;
  }

  tbody.innerHTML = items.map(m => {
    const realIdx = masterCache.findIndex(item => item.partNumber === m.partNumber);
    const editIdx = realIdx >= 0 ? realIdx : 0;
    const stokVal = toSafeNumber(getTotalStockValue_(m), 0, 0);
    const minVal = toSafeNumber(m.minStock, 0, 0);
    const maxVal = toSafeNumber(m.maxStock, 0, 0);
    let badge = '<span class="badge bg-success">Aman</span>';
    if (stokVal <= minVal) badge = '<span class="badge bg-warning text-dark">Reorder</span>';
    if (maxVal > 0 && stokVal > maxVal) badge = '<span class="badge bg-info text-dark">Over</span>';
    return `
      <tr>
        <td class="fw-bold text-primary">${escapeHtml(m.partNumber)}</td>
        <td>${escapeHtml(m.namaPart)}</td>
        <td>${escapeHtml(m.typeUnit)}</td>
        <td><span class="badge bg-secondary">${escapeHtml(m.lokasi)}</span></td>
        <td class="fw-bold">${stokVal} ${escapeHtml(m.satuan)}</td>
        <td>${minVal}</td>
        <td>${maxVal > 0 ? maxVal : '-'}</td>
        <td>${badge}</td>
        <td class="text-center">
          <button type="button" class="btn btn-sm btn-outline-primary py-0 px-2" onclick="openEditMasterModal(${editIdx})">
            <i class="bi bi-pencil-square"></i>
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function filterMasterTable(kw) {
  const q = String(kw || '').toLowerCase().trim();
  if (!q) return renderMasterTable(masterCache);
  const filtered = masterCache.filter(m =>
    [m.partNumber, m.namaPart, m.typeUnit, m.jenisPart, m.lokasi].some(v => String(v || '').toLowerCase().includes(q))
  );
  renderMasterTable(filtered);
}

function openEditMasterModal(index) {
  const item = masterCache[index];
  if (!item) return;

  document.getElementById('editOrigPartNum').value = item.partNumber;
  document.getElementById('editRowNum').value = item.row || '';
  document.getElementById('editPartNum').value = item.partNumber;
  document.getElementById('editNama').value = item.namaPart;
  document.getElementById('editUnit').value = item.typeUnit;
  document.getElementById('editJenis').value = item.jenisPart;
  document.getElementById('editLokasi').value = item.lokasi;
  document.getElementById('editSatuan').value = item.satuan;
  document.getElementById('editMinStock').value = item.minStock;
  document.getElementById('editMaxStock').value = item.maxStock;
  document.getElementById('editStock').value = getTotalStockValue_(item);
  document.getElementById('editDimensi').value = item.dimensi;
  document.getElementById('editDeskripsi').value = item.deskripsi;
  document.getElementById('editFoto').value = '';

  editMasterExistingUrls = getItemPhotoUrls_(item);
  editMasterNewPhotos = [];
  renderMasterPhotoDrafts('edit');

  const modalEl = document.getElementById('editMasterModal');
  editMasterModalInstance = bootstrap.Modal.getOrCreateInstance(modalEl);
  editMasterModalInstance.show();
}

async function handleUpdateMaster(e) {
  e.preventDefault();
  const btn = document.getElementById('btnUpdateMaster');
  if (btn) { btn.disabled = true; btn.innerText = 'Menyimpan...'; }

  try {
    const fileInput = document.getElementById('editFoto');
    if (fileInput && fileInput.files && fileInput.files.length > 0 && editMasterNewPhotos.length === 0) {
      for (let i = 0; i < fileInput.files.length; i++) {
        const f = fileInput.files[i];
        if (f && f.type && f.type.startsWith('image/')) {
          editMasterNewPhotos.push({ base64: await readFileAsBase64(f), name: f.name });
        }
      }
    }

    const firstPhoto = editMasterNewPhotos[0] || { base64: '', name: '' };

    const payload = {
      originalPartNumber: document.getElementById('editOrigPartNum').value,
      row: document.getElementById('editRowNum').value,
      partNumber: document.getElementById('editPartNum').value,
      namaPart: document.getElementById('editNama').value,
      typeUnit: document.getElementById('editUnit').value,
      jenisPart: document.getElementById('editJenis').value,
      lokasi: document.getElementById('editLokasi').value,
      satuan: document.getElementById('editSatuan').value,
      minStock: document.getElementById('editMinStock').value,
      maxStock: document.getElementById('editMaxStock').value,
      stock: document.getElementById('editStock').value,
      dimensi: document.getElementById('editDimensi').value,
      deskripsi: document.getElementById('editDeskripsi').value,
      fotoBase64: firstPhoto.base64,
      fotoName: firstPhoto.name,
      existingFotoUrls: editMasterExistingUrls.slice(),
      fotoList: editMasterNewPhotos.slice()
    };

    const res = await window.WmsDb.updateMasterBarang(payload);
    if (btn) { btn.disabled = false; btn.innerText = 'Simpan Perubahan'; }
    alert(res.message || 'Selesai');
    if (res.success) {
      if (editMasterModalInstance) editMasterModalInstance.hide();
      editMasterExistingUrls = [];
      editMasterNewPhotos = [];
      renderMasterPhotoDrafts('edit');
      await loadMasterCache();
      refreshDashboard();
      await loadDailyStock(true);
    }
  } catch (err) {
    if (btn) { btn.disabled = false; btn.innerText = 'Simpan Perubahan'; }
    showAppError(err);
  }
}

function openKatalogDetailModal(partNumber) {
  const pnUpper = String(partNumber || '').trim().toUpperCase();
  const item = masterCache.find(m => String(m.partNumber || '').trim().toUpperCase() === pnUpper);
  if (!item) return;

  const photos = getItemPhotoUrls_(item);
  const displayPhotos = photos.length > 0 ? photos : ['https://placehold.co/600x360/e2e8f0/475569?text=No+Image'];

  const titleEl = document.getElementById('katDetailTitle');
  const pnEl = document.getElementById('katDetailPartNum');
  const countEl = document.getElementById('katDetailPhotoCount');
  const trackEl = document.getElementById('katDetailSwipeTrack');

  if (titleEl) titleEl.innerText = item.namaPart || '-';
  if (pnEl) pnEl.innerText = `Part Number: ${item.partNumber || '-'}`;
  if (countEl) countEl.innerText = `${displayPhotos.length} Foto`;

  if (trackEl) {
    trackEl.innerHTML = displayPhotos.map((src, idx) => `
      <div class="catalog-swipe-slide"><img src="${escapeHtml(src)}" alt="${escapeHtml(item.namaPart)} - Foto ${idx + 1}"></div>
    `).join('');
    trackEl.scrollLeft = 0;
  }

  const stokPit = toSafeNumber(getPitStockValue_(item), 0, 0);
  const stokTotal = toSafeNumber(getTotalStockValue_(item), 0, 0);
  const minVal = toSafeNumber(item.minStock, 0, 0);
  const maxVal = toSafeNumber(item.maxStock, 0, 0);
  const satuanStr = item.satuan || 'Pcs';

  document.getElementById('katDetailUnit').innerText = item.typeUnit || '-';
  document.getElementById('katDetailJenis').innerText = item.jenisPart || '-';
  document.getElementById('katDetailLokasi').innerText = item.lokasi || '-';
  document.getElementById('katDetailStok').innerText = `${stokTotal} ${satuanStr} (Pit: ${stokPit})`;
  document.getElementById('katDetailMinMax').innerText = `${minVal} / ${maxVal > 0 ? maxVal : '-'}`;
  document.getElementById('katDetailDimensi').innerText = item.dimensi || '-';
  document.getElementById('katDetailDeskripsi').innerText = item.deskripsi || '-';

  const addBtn = document.getElementById('katDetailAddCartBtn');
  if (addBtn) {
    addBtn.onclick = function() {
      if (katalogDetailModalInstance) katalogDetailModalInstance.hide();
      addPartToCart(item.partNumber);
      switchPage('kasir');
    };
  }

  const modalEl = document.getElementById('katalogDetailModal');
  if (modalEl && window.bootstrap && bootstrap.Modal) {
    katalogDetailModalInstance = bootstrap.Modal.getOrCreateInstance(modalEl);
    katalogDetailModalInstance.show();
  }
}

function selectKatalogChip(chipVal, btnEl) {
  document.querySelectorAll('#katalogFilterChips .filter-chip').forEach(b => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
  const input = document.getElementById('katalogSearchInput');
  if (input) input.value = chipVal || '';
  renderKatalog(chipVal || '');
}

function renderKatalog(kw) {
  const grid = document.getElementById('katalogGrid');
  if (!grid) return;
  const q = String(kw || '').toLowerCase().trim();
  const pitOnly = isPitStopRole(currentUser);

  const pool = pitOnly ? masterCache.filter(m => isItemInPitstop_(m)) : masterCache;
  const filtered = q
    ? pool.filter(m => [m.partNumber, m.namaPart, m.typeUnit, m.jenisPart, m.lokasi].some(v => String(v || '').toLowerCase().includes(q)))
    : pool;

  const emptyMsg = pitOnly ? 'Belum ada barang hasil mutasi di Pitstop Tambang.' : 'Tidak ada barang yang cocok.';

  grid.innerHTML = filtered.slice(0, 60).map(m => {
    const photos = getItemPhotoUrls_(m);
    const imgSrc = photos[0] || 'https://placehold.co/400x200/e2e8f0/475569?text=No+Image';
    const stokPit = toSafeNumber(getPitStockValue_(m), 0, 0);
    const stokTotal = toSafeNumber(getTotalStockValue_(m), 0, 0);
    const satuanStr = escapeHtml(m.satuan || 'Pcs');
    const safePartAttr = escapeHtml(String(m.partNumber || '').replace(/'/g, ''));

    const stokInfo = pitOnly
      ? `<span class="badge bg-info text-dark">Pit: ${stokPit} | Total: ${stokTotal} ${satuanStr}</span>`
      : `<span class="badge bg-primary">Stok: ${stokTotal} ${satuanStr}</span>`;

    const actionBtnLabel = pitOnly ? '<i class="bi bi-box-arrow-up-right me-1"></i> Pakai' : '<i class="bi bi-cart-plus"></i>';
    const photoCountBadge = photos.length > 1
      ? `<span class="badge bg-dark bg-opacity-75 position-absolute top-0 end-0 m-2"><i class="bi bi-images me-1"></i>${photos.length}</span>`
      : '';

    return `
      <div class="col-sm-6 col-md-4 col-lg-3">
        <div class="card catalog-card h-100 bg-white">
          <div class="position-relative" style="cursor:pointer;" onclick="openKatalogDetailModal('${safePartAttr}')">
            <img src="${escapeHtml(imgSrc)}" class="card-img-top catalog-img" alt="${escapeHtml(m.namaPart)}" loading="lazy">
            ${photoCountBadge}
          </div>
          <div class="card-body d-flex flex-column justify-content-between">
            <div style="cursor:pointer;" onclick="openKatalogDetailModal('${safePartAttr}')">
              <div class="d-flex justify-content-between align-items-start gap-1 mb-1">
                <span class="fw-bold text-primary small">${escapeHtml(m.partNumber)}</span>
                <span class="badge bg-secondary">${escapeHtml(m.lokasi || '-')}</span>
              </div>
              <h6 class="fw-bold mb-1">${escapeHtml(m.namaPart)}</h6>
              <div class="small text-muted mb-2">${escapeHtml(m.typeUnit || '-')} • ${escapeHtml(m.jenisPart || '-')}</div>
            </div>
            <div class="d-flex justify-content-between align-items-center pt-2 border-top gap-1">
              ${stokInfo}
              <button type="button" class="btn btn-sm btn-outline-success" title="Keluar ke Unit" onclick="addPartToCart('${safePartAttr}'); switchPage('kasir')">${actionBtnLabel}</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('') || `<div class="col-12 text-center text-muted py-4">${escapeHtml(emptyMsg)}</div>`;
}

// ============================================================================
// STOCK OPNAME
// ============================================================================
function searchPartForOpname(kw) {
  const drop = document.getElementById('soSearchDropdown');
  if (!drop) return;
  if (!kw.trim()) { drop.innerHTML = ''; return; }
  const q = kw.toLowerCase();
  const pitOnly = isPitStopRole(currentUser);
  const pool = pitOnly ? masterCache.filter(i => isItemInPitstop_(i) || getTotalStockValue_(i) > 0) : masterCache;

  const matches = pool
    .filter(i => String(i.partNumber || '').toLowerCase().includes(q) || String(i.namaPart || '').toLowerCase().includes(q))
    .slice(0, 8);

  drop.innerHTML = matches.map(m => {
    const stokPit = toSafeNumber(getPitStockValue_(m), 0, 0);
    const stokTotal = toSafeNumber(getTotalStockValue_(m), 0, 0);
    const safePartAttr = escapeHtml(String(m.partNumber || '').replace(/'/g, ''));
    return `
      <button type="button" class="list-group-item list-group-item-action py-1 small" onclick="addPartToOpname('${safePartAttr}')">
        <strong>${escapeHtml(m.partNumber)}</strong> - ${escapeHtml(m.namaPart)} <span class="badge bg-secondary float-end">Pit: ${stokPit} | Total: ${stokTotal}</span>
      </button>
    `;
  }).join('');
}

function addPartToOpname(partNumber) {
  const pnUpper = String(partNumber || '').trim().toUpperCase();
  const item = masterCache.find(i => String(i.partNumber || '').toUpperCase() === pnUpper);
  if (!item) return alert(`Part Number ${pnUpper} tidak ditemukan.`);
  if (soItems.some(s => s.partNumber === item.partNumber)) return alert('Part sudah ada di daftar Stock Opname.');

  const pitMode = isPitStopRole(currentUser) || document.getElementById('soMode')?.value === 'PIT_BALANCE';
  const sistemVal = toSafeNumber(pitMode ? getPitStockValue_(item) : getTotalStockValue_(item), 0, 0);

  soItems.push({ partNumber: item.partNumber, namaPart: item.namaPart, lokasi: item.lokasi, satuan: item.satuan || 'Pcs', sistem: sistemVal, fisik: sistemVal });

  const searchEl = document.getElementById('soSearchInput');
  const dropEl = document.getElementById('soSearchDropdown');
  if (searchEl) searchEl.value = '';
  if (dropEl) dropEl.innerHTML = '';
  renderOpnameTable();
}

function renderOpnameTable() {
  const tbody = document.getElementById('soTableBody');
  if (!tbody) return;
  tbody.innerHTML = soItems.map((s, idx) => {
    const sistemNum = toSafeNumber(s.sistem, 0, 0);
    const fisikNum = toSafeNumber(s.fisik, 0, 0);
    const selisih = fisikNum - sistemNum;
    const selisihText = selisih === 0
      ? '<span class="badge bg-success-subtle text-success">Sesuai (0)</span>'
      : (selisih > 0
          ? `<span class="badge bg-primary-subtle text-primary">Selisih +${selisih} (Lebih)</span>`
          : `<span class="badge bg-danger-subtle text-danger">Selisih ${selisih} (Kurang)</span>`);

    return `
      <tr>
        <td><div class="fw-bold">${escapeHtml(s.partNumber)}</div><div class="small text-muted">${escapeHtml(s.namaPart)}</div></td>
        <td><span class="badge bg-secondary">${escapeHtml(s.lokasi || '-')}</span></td>
        <td class="fw-bold">${sistemNum} ${escapeHtml(s.satuan)}</td>
        <td><input type="number" min="0" class="form-control form-control-sm" value="${fisikNum}" oninput="soItems[${idx}].fisik = toSafeNumber(this.value, 0, 0); renderOpnameTable()"></td>
        <td>${selisihText}</td>
        <td><button type="button" class="btn btn-sm btn-outline-danger" onclick="soItems.splice(${idx},1); renderOpnameTable()"><i class="bi bi-trash"></i></button></td>
      </tr>
    `;
  }).join('') || '<tr><td colspan="6" class="text-center text-muted">Belum ada barang dipilih</td></tr>';
}

async function processStockOpname() {
  if (soItems.length === 0) return alert('Daftar Stock Opname masih kosong!');
  const activeUser = currentUser || loadSessionUser();
  if (!activeUser) return alert('Sesi pengguna tidak ditemukan.');

  const pitOnly = isPitStopRole(activeUser);
  const mode = pitOnly ? 'PIT_BALANCE' : (document.getElementById('soMode')?.value || 'FULL');

  const rawCatatan = String(document.getElementById('soCatatan')?.value || '').trim();
  const finalCatatan = pitOnly
    ? (rawCatatan ? `[PITSTOP OPNAME] ${rawCatatan}` : '[PITSTOP OPNAME] Penyesuaian Stok Fisik Pitstop')
    : rawCatatan;

  const payload = {
    mode,
    source: pitOnly ? 'PITSTOP' : 'MAIN',
    catatan: finalCatatan,
    user: activeUser.nama || activeUser.username,
    items: soItems.map(s => ({ partNumber: s.partNumber, fisik: toSafeNumber(s.fisik, 0, 0) }))
  };

  try {
    const res = await window.WmsDb.submitStockOpname(payload);
    if (res && res.success) {
      alert(`Stock Opname berhasil disimpan! No. BA: ${res.noBeritaAcara || '-'}`);
      soItems = [];
      renderOpnameTable();
      if (document.getElementById('soCatatan')) document.getElementById('soCatatan').value = '';
      await loadMasterCache();
      if (!pitOnly) {
        await loadDailyStock(true);
        refreshDashboard();
        loadRecap();
      }
    } else {
      alert('Gagal: ' + ((res && res.message) || 'Stock Opname gagal.'));
    }
  } catch (err) {
    showAppError(err);
  }
}

// ============================================================================
// RECAP LAPORAN (TRACK PEMAKAIAN UNIT DI KOLOM CARI UNIT) & EKSPOR EXCEL / PDF
// ============================================================================
function resolveRowUnitLabel(row) {
  if (row && row.noLambung) {
    const directLambung = String(row.noLambung).trim();
    if (directLambung && directLambung !== '-') return directLambung.toUpperCase();
  }
  if (row && row.unit) {
    const directUnit = String(row.unit).trim();
    if (directUnit && directUnit !== '-') return directUnit.toUpperCase();
  }

  const fromText = extractNoLambung(`${(row && row.kepada) || ''} ${(row && row.keterangan) || ''}`);
  if (fromText) return fromText;

  const masterMatch = masterCache.find(
    m => String(m.partNumber || '').trim().toUpperCase() === String((row && row.partNumber) || '').trim().toUpperCase()
  );
  const typeUnit = masterMatch && masterMatch.typeUnit ? String(masterMatch.typeUnit).trim() : '';
  return typeUnit ? typeUnit.toUpperCase() : '-';
}

function buildUnitTrackSummaryHtml(rawUnitText, items) {
  const safeItems = Array.isArray(items) ? items : [];
  const totalQty = safeItems.reduce((acc, item) => acc + toSafeNumber(item.qty, 0, 0), 0);
  const partMap = {};

  safeItems.forEach(item => {
    const pn = String(item.partNumber || '-').trim() || '-';
    const nama = String(item.namaPart || '').trim();
    const satuan = String(item.satuan || 'Pcs').trim() || 'Pcs';
    const qty = toSafeNumber(item.qty, 0, 0);
    const key = `${pn}__${satuan}`;

    if (!partMap[key]) partMap[key] = { partNumber: pn, namaPart: nama, satuan, qty: 0, trxCount: 0 };
    partMap[key].qty += qty;
    partMap[key].trxCount += 1;
  });

  const partList = Object.values(partMap).sort((a, b) => b.qty - a.qty);
  const partRowsHtml = partList.length
    ? partList.map(p => `
        <div class="d-flex justify-content-between align-items-center py-1 border-top">
          <div class="pe-2 text-truncate">
            <span class="fw-semibold">${escapeHtml(p.partNumber)}</span>
            ${p.namaPart ? `<span class="text-muted">• ${escapeHtml(p.namaPart)}</span>` : ''}
          </div>
          <span class="badge bg-primary-subtle text-primary border text-nowrap">${toSafeNumber(p.qty, 0, 0)} ${escapeHtml(p.satuan)}</span>
        </div>
      `).join('')
    : '<div class="text-muted">Tidak ada part pada unit ini</div>';

  return `
    <div class="d-flex justify-content-between align-items-center mb-1">
      <strong class="text-primary">Track: ${escapeHtml(rawUnitText)}</strong>
      <span class="badge bg-dark">${safeItems.length} trx • Total ${totalQty}</span>
    </div>
    <div style="max-height:110px; overflow-y:auto;">${partRowsHtml}</div>
  `;
}

function resetRecapFilter() {
  const todayStr = formatLocalDateInput(new Date());
  const startEl = document.getElementById('recapStartDate');
  const endEl = document.getElementById('recapEndDate');
  const tipeEl = document.getElementById('recapTipe');
  const unitEl = document.getElementById('recapUnit');
  const kwEl = document.getElementById('recapKeyword');
  const summaryEl = document.getElementById('recapUnitSummary');
  if (startEl) startEl.value = todayStr;
  if (endEl) endEl.value = todayStr;
  if (tipeEl) tipeEl.value = 'ALL';
  if (unitEl) unitEl.value = '';
  if (kwEl) kwEl.value = '';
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
    const unitQuery = rawUnitInput.toLowerCase();
    const unitTokens = unitQuery.split(/[\s/,;|]+/).map(t => t.trim()).filter(Boolean);

    const filter = {
      startDate: document.getElementById('recapStartDate')?.value || '',
      endDate: document.getElementById('recapEndDate')?.value || '',
      tipe: document.getElementById('recapTipe')?.value || 'ALL',
      keyword: document.getElementById('recapKeyword')?.value || ''
    };

    const rows = await window.WmsDb.getRecapTransactions(filter);
    let list = (Array.isArray(rows) ? rows : []).map(r => ({ ...r, unitLabel: resolveRowUnitLabel(r) }));

    if (unitTokens.length > 0) {
      list = list.filter(r => {
        const masterMatch = masterCache.find(
          m => String(m.partNumber || '').trim().toUpperCase() === String(r.partNumber || '').trim().toUpperCase()
        );
        const masterUnit = (masterMatch && masterMatch.typeUnit) || '';
        const combinedText = [r.unitLabel, r.noLambung, r.unit, r.kepada, r.keterangan, masterUnit]
          .map(v => String(v || '').toLowerCase()).join(' ');
        return unitTokens.every(token => combinedText.includes(token));
      });
    }

    recapCache = list;

    if (summaryEl) {
      if (unitTokens.length > 0) {
        summaryEl.className = 'mt-2 px-2 py-1 rounded bg-light border small text-dark';
        summaryEl.innerHTML = buildUnitTrackSummaryHtml(rawUnitInput, recapCache);
      } else {
        summaryEl.className = 'small text-muted mt-1';
        summaryEl.innerHTML = '';
      }
    }

    tbody.innerHTML = recapCache.length
      ? recapCache.map(r => `
          <tr>
            <td class="fw-bold text-nowrap">${escapeHtml(r.noTrx)}</td>
            <td class="text-nowrap">${escapeHtml(r.waktu)}</td>
            <td><span class="badge bg-primary">${escapeHtml(r.tipe)}</span></td>
            <td class="fw-bold">${escapeHtml(r.partNumber)}</td>
            <td>${escapeHtml(r.namaPart)}</td>
            <td><span class="badge bg-light text-dark border">${escapeHtml(r.unitLabel)}</span></td>
            <td>${escapeHtml(r.lokasi)}</td>
            <td class="text-end">${toSafeNumber(r.qty, 0, 0)}</td>
            <td class="text-end">${toSafeNumber(r.qtyDiterima, 0, 0)}</td>
            <td class="text-end">${toSafeNumber(r.selisihTerima, 0, 0)}</td>
            <td>${escapeHtml(r.satuan)}</td>
            <td class="text-end">${toSafeNumber(r.stockSebelum, 0, 0)}</td>
            <td class="text-end fw-bold">${toSafeNumber(r.stockSesudah, 0, 0)}</td>
            <td>${escapeHtml(r.keterangan)}</td>
            <td>${escapeHtml(r.user)}</td>
          </tr>
        `).join('')
      : '<tr><td colspan="15" class="text-center text-muted py-3">Tidak ada data transaksi pada filter ini.</td></tr>';
  } catch (err) {
    showAppError(err);
  }
}

function exportRecapExcel() {
  if (!recapCache || recapCache.length === 0) return alert('Belum ada data recap untuk diunduh.');
  const rows = recapCache.map(r => ({
    No_Transaksi: r.noTrx, Waktu: r.waktu, Tipe: r.tipe, Part_Number: r.partNumber, Nama_Part: r.namaPart,
    No_Lambung_Unit: r.unitLabel || resolveRowUnitLabel(r), Lokasi: r.lokasi, Qty: r.qty, Qty_Diterima: r.qtyDiterima,
    Selisih_Terima: r.selisihTerima, Satuan: r.satuan, Stock_Sebelum: r.stockSebelum, Stock_Sesudah: r.stockSesudah,
    Keterangan: r.keterangan, User: r.user
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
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

  doc.autoTable({
    startY: 20,
    head: [['No. Trx', 'Waktu', 'Tipe', 'Part Number', 'Nama Part', 'No. Lambung', 'Lokasi', 'Qty', 'Terima', 'Selisih', 'Sebelum', 'Sesudah', 'Keterangan', 'User']],
    body: recapCache.map(r => [
      r.noTrx, r.waktu, r.tipe, r.partNumber, r.namaPart, r.unitLabel || resolveRowUnitLabel(r), r.lokasi,
      r.qty, r.qtyDiterima, r.selisihTerima, r.stockSebelum, r.stockSesudah, r.keterangan, r.user
    ]),
    styles: { fontSize: 7.5 }
  });

  doc.save(`Recap_WMS_MAP_TCM_${formatLocalDateInput(new Date())}.pdf`);
}

function exportAlertExcel(mode) {
  if (!dashboardCache) return alert('Data alert belum dimuat.');
  let rows = [];
  if (mode === 'REORDER') rows = dashboardCache.reorderList || [];
  else if (mode === 'DEAD') rows = dashboardCache.deadStockList || [];
  else rows = [...(dashboardCache.reorderList || []), ...(dashboardCache.overStockList || []), ...(dashboardCache.deadStockList || [])];
  if (!rows.length) return alert('Tidak ada item alert untuk mode ini.');

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Alert_Stok');
  XLSX.writeFile(wb, `Alert_WMS_MAP_TCM_${mode}_${formatLocalDateInput(new Date())}.xlsx`);
}
