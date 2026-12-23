// ============================================================================
// MODUL WORKSPACE PART RPL — AGING & TRANSIT, KATALOG, KERANJANG & WA
// ============================================================================
(function initRplUi() {
  const state = { page: 1, pageSize: 24, total: 0, allItems: [], items: [], cart: [], user: null };

  function getWaNumber_() {
    return String((window.APP_CONFIG && window.APP_CONFIG.CS_GUDANG_INDUK_WA) || '6281234567890').replace(/[^0-9]/g, '');
  }
  function esc_(val) {
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(val);
    return String(val ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function setWorkspaceVisible_(visible) {
    const sec = document.getElementById('rplWorkspaceSection');
    if (!sec) return;
    if (visible) {
      sec.classList.remove('d-none');
      sec.style.display = 'block';
    } else {
      sec.classList.add('d-none');
      sec.style.display = 'none';
    }
  }
  function normalizeCatalogRow_(r) {
    const receivedAt = r.received_at || r.receivedAt || r.created_at || r.updated_at || null;
    const ageDays = receivedAt && !Number.isNaN(new Date(receivedAt).getTime()) ? Math.max(0, Math.floor((Date.now() - new Date(receivedAt).getTime()) / 86400000)) : 0;
    return {
      id: r.id, partNumber: String(r.part_number ?? r.partNumber ?? '').trim(), namaPart: String(r.nama_part ?? r.namaPart ?? '').trim(),
      typeUnit: String(r.type_unit ?? r.typeUnit ?? '-').trim(), lokasiRak: String(r.lokasi_rak ?? r.lokasiRak ?? '-').trim(),
      statusLokasi: String(r.status_lokasi ?? r.statusLokasi ?? 'TRANSIT').trim().toUpperCase(), stokInduk: Number(r.stok_induk ?? r.stokInduk ?? 0) || 0,
      satuan: String(r.satuan ?? 'Pcs').trim() || 'Pcs', fotoUrl: String(r.foto_url ?? r.fotoUrl ?? '').trim(), receivedAt, ageDays
    };
  }
  function normalizeRequestRow_(r) {
    const itemsRaw = Array.isArray(r.items) ? r.items : [];
    return {
      id: r.id, noRequest: r.no_request || r.noRequest || `RPL-${r.id || '-'}`,
      waktu: r.created_at ? new Date(r.created_at).toLocaleString('id-ID') : (r.waktu || '-'),
      requestedBy: r.requested_by || r.requester_nama || r.requester_username || '-',
      unitCode: r.unit_code || r.unitCode || '-', prioritas: r.prioritas || 'NORMAL',
      status: r.status || (r.wa_sent_at ? 'SENT_WA' : 'DRAFT'), catatan: r.catatan || r.notes || '',
      items: itemsRaw.map(it => ({ partNumber: it.part_number || it.partNumber || '-', namaPart: it.nama_part || it.namaPart || '-', qty: Number(it.qty) || 1, satuan: it.satuan || 'Pcs' }))
    };
  }
  function renderAgingTransitKpis_(rows) {
    let smd = 0, jkt = 0, trs = 0, newReceipts = 0, gt3 = 0, gt7 = 0, gt30 = 0;
    rows.forEach(item => {
      const st = item.statusLokasi;
      if (st.includes('SAMARINDA') || st === 'SMD') smd++;
      else if (st.includes('JAKARTA') || st === 'JKT') jkt++;
      else trs++;
      if (item.ageDays <= 3) newReceipts++;
      if (item.ageDays > 3) gt3++; if (item.ageDays > 7) gt7++; if (item.ageDays > 30) gt30++;
    });
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
    setTxt('rplKpiTotal', rows.length); setTxt('rplKpiLokasi', `${smd} / ${jkt} / ${trs}`); setTxt('rplKpiBaru', newReceipts); setTxt('rplKpiAging', `${gt3} / ${gt7} / ${gt30}`);
  }
  function buildRplWhatsAppUrl({ waNumber, noRequest, waktu, requestedBy, unitCode, prioritas, catatan, items }) {
    const cleanPhone = String(waNumber || '').replace(/[^0-9]/g, '');
    const lines = ['*REQUEST PART RPL (NON-STOCK) - SITE TCM*', `No. Req   : ${noRequest}`, `Waktu     : ${waktu}`, `Mekanik   : ${requestedBy}`, `Unit      : ${unitCode}`, `Prioritas : ${prioritas}`, '', '*Daftar Part:*'];
    items.forEach((it, idx) => lines.push(`${idx + 1}. ${it.partNumber} | ${it.namaPart} — *${it.qty} ${it.satuan || 'Pcs'}*`));
    if (catatan) lines.push('', `*Catatan Tambahan:* ${catatan}`);
    lines.push('', 'Mohon bantuannya untuk dicek dan diproses. Terima kasih.');
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines.join('\n'))}`;
  }
  function applyLocalFilters_() {
    const kw = String(document.getElementById('rplSearchInput')?.value || '').trim().toLowerCase();
    const unitFilter = String(document.getElementById('rplUnitFilter')?.value || 'ALL').toUpperCase();
    const statusFilter = String(document.getElementById('rplFilterStatus')?.value || 'ALL').toUpperCase();
    const filtered = state.allItems.filter(item => {
      if (unitFilter !== 'ALL' && !item.typeUnit.toUpperCase().includes(unitFilter)) return false;
      if (statusFilter === 'SAMARINDA' && !item.statusLokasi.includes('SAMARINDA')) return false;
      if (statusFilter === 'JAKARTA' && !item.statusLokasi.includes('JAKARTA')) return false;
      if (statusFilter === 'TRANSIT' && !item.statusLokasi.includes('TRANSIT')) return false;
      if (statusFilter === 'AGE_3' && !(item.ageDays > 3)) return false;
      if (statusFilter === 'AGE_7' && !(item.ageDays > 7)) return false;
      if (statusFilter === 'AGE_30' && !(item.ageDays > 30)) return false;
      if (!kw) return true;
      return [item.partNumber, item.namaPart, item.typeUnit, item.lokasiRak, item.statusLokasi].some(v => String(v || '').toLowerCase().includes(kw));
    });
    state.total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    const start = (state.page - 1) * state.pageSize;
    state.items = filtered.slice(start, start + state.pageSize);
  }
  function addToCartById_(id) {
    const found = state.allItems.find(x => String(x.id) === String(id)); if (!found) return;
    const ex = state.cart.find(c => String(c.id) === String(found.id));
    if (ex) ex.qty += 1;
    else state.cart.push({ id: found.id, partNumber: found.partNumber, namaPart: found.namaPart, satuan: found.satuan || 'Pcs', qty: 1 });
    renderCart();
  }
  function renderCatalog(noticeMsg = '') {
    const tbody = document.getElementById('rplCatalogBody'), meta = document.getElementById('rplMetaInfo');
    const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
    if (meta) {
      const baseText = `Menampilkan ${state.items.length} dari ${state.total} item RPL (Hal ${state.page}/${totalPages})`;
      meta.textContent = noticeMsg ? `${baseText} • ${noticeMsg}` : baseText;
    }
    if (tbody) {
      tbody.innerHTML = state.items.length ? state.items.map(item => {
        const ageBadge = item.ageDays > 30 ? 'bg-danger' : (item.ageDays > 7 ? 'bg-warning text-dark' : (item.ageDays > 3 ? 'bg-info text-dark' : 'bg-success'));
        return `<tr><td class="fw-bold text-primary">${esc_(item.partNumber)}</td><td><div class="fw-semibold">${esc_(item.namaPart)}</div><small class="text-muted">${esc_(item.typeUnit)}</small></td><td><span class="badge bg-secondary">${esc_(item.lokasiRak)}</span></td><td>${esc_(item.statusLokasi)}</td><td><span class="badge ${ageBadge}">${item.ageDays} hr</span></td><td class="fw-bold">${item.stokInduk} ${esc_(item.satuan)}</td><td><button type="button" class="btn btn-sm btn-outline-success py-0 px-2" data-rpl-add="${esc_(item.id)}">+ Request</button></td></tr>`;
      }).join('') : `<tr><td colspan="7" class="text-center text-muted py-3">${esc_(noticeMsg || 'Tidak ada data RPL sesuai filter.')}</td></tr>`;
      tbody.querySelectorAll('[data-rpl-add]').forEach(btn => btn.addEventListener('click', () => addToCartById_(btn.dataset.rplAdd)));
    }
  }
  function renderCart() {
    const list = document.getElementById('rplCartList'), countEl = document.getElementById('rplCartCount');
    if (countEl) countEl.textContent = String(state.cart.length);
    if (!list) return;
    if (!state.cart.length) { list.innerHTML = '<small class="text-muted">Belum ada part dipilih.</small>'; return; }
    list.innerHTML = state.cart.map((c, idx) => `<div class="border-bottom pb-2 mb-2"><div class="d-flex justify-content-between"><div><div class="small fw-bold">${esc_(c.partNumber)}</div><div class="small">${esc_(c.namaPart)}</div></div><button type="button" class="btn btn-sm btn-link text-danger p-0" data-rpl-remove="${idx}">Hapus</button></div><div class="d-flex align-items-center gap-2 mt-1"><input type="number" min="1" class="form-control form-control-sm" style="width:80px;" value="${c.qty}" data-rpl-qty="${idx}"><span class="small text-muted">${esc_(c.satuan)}</span></div></div>`).join('');
    list.querySelectorAll('[data-rpl-qty]').forEach(inp => inp.addEventListener('change', () => { const i = Number(inp.dataset.rplQty); if (state.cart[i]) state.cart[i].qty = Math.max(1, Number(inp.value) || 1); }));
    list.querySelectorAll('[data-rpl-remove]').forEach(btn => btn.addEventListener('click', () => { state.cart.splice(Number(btn.dataset.rplRemove), 1); renderCart(); }));
  }
  async function loadCatalog() {
    let notice = '';
    try {
      const raw = await window.WmsDb.searchRplCatalog('', 500);
      state.allItems = (Array.isArray(raw) ? raw : []).map(normalizeCatalogRow_);
    } catch (err) {
      console.warn('RPL fallback catalog:', err.message);
      state.allItems = [];
      notice = `Akses katalog terbatas (${err.message})`;
    }
    renderAgingTransitKpis_(state.allItems);
    applyLocalFilters_();
    renderCatalog(notice);
  }
  async function loadRequestsHistory() {
    const body = document.getElementById('rplHistoryBody'), tableBody = document.getElementById('rplRequestsBody');
    let rows = [];
    try {
      const raw = await window.WmsDb.getRplRequests(30);
      rows = (Array.isArray(raw) ? raw : []).map(normalizeRequestRow_);
    } catch (err) {
      console.warn('RPL fallback requests:', err.message);
    }
    if (body) body.innerHTML = rows.length ? rows.map(r => `<div class="border rounded p-2 mb-2"><div class="d-flex justify-content-between"><strong>${esc_(r.noRequest)}</strong><span class="badge bg-secondary">${esc_(r.status)}</span></div><div class="small text-muted">${esc_(r.waktu)} • ${esc_(r.requestedBy)} • ${esc_(r.unitCode)} • ${esc_(r.prioritas)}</div><ul class="small mb-0 mt-1">${r.items.map(i => `<li>${esc_(i.partNumber)} - ${esc_(i.namaPart)} (${i.qty} ${esc_(i.satuan)})</li>`).join('')}</ul></div>`).join('') : '<div class="text-muted">Belum ada riwayat request RPL.</div>';
    if (tableBody) tableBody.innerHTML = rows.length ? rows.slice(0, 15).map(r => `<tr><td class="fw-bold">${esc_(r.noRequest)}</td><td>${esc_(r.unitCode)}</td><td>${r.items.length} item</td><td><span class="badge bg-success">${esc_(r.status)}</span></td><td class="small">${esc_(r.waktu)}</td></tr>`).join('') : '<tr><td colspan="5" class="text-center text-muted py-2">Belum ada request.</td></tr>';
  }
  async function submitCartToWa() {
    if (!state.cart.length) return alert('Pilih minimal 1 part RPL terlebih dahulu.');
    const activeUser = state.user || (typeof currentUser !== 'undefined' && currentUser) || {};
    const requestedBy = (document.getElementById('rplMechanicName')?.value || activeUser.nama || activeUser.username || 'Mekanik').trim();
    const unitCode = (document.getElementById('rplUnitCode')?.value || '-').trim().toUpperCase();
    const prioritas = document.getElementById('rplPriority')?.value || 'NORMAL';
    const catatan = (document.getElementById('rplNote')?.value || '').trim();
    const noRequest = `RPL-${Date.now().toString().slice(-6)}`;
    const saved = await window.WmsDb.submitRplRequest({ noRequest, requesterUsername: activeUser.username || '', requesterNama: requestedBy, unitCode, prioritas, catatan, items: state.cart.map(c => ({ part_number: c.partNumber, nama_part: c.namaPart, qty: c.qty, satuan: c.satuan })) });
    const waUrl = buildRplWhatsAppUrl({ waNumber: getWaNumber_(), noRequest: saved.noRequest || noRequest, waktu: new Date().toLocaleString('id-ID'), requestedBy, unitCode, prioritas, catatan, items: state.cart });
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    state.cart = []; renderCart(); await loadRequestsHistory();
  }
  async function openHistoryModal() {
    await loadRequestsHistory();
    const modalEl = document.getElementById('rplHistoryModal');
    if (modalEl && window.bootstrap?.Modal) window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
  async function refresh() { renderCart(); await Promise.all([loadCatalog(), loadRequestsHistory()]); }
  window.initRplModule = function(userSession) {
    state.user = userSession || null;
    const nameInp = document.getElementById('rplMechanicName');
    if (nameInp && !nameInp.value && (userSession?.nama || userSession?.username)) nameInp.value = userSession.nama || userSession.username;
    setWorkspaceVisible_(true);
    renderCatalog('Memuat katalog RPL...');
    refresh().catch(err => console.warn('RPL refresh warning:', err.message));
  };
  window.WmsRpl = {
    showWorkspace(userSession) { window.initRplModule(userSession || state.user); },
    hideWorkspace() { setWorkspaceVisible_(false); },
    refresh,
    filterCatalog() { state.page = 1; applyLocalFilters_(); renderCatalog(); },
    submitAndOpenWa: submitCartToWa,
    openHistoryModal
  };
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('rplUnitFilter')?.addEventListener('change', () => { state.page = 1; applyLocalFilters_(); renderCatalog(); });
    document.getElementById('btnRplPrev')?.addEventListener('click', () => { if (state.page > 1) { state.page -= 1; applyLocalFilters_(); renderCatalog(); } });
    document.getElementById('btnRplNext')?.addEventListener('click', () => { const tp = Math.max(1, Math.ceil(state.total / state.pageSize)); if (state.page < tp) { state.page += 1; applyLocalFilters_(); renderCatalog(); } });
    document.getElementById('btnSubmitRplWa')?.addEventListener('click', submitCartToWa);
    document.getElementById('btnRplHistory')?.addEventListener('click', openHistoryModal);
  });
})();
