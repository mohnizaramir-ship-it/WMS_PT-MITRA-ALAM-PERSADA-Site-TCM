// ============================================================================
// LAPISAN AKSES DATA SUPABASE (js/db.js)
// ============================================================================
(function initWmsDb() {
  const cfg = window.APP_CONFIG;
  if (!cfg || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
    console.error('APP_CONFIG belum termuat. Periksa file js/config.js.');
    window.WmsDb = new Proxy({}, {
      get(_, prop) {
        return async function() {
          throw new Error(`Konfigurasi APP_CONFIG belum termuat (memanggil ${String(prop)}).`);
        };
      }
    });
    return;
  }

  const { createClient } = window.supabase || {};
  if (!createClient) {
    console.error('Supabase JS SDK belum dimuat.');
    window.WmsDb = new Proxy({}, {
      get(_, prop) {
        return async function() {
          throw new Error(`Supabase JS SDK belum termuat (memanggil ${String(prop)}).`);
        };
      }
    });
    return;
  }

  const supabaseClient = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const TZ = cfg.TIMEZONE || 'Asia/Makassar';
  const TABLES = cfg.TABLES || {
    USERS: 'app_users',
    MASTER: 'master_barang',
    DAILY_STOCK_LIST: 'daily_stock_list',
    TRANSAKSI: 'transaksi',
    RPL_CATALOG: 'rpl_catalog',
    RPL_REQUESTS: 'rpl_requests'
  };
  const BUCKET_FOTO = cfg.STORAGE_BUCKET_FOTO || 'wms-foto-sparepart';
  const DS_CFG = cfg.DAILY_STOCK || {
    SHIFT_1_START_HOUR: 7,
    SHIFT_1_END_HOUR: 19,
    SHEET_LABEL: 'Daily_Stock_List'
  };

  function normalizePartNumber_(raw) { return String(raw || '').trim().toUpperCase(); }
  function splitPartNumberTokens_(raw) {
    return String(raw || '').toUpperCase().split(/[\/,|]+/).map(t => t.trim()).filter(Boolean);
  }
  function normalizeTrxType_(raw) {
    const t = String(raw || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (['IN', 'MASUK', 'BARANG_MASUK'].includes(t)) return 'IN';
    if (['OUT', 'KELUAR', 'BARANG_KELUAR', 'PIT_OUT'].includes(t)) return 'OUT';
    if (['MUTASI', 'TRANSFER'].includes(t)) return 'MUTASI';
    if (['PAKAI_MUTASI', 'PEMAKAIAN_MUTASI'].includes(t)) return 'PAKAI_MUTASI';
    if (['STOCK_OPNAME', 'OPNAME', 'SO'].includes(t)) return 'STOCK_OPNAME';
    return t;
  }
  function formatDateYmd(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  }
  function formatDateDmy(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
  }
  function formatDateTimeDmyHm(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return '';
    const timePart = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    return `${formatDateDmy(d)} ${timePart}`;
  }
  function getShiftInfo(nowDate = new Date()) {
    const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }).format(nowDate)) || 0;
    if (hour >= DS_CFG.SHIFT_1_START_HOUR && hour < DS_CFG.SHIFT_1_END_HOUR) return { shiftName: 'SHIFT 1', shiftRange: '07:00 - 19:00' };
    return { shiftName: 'SHIFT 2', shiftRange: '19:00 - 07:00' };
  }
  function parseFotoList(rawFotoUrl) {
    if (!rawFotoUrl) return [];
    if (Array.isArray(rawFotoUrl)) return rawFotoUrl.map(u => String(u || '').trim()).filter(Boolean);
    const str = String(rawFotoUrl).trim();
    if (!str) return [];
    if (str.startsWith('[')) {
      try { const p = JSON.parse(str); if (Array.isArray(p)) return p.map(u => String(u || '').trim()).filter(Boolean); } catch (_) {}
    }
    if (str.includes('\n') || str.includes(',')) {
      const parts = str.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
      if (parts.length > 1) return parts;
    }
    return [str];
  }
  function serializeFotoList(urlList) {
    const clean = (Array.isArray(urlList) ? urlList : []).map(u => String(u || '').trim()).filter(Boolean);
    if (!clean.length) return '';
    return clean.length === 1 ? clean[0] : JSON.stringify(clean);
  }
  function mapMasterRow(row, idx = 0) {
    const stock = Number(row.stock) || 0;
    const stockTambang = Number(row.stock_tambang) || 0;
    const fotoUrls = parseFotoList(row.foto_url);
    return {
      id: row.id, row: idx + 2,
      partNumber: String(row.part_number || ''), namaPart: String(row.nama_part || ''),
      typeUnit: String(row.type_unit || 'General / Tools'), jenisPart: String(row.jenis_part || 'General'),
      lokasi: String(row.lokasi || ''), satuan: String(row.satuan || ''),
      minStock: Number(row.min_stock) || 0, maxStock: Number(row.max_stock) || 0,
      dimensi: String(row.dimensi || ''), deskripsi: String(row.deskripsi || ''),
      fotoUrl: fotoUrls[0] || '', fotoUrls,
      stock, stockTambang, stockGudangInduk: Math.max(0, stock - stockTambang),
      lastUpdate: row.last_update ? formatDateYmd(row.last_update) : '',
      lastUpdateRaw: row.last_update || null
    };
  }
  async function uploadFotoSparepart(partNumber, fotoBase64, fotoName, indexSuffix = 0) {
    if (!fotoBase64) return '';
    const base64Clean = fotoBase64.includes('base64,') ? fotoBase64.split('base64,')[1] : fotoBase64;
    const mimeMatch = fotoBase64.match(/^data:(.*?);base64,/);
    const contentType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const binaryStr = atob(base64Clean);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
    const safePn = String(partNumber || 'PART').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeFile = String(fotoName || `foto_${indexSuffix + 1}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = `${safePn}/${Date.now()}_${indexSuffix}_${safeFile}`;
    const { error: uploadErr } = await supabaseClient.storage.from(BUCKET_FOTO).upload(filePath, bytes, { contentType, upsert: false });
    if (uploadErr) throw new Error('Gagal upload foto sparepart: ' + uploadErr.message);
    const { data: pubData } = supabaseClient.storage.from(BUCKET_FOTO).getPublicUrl(filePath);
    return (pubData && pubData.publicUrl) || '';
  }
  async function resolvePhotosForSave_(partNumber, formObj, existingUrls = []) {
    const keptUrls = Array.isArray(formObj.existingFotoUrls) ? formObj.existingFotoUrls.map(u => String(u || '').trim()).filter(Boolean) : existingUrls;
    const photosInput = Array.isArray(formObj.fotoList) && formObj.fotoList.length > 0 ? formObj.fotoList : (formObj.fotoBase64 ? [{ base64: formObj.fotoBase64, name: formObj.fotoName || 'foto.jpg' }] : []);
    const uploadedUrls = [];
    for (let i = 0; i < photosInput.length; i++) {
      const p = photosInput[i];
      if (!p || !p.base64) continue;
      const url = await uploadFotoSparepart(partNumber, p.base64, p.name || `foto_${i + 1}.jpg`, i);
      if (url) uploadedUrls.push(url);
    }
    return [...keptUrls, ...uploadedUrls];
  }

  function readLocalRplRequests_() {
    try {
      const raw = localStorage.getItem('wms_rpl_requests_fallback');
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }
  function saveLocalRplRequest_(row) {
    try {
      const arr = readLocalRplRequests_();
      arr.unshift(row);
      localStorage.setItem('wms_rpl_requests_fallback', JSON.stringify(arr.slice(0, 50)));
    } catch (_) {}
  }

  window.WmsDb = {
    async loginUser(username, password) {
      const { data, error } = await supabaseClient.rpc('wms_login_user', { p_username: String(username || '').trim(), p_password: String(password || '').trim() });
      if (error) throw new Error(error.message);
      return data || { success: false, message: 'Respon login tidak valid.' };
    },
    async listUsers() {
      const { data, error } = await supabaseClient.rpc('wms_list_users');
      if (error) throw new Error(error.message);
      if (Array.isArray(data)) return data;
      if (data && Array.isArray(data.users)) return data.users;
      return [];
    },
    async createUser(payload) {
      const p = payload || {};
      const { data, error } = await supabaseClient.rpc('wms_create_user', { p_username: String(p.username || '').trim(), p_nama: String(p.nama || '').trim(), p_role: String(p.role || '').trim(), p_password: String(p.password || '') });
      if (error) return { success: false, message: error.message };
      if (data && typeof data === 'object' && !Array.isArray(data) && 'success' in data) return data;
      const rows = Array.isArray(data) ? data : (data ? [data] : []);
      return rows.length ? { success: true, data: rows[0], rows } : { success: true, message: 'Akun tersimpan.' };
    },
    async updateUser(payload) {
      const p = payload || {};
      const { data, error } = await supabaseClient.rpc('wms_update_user', { p_username: String(p.username || '').trim(), p_nama: String(p.nama || '').trim(), p_role: String(p.role || '').trim(), p_password: String(p.password || '') });
      if (error) return { success: false, message: error.message };
      if (data && typeof data === 'object' && !Array.isArray(data) && 'success' in data) return data;
      const rows = Array.isArray(data) ? data : (data ? [data] : []);
      return rows.length ? { success: true, data: rows[0], rows } : { success: true, message: 'Akun diperbarui.' };
    },
    async deleteUser(username) {
      const { data, error } = await supabaseClient.rpc('wms_delete_user', { p_username: String(username || '').trim() });
      if (error) return { success: false, message: error.message };
      if (data && typeof data === 'object' && !Array.isArray(data) && 'success' in data) return data;
      const rows = Array.isArray(data) ? data : (data ? [data] : []);
      return rows.length ? { success: true, data: rows } : { success: true, message: 'Akun dihapus.' };
    },
    async getAllMasterBarang() {
      const pageSize = 1000; let from = 0; const allRows = [];
      while (true) {
        const { data, error } = await supabaseClient.from(TABLES.MASTER).select('*').order('part_number', { ascending: true }).range(from, from + pageSize - 1);
        if (error) throw new Error(error.message);
        const batch = data || []; allRows.push(...batch);
        if (batch.length < pageSize) break;
        from += pageSize;
      }
      return allRows.map((r, i) => mapMasterRow(r, i));
    },
    async saveMasterBarang(formObj) {
      const pn = normalizePartNumber_(formObj.partNumber);
      if (!pn) return { success: false, message: 'Part Number wajib diisi!' };
      const tokens = splitPartNumberTokens_(pn);
      const { data: candidateRows, error: checkErr } = await supabaseClient.from(TABLES.MASTER).select('id, part_number, nama_part, lokasi').ilike('part_number', `%${tokens[0] || pn}%`).limit(20);
      if (checkErr) return { success: false, message: checkErr.message };
      const matched = (candidateRows || []).find(row => normalizePartNumber_(row.part_number) === pn || tokens.some(t => splitPartNumberTokens_(row.part_number).includes(t)));
      if (matched) return { success: false, message: `Part Number sudah terdaftar! (${matched.part_number})` };
      const allUrls = await resolvePhotosForSave_(pn, formObj, []);
      const { error: insErr } = await supabaseClient.from(TABLES.MASTER).insert({
        part_number: pn, nama_part: String(formObj.namaPart || '').trim(), type_unit: String(formObj.typeUnit || 'General / Tools'),
        jenis_part: String(formObj.jenisPart || 'General').trim() || 'General', lokasi: String(formObj.lokasi || '').trim().toUpperCase(),
        satuan: String(formObj.satuan || '').trim(), min_stock: Number(formObj.minStock) || 0, max_stock: Number(formObj.maxStock) || 0,
        dimensi: String(formObj.dimensi || ''), deskripsi: String(formObj.deskripsi || ''), foto_url: serializeFotoList(allUrls),
        stock: Number(formObj.initialStock) || 0, stock_tambang: 0, last_update: new Date().toISOString()
      });
      if (insErr) return { success: false, message: insErr.message };
      return { success: true, message: 'Master Barang berhasil ditambahkan!' };
    },
    async updateMasterBarang(formObj) {
      const originalPn = normalizePartNumber_(formObj.originalPartNumber);
      const newPn = normalizePartNumber_(formObj.partNumber);
      if (!newPn) return { success: false, message: 'Part Number wajib diisi!' };
      const { data: currentCandidates, error: findErr } = await supabaseClient.from(TABLES.MASTER).select('*').ilike('part_number', `%${originalPn}%`).limit(20);
      if (findErr) return { success: false, message: findErr.message };
      const currentRow = (currentCandidates || []).find(row => normalizePartNumber_(row.part_number) === originalPn || splitPartNumberTokens_(row.part_number).includes(originalPn));
      if (!currentRow) return { success: false, message: 'Data barang tidak ditemukan di Master!' };
      const existing = Array.isArray(formObj.existingFotoUrls) ? formObj.existingFotoUrls : parseFotoList(currentRow.foto_url);
      const allUrls = await resolvePhotosForSave_(newPn, formObj, existing);
      const updatedStock = (formObj.stock !== undefined && formObj.stock !== '') ? (Number(formObj.stock) || 0) : (Number(currentRow.stock) || 0);
      const { error: updErr } = await supabaseClient.from(TABLES.MASTER).update({
        part_number: newPn, nama_part: String(formObj.namaPart || '').trim(), type_unit: String(formObj.typeUnit || ''),
        jenis_part: String(formObj.jenisPart || 'General').trim() || 'General', lokasi: String(formObj.lokasi || '').trim().toUpperCase(),
        satuan: String(formObj.satuan || '').trim(), min_stock: Number(formObj.minStock) || 0, max_stock: Number(formObj.maxStock) || 0,
        dimensi: String(formObj.dimensi || ''), deskripsi: String(formObj.deskripsi || ''), foto_url: serializeFotoList(allUrls),
        stock: updatedStock, stock_tambang: Number(currentRow.stock_tambang) || 0, last_update: new Date().toISOString()
      }).eq('id', currentRow.id);
      if (updErr) return { success: false, message: updErr.message };
      return { success: true, message: 'Data barang berhasil diperbarui!' };
    },
    async getDailyStockReport() {
      const masterList = await this.getAllMasterBarang();
      const masterMap = {};
      masterList.forEach(m => { masterMap[m.partNumber.toUpperCase()] = { warehouse: m.stockGudangInduk, pitStop: m.stockTambang, total: m.stock, maxStock: m.maxStock, lokasi: m.lokasi, satuan: m.satuan, typeUnit: m.typeUnit, namaPart: m.namaPart, partNumber: m.partNumber }; });
      const { data: listRows, error } = await supabaseClient.from(TABLES.DAILY_STOCK_LIST).select('*').order('urutan', { ascending: true });
      if (error) throw new Error(error.message);
      const now = new Date(); const shiftInfo = getShiftInfo(now);
      const allItems = (listRows || []).map((r, idx) => {
        const pn = String(r.part_number || '').trim().toUpperCase();
        const m = pn ? (masterMap[pn] || null) : null;
        const warehouse = m ? m.warehouse : 0; const pitStop = m ? m.pitStop : 0; const total = m ? m.total : 0;
        return { row: idx + 1, side: String(r.side || 'LEFT').toUpperCase(), kategori: String(r.kategori || 'GENERAL').toUpperCase(), partNumber: pn || '-', item: r.label_item || (m ? m.namaPart : '-'), warehouse, pitStop, total, isEmpty: total <= 0, isOver: total > 0 && m && m.maxStock > 0 && total > m.maxStock };
      });
      return { tanggal: formatDateDmy(now), shiftName: shiftInfo.shiftName, shiftRange: shiftInfo.shiftRange, allItems };
    },
    async getDashboardData() {
      const masterList = await this.getAllMasterBarang();
      let totalItem = 0, totalStock = 0;
      const reorderList = [], overStockList = [], deadStockList = [], fastMap = {}, slowMap = {};
      const now = new Date(), sixMonthsMs = 180 * 86400000, threeDaysAgo = new Date(now - 3 * 86400000), sevenDaysAgo = new Date(now - 7 * 86400000);
      masterList.forEach(item => {
        const pnKey = item.partNumber.trim().toUpperCase(); if (!pnKey) return;
        totalItem++; totalStock += item.stock;
        const base = { partNumber: item.partNumber, namaPart: item.namaPart, lokasi: item.lokasi, satuan: item.satuan, stock: item.stock, minStock: item.minStock, maxStock: item.maxStock, trxCount: 0, totalMovedQty: 0 };
        fastMap[pnKey] = { ...base }; slowMap[pnKey] = { ...base };
        const alertObj = { partNumber: item.partNumber, lokasi: item.lokasi, stock: item.stock, minStock: item.minStock, maxStock: item.maxStock, lastUpdate: item.lastUpdateRaw ? formatDateDmy(item.lastUpdateRaw) : formatDateDmy(now) };
        if (item.stock <= item.minStock) reorderList.push(alertObj);
        if (item.maxStock > 0 && item.stock > item.maxStock) overStockList.push(alertObj);
        if (item.lastUpdateRaw && (now - new Date(item.lastUpdateRaw)) > sixMonthsMs && item.stock > 0) deadStockList.push(alertObj);
      });
      const { data: recentTrx, error: trxErr } = await supabaseClient.from(TABLES.TRANSAKSI).select('*').order('tanggal_waktu', { ascending: false }).limit(500);
      if (!trxErr && Array.isArray(recentTrx)) {
        recentTrx.forEach(row => {
          const dt = row.tanggal_waktu ? new Date(row.tanggal_waktu) : null;
          const pnKey = String(row.part_number || '').trim().toUpperCase();
          const qty = Math.abs(Number(row.qty_diterima) || Number(row.qty) || 0);
          if (!pnKey) return;
          if (!dt || isNaN(dt.getTime()) || dt >= sevenDaysAgo) {
            if (slowMap[pnKey]) { slowMap[pnKey].trxCount++; slowMap[pnKey].totalMovedQty += qty; }
          }
          if (dt && !isNaN(dt.getTime()) && dt >= threeDaysAgo) {
            if (fastMap[pnKey]) { fastMap[pnKey].trxCount++; fastMap[pnKey].totalMovedQty += qty; }
          }
        });
      }
      const fastMovingList = Object.values(fastMap).filter(m => m.trxCount > 0 || m.totalMovedQty > 0).sort((a, b) => b.totalMovedQty - a.totalMovedQty || b.trxCount - a.trxCount).slice(0, 25);
      const slowMovingList = Object.values(slowMap).filter(m => m.stock > 0).sort((a, b) => a.totalMovedQty - b.totalMovedQty).slice(0, 25);
      return { totalItem, totalStock, reorderCount: reorderList.length, overStockCount: overStockList.length, deadStockCount: deadStockList.length, fastMovingCount: fastMovingList.length, slowMovingCount: slowMovingList.length, reorderList, overStockList, deadStockList, fastMovingList, slowMovingList };
    },
    async submitTransaction(payload) {
      const normalizedPayload = { ...(payload || {}), keterangan: String((payload && payload.keterangan) || '').trim() || (String((payload && payload.tipe) || '').toUpperCase() === 'MUTASI' ? 'stock gudang tambang' : '') };
      const { data, error } = await supabaseClient.rpc('submit_wms_transaction', { p_payload: normalizedPayload });
      if (error) throw new Error(error.message);
      return data;
    },
    async submitStockOpname(payload) {
      const { data, error } = await supabaseClient.rpc('submit_wms_stock_opname', { p_payload: payload });
      if (error) throw new Error(error.message);
      return data;
    },
    async getRecapTransactions(filter) {
      const f = filter || {};
      let query = supabaseClient.from(TABLES.TRANSAKSI).select('*').order('tanggal_waktu', { ascending: false }).limit(500);
      if (f.startDate) query = query.gte('tanggal_waktu', `${String(f.startDate)}T00:00:00+08:00`);
      if (f.endDate) query = query.lte('tanggal_waktu', `${String(f.endDate)}T23:59:59.999+08:00`);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      const kw = String(f.keyword || '').toLowerCase().trim();
      const targetType = normalizeTrxType_(f.tipe);
      return (data || [])
        .filter(r => {
          const rowType = normalizeTrxType_(r.tipe);
          if (targetType && targetType !== 'ALL' && rowType !== targetType) return false;
          if (!kw) return true;
          return [r.no_transaksi, r.part_number, r.nama_part, r.lokasi, r.keterangan_ref, r.keterangan, r.user_nama, r.user].some(v => String(v || '').toLowerCase().includes(kw));
        })
        .map(r => ({
          noTrx: r.no_transaksi, waktu: formatDateTimeDmyHm(r.tanggal_waktu), tipe: r.tipe,
          partNumber: r.part_number, namaPart: r.nama_part, lokasi: r.lokasi,
          qty: Number(r.qty) || 0, qtyDiterima: r.qty_diterima ?? '', selisihTerima: r.selisih_terima ?? '',
          satuan: r.satuan, stockSebelum: Number(r.stock_sebelum) || 0, stockSesudah: Number(r.stock_sesudah) || 0,
          keterangan: r.keterangan_ref || r.keterangan || '', user: r.user_nama || r.user || ''
        }));
    },
    async searchRplCatalog(keyword = '', limit = 500) {
      const kw = String(keyword || '').trim();
      let query = supabaseClient.from(TABLES.RPL_CATALOG || 'rpl_catalog').select('*').order('part_number', { ascending: true }).limit(limit);
      if (kw) query = query.or(`part_number.ilike.%${kw}%,nama_part.ilike.%${kw}%,type_unit.ilike.%${kw}%`);
      const { data, error } = await query;
      if (!error) return Array.isArray(data) ? data : [];
      const master = await this.getAllMasterBarang();
      return master.filter(m => !kw || [m.partNumber, m.namaPart, m.typeUnit].some(v => String(v || '').toLowerCase().includes(kw.toLowerCase()))).map(m => ({
        id: m.id || m.partNumber, part_number: m.partNumber, nama_part: m.namaPart, type_unit: m.typeUnit,
        lokasi_rak: m.lokasi, status_lokasi: 'TRANSIT', stok_induk: m.stockGudangInduk, satuan: m.satuan,
        foto_url: m.fotoUrl, received_at: m.lastUpdateRaw || new Date().toISOString()
      }));
    },
    async submitRplRequest(payload) {
      const p = payload || {};
      const noRequest = String(p.noRequest || `RPL-${Date.now().toString().slice(-6)}`).trim();
      const nowIso = new Date().toISOString();
      const fullRow = {
        no_request: noRequest, requested_by: String(p.requesterNama || p.requestedBy || '').trim(),
        requester_username: String(p.requesterUsername || '').trim(), requester_nama: String(p.requesterNama || '').trim(),
        unit_code: String(p.unitCode || '').trim(), prioritas: String(p.prioritas || 'NORMAL').trim(),
        catatan: String(p.catatan || '').trim(), notes: String(p.catatan || '').trim(),
        items: Array.isArray(p.items) ? p.items : [], status: 'SENT_WA', wa_sent_at: nowIso, created_at: nowIso
      };
      const { data, error } = await supabaseClient.from(TABLES.RPL_REQUESTS || 'rpl_requests').insert(fullRow).select().single();
      if (!error) return { ...(data || {}), success: true, noRequest };
      saveLocalRplRequest_(fullRow);
      return { ...fullRow, success: true, noRequest, offlineFallback: true };
    },
    async getRplRequests(limit = 30) {
      const localRows = readLocalRplRequests_();
      const { data, error } = await supabaseClient.from(TABLES.RPL_REQUESTS || 'rpl_requests').select('*').order('created_at', { ascending: false }).limit(limit);
      if (error) return localRows.slice(0, limit);
      const dbRows = Array.isArray(data) ? data : [];
      return [...dbRows, ...localRows].slice(0, limit);
    }
  };
})();
