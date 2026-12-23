// ============================================================================
// APLIKASI UTAMA WMS LOGISTIK - PT MITRA ALAM PERSADA (SITE TCM)
// ============================================================================
const SESSION_USER_KEY = 'wms_map_tcm_user';
const SESSION_PAGE_KEY = 'wms_map_tcm_page';
const MASTER_VISIBLE_LIMIT = 12;

let currentUser = null;
let masterCache = [];
let dashboardCache = null;
let recapCache = [];
let dailyStockCache = null;
let cartItems = [];
let soItems = [];
let pendingTrxSummary = null;
let alertViewMode = 'REORDER_OVER';

let barcodeScanTarget = 'kasir';
let barcodeScannerModalInstance = null;
let nativeScannerStream = null;
let nativeScannerRafId = null;
let html5QrScannerInstance = null;

let trxSummaryModalInstance = null;
let printPreviewModalInstance = null;
let editMasterModalInstance = null;
let katalogDetailModalInstance = null;

let addMasterNewPhotos = [];
let editMasterExistingUrls = [];
let editMasterNewPhotos = [];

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

function escapeHtml(val) {
  return String(val ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
window.escapeHtml = escapeHtml;

function toSafeNumber(val, fallback = 0, minVal = null) {
  const n = Number(val);
  let out = Number.isFinite(n) ? n : fallback;
  if (minVal !== null && out < minVal) out = minVal;
  return out;
}

function normalizeRole_(user) {
  const u = user || currentUser || loadSessionUser();
  return String((u && u.role) || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
}
function isPartRplRole(user) { return ['PART_RPL', 'RPL', 'PART_RPL_TEAM'].includes(normalizeRole_(user)); }
function isPitStopRole(user) { return ['PITSTOP', 'PIT_STOP', 'PIT'].includes(normalizeRole_(user)); }
function isSupervisorRole(user) { return ['SUPERVISOR', 'SPV', 'SUPER_ADMIN'].includes(normalizeRole_(user)); }
function getDefaultKepadaSafe() { return (window.APP_CONFIG && window.APP_CONFIG.DEFAULT_KEPADA) || 'TCM - Melak'; }

function formatLocalDateInput(d) {
  const dt = d instanceof Date ? d : new Date();
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}
function getTotalStockValue_(item) { return item ? toSafeNumber(item.stock ?? item.stok ?? item.total ?? 0, 0, 0) : 0; }
function getPitStockValue_(item) { return item ? toSafeNumber(item.stockTambang ?? item.stock_tambang ?? item.pitstop ?? 0, 0, 0) : 0; }
function getIndukStockValue_(item) {
  if (!item) return 0;
  if (item.stockGudangInduk !== undefined && item.stockGudangInduk !== null) return toSafeNumber(item.stockGudangInduk, 0, 0);
  return Math.max(0, getTotalStockValue_(item) - getPitStockValue_(item));
}
function isItemInPitstop_(item) { return getPitStockValue_(item) > 0; }
function saveSessionUser(user) { try { sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(user || null)); } catch (_) {} }
function loadSessionUser() { try { const r = sessionStorage.getItem(SESSION_USER_KEY); return r ? JSON.parse(r) : null; } catch (_) { return null; } }
function saveActivePage(p) { try { sessionStorage.setItem(SESSION_PAGE_KEY, String(p || 'dashboard')); } catch (_) {} }
function loadActivePage() { try { return sessionStorage.getItem(SESSION_PAGE_KEY) || 'dashboard'; } catch (_) { return 'dashboard'; } }
function syncBottomNav(p) { document.querySelectorAll('#mobileBottomNav .bottom-nav-item').forEach(b => b.classList.toggle('active', b.dataset.nav === p)); }
function toggleMobileSidebar(force) {
  const s = document.getElementById('sidebarCol'), b = document.getElementById('sidebarBackdrop');
  if (!s) return;
  const next = typeof force === 'boolean' ? force : !s.classList.contains('show');
  s.classList.toggle('show', next);
  if (b) b.classList.toggle('show', next);
}
function showAppError(err) { console.error(err); alert('Error: ' + ((err && err.message) || String(err || 'Terjadi kesalahan.'))); }

function applyRolePermissions(user) {
  const roleStr = normalizeRole_(user) || 'USER';
  const isRpl = isPartRplRole(user), isPit = isPitStopRole(user), isSpv = isSupervisorRole(user);
  const ud = document.getElementById('userDisplay');
  if (ud) ud.textContent = (user && (user.nama || user.username)) || 'User';
  ['roleBadge', 'mobileRoleBadge'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = roleStr; });

  ['menu-dashboard', 'menu-dailystock', 'menu-kasir', 'menu-master', 'menu-katalog', 'menu-totalfisik', 'menu-alert', 'menu-opname', 'menu-recap'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (isRpl) el.classList.add('d-none');
    else if (isPit) el.classList.toggle('d-none', !['menu-katalog', 'menu-kasir', 'menu-opname'].includes(id));
    else el.classList.remove('d-none');
  });

  const ms = document.getElementById('menu-setting');
  if (ms) ms.classList.toggle('d-none', !isSpv || isRpl);
  const bn = document.getElementById('mobileBottomNav');
  if (bn) bn.classList.toggle('d-none', isRpl);

  if (isRpl) {
    document.querySelectorAll('.app-page').forEach(p => p.classList.add('d-none'));
    if (window.initRplModule) window.initRplModule(user);
    else document.getElementById('rplWorkspaceSection')?.classList.remove('d-none');
  } else if (window.WmsRpl) {
    window.WmsRpl.hideWorkspace();
  }
}

function switchPage(pageId, btnEl, pushHist = true) {
  if (isPartRplRole(currentUser)) { applyRolePermissions(currentUser); return; }
  document.querySelectorAll('.app-page').forEach(p => p.classList.add('d-none'));
  const target = document.getElementById(`page-${pageId}`) || document.getElementById('page-dashboard');
  if (target) target.classList.remove('d-none');
  document.querySelectorAll('.sidebar-menu .nav-link-custom').forEach(n => n.classList.remove('active'));
  if (btnEl && btnEl.classList.contains('nav-link-custom')) btnEl.classList.add('active');
  else document.getElementById(`menu-${pageId}`)?.classList.add('active');
  syncBottomNav(pageId);
  saveActivePage(pageId);
  toggleMobileSidebar(false);
  if (pageId === 'dailystock') loadDailyStock();
  if (pageId === 'recap') loadRecap();
  if (pageId === 'setting') loadSettingAccounts();
  if (pushHist) try { history.pushState({ page: pageId }, '', ''); } catch (_) {}
}

function openAlertFocus(mode, btnEl) {
  alertViewMode = mode || 'REORDER_OVER';
  switchPage('alert', btnEl || document.getElementById('menu-alert'));
  const ro = document.getElementById('alertReorderOverGroup'), dg = document.getElementById('alertDeadGroup'), sa = document.getElementById('btnAlertShowAll');
  if (alertViewMode === 'DEAD') { ro?.classList.add('d-none'); dg?.classList.remove('d-none'); sa?.classList.remove('d-none'); }
  else { ro?.classList.remove('d-none'); dg?.classList.add('d-none'); sa?.classList.add('d-none'); }
  renderAlertPageTables();
}

async function initAppData() {
  const today = formatLocalDateInput(new Date());
  ['recapStartDate', 'recapEndDate'].forEach(id => { const el = document.getElementById(id); if (el && !el.value) el.value = today; });
  if (isPartRplRole(currentUser)) { if (window.initRplModule) window.initRplModule(currentUser); return; }
  await loadMasterCache();
  if (!isPitStopRole(currentUser)) { await Promise.all([refreshDashboard(), loadDailyStock(false), loadRecap()]); }
  handleTrxTipeChange();
}

function activateMainAppUI(user, pageId) {
  currentUser = user;
  document.getElementById('loginSection')?.classList.add('d-none');
  document.getElementById('mainApp')?.classList.remove('d-none');
  applyRolePermissions(user);
  if (!isPartRplRole(user)) switchPage(pageId || 'dashboard', null, false);
  initAppData();
}

async function handleLogin(e) {
  e.preventDefault();
  const btn = document.getElementById('btnLogin');
  if (btn) { btn.disabled = true; btn.textContent = 'MEMPROSES...'; }
  try {
    const res = await window.WmsDb.loginUser(document.getElementById('loginUser').value, document.getElementById('loginPass').value);
    if (!res || !res.success || !res.user) return alert((res && res.message) || 'Login gagal.');
    saveSessionUser(res.user);
    const target = isPartRplRole(res.user) ? 'rpl' : (isPitStopRole(res.user) ? 'katalog' : 'dashboard');
    activateMainAppUI(res.user, target);
  } catch (err) { showAppError(err); }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = 'MASUK SISTEM <i class="bi bi-arrow-right ms-1"></i>'; } }
}

function logout() { currentUser = null; cartItems = []; soItems = []; saveSessionUser(null); location.reload(); }

async function loadSettingAccounts() {
  const tbody = document.getElementById('settingAccountTableBody');
  if (!tbody || !window.WmsDb.listUsers) return;
  try {
    const users = await window.WmsDb.listUsers();
    tbody.innerHTML = users.length ? users.map(u => `<tr><td class="fw-bold">${escapeHtml(u.nama)}</td><td>${escapeHtml(u.username)}</td><td><span class="badge bg-secondary">${escapeHtml(u.role)}</span></td><td class="text-center"><button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" onclick="deleteSettingAccount('${escapeHtml(u.username)}')"><i class="bi bi-trash"></i></button></td></tr>`).join('') : '<tr><td colspan="4" class="text-center text-muted py-3">Belum ada akun terdaftar.</td></tr>';
  } catch (err) { showAppError(err); }
}

async function handleSaveSettingAccount(e) {
  e.preventDefault();
  const payload = { nama: document.getElementById('setAccNama').value, username: document.getElementById('setAccUsername').value, password: document.getElementById('setAccPassword').value, role: document.getElementById('setAccRole').value };
  const res = payload.password ? await window.WmsDb.createUser(payload) : await window.WmsDb.updateUser(payload);
  alert(res.message || (res.success ? 'Akun tersimpan.' : 'Gagal menyimpan akun.'));
  if (res.success) { resetSettingAccountForm(); loadSettingAccounts(); }
}

function resetSettingAccountForm() { document.getElementById('formSettingAccount')?.reset(); }
async function deleteSettingAccount(username) {
  if (!confirm(`Hapus akun "${username}"?`)) return;
  const res = await window.WmsDb.deleteUser(username);
  alert(res.message || (res.success ? 'Akun dihapus.' : 'Gagal menghapus.'));
  if (res.success) loadSettingAccounts();
}

function openBarcodeScanner(target) {
  barcodeScanTarget = target || 'kasir';
  const modalEl = document.getElementById('barcodeScannerModal');
  if (modalEl && window.bootstrap?.Modal) { barcodeScannerModalInstance = bootstrap.Modal.getOrCreateInstance(modalEl); barcodeScannerModalInstance.show(); }
}
function stopBarcodeScanner() {
  if (nativeScannerRafId) cancelAnimationFrame(nativeScannerRafId);
  if (nativeScannerStream) nativeScannerStream.getTracks().forEach(t => t.stop());
  nativeScannerStream = null;
}

function dsEscape_(val) { return String(val ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function dsGetShiftAndDateText_() {
  const now = new Date(), dd = String(now.getDate()).padStart(2, '0'), mm = String(now.getMonth() + 1).padStart(2, '0'), yyyy = now.getFullYear(), h = now.getHours();
  const isShift1 = h >= 7 && h < 19;
  return { dateSlash: `${dd}/${mm}/${yyyy}`, dateDash: `${dd}-${mm}-${yyyy}`, shiftLabel: isShift1 ? 'SHIFT 1 (07:00 - 19:00)' : 'SHIFT 2 (19:00 - 07:00)' };
}
function dsNormalizeKey_(t) { return String(t || '').trim().toUpperCase().replace(/\s+/g, ' '); }
function dsFindLiveStockPool_() { return Array.isArray(masterCache) && masterCache.length ? masterCache : []; }

function fetchDailyStockSourceRows_() {
  const livePool = dsFindLiveStockPool_(), byPn = new Map(), byNm = new Map();
  livePool.forEach(rec => {
    const pn = dsNormalizeKey_(rec.partNumber ?? rec.part_number ?? '');
    const nm = dsNormalizeKey_(rec.item ?? rec.namaPart ?? rec.nama_part ?? '');
    if (pn && pn !== '-') byPn.set(pn, rec);
    if (nm) byNm.set(nm, rec);
  });
  return DS_DEFAULT_MASTER_LIST.map(base => {
    const m = (base.partNumber && base.partNumber !== '-' && byPn.get(dsNormalizeKey_(base.partNumber))) || byNm.get(dsNormalizeKey_(base.item));
    if (!m) return { ...base, isOverExplicit: false };
    const total = Number(m.stock ?? m.stok ?? 0) || 0;
    const ps = Number(m.stockTambang ?? m.pitstop ?? 0) || 0;
    const wh = Number(m.stockGudangInduk ?? m.warehouse ?? Math.max(0, total - ps)) || 0;
    return { group: base.group, partNumber: base.partNumber, item: base.item, warehouse: wh, pitstop: ps, maxStock: Number(m.maxStock ?? base.maxStock) || base.maxStock, isOverExplicit: false };
  });
}
function dsTotalClass_(row, total) {
  if (total === 0) return 'ds-tot-zero';
  if (row.isOverExplicit || (row.maxStock && total > row.maxStock)) return 'ds-tot-over';
  return 'ds-tot-normal';
}
function buildDsSideRows_(rows, groups, includePn) {
  let html = '';
  groups.forEach(g => {
    const matched = rows.filter(r => r.group === g);
    matched.forEach((row, idx) => {
      const tot = row.warehouse + row.pitstop;
      html += '<tr>';
      if (idx === 0) html += `<td rowspan="${matched.length}" class="ds-cat-cell">${dsEscape_(g)}</td>`;
      if (includePn) html += `<td class="${row.partNumber ? 'ds-text-cell' : 'ds-center-cell'}">${dsEscape_(row.partNumber || '-')}</td>`;
      html += `<td class="ds-text-cell">${dsEscape_(row.item)}</td><td class="ds-qty-cell">${row.warehouse}</td><td class="ds-qty-cell">${row.pitstop}</td><td class="${dsTotalClass_(row, tot)}">${tot}</td></tr>`;
    });
  });
  return html;
}
function renderDailyStockOldStyle() {
  const rows = fetchDailyStockSourceRows_(), timeInfo = dsGetShiftAndDateText_();
  let totalWh = 0, totalPs = 0, kosongCount = 0, overCount = 0;
  rows.forEach(r => { const t = r.warehouse + r.pitstop; totalWh += r.warehouse; totalPs += r.pitstop; if (!t) kosongCount++; if (dsTotalClass_(r, t) === 'ds-tot-over') overCount++; });
  dailyStockCache = { rows, totalWh, totalPs, grandTotal: totalWh + totalPs, kosongCount, overCount };
  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
  setT('dsKpiTotalItem', rows.length); setT('dsKpiWarehouse', totalWh); setT('dsKpiPitstop', totalPs); setT('dsKpiGrandTotal', totalWh + totalPs);
  setT('dsMetaText', `Tanggal: ${timeInfo.dateSlash} • ${timeInfo.shiftLabel} | Sumber: "Daily_Stock_List" (Kosong: ${kosongCount} | Over: ${overCount})`);
  setT('dsYellowBanner', `DAILY STOK ${timeInfo.dateDash} ${timeInfo.shiftLabel}`);
  const lb = document.getElementById('dsLeftTableBody'), rb = document.getElementById('dsRightTableBody');
  if (lb) lb.innerHTML = buildDsSideRows_(rows, DS_LEFT_GROUPS, true);
  if (rb) rb.innerHTML = buildDsSideRows_(rows, DS_RIGHT_GROUPS, false);
}
async function loadDailyStock(forceMasterSync = false) {
  try { if (forceMasterSync && window.WmsDb?.getAllMasterBarang) masterCache = await window.WmsDb.getAllMasterBarang(); } catch (_) {}
  renderDailyStockOldStyle();
  return dailyStockCache;
}
function exportDailyStockCsv() {
  const rows = fetchDailyStockSourceRows_(), t = dsGetShiftAndDateText_();
  const lines = [['Section', 'Category', 'Part Number', 'Item', 'Warehouse', 'Pitstop', 'Total'].join(',')];
  rows.forEach(r => { const isR = DS_RIGHT_GROUPS.includes(r.group); lines.push([isR ? 'PART_NON_PN' : 'STOCK_PN', r.group, isR ? '' : (r.partNumber || '-'), r.item, r.warehouse, r.pitstop, r.warehouse + r.pitstop].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')); });
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = `Daily_Stock_${t.dateDash}.csv`; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
}
window.loadDailyStock = loadDailyStock; window.renderDailyStockOldStyle = renderDailyStockOldStyle; window.exportDailyStockCsv = exportDailyStockCsv;

function renderTotalFisikBreakdown() {
  const list = Array.isArray(masterCache) ? masterCache : []; let grandTotal = 0; const jenisMap = {};
  list.forEach(item => { const tot = getTotalStockValue_(item), j = String(item.jenisPart || 'General').trim() || 'General'; grandTotal += tot; if (!jenisMap[j]) jenisMap[j] = { label: j, count: 0, total: 0 }; jenisMap[j].count++; jenisMap[j].total += tot; });
  const sorted = Object.values(jenisMap).sort((a, b) => b.total - a.total || b.count - a.count);
  const gt = document.getElementById('tfGrandTotal'), jc = document.getElementById('tfJenisCount');
  if (gt) gt.innerText = grandTotal; if (jc) jc.innerText = sorted.length;
  const maxVal = Math.max(1, ...sorted.map(x => x.total)), colors = ['bg-primary', 'bg-success', 'bg-info', 'bg-warning', 'bg-danger', 'bg-dark'];
  const cl = document.getElementById('tfJenisChartList');
  if (cl) cl.innerHTML = sorted.length ? sorted.map((j, i) => `<div class="mb-3"><div class="d-flex justify-content-between small fw-bold mb-1"><span>${escapeHtml(j.label)} <span class="text-muted fw-normal">(${j.count} item)</span></span><span>${j.total}</span></div><div class="chart-bar-track"><div class="chart-bar-fill ${colors[i % colors.length]}" style="width:${Math.round((j.total / maxVal) * 100)}%;"></div></div></div>`).join('') : '<div class="text-muted small">Belum ada data kategori jenis part.</div>';
  const tb = document.getElementById('tfJenisTableBody');
  if (tb) tb.innerHTML = sorted.length ? sorted.map(j => `<tr><td class="fw-bold">${escapeHtml(j.label)}</td><td class="text-center">${j.count}</td><td class="text-end fw-bold text-primary">${j.total}</td></tr>`).join('') : '<tr><td colspan="3" class="text-center text-muted">Tidak ada data.</td></tr>';
}

function renderAlertPageTables() {
  const d = dashboardCache || {};
  const rB = document.getElementById('alertReorderBody'), oB = document.getElementById('alertOverBody'), dB = document.getElementById('alertDeadBody');
  if (rB) rB.innerHTML = d.reorderList?.length ? d.reorderList.map(i => `<tr><td class="fw-bold">${escapeHtml(i.partNumber)}</td><td><span class="badge bg-secondary">${escapeHtml(i.lokasi)}</span></td><td class="text-danger fw-bold">${i.stock}</td><td>${i.minStock}</td></tr>`).join('') : '<tr><td colspan="4" class="text-center text-muted py-3">Tidak ada item reorder</td></tr>';
  if (oB) oB.innerHTML = d.overStockList?.length ? d.overStockList.map(i => `<tr><td class="fw-bold">${escapeHtml(i.partNumber)}</td><td><span class="badge bg-secondary">${escapeHtml(i.lokasi)}</span></td><td class="text-info fw-bold">${i.stock}</td><td>${i.maxStock}</td></tr>`).join('') : '<tr><td colspan="4" class="text-center text-muted py-3">Tidak ada item over stock</td></tr>';
  if (dB) dB.innerHTML = d.deadStockList?.length ? d.deadStockList.map(i => `<tr><td class="fw-bold">${escapeHtml(i.partNumber)}</td><td>${i.stock}</td><td>${i.lastUpdate}</td></tr>`).join('') : '<tr><td colspan="3" class="text-center text-muted py-3">Tidak ada item dead stock</td></tr>';
}

async function refreshDashboard() {
  try {
    const data = await window.WmsDb.getDashboardData(); if (!data) return; dashboardCache = data;
    const map = { dashTotalItem: data.totalItem || 0, dashTotalStock: data.totalStock || 0, dashReorderOver: `${data.reorderCount || 0} / ${data.overStockCount || 0}`, dashDeadStock: data.deadStockCount || 0, dashFastCount: data.fastMovingCount || 0, dashSlowCount: data.slowMovingCount || 0 };
    Object.keys(map).forEach(id => { const el = document.getElementById(id); if (el) el.innerText = map[id]; });
    renderAlertPageTables();
  } catch (err) { showAppError(err); }
}

function openMovementPopup(type) {
  if (!dashboardCache) return;
  const isFast = type === 'FAST', list = isFast ? (dashboardCache.fastMovingList || []) : (dashboardCache.slowMovingList || []);
  const h = document.getElementById('movementModalHeader'), t = document.getElementById('movementModalTitle'), b = document.getElementById('movementTableBody');
  if (h) h.className = `modal-header text-white ${isFast ? 'bg-info' : 'bg-primary'}`;
  if (t) t.innerText = isFast ? 'FAST MOVING (3 Hari Terakhir)' : 'SLOW MOVING (7 Hari Terakhir)';
  if (b) b.innerHTML = list.length ? list.map(m => `<tr><td class="fw-bold text-primary">${escapeHtml(m.partNumber)}</td><td>${escapeHtml(m.namaPart)}</td><td><span class="badge bg-dark">${escapeHtml(m.lokasi)}</span></td><td>${m.trxCount}x</td><td class="fw-bold">${m.totalMovedQty} ${escapeHtml(m.satuan)}</td><td class="fw-bold text-success">${m.stock} ${escapeHtml(m.satuan)}</td></tr>`).join('') : '<tr><td colspan="6" class="text-center text-muted">Belum ada data pergerakan.</td></tr>';
  const mEl = document.getElementById('movementModal');
  if (mEl) new bootstrap.Modal(mEl).show();
}

async function loadMasterCache() {
  try {
    const list = await window.WmsDb.getAllMasterBarang();
    masterCache = Array.isArray(list) ? list : [];
    renderMasterTable(masterCache);
    renderKatalog(document.getElementById('katalogSearchInput')?.value || '');
    renderTotalFisikBreakdown();
    renderDailyStockOldStyle();
  } catch (err) { showAppError(err); }
}

function extractNoLambung(text) {
  const raw = String(text || '').trim(); if (!raw) return '';
  for (const tok of raw.split(/[\s/,;|()]+/)) { const c = tok.trim().toUpperCase(); if (/^[A-Z]{2,6}[-_]?\d{1,4}[A-Z0-9-]*$/.test(c) && /\d/.test(c)) return c; }
  return '';
}

function handleTrxTipeChange() {
  const pitOnly = isPitStopRole(currentUser), trxTipe = document.getElementById('trxTipe');
  if (pitOnly && trxTipe) { trxTipe.innerHTML = '<option value="PIT_OUT">KELUAR PEMAKAIAN UNIT (POTONG STOK &amp; CATAT KE SISTEM UTAMA)</option>'; trxTipe.value = 'PIT_OUT'; }
  const infoEl = document.getElementById('trxMutasiInfo'), tipe = trxTipe ? trxTipe.value : 'OUT';
  if (!infoEl) return;
  if (pitOnly || tipe === 'PIT_OUT') { infoEl.className = 'alert alert-warning py-2 px-2 small mt-3 mb-0 text-dark'; infoEl.innerHTML = '<strong>PEMAKAIAN UNIT PITSTOP:</strong> Mengurangi total stok sistem &amp; mencatat histori transaksi otomatis.'; }
  else if (tipe === 'MUTASI') { infoEl.className = 'alert alert-warning py-2 px-2 small mt-3 mb-0 text-dark'; infoEl.innerHTML = '<strong>MUTASI KE TAMBANG:</strong> Stok sistem utama tetap, saldo <em>Stok Mutasi Tambang</em> bertambah.'; }
  else if (tipe === 'PAKAI_MUTASI') { infoEl.className = 'alert alert-danger py-2 px-2 small mt-3 mb-0'; infoEl.innerHTML = '<strong>PEMAKAIAN UNIT (DARI MUTASI):</strong> Memotong stok sistem utama &amp; saldo <em>Stok Mutasi Tambang</em>.'; }
  else if (tipe === 'IN') { infoEl.className = 'alert alert-success py-2 px-2 small mt-3 mb-0'; infoEl.innerHTML = '<strong>BARANG MASUK (IN):</strong> Menambah stok gudang induk sesuai Qty Diterima.'; }
  else { infoEl.className = 'alert alert-info py-2 px-2 small mt-3 mb-0'; infoEl.innerHTML = '<strong>BARANG KELUAR (OUT):</strong> Memotong stok gudang induk langsung ke pemakaian.'; }
  renderCart();
}

function getPoolForKasir_() {
  const pitOnly = isPitStopRole(currentUser), tipe = document.getElementById('trxTipe')?.value || 'OUT';
  if (pitOnly || tipe === 'PIT_OUT') { const inPit = masterCache.filter(i => isItemInPitstop_(i)); return inPit.length ? inPit : masterCache.filter(i => getTotalStockValue_(i) > 0); }
  return masterCache;
}

function searchPartForKasir(kw) {
  const drop = document.getElementById('kasirSearchDropdown'); if (!drop) return;
  if (!kw.trim()) { drop.innerHTML = ''; return; }
  const q = kw.toLowerCase(), tipe = document.getElementById('trxTipe')?.value || 'OUT', pitOnly = isPitStopRole(currentUser);
  const matches = getPoolForKasir_().filter(i => String(i.partNumber || '').toLowerCase().includes(q) || String(i.namaPart || '').toLowerCase().includes(q)).slice(0, 8);
  drop.innerHTML = matches.map(m => {
    const ps = getPitStockValue_(m), tot = getTotalStockValue_(m), wh = getIndukStockValue_(m), pn = escapeHtml(String(m.partNumber || '').replace(/'/g, ''));
    const badge = (pitOnly || tipe === 'PIT_OUT') ? `Pitstop: ${ps} | Total: ${tot} ${m.satuan || 'Pcs'}` : `Induk: ${wh} | Pit: ${ps}`;
    return `<button type="button" class="list-group-item list-group-item-action py-1 small" onclick="addPartToCart('${pn}')"><strong>${escapeHtml(m.partNumber)}</strong> - ${escapeHtml(m.namaPart)} <span class="badge bg-info text-dark float-end">${escapeHtml(badge)}</span></button>`;
  }).join('');
}

function addPartByExactCode() { const v = document.getElementById('kasirSearchInput')?.value.trim().toUpperCase(); if (v) addPartToCart(v); }
function addPartToCart(partNumber) {
  const pn = String(partNumber || '').trim().toUpperCase(), item = masterCache.find(i => String(i.partNumber || '').toUpperCase() === pn);
  if (!item) return alert(`Part Number ${pn} tidak ada di Master!`);
  const pitOnly = isPitStopRole(currentUser), tipe = document.getElementById('trxTipe')?.value || 'OUT';
  if ((pitOnly || tipe === 'PIT_OUT') && getTotalStockValue_(item) <= 0) return alert(`Stok total untuk ${item.partNumber} sudah 0.`);
  const existing = cartItems.find(c => c.partNumber === item.partNumber);
  if (existing) existing.qty += 1;
  else cartItems.push({ ...item, stockTambang: getPitStockValue_(item), stock: getTotalStockValue_(item), stockGudangInduk: getIndukStockValue_(item), qty: 1, noPo: '' });
  const s = document.getElementById('kasirSearchInput'), d = document.getElementById('kasirSearchDropdown');
  if (s) s.value = ''; if (d) d.innerHTML = '';
  renderCart();
}

function renderCart() {
  const tbody = document.getElementById('cartTableBody'); if (!tbody) return;
  const tipe = document.getElementById('trxTipe')?.value || 'OUT', pitOnly = isPitStopRole(currentUser);
  tbody.innerHTML = cartItems.map((c, idx) => {
    const tot = getTotalStockValue_(c), ps = getPitStockValue_(c), wh = getIndukStockValue_(c), sat = escapeHtml(c.satuan || 'Pcs');
    const stokDisp = (pitOnly || tipe === 'PIT_OUT') ? `<div class="fw-bold text-primary">Pitstop: ${ps} ${sat}</div><div class="small text-danger">Total: ${tot} ${sat}</div>` : `<div class="fw-bold">Induk: ${wh} ${sat}</div><div class="small text-muted">Pit: ${ps} | Total: ${tot}</div>`;
    return `<tr><td><div class="fw-bold">${escapeHtml(c.partNumber)}</div><div class="small text-muted">${escapeHtml(c.namaPart)}</div></td><td><span class="badge bg-secondary">${escapeHtml(c.lokasi || '-')}</span></td><td>${stokDisp}</td><td><input type="number" min="1" class="form-control form-control-sm" value="${toSafeNumber(c.qty, 1, 1)}" oninput="cartItems[${idx}].qty = toSafeNumber(this.value, 1, 1)"></td><td></td><td></td><td><button type="button" class="btn btn-sm btn-outline-danger" onclick="cartItems.splice(${idx},1); renderCart()"><i class="bi bi-trash"></i></button></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="text-center text-muted py-3">Keranjang masih kosong</td></tr>';
}

function buildOutboundFormHtml(trx) {
  const safeTrx = trx || {}, list = Array.isArray(safeTrx.items) ? safeTrx.items : [], tujuan = safeTrx.kepada || getDefaultKepadaSafe();
  const rows = list.map((item, idx) => `<tr><td class="text-center">${idx + 1}</td><td class="fw-bold">${escapeHtml(item.partNumber || '-')}</td><td>${escapeHtml(item.namaPart || '-')}</td><td class="text-center">${escapeHtml(item.lokasi || '-')}</td><td class="text-center fw-bold">${toSafeNumber(item.qty, 0, 0)}</td><td></td><td></td><td class="text-center">${escapeHtml(item.satuan || 'Pcs')}</td><td>${escapeHtml(item.keteranganItem || safeTrx.keterangan || '-')}</td></tr>`).join('');
  return `<div class="print-form-sheet"><div class="print-header-grid"><div><div class="print-company-title">PT. Mitra Alam Persada</div><table class="print-meta-table"><tr><td>Nomor</td><td>:</td><td><strong>${escapeHtml(safeTrx.noTransaksi || '-')}</strong></td></tr><tr><td>Tanggal</td><td>:</td><td>${escapeHtml(safeTrx.tanggal || safeTrx.waktu || '-')}</td></tr><tr><td>Kepada</td><td>:</td><td>${escapeHtml(tujuan)}</td></tr></table></div></div><table class="print-main-table"><thead><tr><th>No</th><th>Part Number</th><th>Deskripsi</th><th>Lokasi</th><th>Qty</th><th>Terima</th><th>Selisih</th><th>Satuan</th><th>Ket</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function openTrxSummaryModal(trxData) {
  pendingTrxSummary = trxData;
  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
  setT('trxSummaryCode', `No. Trx: ${trxData.noTransaksi || '-'}`); setT('trxSumTujuan', trxData.kepada || getDefaultKepadaSafe()); setT('trxSumPenerima', trxData.karyawan || '-'); setT('trxSumKet', trxData.keterangan || '-');
  const tb = document.getElementById('trxSummaryListBody');
  if (tb) tb.innerHTML = (trxData.items || []).map(i => `<tr><td><div class="fw-semibold">${escapeHtml(i.partNumber)}</div><div class="small text-muted">${escapeHtml(i.namaPart)}</div></td><td class="text-center fw-bold">${toSafeNumber(i.qty, 0, 0)}</td><td class="text-center">${escapeHtml(i.satuan || 'Pcs')}</td></tr>`).join('');
  const el = document.getElementById('trxSummaryModal');
  if (el) { trxSummaryModalInstance = bootstrap.Modal.getOrCreateInstance(el); trxSummaryModalInstance.show(); }
}
function cancelTrxSummary() { pendingTrxSummary = null; trxSummaryModalInstance?.hide(); }
function saveAndPrintTrxSummary() {
  if (!pendingTrxSummary) return;
  const html = buildOutboundFormHtml(pendingTrxSummary);
  const p = document.getElementById('printPreviewContent'), a = document.getElementById('printArea');
  if (p) p.innerHTML = html; if (a) a.innerHTML = html;
  trxSummaryModalInstance?.hide();
  const el = document.getElementById('printPreviewModal');
  if (el) { printPreviewModalInstance = bootstrap.Modal.getOrCreateInstance(el); printPreviewModalInstance.show(); }
}
function triggerActualPrint() { window.print(); }

async function processCheckout() {
  if (!cartItems.length) return alert('Keranjang masih kosong!');
  const activeUser = currentUser || loadSessionUser(); if (!activeUser) return alert('Sesi tidak ditemukan.');
  const pitOnly = isPitStopRole(activeUser), tipe = pitOnly ? 'PIT_OUT' : (document.getElementById('trxTipe')?.value || 'OUT');
  const kepada = String(document.getElementById('trxKepada')?.value || '').trim(), ket = String(document.getElementById('trxKeterangan')?.value || '').trim(), kar = String(document.getElementById('trxKaryawan')?.value || '').trim();
  const lambung = extractNoLambung(`${kepada} ${ket}`);
  const payload = { tipe, source: pitOnly ? 'PITSTOP' : 'MAIN', isPitStop: pitOnly, keterangan: ket || (tipe === 'MUTASI' ? 'stock gudang tambang' : ''), kepada: kepada || getDefaultKepadaSafe(), unit: lambung || kepada, noLambung: lambung, karyawan: kar, user: activeUser.nama || activeUser.username, items: cartItems.map(c => ({ partNumber: c.partNumber, namaPart: c.namaPart, lokasi: c.lokasi || '-', satuan: c.satuan || 'Pcs', qty: toSafeNumber(c.qty, 1, 1), qtyDiterima: toSafeNumber(c.qty, 1, 1) })) };
  try {
    const res = await window.WmsDb.submitTransaction(payload);
    if (res?.success) { cartItems = []; renderCart(); await loadMasterCache(); if (!pitOnly) { await loadDailyStock(true); refreshDashboard(); loadRecap(); } openTrxSummaryModal({ ...payload, ...res }); }
    else alert('Gagal: ' + (res?.message || 'Transaksi gagal.'));
  } catch (err) { showAppError(err); }
}

function readFileAsBase64(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); }); }
function triggerCameraCapture(mode) { const el = document.getElementById(mode === 'edit' ? 'editFotoCamera' : 'mFotoCamera'); if (el) { el.value = ''; el.click(); } }
function renderMasterPhotoDrafts(mode) {
  const isEdit = mode === 'edit', c = document.getElementById(isEdit ? 'editFotoPreviewList' : 'mFotoPreviewList'); if (!c) return;
  const ex = isEdit ? editMasterExistingUrls : [], nw = isEdit ? editMasterNewPhotos : addMasterNewPhotos;
  c.innerHTML = (ex.map((u, i) => `<div class="photo-draft-thumb"><img src="${escapeHtml(u)}"><button type="button" class="photo-draft-remove" onclick="editMasterExistingUrls.splice(${i},1);renderMasterPhotoDrafts('edit')">&times;</button></div>`).join('') + nw.map((p, i) => `<div class="photo-draft-thumb"><img src="${escapeHtml(p.base64)}"><button type="button" class="photo-draft-remove" onclick="${isEdit ? 'editMasterNewPhotos' : 'addMasterNewPhotos'}.splice(${i},1);renderMasterPhotoDrafts('${mode}')">&times;</button></div>`).join('')) || '<small class="text-muted">Belum ada foto dipilih.</small>';
}
async function handleMasterPhotosSelected(e, mode) {
  const files = Array.from(e?.target?.files || []), arr = mode === 'edit' ? editMasterNewPhotos : addMasterNewPhotos;
  for (let i = 0; i < files.length; i++) if (files[i]?.type?.startsWith('image/')) arr.push({ base64: await readFileAsBase64(files[i]), name: files[i].name });
  renderMasterPhotoDrafts(mode);
}
function getItemPhotoUrls_(item) { return Array.isArray(item?.fotoUrls) ? item.fotoUrls.filter(Boolean) : (item?.fotoUrl ? [item.fotoUrl] : []); }

async function handleSaveMaster(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSaveMaster'); if (btn) { btn.disabled = true; btn.innerText = 'Menyimpan...'; }
  try {
    const first = addMasterNewPhotos[0] || { base64: '', name: '' };
    const res = await window.WmsDb.saveMasterBarang({ partNumber: mPartNum.value, namaPart: mNama.value, typeUnit: mUnit.value, jenisPart: mJenis.value, lokasi: mLokasi.value, satuan: mSatuan.value, minStock: mMinStock.value, maxStock: mMaxStock.value, initialStock: mInitStock.value, dimensi: mDimensi.value, deskripsi: mDeskripsi.value, fotoBase64: first.base64, fotoName: first.name, fotoList: addMasterNewPhotos.slice() });
    alert(res.message || 'Selesai');
    if (res.success) { formMaster.reset(); addMasterNewPhotos = []; renderMasterPhotoDrafts('add'); await loadMasterCache(); refreshDashboard(); await loadDailyStock(true); }
  } catch (err) { showAppError(err); }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = '<i class="bi bi-save me-1"></i> Simpan Part'; } }
}

function renderMasterTable(list) {
  const tb = document.getElementById('masterTableBody'); if (!tb) return;
  const items = Array.isArray(list) ? list : [];
  tb.innerHTML = items.length ? items.map(m => {
    const idx = Math.max(0, masterCache.findIndex(x => x.partNumber === m.partNumber)), stok = getTotalStockValue_(m), min = toSafeNumber(m.minStock, 0, 0), max = toSafeNumber(m.maxStock, 0, 0);
    let badge = '<span class="badge bg-success">Aman</span>';
    if (stok <= min) badge = '<span class="badge bg-warning text-dark">Reorder</span>';
    if (max > 0 && stok > max) badge = '<span class="badge bg-info text-dark">Over</span>';
    return `<tr><td class="fw-bold text-primary">${escapeHtml(m.partNumber)}</td><td>${escapeHtml(m.namaPart)}</td><td>${escapeHtml(m.typeUnit)}</td><td><span class="badge bg-secondary">${escapeHtml(m.lokasi)}</span></td><td class="fw-bold">${stok} ${escapeHtml(m.satuan)}</td><td>${min}</td><td>${max > 0 ? max : '-'}</td><td>${badge}</td><td class="text-center"><button type="button" class="btn btn-sm btn-outline-primary py-0 px-2" onclick="openEditMasterModal(${idx})"><i class="bi bi-pencil-square"></i></button></td></tr>`;
  }).join('') : '<tr><td colspan="9" class="text-center text-muted py-3">Belum ada data</td></tr>';
}
function filterMasterTable(kw) { const q = String(kw || '').toLowerCase().trim(); renderMasterTable(!q ? masterCache : masterCache.filter(m => [m.partNumber, m.namaPart, m.typeUnit, m.jenisPart, m.lokasi].some(v => String(v || '').toLowerCase().includes(q)))); }

function openEditMasterModal(index) {
  const item = masterCache[index]; if (!item) return;
  editOrigPartNum.value = item.partNumber; editRowNum.value = item.row || ''; editPartNum.value = item.partNumber; editNama.value = item.namaPart;
  editUnit.value = item.typeUnit; editJenis.value = item.jenisPart; editLokasi.value = item.lokasi; editSatuan.value = item.satuan;
  editMinStock.value = item.minStock; editMaxStock.value = item.maxStock; editStock.value = getTotalStockValue_(item); editDimensi.value = item.dimensi; editDeskripsi.value = item.deskripsi;
  editMasterExistingUrls = getItemPhotoUrls_(item); editMasterNewPhotos = []; renderMasterPhotoDrafts('edit');
  editMasterModalInstance = bootstrap.Modal.getOrCreateInstance(editMasterModal); editMasterModalInstance.show();
}

async function handleUpdateMaster(e) {
  e.preventDefault();
  const btn = document.getElementById('btnUpdateMaster'); if (btn) { btn.disabled = true; btn.innerText = 'Menyimpan...'; }
  try {
    const first = editMasterNewPhotos[0] || { base64: '', name: '' };
    const res = await window.WmsDb.updateMasterBarang({ originalPartNumber: editOrigPartNum.value, row: editRowNum.value, partNumber: editPartNum.value, namaPart: editNama.value, typeUnit: editUnit.value, jenisPart: editJenis.value, lokasi: editLokasi.value, satuan: editSatuan.value, minStock: editMinStock.value, maxStock: editMaxStock.value, stock: editStock.value, dimensi: editDimensi.value, deskripsi: editDeskripsi.value, fotoBase64: first.base64, fotoName: first.name, existingFotoUrls: editMasterExistingUrls.slice(), fotoList: editMasterNewPhotos.slice() });
    alert(res.message || 'Selesai');
    if (res.success) { editMasterModalInstance?.hide(); editMasterExistingUrls = []; editMasterNewPhotos = []; renderMasterPhotoDrafts('edit'); await loadMasterCache(); refreshDashboard(); await loadDailyStock(true); }
  } catch (err) { showAppError(err); }
  finally { if (btn) { btn.disabled = false; btn.innerText = 'Simpan Perubahan'; } }
}

function openKatalogDetailModal(partNumber) {
  const item = masterCache.find(m => String(m.partNumber || '').toUpperCase() === String(partNumber || '').toUpperCase()); if (!item) return;
  const photos = getItemPhotoUrls_(item), disp = photos.length ? photos : ['https://placehold.co/600x360/e2e8f0/475569?text=No+Image'];
  katDetailTitle.innerText = item.namaPart || '-'; katDetailPartNum.innerText = `Part Number: ${item.partNumber || '-'}`; katDetailPhotoCount.innerText = `${disp.length} Foto`;
  katDetailSwipeTrack.innerHTML = disp.map((s, i) => `<div class="catalog-swipe-slide"><img src="${escapeHtml(s)}" alt="Foto ${i + 1}"></div>`).join('');
  katDetailUnit.innerText = item.typeUnit || '-'; katDetailJenis.innerText = item.jenisPart || '-'; katDetailLokasi.innerText = item.lokasi || '-';
  katDetailStok.innerText = `${getTotalStockValue_(item)} ${item.satuan || 'Pcs'} (Pit: ${getPitStockValue_(item)})`;
  katDetailMinMax.innerText = `${item.minStock || 0} / ${item.maxStock || '-'}`; katDetailDimensi.innerText = item.dimensi || '-'; katDetailDeskripsi.innerText = item.deskripsi || '-';
  katDetailAddCartBtn.onclick = () => { katalogDetailModalInstance?.hide(); addPartToCart(item.partNumber); switchPage('kasir'); };
  katalogDetailModalInstance = bootstrap.Modal.getOrCreateInstance(katalogDetailModal); katalogDetailModalInstance.show();
}

function selectKatalogChip(v, btn) { document.querySelectorAll('#katalogFilterChips .filter-chip').forEach(b => b.classList.remove('active')); btn?.classList.add('active'); katalogSearchInput.value = v || ''; renderKatalog(v || ''); }
function renderKatalog(kw) {
  const grid = document.getElementById('katalogGrid'); if (!grid) return;
  const q = String(kw || '').toLowerCase().trim(), pitOnly = isPitStopRole(currentUser);
  const pool = pitOnly ? masterCache.filter(m => isItemInPitstop_(m)) : masterCache;
  const filtered = (q ? pool.filter(m => [m.partNumber, m.namaPart, m.typeUnit, m.jenisPart, m.lokasi].some(v => String(v || '').toLowerCase().includes(q))) : pool).slice(0, 60);
  grid.innerHTML = filtered.map(m => {
    const photos = getItemPhotoUrls_(m), img = photos[0] || 'https://placehold.co/400x200/e2e8f0/475569?text=No+Image', pn = escapeHtml(String(m.partNumber || '').replace(/'/g, ''));
    return `<div class="col-sm-6 col-md-4 col-lg-3"><div class="card catalog-card h-100 bg-white"><div class="position-relative" style="cursor:pointer;" onclick="openKatalogDetailModal('${pn}')"><img src="${escapeHtml(img)}" class="card-img-top catalog-img" loading="lazy"></div><div class="card-body d-flex flex-column justify-content-between"><div style="cursor:pointer;" onclick="openKatalogDetailModal('${pn}')"><div class="d-flex justify-content-between mb-1"><span class="fw-bold text-primary small">${escapeHtml(m.partNumber)}</span><span class="badge bg-secondary">${escapeHtml(m.lokasi || '-')}</span></div><h6 class="fw-bold mb-1">${escapeHtml(m.namaPart)}</h6><div class="small text-muted mb-2">${escapeHtml(m.typeUnit || '-')}</div></div><div class="d-flex justify-content-between align-items-center pt-2 border-top"><span class="badge bg-primary">Stok: ${getTotalStockValue_(m)} ${escapeHtml(m.satuan || 'Pcs')}</span><button type="button" class="btn btn-sm btn-outline-success" onclick="addPartToCart('${pn}');switchPage('kasir')"><i class="bi bi-cart-plus"></i></button></div></div></div></div>`;
  }).join('') || '<div class="col-12 text-center text-muted py-4">Tidak ada barang yang cocok.</div>';
}

function searchPartForOpname(kw) {
  const drop = document.getElementById('soSearchDropdown'); if (!drop) return;
  if (!kw.trim()) { drop.innerHTML = ''; return; }
  const q = kw.toLowerCase(), matches = masterCache.filter(i => String(i.partNumber || '').toLowerCase().includes(q) || String(i.namaPart || '').toLowerCase().includes(q)).slice(0, 8);
  drop.innerHTML = matches.map(m => `<button type="button" class="list-group-item list-group-item-action py-1 small" onclick="addPartToOpname('${escapeHtml(String(m.partNumber || '').replace(/'/g, ''))}')"><strong>${escapeHtml(m.partNumber)}</strong> - ${escapeHtml(m.namaPart)}</button>`).join('');
}
function addPartToOpname(partNumber) {
  const item = masterCache.find(i => String(i.partNumber || '').toUpperCase() === String(partNumber || '').toUpperCase());
  if (!item || soItems.some(s => s.partNumber === item.partNumber)) return;
  const sysVal = isPitStopRole(currentUser) ? getPitStockValue_(item) : getTotalStockValue_(item);
  soItems.push({ partNumber: item.partNumber, namaPart: item.namaPart, lokasi: item.lokasi, satuan: item.satuan || 'Pcs', sistem: sysVal, fisik: sysVal });
  soSearchInput.value = ''; soSearchDropdown.innerHTML = ''; renderOpnameTable();
}
function renderOpnameTable() {
  const tb = document.getElementById('soTableBody'); if (!tb) return;
  tb.innerHTML = soItems.map((s, idx) => { const diff = toSafeNumber(s.fisik, 0, 0) - toSafeNumber(s.sistem, 0, 0); return `<tr><td><div class="fw-bold">${escapeHtml(s.partNumber)}</div><div class="small text-muted">${escapeHtml(s.namaPart)}</div></td><td>${escapeHtml(s.lokasi || '-')}</td><td class="fw-bold">${s.sistem}</td><td><input type="number" min="0" class="form-control form-control-sm" value="${s.fisik}" oninput="soItems[${idx}].fisik=toSafeNumber(this.value,0,0);renderOpnameTable()"></td><td>${diff === 0 ? '<span class="badge bg-success-subtle text-success">Sesuai</span>' : `<span class="badge bg-danger-subtle text-danger">${diff > 0 ? '+' + diff : diff}</span>`}</td><td><button type="button" class="btn btn-sm btn-outline-danger" onclick="soItems.splice(${idx},1);renderOpnameTable()"><i class="bi bi-trash"></i></button></td></tr>`; }).join('') || '<tr><td colspan="6" class="text-center text-muted">Belum ada barang dipilih</td></tr>';
}
async function processStockOpname() {
  if (!soItems.length) return alert('Daftar Stock Opname masih kosong!');
  const activeUser = currentUser || loadSessionUser(), pitOnly = isPitStopRole(activeUser);
  const res = await window.WmsDb.submitStockOpname({ mode: pitOnly ? 'PIT_BALANCE' : (soMode?.value || 'FULL'), source: pitOnly ? 'PITSTOP' : 'MAIN', catatan: soCatatan?.value || '', user: activeUser.nama || activeUser.username, items: soItems.map(s => ({ partNumber: s.partNumber, fisik: toSafeNumber(s.fisik, 0, 0) })) });
  if (res?.success) { alert(`Stock Opname tersimpan! BA: ${res.noBeritaAcara || '-'}`); soItems = []; renderOpnameTable(); await loadMasterCache(); if (!pitOnly) { await loadDailyStock(true); refreshDashboard(); loadRecap(); } }
}

function resolveRowUnitLabel(r) { return String(r?.noLambung || r?.unit || extractNoLambung(`${r?.kepada || ''} ${r?.keterangan || ''}`) || '-').toUpperCase(); }
function resetRecapFilter() { const t = formatLocalDateInput(new Date()); recapStartDate.value = t; recapEndDate.value = t; recapTipe.value = 'ALL'; recapUnit.value = ''; recapKeyword.value = ''; loadRecap(); }
async function loadRecap() {
  const tb = document.getElementById('recapTableBody'); if (!tb) return;
  try {
    const rows = await window.WmsDb.getRecapTransactions({ startDate: recapStartDate?.value || '', endDate: recapEndDate?.value || '', tipe: recapTipe?.value || 'ALL', keyword: recapKeyword?.value || '' });
    const uq = String(recapUnit?.value || '').trim().toLowerCase();
    recapCache = (rows || []).map(r => ({ ...r, unitLabel: resolveRowUnitLabel(r) })).filter(r => !uq || [r.unitLabel, r.kepada, r.keterangan].some(v => String(v || '').toLowerCase().includes(uq)));
    tb.innerHTML = recapCache.length ? recapCache.map(r => `<tr><td class="fw-bold">${escapeHtml(r.noTrx)}</td><td>${escapeHtml(r.waktu)}</td><td><span class="badge bg-primary">${escapeHtml(r.tipe)}</span></td><td class="fw-bold">${escapeHtml(r.partNumber)}</td><td>${escapeHtml(r.namaPart)}</td><td>${escapeHtml(r.unitLabel)}</td><td>${escapeHtml(r.lokasi)}</td><td class="text-end">${r.qty}</td><td class="text-end">${r.qtyDiterima}</td><td class="text-end">${r.selisihTerima}</td><td>${escapeHtml(r.satuan)}</td><td class="text-end">${r.stockSebelum}</td><td class="text-end fw-bold">${r.stockSesudah}</td><td>${escapeHtml(r.keterangan)}</td><td>${escapeHtml(r.user)}</td></tr>`).join('') : '<tr><td colspan="15" class="text-center text-muted py-3">Tidak ada data transaksi.</td></tr>';
  } catch (err) { showAppError(err); }
}
function exportRecapExcel() { if (!recapCache.length) return alert('Belum ada data recap.'); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(recapCache), 'Recap'); XLSX.writeFile(wb, `Recap_WMS_${formatLocalDateInput(new Date())}.xlsx`); }
function exportRecapPDF() { if (!recapCache.length) return alert('Belum ada data recap.'); const { jsPDF } = window.jspdf || {}; if (!jsPDF) return; const doc = new jsPDF({ orientation: 'landscape' }); doc.autoTable({ head: [['No. Trx', 'Waktu', 'Tipe', 'Part', 'Nama', 'Unit', 'Qty', 'Ket', 'User']], body: recapCache.map(r => [r.noTrx, r.waktu, r.tipe, r.partNumber, r.namaPart, r.unitLabel, r.qty, r.keterangan, r.user]) }); doc.save(`Recap_WMS_${formatLocalDateInput(new Date())}.pdf`); }
function exportAlertExcel(mode) { const rows = mode === 'REORDER' ? (dashboardCache?.reorderList || []) : (mode === 'DEAD' ? (dashboardCache?.deadStockList || []) : [...(dashboardCache?.reorderList || []), ...(dashboardCache?.overStockList || []), ...(dashboardCache?.deadStockList || [])]); if (!rows.length) return alert('Tidak ada item alert.'); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Alert'); XLSX.writeFile(wb, `Alert_${mode}_${formatLocalDateInput(new Date())}.xlsx`); }

window.addEventListener('DOMContentLoaded', () => {
  const saved = loadSessionUser();
  if (saved) activateMainAppUI(saved, isPartRplRole(saved) ? 'rpl' : (isPitStopRole(saved) ? 'katalog' : loadActivePage()));
});
window.addEventListener('popstate', () => { const u = currentUser || loadSessionUser(); if (u && isPartRplRole(u)) applyRolePermissions(u); });
