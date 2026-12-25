(function initRplModule() {
  const RPL_WA_NUMBER = (window.APP_CONFIG && window.APP_CONFIG.RPL_WA_NUMBER) || '6282358046559';
  const RPL_LOCAL_REQ_KEY = 'wms_map_tcm_rpl_requests_v1';
  const RPL_LOCAL_CART_KEY = 'wms_map_tcm_rpl_cart_v1';

  const state = {
    page: 1,
    pageSize: 12,
    total: 0,
    allItems: [],
    filteredItems: [],
    cart: [],
    user: null,
    filter: 'ALL',
    unitFilter: 'ALL',
    keyword: '',
    subView: 'catalog'
  };

  function esc(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeRole(u) {
    const user = u || window.currentUser || (typeof loadSessionUser === 'function' ? loadSessionUser() : null);
    return String((user && user.role) || '').trim().toUpperCase();
  }

  function isRplRole(u) {
    return ['PART RPL', 'PART_RPL', 'RPL', 'MEKANIK', 'MECHANIC'].includes(normalizeRole(u));
  }

  function computeAgingDays(item) {
    const raw = item.lastUpdateRaw || item.last_update || item.updated_at || item.created_at || item.lastUpdate;
    if (!raw) return 0;
    const dt = new Date(raw);
    if (isNaN(dt.getTime())) return 0;
    return Math.max(0, Math.floor((Date.now() - dt.getTime()) / 86400000));
  }

  function mapToRplItem(raw, idx) {
    const photos = Array.isArray(raw.fotoUrls) && raw.fotoUrls.length
      ? raw.fotoUrls
      : (raw.fotoUrl ? [raw.fotoUrl] : []);
    const lokasi = String(raw.lokasi || raw.lokasi_rak || 'Gudang RPL').trim();
    const locUpper = lokasi.toUpperCase();
    const statusRaw = String(raw.status || '').toUpperCase();
    const agingDays = Number.isFinite(Number(raw.agingDays)) ? Number(raw.agingDays) : computeAgingDays(raw);

    let bucket = 'READY';
    let statusLabel = 'Ready';
    if (statusRaw.includes('TRANSIT') || locUpper.includes('TRANSIT') || locUpper.includes('SMD') || locUpper.includes('JKT')) {
      bucket = 'TRANSIT';
      statusLabel = 'Transit';
    } else if (agingDays <= 1 || statusRaw.includes('BARU')) {
      bucket = 'NEW';
      statusLabel = 'Ready (Baru Masuk)';
    } else if (agingDays > 3) {
      bucket = 'AGE_3';
      statusLabel = `Aging ${agingDays} Hari`;
    }

    return {
      id: raw.id || `${raw.partNumber || raw.part_number || 'RPL'}_${idx}`,
      partNumber: String(raw.partNumber || raw.part_number || '-').trim().toUpperCase(),
      namaPart: String(raw.namaPart || raw.nama_part || raw.item || '-').trim(),
      typeUnit: String(raw.typeUnit || raw.type_unit || 'GENERAL').trim().toUpperCase(),
      lokasi,
      satuan: String(raw.satuan || 'Pcs').trim() || 'Pcs',
      stock: Number(raw.stock ?? raw.stok ?? 0) || 0,
      fotoUrl: photos[0] || '',
      agingDays,
      bucket,
      statusLabel
    };
  }

  // Hanya part yang di Master berstatus RPL
  const onlyRpl = list => (list || []).filter(r => String(r.statusBarang || r.status_barang || '').toUpperCase() === 'RPL');

  function saveCart() {
    try { sessionStorage.setItem(RPL_LOCAL_CART_KEY, JSON.stringify(state.cart)); } catch (e) {}
  }

  function loadCart() {
    try {
      const raw = sessionStorage.getItem(RPL_LOCAL_CART_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      state.cart = Array.isArray(parsed) ? parsed : [];
    } catch (e) { state.cart = []; }
  }

  function saveLocalRequest(req) {
    try {
      const raw = localStorage.getItem(RPL_LOCAL_REQ_KEY);
      const list = raw ? JSON.parse(raw) : [];
      list.unshift(req);
      localStorage.setItem(RPL_LOCAL_REQ_KEY, JSON.stringify(list.slice(0, 50)));
    } catch (e) {}
  }

  function loadLocalRequests() {
    try {
      const raw = localStorage.getItem(RPL_LOCAL_REQ_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  function buildRplWhatsAppUrl({ waNumber, noRequest, waktu, requestedBy, unitCode, prioritas, catatan, items }) {
    const cleanPhone = String(waNumber || '').replace(/[^0-9]/g, '');
    const lines = [
      '*REQUEST PART RPL - SITE TCM*',
      `No. Req   : ${noRequest}`,
      `Waktu     : ${waktu}`,
      `Pemohon   : ${requestedBy}`,
      `Unit      : ${unitCode}`,
      `Prioritas : ${prioritas}`,
      '',
      '*Daftar Part:*'
    ];
    items.forEach((it, idx) => {
      lines.push(`${idx + 1}. ${it.partNumber} | ${it.namaPart} — *${it.qty} ${it.satuan || 'Pcs'}*`);
    });
    if (catatan) lines.push('', `*Catatan:* ${catatan}`);
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  function updateKpiAndChips() {
    const total = state.allItems.length;
    const transit = state.allItems.filter(i => i.bucket === 'TRANSIT').length;
    const baru = state.allItems.filter(i => i.bucket === 'NEW').length;
    const aging = state.allItems.filter(i => i.bucket === 'AGE_3').length;

    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('rplKpiTotal', `${total} Item`);
    setTxt('rplKpiTransit', `${transit} Item`);
    setTxt('rplKpiBaru', `${baru} Item`);
    setTxt('rplKpiAging', `${aging} Item`);

    setTxt('rplChipAll', `Semua Part (${total})`);
    setTxt('rplChipTransit', `Transit (${transit})`);
    setTxt('rplChipNew', `Baru Masuk (${baru})`);
    setTxt('rplChipAging', `Aging > 3 Hari (${aging})`);

    document.querySelectorAll('#rplKpiSection .rpl-kpi-card').forEach(c => {
      c.classList.toggle('active-filter', c.dataset.rplFilter === state.filter);
    });
    document.querySelectorAll('#rplChipBar .filter-chip').forEach(b => {
      b.classList.toggle('active', b.dataset.rplChip === state.filter);
    });
  }

  function renderCatalog() {
    const grid = document.getElementById('rplCatalogGrid');
    const meta = document.getElementById('rplMetaInfo');
    const pageInfo = document.getElementById('rplPageInfo');
    if (!grid) return;

    const total = state.filteredItems.length;
    const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    const start = (state.page - 1) * state.pageSize;
    const slice = state.filteredItems.slice(start, start + state.pageSize);

    if (meta) meta.textContent = `${total} item ditemukan`;
    if (pageInfo) pageInfo.textContent = `Halaman ${state.page} / ${totalPages}`;

    if (!slice.length) {
      grid.innerHTML = `<div class="col-12"><div class="alert alert-light border text-center">${state.allItems.length ? 'Belum ada data RPL yang cocok dengan filter.' : 'Belum ada part berstatus RPL di Master Barang.'}</div></div>`;
      return;
    }

    grid.innerHTML = slice.map(item => {
      const inCart = state.cart.find(c => c.partNumber === item.partNumber);
      const qtyLabel = inCart ? `<span class="small fw-bold text-primary">Qty: ${inCart.qty}</span>` : '';
      const statusCls = item.bucket === 'TRANSIT' ? 'text-primary' : (item.bucket === 'NEW' ? 'text-success' : 'text-warning-emphasis');
      return `
        <div class="col-6 col-md-4 col-xl-3">
          <div class="rpl-product-card">
            <div class="rpl-product-img-wrap">
              ${item.fotoUrl
                ? `<img src="${esc(item.fotoUrl)}" alt="${esc(item.namaPart)}" loading="lazy">`
                : `<i class="bi bi-gear-wide-connected fs-1 text-secondary"></i>`}
            </div>
            <div class="p-3 d-flex flex-column flex-grow-1">
              <div class="fw-bold small text-dark text-truncate">${esc(item.partNumber)}</div>
              <div class="small text-muted mb-1 text-truncate">${esc(item.namaPart)}</div>
              <div class="small text-muted">Lokasi: ${esc(item.lokasi)}</div>
              <div class="d-flex justify-content-between align-items-center small mt-1 mb-3">
                <span class="fw-semibold ${statusCls}">Status: ${esc(item.statusLabel)}</span>
                ${qtyLabel}
              </div>
              ${isRplRole(state.user) ? `<button type="button" class="btn btn-primary btn-sm mt-auto fw-semibold" data-rpl-add="${esc(item.partNumber)}">+ Tambah Request</button>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    grid.querySelectorAll('[data-rpl-add]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pn = btn.dataset.rplAdd;
        const found = state.allItems.find(x => x.partNumber === pn);
        if (!found) return;
        const existing = state.cart.find(c => c.partNumber === found.partNumber);
        if (existing) existing.qty += 1;
        else state.cart.push({
          id: found.id,
          partNumber: found.partNumber,
          namaPart: found.namaPart,
          typeUnit: found.typeUnit,
          satuan: found.satuan || 'Pcs',
          qty: 1
        });
        saveCart();
        renderCart();
        renderCatalog();
      });
    });
  }

  function renderCart() {
    const list = document.getElementById('rplCartList');
    const countEl = document.getElementById('rplCartCount');
    const sideCount = document.getElementById('rplSidebarCartCount');
    const totalsEl = document.getElementById('rplCartTotals');

    const totalItems = state.cart.length;
    const totalPcs = state.cart.reduce((s, c) => s + (Number(c.qty) || 0), 0);

    if (countEl) countEl.textContent = String(totalItems);
    if (sideCount) sideCount.textContent = String(totalItems);
    if (totalsEl) totalsEl.textContent = `Total: ${totalItems} Item (${totalPcs} Pcs)`;
    if (!list) return;

    if (!state.cart.length) {
      list.innerHTML = '<small class="text-muted">Belum ada part dipilih.</small>';
      return;
    }

    list.innerHTML = state.cart.map((c, idx) => `
      <div class="d-flex justify-content-between align-items-center py-2 ${idx > 0 ? 'border-top' : ''}">
        <div class="pe-2" style="min-width:0;">
          <div class="small fw-bold text-dark text-truncate">${esc(c.partNumber)}</div>
          <div class="small text-muted text-truncate">${esc(c.typeUnit || c.namaPart)}</div>
        </div>
        <div class="d-flex align-items-center gap-2 flex-shrink-0">
          <span class="small fw-semibold">Qty: ${Number(c.qty) || 1}</span>
          <button type="button" class="btn btn-sm btn-link text-danger p-0" data-rpl-remove="${idx}" title="Hapus"><i class="bi bi-trash"></i></button>
        </div>
      </div>
    `).join('');

    list.querySelectorAll('[data-rpl-remove]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.cart.splice(Number(btn.dataset.rplRemove), 1);
        saveCart();
        renderCart();
        renderCatalog();
      });
    });
  }

  function applyFilterAndPaginate() {
    const q = state.keyword.toLowerCase().trim();
    state.filteredItems = state.allItems.filter(it => {
      if (state.filter === 'TRANSIT' && it.bucket !== 'TRANSIT') return false;
      if (state.filter === 'NEW' && it.bucket !== 'NEW') return false;
      if (state.filter === 'AGE_3' && it.bucket !== 'AGE_3') return false;
      if (state.unitFilter !== 'ALL' && !it.typeUnit.includes(state.unitFilter)) return false;
      if (q) {
        const hay = `${it.partNumber} ${it.namaPart} ${it.typeUnit} ${it.lokasi}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    state.total = state.filteredItems.length;
    const maxPage = Math.max(1, Math.ceil(state.total / state.pageSize));
    if (state.page > maxPage) state.page = 1;
    renderCatalog();
  }

  async function loadCatalog() {
    let rawList = [];
    if (window.WmsDb && typeof window.WmsDb.searchRplCatalog === 'function') {
      try {
        const res = await window.WmsDb.searchRplCatalog({ keyword: '', typeUnit: 'ALL', page: 1, pageSize: 200 });
        if (res && Array.isArray(res.items) && res.items.length) rawList = res.items;
      } catch (e) {}
    }
    if (!rawList.length && Array.isArray(window.masterCache) && window.masterCache.length) {
      rawList = window.masterCache;
    } else if (!rawList.length && window.WmsDb && typeof window.WmsDb.getAllMasterBarang === 'function') {
      try { rawList = await window.WmsDb.getAllMasterBarang(); } catch (e) {}
    }
    state.allItems = onlyRpl(rawList).map(mapToRplItem);
    updateKpiAndChips();
    applyFilterAndPaginate();
    await loadRequestsTable();
  }

  async function loadRequestsTable() {
    const tbody = document.getElementById('rplRequestsBody');
    if (!tbody) return;
    let rows = [];
    if (window.WmsDb && typeof window.WmsDb.getRplRequests === 'function') {
      try { rows = await window.WmsDb.getRplRequests({ status: 'ALL', limit: 20 }); } catch (e) {}
    }
    if (!rows || !rows.length) rows = loadLocalRequests();

    tbody.innerHTML = rows.length
      ? rows.map(r => `
          <tr>
            <td class="fw-bold">${esc(r.noRequest)}</td>
            <td>${esc(r.unitCode)}</td>
            <td>${(r.items || []).length} item</td>
            <td><span class="badge bg-success">${esc(r.status || 'TERKIRIM')}</span></td>
            <td>${esc(r.waktu)}</td>
          </tr>
        `).join('')
      : '<tr><td colspan="5" class="text-center text-muted py-2">Belum ada request.</td></tr>';
  }

  async function submitCartToWa() {
    if (!state.cart.length) {
      alert('Pilih minimal 1 part RPL terlebih dahulu.');
      return;
    }
    const u = state.user || window.currentUser || {};
    const role = normalizeRole(u) || 'PART RPL';
    const requestedBy = (document.getElementById('rplMechanicName')?.value || `${u.nama || u.username || 'Mekanik'} (${role})`).trim();
    const unitCode = (document.getElementById('rplUnitCode')?.value || '-').trim().toUpperCase();
    const prioritas = document.getElementById('rplPriority')?.value || 'URGENT BREAKDOWN';
    const catatan = (document.getElementById('rplNote')?.value || '').trim();

    let noRequest = `RPL-${Date.now().toString().slice(-6)}`;
    let waktu = new Date().toLocaleString('id-ID');

    if (window.WmsDb && typeof window.WmsDb.submitRplRequest === 'function') {
      try {
        const saved = await window.WmsDb.submitRplRequest({ requestedBy, unitCode, prioritas, catatan, items: state.cart });
        if (saved && saved.noRequest) noRequest = saved.noRequest;
        if (saved && saved.waktu) waktu = saved.waktu;
      } catch (e) {}
    }

    saveLocalRequest({ noRequest, waktu, requestedBy, unitCode, prioritas, catatan, status: 'TERKIRIM WA', items: state.cart.slice() });

    const waUrl = buildRplWhatsAppUrl({
      waNumber: RPL_WA_NUMBER,
      noRequest,
      waktu,
      requestedBy,
      unitCode,
      prioritas,
      catatan,
      items: state.cart
    });
    window.open(waUrl, '_blank', 'noopener,noreferrer');

    state.cart = [];
    saveCart();
    renderCart();
    renderCatalog();
    await loadRequestsTable();
  }

  async function openHistoryModal() {
    const body = document.getElementById('rplHistoryBody');
    if (body) body.innerHTML = 'Memuat riwayat...';
    let rows = [];
    if (window.WmsDb && typeof window.WmsDb.getRplRequests === 'function') {
      try { rows = await window.WmsDb.getRplRequests({ status: 'ALL', limit: 30 }); } catch (e) {}
    }
    if (!rows || !rows.length) rows = loadLocalRequests();

    if (body) {
      body.innerHTML = rows.length
        ? rows.map(r => `
            <div class="border rounded p-2 mb-2">
              <div class="d-flex justify-content-between">
                <strong>${esc(r.noRequest)}</strong>
                <span class="badge bg-success">${esc(r.status || 'TERKIRIM')}</span>
              </div>
              <div class="small text-muted">${esc(r.waktu)} • ${esc(r.requestedBy)} • Unit: ${esc(r.unitCode)} • ${esc(r.prioritas)}</div>
              <ul class="small mb-0 mt-1">
                ${(r.items || []).map(i => `<li>${esc(i.partNumber)} - ${esc(i.namaPart)} (${esc(i.qty)} ${esc(i.satuan || 'Pcs')})</li>`).join('')}
              </ul>
            </div>
          `).join('')
        : '<div class="text-muted">Belum ada riwayat request RPL.</div>';
    }
    const modalEl = document.getElementById('rplHistoryModal');
    if (modalEl && window.bootstrap?.Modal) window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }

  // Tampilan: 'dashboard' dan 'cart' khusus Mekanik/RPL, selain itu 'catalog'
  function applySubView(subView) {
    const mechanic = isRplRole(state.user);
    state.subView = mechanic ? (subView || 'catalog') : 'catalog';
    const section = document.getElementById('rplWorkspaceSection');
    if (section) {
      section.dataset.view = state.subView;
      section.dataset.mechanic = mechanic ? 'yes' : 'no';
    }
    const cartCol = document.getElementById('rplCartCol');
    cartCol?.classList.toggle('col-12', state.subView === 'cart');
    cartCol?.classList.toggle('col-lg-4', state.subView !== 'cart');

    const titles = {
      dashboard: ['Dashboard RPL', 'Ringkasan part RPL dan riwayat request'],
      catalog: ['Katalog Barang RPL', 'Part yang terdaftar di Master dengan status RPL'],
      cart: ['Keranjang Request', 'Periksa part lalu kirim request ke CS Gudang via WhatsApp']
    };
    const titleEl = document.getElementById('rplHeroTitle');
    const subEl = document.getElementById('rplHeroSubtitle');
    if (titleEl) titleEl.textContent = titles[state.subView][0];
    if (subEl) subEl.textContent = titles[state.subView][1];
  }

  // Ringkasan RPL untuk dashboard Supervisor/Admin
  function summarize(list) {
    const items = onlyRpl(list).map(mapToRplItem);
    const count = bucket => items.filter(i => i.bucket === bucket).length;
    return { total: items.length, transit: count('TRANSIT'), baru: count('NEW'), aging: count('AGE_3') };
  }

  window.WmsRpl = {
    refresh: () => loadCatalog(),
    setFilter: (f) => { state.filter = f || 'ALL'; state.page = 1; updateKpiAndChips(); applyFilterAndPaginate(); },
    toggleFilterUnitChip: () => {
      const sel = document.getElementById('rplUnitFilter');
      if (!sel) return;
      sel.value = sel.value === 'ALL' ? 'HD465' : 'ALL';
      state.unitFilter = sel.value;
      state.page = 1;
      applyFilterAndPaginate();
    },
    filterCatalog: () => {
      state.keyword = document.getElementById('rplSearchInput')?.value || '';
      state.unitFilter = document.getElementById('rplUnitFilter')?.value || 'ALL';
      state.page = 1;
      applyFilterAndPaginate();
    },
    resetCart: () => { state.cart = []; saveCart(); renderCart(); renderCatalog(); },
    setSubView: applySubView,
    summarize
  };

  window.initRplModule = function initRplModule(userSession, subView) {
    state.user = userSession || window.currentUser || null;
    const role = normalizeRole(state.user) || 'PART RPL';
    const nameInp = document.getElementById('rplMechanicName');
    if (nameInp) {
      const baseName = state.user?.nama || state.user?.username || 'Pengguna RPL';
      nameInp.value = `${baseName} (${role})`;
    }
    applySubView(subView || 'catalog');
    loadCart();
    renderCart();
    loadCatalog().catch(err => console.error('Gagal memuat katalog RPL:', err));
  };

  document.addEventListener('DOMContentLoaded', () => {
    loadCart();
    renderCart();
    document.getElementById('btnRplPrev')?.addEventListener('click', () => { if (state.page > 1) { state.page -= 1; renderCatalog(); } });
    document.getElementById('btnRplNext')?.addEventListener('click', () => {
      const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
      if (state.page < totalPages) { state.page += 1; renderCatalog(); }
    });
    document.getElementById('btnSubmitRplWa')?.addEventListener('click', submitCartToWa);
    document.getElementById('btnRplHistory')?.addEventListener('click', openHistoryModal);
  });
})();