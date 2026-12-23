// js/app.js
const ROLE_ROUTES = {
  SUPERVISOR: [
    "dashboard",
    "daily-stock",
    "transaksi",
    "master-barang",
    "rekap",
    "rpl-dashboard",
    "rpl-catalog",
    "rpl-cart",
    "settings-users"
  ],
  ADMIN: [
    "dashboard",
    "daily-stock",
    "transaksi",
    "master-barang",
    "rekap",
    "rpl-dashboard",
    "rpl-catalog",
    "rpl-cart"
  ],
  MEKANIK: ["rpl-dashboard", "rpl-catalog", "rpl-cart"],
  "PART RPL": ["rpl-dashboard", "rpl-catalog", "rpl-cart"]
};

const ROUTE_TITLES = {
  dashboard: "Dashboard Utama",
  "daily-stock": "Daily Stock List",
  transaksi: "Kasir / Mutasi Stok",
  "master-barang": "Master Barang",
  rekap: "Rekap & Laporan",
  "rpl-dashboard": "Dashboard RPL",
  "rpl-catalog": "Katalog Barang RPL",
  "rpl-cart": "Keranjang Request & Checkout WA",
  "settings-users": "Setting Akun & Role"
};

const state = {
  user: null,
  activeRoute: "dashboard",
  masterBarang: [],
  dailyStock: [],
  transaksi: [],
  users: [],
  rplCatalog: [],
  rplHistory: [],
  rplCart: [],
  rplFilter: "ALL",
  rplSearch: "",
  rplUnitFilter: "",
  rplQtyDraft: {}
};

function normalizeRole(role) {
  const upper = String(role || "").trim().toUpperCase();
  return ROLE_ROUTES[upper] ? upper : "MEKANIK";
}

function getDefaultRouteForRole(role) {
  const normalized = normalizeRole(role);
  return normalized === "SUPERVISOR" || normalized === "ADMIN" ? "dashboard" : "rpl-dashboard";
}

function isRouteAllowed(role, route) {
  const allowed = ROLE_ROUTES[normalizeRole(role)] || [];
  return allowed.includes(route);
}

function getAgingDays(item) {
  const baseDate = item.received_at || item.created_at;
  if (!baseDate) return 0;
  const diffMs = Date.now() - new Date(baseDate).getTime();
  return Math.max(0, Math.floor(diffMs / 86400000));
}

function isSameLocalDay(dateStr) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function classifyRplItem(item) {
  const status = String(item.status || "").toUpperCase();
  const agingDays = getAgingDays(item);
  const isTransit = status === "TRANSIT" || status === "IN_TRANSIT";
  const isToday = !isTransit && isSameLocalDay(item.received_at || item.created_at);
  const isAging = !isTransit && agingDays > 3;
  return { isTransit, isToday, isAging, agingDays };
}

function filterRplItems(mode, search = "", unit = "") {
  const q = String(search || "").trim().toLowerCase();
  return state.rplCatalog.filter((item) => {
    const cls = classifyRplItem(item);
    if (mode === "TRANSIT" && !cls.isTransit) return false;
    if (mode === "TODAY" && !cls.isToday) return false;
    if (mode === "AGING" && !cls.isAging) return false;
    if (unit && String(item.unit_model || "") !== unit) return false;

    if (!q) return true;
    const hay = [item.part_number, item.nama_part, item.unit_model, item.lokasi_rak]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

function applySidebarPermissions() {
  const role = normalizeRole(state.user?.role);
  const mainGroup = document.querySelector('[data-nav-group="main"]');
  const adminGroup = document.querySelector('[data-nav-group="admin"]');

  const canSeeMain = role === "SUPERVISOR" || role === "ADMIN";
  const canSeeAdmin = role === "SUPERVISOR";

  if (mainGroup) mainGroup.hidden = !canSeeMain;
  if (adminGroup) adminGroup.hidden = !canSeeAdmin;

  document.querySelectorAll("#sidebar-nav .nav-item").forEach((btn) => {
    const route = btn.dataset.route;
    btn.hidden = !isRouteAllowed(role, route);
    btn.classList.toggle("active", route === state.activeRoute);
  });
}

function navigateTo(route) {
  if (!state.user) return;
  const role = normalizeRole(state.user.role);
  const safeRoute = isRouteAllowed(role, route) ? route : getDefaultRouteForRole(role);

  state.activeRoute = safeRoute;
  if (window.location.hash !== `#${safeRoute}`) {
    history.replaceState(null, "", `#${safeRoute}`);
  }

  document.querySelectorAll("#view-container .view").forEach((view) => {
    const viewRoute = view.dataset.route;
    view.hidden = viewRoute !== safeRoute || !isRouteAllowed(role, viewRoute);
  });

  const titleEl = document.getElementById("page-title");
  if (titleEl) titleEl.textContent = ROUTE_TITLES[safeRoute] || "WMS";

  applySidebarPermissions();
  renderActiveRouteView();
  document.getElementById("sidebar")?.classList.remove("open");
}

function updateCartBadges() {
  const totalQty = state.rplCart.reduce((acc, item) => acc + Number(item.qty || 0), 0);
  const navBadge = document.getElementById("nav-cart-count");
  const catBadge = document.getElementById("catalog-cart-count");
  if (navBadge) navBadge.textContent = String(totalQty);
  if (catBadge) catBadge.textContent = String(totalQty);
}

function addToCart(itemId, qtyToAdd = 1) {
  const item = state.rplCatalog.find((x) => String(x.id) === String(itemId));
  if (!item) return;
  const qty = Math.max(1, Number(qtyToAdd) || 1);

  const existing = state.rplCart.find((c) => String(c.id) === String(item.id));
  if (existing) {
    existing.qty += qty;
  } else {
    state.rplCart.push({
      id: item.id,
      part_number: item.part_number,
      nama_part: item.nama_part,
      unit_model: item.unit_model,
      lokasi_rak: item.lokasi_rak,
      unit_qty: item.unit_qty || "PCS",
      qty
    });
  }
  DB.saveCart(state.rplCart);
  updateCartBadges();
}

function renderActiveRouteView() {
  updateCartBadges();
  switch (state.activeRoute) {
    case "dashboard":
      renderMainDashboard();
      break;
    case "daily-stock":
      renderDailyStock();
      break;
    case "transaksi":
      renderTransaksi();
      break;
    case "master-barang":
      renderMasterBarang();
      break;
    case "rekap":
      renderRekap();
      break;
    case "rpl-dashboard":
      renderRplDashboard();
      break;
    case "rpl-catalog":
      renderRplCatalog();
      break;
    case "rpl-cart":
      renderRplCart();
      break;
    case "settings-users":
      renderUsersTable();
      break;
  }
}

function renderMainDashboard() {
  document.getElementById("kpi-master-count").textContent = String(state.masterBarang.length);
  document.getElementById("kpi-daily-count").textContent = String(state.dailyStock.length);
  document.getElementById("kpi-trx-count").textContent = String(state.transaksi.length);
  document.getElementById("kpi-rpl-req-count").textContent = String(state.rplHistory.length);

  const rows = state.transaksi.slice(0, 10).map(
    (t) => `<tr>
      <td>${escapeHtml(t.part_number || "-")}</td>
      <td>${escapeHtml(t.nama_barang || "-")}</td>
      <td>${escapeHtml(t.jenis || "-")}</td>
      <td>${escapeHtml(t.qty ?? 0)}</td>
    </tr>`
  );
  document.getElementById("dashboard-recent-trx").innerHTML = `
    <table><thead><tr><th>Part</th><th>Nama</th><th>Jenis</th><th>Qty</th></tr></thead>
    <tbody>${rows.join("") || `<tr><td colspan="4">Belum ada transaksi.</td></tr>`}</tbody></table>`;
}

function renderDailyStock() {
  const q = (document.getElementById("daily-search")?.value || "").toLowerCase();
  const list = state.dailyStock.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
  document.getElementById("daily-stock-table").innerHTML = `
    <table><thead><tr><th>Part Number</th><th>Nama Barang</th><th>Lokasi</th><th>Qty</th></tr></thead>
    <tbody>${
      list
        .map(
          (r) => `<tr>
            <td>${escapeHtml(r.part_number || r.kode_barang || "-")}</td>
            <td>${escapeHtml(r.nama_barang || "-")}</td>
            <td>${escapeHtml(r.lokasi || r.lokasi_rak || "-")}</td>
            <td>${escapeHtml(r.qty ?? r.stock ?? 0)}</td>
          </tr>`
        )
        .join("") || `<tr><td colspan="4">Tidak ada data.</td></tr>`
    }</tbody></table>`;
}

function renderTransaksi() {
  document.getElementById("trx-table").innerHTML = `
    <table><thead><tr><th>Part</th><th>Nama</th><th>Jenis</th><th>Qty</th><th>Unit/Ket</th></tr></thead>
    <tbody>${
      state.transaksi
        .map(
          (t) => `<tr>
            <td>${escapeHtml(t.part_number || "-")}</td>
            <td>${escapeHtml(t.nama_barang || "-")}</td>
            <td>${escapeHtml(t.jenis || "-")}</td>
            <td>${escapeHtml(t.qty ?? 0)}</td>
            <td>${escapeHtml(t.unit_code || "-")}</td>
          </tr>`
        )
        .join("") || `<tr><td colspan="5">Belum ada transaksi.</td></tr>`
    }</tbody></table>`;
}

function renderMasterBarang() {
  const q = (document.getElementById("master-search")?.value || "").toLowerCase();
  const list = state.masterBarang.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
  document.getElementById("master-table").innerHTML = `
    <table><thead><tr><th>Part Number</th><th>Nama Barang</th><th>Unit</th><th>Lokasi</th></tr></thead>
    <tbody>${
      list
        .map(
          (r) => `<tr>
            <td>${escapeHtml(r.part_number || r.kode_barang || "-")}</td>
            <td>${escapeHtml(r.nama_barang || "-")}</td>
            <td>${escapeHtml(r.unit || r.satuan || "-")}</td>
            <td>${escapeHtml(r.lokasi || "-")}</td>
          </tr>`
        )
        .join("") || `<tr><td colspan="4">Tidak ada data.</td></tr>`
    }</tbody></table>`;
}

function renderRekap() {
  document.getElementById("rekap-summary").innerHTML = `
    <p>Total Master Barang: <strong>${state.masterBarang.length}</strong></p>
    <p>Total Transaksi Stok: <strong>${state.transaksi.length}</strong></p>
    <p>Total Item Katalog RPL: <strong>${state.rplCatalog.length}</strong></p>
    <p>Total Request RPL Tercatat: <strong>${state.rplHistory.length}</strong></p>
  `;
}

function renderRplDashboard() {
  const allCount = state.rplCatalog.length;
  const transitCount = filterRplItems("TRANSIT").length;
  const todayCount = filterRplItems("TODAY").length;
  const agingCount = filterRplItems("AGING").length;

  document.getElementById("rpl-kpi-all").textContent = String(allCount);
  document.getElementById("rpl-kpi-transit").textContent = String(transitCount);
  document.getElementById("rpl-kpi-today").textContent = String(todayCount);
  document.getElementById("rpl-kpi-aging").textContent = String(agingCount);

  document.getElementById("rpl-history-table").innerHTML = `
    <table><thead><tr><th>Waktu</th><th>Pemohon</th><th>Unit</th><th>Prioritas</th><th>Item</th></tr></thead>
    <tbody>${
      state.rplHistory
        .map(
          (h) => `<tr>
            <td>${escapeHtml(new Date(h.created_at).toLocaleString("id-ID"))}</td>
            <td>${escapeHtml(h.requester || "-")}</td>
            <td>${escapeHtml(h.unit_code || "-")}</td>
            <td>${escapeHtml(h.priority || "-")}</td>
            <td>${escapeHtml((h.items || []).map((i) => `${i.part_number} (x${i.qty})`).join(", "))}</td>
          </tr>`
        )
        .join("") || `<tr><td colspan="5">Belum ada riwayat request RPL.</td></tr>`
    }</tbody></table>`;
}

function openRplKpiModal(mode) {
  const labels = {
    ALL: "Semua Item RPL",
    TRANSIT: "Part Transit",
    TODAY: "Baru Masuk Hari Ini",
    AGING: "Aging > 3 Hari"
  };
  const items = filterRplItems(mode);
  document.getElementById("rpl-modal-title").textContent = `${labels[mode] || "Detail RPL"} (${items.length})`;
  document.getElementById("rpl-modal-body").innerHTML = items.length
    ? `<table><thead><tr><th>Part</th><th>Nama</th><th>Unit</th><th>Rak</th><th>Aksi</th></tr></thead>
      <tbody>${items
        .map(
          (item) => `<tr>
            <td>${escapeHtml(item.part_number)}</td>
            <td>${escapeHtml(item.nama_part)}</td>
            <td>${escapeHtml(item.unit_model || "-")}</td>
            <td>${escapeHtml(item.lokasi_rak || "-")}</td>
            <td><button type="button" class="btn btn-sm btn-primary" data-modal-add="${escapeHtml(item.id)}">+ Keranjang</button></td>
          </tr>`
        )
        .join("")}</tbody></table>`
    : `<p class="muted">Tidak ada item pada kategori ini.</p>`;

  document.getElementById("rpl-kpi-modal").hidden = false;
}

function renderRplCatalog() {
  const unitSelect = document.getElementById("rpl-unit-filter");
  const units = [...new Set(state.rplCatalog.map((i) => i.unit_model).filter(Boolean))];
  unitSelect.innerHTML =
    `<option value="">Semua Unit</option>` +
    units.map((u) => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join("");
  unitSelect.value = state.rplUnitFilter;

  document.querySelectorAll("#rpl-chip-filters .chip").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.rplFilter === state.rplFilter);
  });

  const items = filterRplItems(state.rplFilter, state.rplSearch, state.rplUnitFilter);
  const grid = document.getElementById("rpl-catalog-grid");

  if (!items.length) {
    grid.innerHTML = `<div class="card"><p class="muted">Tidak ada item RPL yang cocok dengan filter.</p></div>`;
    return;
  }

  grid.innerHTML = items
    .map((item) => {
      const cls = classifyRplItem(item);
      const badge = cls.isTransit
        ? `<span class="badge badge-transit">TRANSIT</span>`
        : cls.isAging
          ? `<span class="badge badge-aging">AGING ${cls.agingDays} HARI</span>`
          : cls.isToday
            ? `<span class="badge badge-today">BARU MASUK</span>`
            : `<span class="badge">READY RPL</span>`;

      const draftQty = state.rplQtyDraft[item.id] ?? 1;
      return `
        <article class="rpl-card">
          <div class="rpl-thumb">${item.foto ? `<img src="${escapeHtml(item.foto)}" alt="${escapeHtml(item.nama_part)}" />` : `<span>RPL</span>`}</div>
          <div class="rpl-body">
            <div class="rpl-top">
              <strong>${escapeHtml(item.part_number)}</strong>
              ${badge}
            </div>
            <div class="rpl-name">${escapeHtml(item.nama_part)}</div>
            <div class="rpl-meta">Unit: ${escapeHtml(item.unit_model || "-")} • Rak: ${escapeHtml(item.lokasi_rak || "-")} • Satuan: ${escapeHtml(item.unit_qty || "PCS")}</div>
            <div class="rpl-actions">
              <input type="number" min="1" value="${draftQty}" class="qty-input" data-qty-id="${escapeHtml(item.id)}" />
              <button type="button" class="btn btn-primary btn-sm" data-add-cart="${escapeHtml(item.id)}">+ Tambah Request</button>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderRplCart() {
  const reqInput = document.getElementById("rpl-requester");
  if (reqInput && state.user) {
    reqInput.value = `${state.user.full_name} (${state.user.role})`;
  }

  const container = document.getElementById("rpl-cart-items");
  if (!state.rplCart.length) {
    container.innerHTML = `<p class="muted">Keranjang masih kosong. Pilih barang dari Katalog Barang RPL.</p>`;
    return;
  }

  container.innerHTML = state.rplCart
    .map(
      (item, idx) => `
        <div class="cart-row">
          <div>
            <strong>${escapeHtml(item.part_number)}</strong> — ${escapeHtml(item.nama_part)}
            <div class="muted">Unit: ${escapeHtml(item.unit_model || "-")} • Rak: ${escapeHtml(item.lokasi_rak || "-")}</div>
          </div>
          <div class="cart-controls">
            <input type="number" min="1" value="${item.qty}" class="qty-input" data-cart-idx="${idx}" />
            <button type="button" class="btn btn-danger btn-sm" data-remove-cart="${idx}">Hapus</button>
          </div>
        </div>
      `
    )
    .join("");
}

function renderUsersTable() {
  if (normalizeRole(state.user?.role) !== "SUPERVISOR") return;
  const tbody = state.users
    .map(
      (u) => `<tr>
        <td>${escapeHtml(u.username)}</td>
        <td>${escapeHtml(u.full_name || "-")}</td>
        <td>${escapeHtml(u.role)}</td>
        <td>${u.is_active === false ? "Nonaktif" : "Aktif"}</td>
        <td>
          <button type="button" class="btn btn-ghost btn-sm" data-edit-user="${escapeHtml(u.id)}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-del-user="${escapeHtml(u.id)}">Hapus</button>
        </td>
      </tr>`
    )
    .join("");
  document.getElementById("users-table").innerHTML = `
    <table><thead><tr><th>Username</th><th>Nama</th><th>Role</th><th>Status</th><th>Aksi</th></tr></thead>
    <tbody>${tbody || `<tr><td colspan="5">Belum ada data akun.</td></tr>`}</tbody></table>`;
}

function buildWhatsappMessage(entry) {
  const lines = [
    "*REQUEST PART RPL — SITE TCM*",
    `Pemohon: ${entry.requester}`,
    `Kode Unit / Lambung: ${entry.unit_code}`,
    `Prioritas: ${entry.priority}`,
    "Daftar Part:"
  ];
  entry.items.forEach((item, i) => {
    lines.push(`${i + 1}. ${item.part_number} - ${item.nama_part} | Qty: ${item.qty} ${item.unit_qty || "PCS"}`);
  });
  if (entry.notes) lines.push(`Catatan: ${entry.notes}`);
  return encodeURIComponent(lines.join("\n"));
}

async function syncAllData() {
  const statusEl = document.getElementById("sync-status");
  if (statusEl) statusEl.textContent = "Menyinkronkan...";

  const [mainData, catalog, history] = await Promise.all([
    DB.fetchMainWarehouseData(),
    DB.fetchRplCatalog(),
    DB.fetchRplHistory()
  ]);

  state.masterBarang = mainData.masterBarang;
  state.dailyStock = mainData.dailyStock;
  state.transaksi = mainData.transaksi;
  state.users = mainData.users;
  state.rplCatalog = catalog;
  state.rplHistory = history;

  if (statusEl) statusEl.textContent = `Sync ${new Date().toLocaleTimeString("id-ID")}`;
  renderActiveRouteView();
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function bindEvents() {
  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("login-error");
    errEl.hidden = true;
    const username = document.getElementById("login-username").value;
    const password = document.getElementById("login-password").value;

    const user = await DB.authenticateUser(username, password);
    if (!user) {
      errEl.textContent = "Username, password, atau status akun tidak valid.";
      errEl.hidden = false;
      return;
    }

    state.user = user;
    state.rplCart = DB.getCart();
    document.getElementById("login-screen").hidden = true;
    document.getElementById("app-shell").hidden = false;
    document.getElementById("session-user-info").textContent = `${user.full_name} • ${normalizeRole(user.role)}`;

    await syncAllData();
    const hashRoute = window.location.hash.replace("#", "");
    navigateTo(hashRoute || getDefaultRouteForRole(user.role));
  });

  document.getElementById("btn-logout").addEventListener("click", () => {
    state.user = null;
    document.getElementById("app-shell").hidden = true;
    document.getElementById("login-screen").hidden = false;
    document.getElementById("login-form").reset();
  });

  document.getElementById("btn-sync").addEventListener("click", syncAllData);
  document.getElementById("btn-toggle-sidebar").addEventListener("click", () => {
    document.getElementById("sidebar").classList.toggle("open");
  });

  document.querySelectorAll("#sidebar-nav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => navigateTo(btn.dataset.route));
  });

  document.addEventListener("click", (e) => {
    const jump = e.target.closest("[data-route-jump]");
    if (jump) navigateTo(jump.dataset.routeJump);

    const kpiBtn = e.target.closest("[data-rpl-kpi]");
    if (kpiBtn) openRplKpiModal(kpiBtn.dataset.rplKpi);

    const closeModal = e.target.closest("[data-close-modal]");
    if (closeModal) {
      document.getElementById(closeModal.dataset.closeModal).hidden = true;
    }

    const chip = e.target.closest("#rpl-chip-filters .chip");
    if (chip) {
      state.rplFilter = chip.dataset.rplFilter;
      renderRplCatalog();
    }

    const addBtn = e.target.closest("[data-add-cart]");
    if (addBtn) {
      const id = addBtn.dataset.addCart;
      const qtyInput = document.querySelector(`[data-qty-id="${id}"]`);
      addToCart(id, Number(qtyInput?.value || 1));
    }

    const modalAdd = e.target.closest("[data-modal-add]");
    if (modalAdd) {
      addToCart(modalAdd.dataset.modalAdd, 1);
      renderRplCart();
    }

    const removeCart = e.target.closest("[data-remove-cart]");
    if (removeCart) {
      const idx = Number(removeCart.dataset.removeCart);
      state.rplCart.splice(idx, 1);
      DB.saveCart(state.rplCart);
      renderRplCart();
      updateCartBadges();
    }

    const editUserBtn = e.target.closest("[data-edit-user]");
    if (editUserBtn && normalizeRole(state.user?.role) === "SUPERVISOR") {
      const u = state.users.find((x) => String(x.id) === String(editUserBtn.dataset.editUser));
      if (u) {
        document.getElementById("user-id").value = u.id;
        document.getElementById("user-username").value = u.username;
        document.getElementById("user-fullname").value = u.full_name || "";
        document.getElementById("user-role").value = normalizeRole(u.role);
        document.getElementById("user-active").value = String(u.is_active !== false);
      }
    }

    const delUserBtn = e.target.closest("[data-del-user]");
    if (delUserBtn && normalizeRole(state.user?.role) === "SUPERVISOR") {
      const id = delUserBtn.dataset.delUser;
      DB.deleteUserRpc(id).then((res) => {
        if (!res.ok) return alert(res.error);
        syncAllData();
      });
    }
  });

  document.addEventListener("change", (e) => {
    const qtyDraft = e.target.closest("[data-qty-id]");
    if (qtyDraft) {
      state.rplQtyDraft[qtyDraft.dataset.qtyId] = Math.max(1, Number(qtyDraft.value) || 1);
    }

    const cartQty = e.target.closest("[data-cart-idx]");
    if (cartQty) {
      const idx = Number(cartQty.dataset.cartIdx);
      if (state.rplCart[idx]) {
        state.rplCart[idx].qty = Math.max(1, Number(cartQty.value) || 1);
        DB.saveCart(state.rplCart);
        updateCartBadges();
      }
    }
  });

  document.getElementById("rpl-search").addEventListener("input", (e) => {
    state.rplSearch = e.target.value;
    renderRplCatalog();
  });
  document.getElementById("rpl-unit-filter").addEventListener("change", (e) => {
    state.rplUnitFilter = e.target.value;
    renderRplCatalog();
  });
  document.getElementById("daily-search").addEventListener("input", renderDailyStock);
  document.getElementById("master-search").addEventListener("input", renderMasterBarang);

  document.getElementById("btn-clear-cart").addEventListener("click", () => {
    state.rplCart = [];
    DB.saveCart([]);
    renderRplCart();
    updateCartBadges();
  });

  document.getElementById("rpl-checkout-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.rplCart.length) {
      alert("Keranjang request masih kosong.");
      return;
    }

    const entry = {
      id: `req-${Date.now()}`,
      created_at: new Date().toISOString(),
      requester: document.getElementById("rpl-requester").value,
      requester_username: state.user?.username || "",
      unit_code: document.getElementById("rpl-unit-code").value.trim(),
      priority: document.getElementById("rpl-priority").value,
      notes: document.getElementById("rpl-notes").value.trim(),
      items: state.rplCart.map((i) => ({ ...i }))
    };

    await DB.saveRplRequest(entry);
    const waUrl = `https://wa.me/${DB.config.csWhatsappNumber}?text=${buildWhatsappMessage(entry)}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");

    state.rplCart = [];
    DB.saveCart([]);
    e.target.reset();
    renderRplCart();
    updateCartBadges();
    navigateTo("rpl-dashboard");
  });

  document.getElementById("trx-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!isRouteAllowed(state.user?.role, "transaksi")) return;
    const fd = new FormData(e.target);
    const payload = {
      part_number: String(fd.get("part_number")).trim(),
      nama_barang: String(fd.get("nama_barang")).trim(),
      jenis: String(fd.get("jenis")),
      qty: Number(fd.get("qty")),
      unit_code: String(fd.get("unit_code") || "").trim(),
      created_by: state.user?.username || "system"
    };
    const res = await DB.insertTransaksi(payload);
    if (!res.ok) return alert(res.error);
    e.target.reset();
    await syncAllData();
  });

  document.getElementById("user-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (normalizeRole(state.user?.role) !== "SUPERVISOR") return;

    const payload = {
      id: document.getElementById("user-id").value || null,
      username: document.getElementById("user-username").value.trim(),
      full_name: document.getElementById("user-fullname").value.trim(),
      password: document.getElementById("user-password").value,
      role: document.getElementById("user-role").value,
      is_active: document.getElementById("user-active").value === "true"
    };
    const res = await DB.upsertUserRpc(payload);
    if (!res.ok) return alert(res.error);
    e.target.reset();
    document.getElementById("user-id").value = "";
    await syncAllData();
  });

  document.getElementById("btn-reset-user-form").addEventListener("click", () => {
    document.getElementById("user-form").reset();
    document.getElementById("user-id").value = "";
  });

  window.addEventListener("hashchange", () => {
    if (!state.user) return;
    const route = window.location.hash.replace("#", "");
    if (route) navigateTo(route);
  });
}

document.addEventListener("DOMContentLoaded", bindEvents);
