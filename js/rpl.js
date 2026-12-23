(function initRplUi() {
  const RPL_WA_NUMBER = '6281234567890'; // Ganti dengan nomor WA Gudang (format 62...)
  const state = {
    page: 1,
    pageSize: 24,
    total: 0,
    items: [],
    cart: [],
    user: null
  };

  function buildRplWhatsAppUrl({
    waNumber,
    noRequest,
    waktu,
    requestedBy,
    unitCode,
    prioritas,
    catatan,
    items
  }) {
    const cleanPhone = String(waNumber || '').replace(/[^0-9]/g, '');
    const lines = [
      '*REQUEST PART RPL (NON-STOCK) - SITE TCM*',
      `No. Req   : ${noRequest}`,
      `Waktu     : ${waktu}`,
      `Mekanik   : ${requestedBy}`,
      `Unit      : ${unitCode}`,
      `Prioritas : ${prioritas}`,
      '',
      '*Daftar Part:*'
    ];

    items.forEach((it, idx) => {
      lines.push(`${idx + 1}. ${it.partNumber} | ${it.namaPart} — *${it.qty} ${it.satuan || 'Pcs'}*`);
      if (it.catatan) lines.push(`   Catatan: ${it.catatan}`);
    });

    if (catatan) lines.push('', `*Catatan Tambahan:* ${catatan}`);
    lines.push('', 'Mohon bantuannya untuk dicek dan diproses. Terima kasih.');

    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  function renderCatalog() {
    const grid = document.getElementById('rplCatalogGrid');
    const meta = document.getElementById('rplMetaInfo');
    if (!grid) return;

    const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
    if (meta) {
      meta.textContent = `Menampilkan ${state.items.length} dari ${state.total} item RPL (Hal ${state.page}/${totalPages})`;
    }

    if (!state.items.length) {
      grid.innerHTML = '<div class="col-12"><div class="alert alert-light border text-center">Belum ada data di <code>rpl_catalog</code>.</div></div>';
      return;
    }

    grid.innerHTML = state.items.map(item => `
      <div class="col-sm-6 col-xl-4">
        <div class="card h-100 shadow-sm">
          ${item.fotoUrl ? `<img src="${item.fotoUrl}" class="card-img-top" style="height:130px;object-fit:cover;" alt="${item.namaPart}">` : ''}
          <div class="card-body d-flex flex-column">
            <div class="fw-bold small text-primary">${item.partNumber}</div>
            <div class="fw-semibold mb-1">${item.namaPart}</div>
            <div class="text-muted small mb-2">Unit: ${item.typeUnit} • Satuan: ${item.satuan}</div>
            <button type="button" class="btn btn-sm btn-outline-primary mt-auto" data-rpl-add="${item.id}">
              + Tambah ke Request
            </button>
          </div>
        </div>
      </div>
    `).join('');

    grid.querySelectorAll('[data-rpl-add]').forEach(btn => {
      btn.addEventListener('click', () => {
        const found = state.items.find(x => String(x.id) === String(btn.dataset.rplAdd));
        if (!found) return;
        const existing = state.cart.find(c => String(c.id) === String(found.id));
        if (existing) {
          existing.qty += 1;
        } else {
          state.cart.push({
            id: found.id,
            partNumber: found.partNumber,
            namaPart: found.namaPart,
            satuan: found.satuan || 'Pcs',
            qty: 1,
            catatan: ''
          });
        }
        renderCart();
      });
    });
  }

  function renderCart() {
    const list = document.getElementById('rplCartList');
    const countEl = document.getElementById('rplCartCount');
    if (countEl) countEl.textContent = String(state.cart.length);
    if (!list) return;

    if (!state.cart.length) {
      list.innerHTML = '<small class="text-muted">Belum ada part dipilih.</small>';
      return;
    }

    list.innerHTML = state.cart.map((c, idx) => `
      <div class="border-bottom pb-2 mb-2">
        <div class="d-flex justify-content-between align-items-start">
          <div>
            <div class="small fw-bold">${c.partNumber}</div>
            <div class="small">${c.namaPart}</div>
          </div>
          <button type="button" class="btn btn-sm btn-link text-danger p-0" data-rpl-remove="${idx}">Hapus</button>
        </div>
        <div class="d-flex align-items-center gap-2 mt-1">
          <input type="number" min="1" class="form-control form-control-sm" style="width:80px;" value="${c.qty}" data-rpl-qty="${idx}">
          <span class="small text-muted">${c.satuan}</span>
        </div>
      </div>
    `).join('');

    list.querySelectorAll('[data-rpl-qty]').forEach(inp => {
      inp.addEventListener('change', () => {
        const i = Number(inp.dataset.rplQty);
        state.cart[i].qty = Math.max(1, Number(inp.value) || 1);
      });
    });

    list.querySelectorAll('[data-rpl-remove]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.cart.splice(Number(btn.dataset.rplRemove), 1);
        renderCart();
      });
    });
  }

  async function loadCatalog() {
    const keyword = (document.getElementById('rplSearchInput')?.value || '').trim();
    const typeUnit = document.getElementById('rplUnitFilter')?.value || 'ALL';
    const res = await window.WmsDb.searchRplCatalog({
      keyword,
      typeUnit,
      page: state.page,
      pageSize: state.pageSize
    });
    state.items = res.items || [];
    state.total = Number(res.total) || 0;
    renderCatalog();
  }

  async function submitCartToWa() {
    if (!state.cart.length) {
      alert('Pilih minimal 1 part RPL terlebih dahulu.');
      return;
    }

    const requestedBy = (document.getElementById('rplMechanicName')?.value || state.user?.nama || state.user?.username || 'Mekanik').trim();
    const unitCode = (document.getElementById('rplUnitCode')?.value || '-').trim().toUpperCase();
    const prioritas = document.getElementById('rplPriority')?.value || 'NORMAL';
    const catatan = (document.getElementById('rplNote')?.value || '').trim();

    const saved = await window.WmsDb.submitRplRequest({
      requestedBy,
      unitCode,
      prioritas,
      catatan,
      items: state.cart
    });

    if (!saved.success) {
      alert(saved.message || 'Gagal menyimpan request RPL.');
      return;
    }

    const waUrl = buildRplWhatsAppUrl({
      waNumber: RPL_WA_NUMBER,
      noRequest: saved.noRequest,
      waktu: saved.waktu,
      requestedBy,
      unitCode,
      prioritas,
      catatan,
      items: state.cart
    });

    window.open(waUrl, '_blank', 'noopener,noreferrer');
    state.cart = [];
    renderCart();
    alert(`Request ${saved.noRequest} tersimpan dan daftar WA siap dikirim.`);
  }

  async function openHistoryModal() {
    const body = document.getElementById('rplHistoryBody');
    if (body) body.innerHTML = 'Memuat riwayat...';
    const rows = await window.WmsDb.getRplRequests({ status: 'ALL', limit: 30 });
    if (body) {
      body.innerHTML = rows.length
        ? rows.map(r => `
            <div class="border rounded p-2 mb-2">
              <div class="d-flex justify-content-between">
                <strong>${r.noRequest}</strong>
                <span class="badge bg-secondary">${r.status}</span>
              </div>
              <div class="small text-muted">${r.waktu} • Mekanik: ${r.requestedBy} • Unit: ${r.unitCode} • ${r.prioritas}</div>
              <ul class="small mb-0 mt-1">
                ${r.items.map(i => `<li>${i.partNumber} - ${i.namaPart} (${i.qty} ${i.satuan || 'Pcs'})</li>`).join('')}
              </ul>
            </div>
          `).join('')
        : '<div class="text-muted">Belum ada riwayat request RPL.</div>';
    }
    const modalEl = document.getElementById('rplHistoryModal');
    if (modalEl && window.bootstrap?.Modal) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
  }

  window.initRplModule = function initRplModule(userSession) {
    state.user = userSession || null;
    const nameInp = document.getElementById('rplMechanicName');
    if (nameInp && !nameInp.value && (userSession?.nama || userSession?.username)) {
      nameInp.value = userSession.nama || userSession.username;
    }
    renderCart();
    loadCatalog().catch(err => alert('Gagal memuat katalog RPL: ' + err.message));
  };

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btnRplSearch')?.addEventListener('click', () => {
      state.page = 1;
      loadCatalog();
    });
    document.getElementById('rplSearchInput')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        state.page = 1;
        loadCatalog();
      }
    });
    document.getElementById('rplUnitFilter')?.addEventListener('change', () => {
      state.page = 1;
      loadCatalog();
    });
    document.getElementById('btnRplPrev')?.addEventListener('click', () => {
      if (state.page > 1) {
        state.page -= 1;
        loadCatalog();
      }
    });
    document.getElementById('btnRplNext')?.addEventListener('click', () => {
      const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
      if (state.page < totalPages) {
        state.page += 1;
        loadCatalog();
      }
    });
    document.getElementById('btnSubmitRplWa')?.addEventListener('click', submitCartToWa);
    document.getElementById('btnRplHistory')?.addEventListener('click', openHistoryModal);
  });
})();
