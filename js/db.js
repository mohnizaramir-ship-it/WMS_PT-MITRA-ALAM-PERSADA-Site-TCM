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
          throw new Error(`Konfigurasi APP_CONFIG belum termuat (memanggil ${String(prop)}). Pastikan js/config.js ada dan dimuat sebelum js/db.js.`);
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
          throw new Error(`Supabase JS SDK belum termuat (memanggil ${String(prop)}). Periksa koneksi atau tag <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>.`);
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
    TRANSAKSI: 'transaksi'
  };
  const USERS_TABLE = TABLES.USERS || 'app_users';
  const BUCKET_FOTO = cfg.STORAGE_BUCKET_FOTO || 'foto-sparepart';
  const DS_CFG = cfg.DAILY_STOCK || {
    SHIFT_1_START_HOUR: 7,
    SHIFT_1_END_HOUR: 19,
    SHEET_LABEL: 'Daily_Stock_List'
  };

  function normalizePartNumber_(raw) {
    return String(raw || '').trim().toUpperCase();
  }

  function splitPartNumberTokens_(raw) {
    return String(raw || '')
      .toUpperCase()
      .split(/[\/,|]+/)
      .map(t => t.trim())
      .filter(Boolean);
  }

  function formatDateYmd(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  }

  function formatDateDmy(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(d);
  }

  function formatDateTimeDmyHm(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return '';
    const datePart = formatDateDmy(d);
    const timePart = new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(d);
    return `${datePart} ${timePart}`;
  }

  function getShiftInfo(nowDate = new Date()) {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: TZ,
      hour: 'numeric',
      hour12: false
    }).format(nowDate);
    const hour = Number(hourStr) || 0;
    if (hour >= DS_CFG.SHIFT_1_START_HOUR && hour < DS_CFG.SHIFT_1_END_HOUR) {
      return { shiftName: 'SHIFT 1', shiftRange: '07:00 - 19:00' };
    }
    return { shiftName: 'SHIFT 2', shiftRange: '19:00 - 07:00' };
  }

  function parseFotoList(rawFotoUrl) {
    if (!rawFotoUrl) return [];
    if (Array.isArray(rawFotoUrl)) {
      return rawFotoUrl.map(u => String(u || '').trim()).filter(Boolean);
    }
    const str = String(rawFotoUrl).trim();
    if (!str) return [];

    if (str.startsWith('[')) {
      try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) {
          return parsed.map(u => String(u || '').trim()).filter(Boolean);
        }
      } catch (e) {}
    }

    if (str.includes('\n') || str.includes(',')) {
      const parts = str.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
      if (parts.length > 1) return parts;
    }

    return [str];
  }

  function serializeFotoList(urlList) {
    const cleanList = (Array.isArray(urlList) ? urlList : [])
      .map(u => String(u || '').trim())
      .filter(Boolean);
    if (cleanList.length === 0) return '';
    if (cleanList.length === 1) return cleanList[0];
    return JSON.stringify(cleanList);
  }

  function normalizeStatus_(value) {
    return String(value || '').trim().toUpperCase() === 'RPL' ? 'RPL' : 'STOCK';
  }

  // Pesan jika kolom status_barang belum dibuat di Supabase
  const SQL_HINT_ = 'Kolom status_barang belum ada di database. Jalankan file update_status_barang.sql di Supabase (SQL Editor) terlebih dahulu.';

  function mapMasterRow(row, idx = 0) {
    const stock = Number(row.stock) || 0;
    const stockTambang = Number(row.stock_tambang) || 0;
    const stockGudangInduk = Math.max(0, stock - stockTambang);
    const fotoUrls = parseFotoList(row.foto_url);
    return {
      id: row.id,
      row: idx + 2,
      statusBarang: normalizeStatus_(row.status_barang),
      partNumber: String(row.part_number || ''),
      namaPart: String(row.nama_part || ''),
      typeUnit: String(row.type_unit || 'General / Tools'),
      jenisPart: String(row.jenis_part || 'General'),
      lokasi: String(row.lokasi || ''),
      satuan: String(row.satuan || ''),
      minStock: Number(row.min_stock) || 0,
      maxStock: Number(row.max_stock) || 0,
      dimensi: String(row.dimensi || ''),
      deskripsi: String(row.deskripsi || ''),
      fotoUrl: fotoUrls[0] || '',
      fotoUrls,
      stock,
      stockTambang,
      stockGudangInduk,
      lastUpdate: row.last_update ? formatDateYmd(row.last_update) : '',
      lastUpdateRaw: row.last_update || null
    };
  }

  async function uploadFotoSparepart(partNumber, fotoBase64, fotoName, indexSuffix = 0) {
    if (!fotoBase64) return '';
    const base64Clean = fotoBase64.includes('base64,')
      ? fotoBase64.split('base64,')[1]
      : fotoBase64;
    const mimeMatch = fotoBase64.match(/^data:(.*?);base64,/);
    const contentType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

    const binaryStr = atob(base64Clean);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    const safePn = String(partNumber || 'PART').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeFile = String(fotoName || `foto_${indexSuffix + 1}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = `${safePn}/${Date.now()}_${indexSuffix}_${safeFile}`;

    const { error: uploadErr } = await supabaseClient.storage
      .from(BUCKET_FOTO)
      .upload(filePath, bytes, { contentType, upsert: false });

    if (uploadErr) {
      throw new Error('Gagal upload foto sparepart: ' + uploadErr.message);
    }

    const { data: pubData } = supabaseClient.storage
      .from(BUCKET_FOTO)
      .getPublicUrl(filePath);

    return (pubData && pubData.publicUrl) || '';
  }

  async function resolvePhotosForSave_(partNumber, formObj, existingUrls = []) {
    const keptUrls = Array.isArray(formObj.existingFotoUrls)
      ? formObj.existingFotoUrls.map(u => String(u || '').trim()).filter(Boolean)
      : existingUrls;

    const photosInput = Array.isArray(formObj.fotoList) && formObj.fotoList.length > 0
      ? formObj.fotoList
      : (formObj.fotoBase64 ? [{ base64: formObj.fotoBase64, name: formObj.fotoName || 'foto.jpg' }] : []);

    const uploadedUrls = [];
    for (let i = 0; i < photosInput.length; i++) {
      const p = photosInput[i];
      if (!p || !p.base64) continue;
      const url = await uploadFotoSparepart(partNumber, p.base64, p.name || `foto_${i + 1}.jpg`, i);
      if (url) uploadedUrls.push(url);
    }

    return [...keptUrls, ...uploadedUrls];
  }

  window.WmsDb = {
    async loginUser(username, password) {
      const u = String(username || '').trim();
      const p = String(password || '').trim();

      const { data, error } = await supabaseClient.rpc('wms_login_user', {
        p_username: u,
        p_password: p
      });

      if (error) throw new Error(error.message);
      if (!data || typeof data !== 'object') {
        return { success: false, message: 'Respon login tidak valid.' };
      }
      return data;
    },

    // ===== Foto akun (tabel terpisah app_user_foto) =====
    async getUserPhotos(username) {
      let query = supabaseClient.from('app_user_foto').select('username, foto');
      if (username) query = query.eq('username', String(username).trim().toLowerCase());
      const { data, error } = await query;
      if (error) return {}; // tabel belum dibuat: aplikasi tetap jalan tanpa foto
      const map = {};
      (data || []).forEach(r => { map[r.username] = r.foto; });
      return map;
    },

    async saveUserPhoto(username, foto) {
      const { error } = await supabaseClient.from('app_user_foto').upsert({
        username: String(username || '').trim().toLowerCase(),
        foto,
        updated_at: new Date().toISOString()
      });
      if (error) throw new Error('Foto belum tersimpan. Pastikan update_foto_akun.sql sudah dijalankan. (' + error.message + ')');
    },

    async deleteUserPhoto(username) {
      await supabaseClient.from('app_user_foto').delete().eq('username', String(username || '').trim().toLowerCase());
    },

    async getAccountSettings() {
      const { data, error } = await supabaseClient
        .from(USERS_TABLE)
        .select('id, nama, username, role, created_at')
        .order('nama', { ascending: true });

      if (error) throw new Error(`Gagal memuat ${USERS_TABLE}: ` + error.message);

      return (data || []).map(r => ({
        id: r.id ?? r.user_id ?? null,
        nama: r.nama || r.full_name || r.name || r.username || '',
        username: r.username || r.email || '',
        role: String(r.role || 'ADMIN').trim().toUpperCase()
      }));
    },

    async saveAccountSetting(payload) {
      const p = payload || {};
      const id = p.id || null;
      const username = String(p.username || '').trim();
      const nama = String(p.nama || username).trim();
      const role = String(p.role || 'ADMIN').trim().toUpperCase();
      const password = String(p.password || '');

      if (!username || !role) {
        return { success: false, message: 'Username dan role wajib diisi.' };
      }

      const { data, error } = await supabaseClient.rpc('wms_upsert_user', {
        p_id: id,
        p_nama: nama,
        p_username: username,
        p_password: password || null,
        p_role: role
      });

      if (error) throw new Error(`Gagal menyimpan ke ${USERS_TABLE}: ` + error.message);
      return data || { success: true, message: 'Akun & role tersimpan di Supabase.' };
    },

    async deleteAccountSetting(payload) {
      const p = payload || {};
      const id = p.id || null;
      const username = String(p.username || '').trim();

      if (!username && !id) {
        return { success: false, message: 'Username/ID akun tidak valid.' };
      }

      const { data, error } = await supabaseClient.rpc('wms_delete_user', {
        p_id: id,
        p_username: username || null
      });

      if (error) throw new Error(`Gagal menghapus dari ${USERS_TABLE}: ` + error.message);
      return data || { success: true, message: 'Akun dihapus dari Supabase.' };
    },

    async getAllMasterBarang() {
      const pageSize = 1000;
      let from = 0;
      const allRows = [];

      while (true) {
        const { data, error } = await supabaseClient
          .from(TABLES.MASTER)
          .select('*')
          .order('part_number', { ascending: true })
          .range(from, from + pageSize - 1);

        if (error) throw new Error(error.message);
        const batch = data || [];
        allRows.push(...batch);
        if (batch.length < pageSize) break;
        from += pageSize;
      }

      return allRows.map((r, i) => mapMasterRow(r, i));
    },

    async getRplCatalog() {
      const list = await this.getAllMasterBarang();
      return list.map(item => ({
        ...item,
        stockAvailable: Math.max(0, Number(item.stock) || 0)
      }));
    },

    async saveMasterBarang(formObj) {
      const pn = normalizePartNumber_(formObj.partNumber);
      if (!pn) return { success: false, message: 'Part Number wajib diisi!' };

      const inputTokens = splitPartNumberTokens_(pn);
      const tokensToCheck = inputTokens.length > 0 ? inputTokens : [pn];

      const { data: candidateRows, error: checkErr } = await supabaseClient
        .from(TABLES.MASTER)
        .select('id, part_number, nama_part, lokasi')
        .ilike('part_number', `%${tokensToCheck[0]}%`)
        .limit(20);

      if (checkErr) return { success: false, message: checkErr.message };

      const matchedRow = (candidateRows || []).find(row => {
        const rowNorm = normalizePartNumber_(row.part_number);
        if (rowNorm === pn) return true;
        const rowTokens = splitPartNumberTokens_(row.part_number);
        return tokensToCheck.some(t => rowTokens.includes(t));
      });

      if (matchedRow) {
        return {
          success: false,
          message: `Part Number sudah terdaftar! (${matchedRow.part_number} - ${matchedRow.nama_part || '-'})`
        };
      }

      const allUrls = await resolvePhotosForSave_(pn, formObj, []);
      const fotoUrlSerialized = serializeFotoList(allUrls);

      const nowIso = new Date().toISOString();
      const { error: insErr } = await supabaseClient
        .from(TABLES.MASTER)
        .insert({
          ...(normalizeStatus_(formObj.statusBarang) === 'RPL' ? { status_barang: 'RPL' } : {}),
          part_number: pn,
          nama_part: String(formObj.namaPart || '').trim(),
          type_unit: String(formObj.typeUnit || 'General / Tools'),
          jenis_part: String(formObj.jenisPart || 'General').trim() || 'General',
          lokasi: String(formObj.lokasi || '').trim().toUpperCase(),
          satuan: String(formObj.satuan || '').trim(),
          min_stock: Number(formObj.minStock) || 0,
          max_stock: Number(formObj.maxStock) || 0,
          dimensi: String(formObj.dimensi || ''),
          deskripsi: String(formObj.deskripsi || ''),
          foto_url: fotoUrlSerialized,
          stock: Number(formObj.initialStock) || 0,
          stock_tambang: 0,
          last_update: nowIso
        });

      if (insErr) return { success: false, message: /status_barang/.test(insErr.message) ? SQL_HINT_ : insErr.message };
      return { success: true, message: 'Master Barang berhasil ditambahkan!' };
    },

    async updateMasterBarang(formObj) {
      const originalPn = normalizePartNumber_(formObj.originalPartNumber);
      const newPn = normalizePartNumber_(formObj.partNumber);
      if (!newPn) return { success: false, message: 'Part Number wajib diisi!' };

      const { data: currentCandidates, error: findErr } = await supabaseClient
        .from(TABLES.MASTER)
        .select('*')
        .ilike('part_number', `%${originalPn}%`)
        .limit(20);

      if (findErr) return { success: false, message: findErr.message };

      const currentRow = (currentCandidates || []).find(row => {
        const rowNorm = normalizePartNumber_(row.part_number);
        if (rowNorm === originalPn) return true;
        return splitPartNumberTokens_(row.part_number).includes(originalPn);
      });

      if (!currentRow) return { success: false, message: 'Data barang tidak ditemukan di Master!' };

      if (newPn !== normalizePartNumber_(currentRow.part_number)) {
        const newTokens = splitPartNumberTokens_(newPn);
        const checkKey = newTokens[0] || newPn;

        const { data: dupCandidates, error: dupErr } = await supabaseClient
          .from(TABLES.MASTER)
          .select('id, part_number, nama_part')
          .neq('id', currentRow.id)
          .ilike('part_number', `%${checkKey}%`)
          .limit(20);

        if (dupErr) return { success: false, message: dupErr.message };

        const dupRow = (dupCandidates || []).find(row => {
          const rowNorm = normalizePartNumber_(row.part_number);
          if (rowNorm === newPn) return true;
          const rowTokens = splitPartNumberTokens_(row.part_number);
          return newTokens.some(t => rowTokens.includes(t));
        });

        if (dupRow) {
          return { success: false, message: `Part Number ${newPn} sudah digunakan barang lain! (${dupRow.part_number})` };
        }
      }

      const defaultExisting = Array.isArray(formObj.existingFotoUrls)
        ? formObj.existingFotoUrls
        : parseFotoList(currentRow.foto_url);

      const allUrls = await resolvePhotosForSave_(newPn, formObj, defaultExisting);
      const fotoUrlSerialized = serializeFotoList(allUrls);

      const updatedStock = (formObj.stock !== undefined && formObj.stock !== '')
        ? (Number(formObj.stock) || 0)
        : (Number(currentRow.stock) || 0);

      const { error: updErr } = await supabaseClient
        .from(TABLES.MASTER)
        .update({
          // hanya dikirim bila status berubah
          ...(formObj.statusBarang && normalizeStatus_(formObj.statusBarang) !== normalizeStatus_(currentRow.status_barang)
            ? { status_barang: normalizeStatus_(formObj.statusBarang) } : {}),
          part_number: newPn,
          nama_part: String(formObj.namaPart || '').trim(),
          type_unit: String(formObj.typeUnit || ''),
          jenis_part: String(formObj.jenisPart || 'General').trim() || 'General',
          lokasi: String(formObj.lokasi || '').trim().toUpperCase(),
          satuan: String(formObj.satuan || '').trim(),
          min_stock: Number(formObj.minStock) || 0,
          max_stock: Number(formObj.maxStock) || 0,
          dimensi: String(formObj.dimensi || ''),
          deskripsi: String(formObj.deskripsi || ''),
          foto_url: fotoUrlSerialized,
          stock: updatedStock,
          stock_tambang: Number(currentRow.stock_tambang) || 0,
          last_update: new Date().toISOString()
        })
        .eq('id', currentRow.id);

      if (updErr) return { success: false, message: /status_barang/.test(updErr.message) ? SQL_HINT_ : updErr.message };
      return { success: true, message: 'Data barang berhasil diperbarui!' };
    },

    async getDailyStockReport() {
      const masterList = await this.getAllMasterBarang();
      const masterMap = {};
      masterList.forEach(m => {
        masterMap[m.partNumber.toUpperCase()] = {
          partNumber: m.partNumber,
          namaPart: m.namaPart,
          typeUnit: m.typeUnit,
          jenisPart: m.jenisPart,
          lokasi: m.lokasi,
          satuan: m.satuan,
          minStock: m.minStock,
          maxStock: m.maxStock,
          warehouse: m.stockGudangInduk,
          pitStop: m.stockTambang,
          total: m.stock
        };
      });

      const { data: listRows, error } = await supabaseClient
        .from(TABLES.DAILY_STOCK_LIST)
        .select('*')
        .order('urutan', { ascending: true });

      if (error) throw new Error(error.message);

      const now = new Date();
      const tanggalDash = formatDateDmy(now).replace(/\//g, '-');
      const tanggalSlash = formatDateDmy(now);
      const shiftInfo = getShiftInfo(now);
      const autoBanner = `DAILY STOK ${tanggalDash} ${shiftInfo.shiftName} (${shiftInfo.shiftRange})`;

      const leftRaw = [];
      const rightRaw = [];

      (listRows || []).forEach((r, idx) => {
        const side = String(r.side || 'LEFT').toUpperCase();
        const kat = String(r.kategori || 'GENERAL').trim().toUpperCase();
        const pn = String(r.part_number || '').trim().toUpperCase();
        const label = String(r.label_item || '').trim();
        if (!pn && !label) return;

        if (side === 'RIGHT') {
          const matchedPn = masterMap[pn] ? pn : (masterMap[label.toUpperCase()] ? label.toUpperCase() : '');
          rightRaw.push({ row: idx + 1, side: 'RIGHT', kategori: kat, partNumber: matchedPn, labelItem: label });
        } else {
          leftRaw.push({ row: idx + 1, side: 'LEFT', kategori: kat, partNumber: pn, labelItem: label });
        }
      });

      function enrichDailyRow(cfg) {
        const m = cfg.partNumber ? (masterMap[cfg.partNumber] || null) : null;
        const warehouse = m ? m.warehouse : 0;
        const pitStop = m ? m.pitStop : 0;
        const total = m ? m.total : 0;
        const maxStock = m ? m.maxStock : 0;
        const isEmpty = total <= 0;
        const isOver = !isEmpty && maxStock > 0 && total > maxStock;

        return {
          row: cfg.row,
          side: cfg.side,
          kategori: cfg.kategori,
          partNumber: m ? m.partNumber : (cfg.partNumber || '-'),
          item: cfg.labelItem || (m ? m.namaPart : '-'),
          unit: m ? m.typeUnit : '-',
          lokasi: m ? m.lokasi : '-',
          satuan: m ? m.satuan : '',
          warehouse,
          pitStop,
          total,
          maxStock,
          isEmpty,
          isOver,
          statusLabel: isEmpty ? 'KOSONG' : (isOver ? 'OVER STOCK' : 'NORMAL'),
          foundInMaster: Boolean(m)
        };
      }

      const leftItems = leftRaw.map(enrichDailyRow);
      const rightItems = rightRaw.map(enrichDailyRow);
      const allItems = [...leftItems, ...rightItems];

      return {
        tanggal: tanggalSlash,
        shiftName: shiftInfo.shiftName,
        shiftRange: shiftInfo.shiftRange,
        bannerTitle: autoBanner,
        sheetName: DS_CFG.SHEET_LABEL,
        summary: {
          totalItem: allItems.length,
          totalWarehouse: allItems.reduce((s, x) => s + x.warehouse, 0),
          totalPitStop: allItems.reduce((s, x) => s + x.pitStop, 0),
          totalAll: allItems.reduce((s, x) => s + x.total, 0),
          emptyCount: allItems.filter(x => x.isEmpty).length,
          overCount: allItems.filter(x => x.isOver).length
        },
        leftItems,
        rightItems,
        allItems
      };
    },

    async getDashboardData() {
      const masterList = (await this.getAllMasterBarang()).filter(m => m.statusBarang !== 'RPL');
      let totalItem = 0;
      let totalStock = 0;
      const reorderList = [];
      const overStockList = [];
      const deadStockList = [];
      const fastMap = {};
      const slowMap = {};

      const now = new Date();
      const sixMonthsMs = 180 * 24 * 60 * 60 * 1000;
      const threeDaysAgo = new Date(now.getTime() - (3 * 24 * 60 * 60 * 1000));
      const sevenDaysAgo = new Date(now.getTime() - (7 * 24 * 60 * 60 * 1000));

      masterList.forEach(item => {
        const pnKey = item.partNumber.trim().toUpperCase();
        if (!pnKey) return;
        totalItem++;
        totalStock += item.stock;

        const baseMove = {
          partNumber: item.partNumber,
          namaPart: item.namaPart,
          typeUnit: item.typeUnit,
          lokasi: item.lokasi,
          satuan: item.satuan,
          stock: item.stock,
          minStock: item.minStock,
          maxStock: item.maxStock,
          trxCount: 0,
          totalMovedQty: 0
        };

        fastMap[pnKey] = { ...baseMove };
        slowMap[pnKey] = { ...baseMove };

        const alertObj = {
          partNumber: item.partNumber,
          namaPart: item.namaPart,
          typeUnit: item.typeUnit,
          lokasi: item.lokasi,
          satuan: item.satuan,
          stock: item.stock,
          minStock: item.minStock,
          maxStock: item.maxStock,
          statusAlert: '',
          lastUpdate: item.lastUpdateRaw ? formatDateDmy(item.lastUpdateRaw) : formatDateDmy(now)
        };

        if (item.stock <= item.minStock) {
          reorderList.push({ ...alertObj, statusAlert: 'PERLU ORDER (<= MIN)' });
        }
        if (item.maxStock > 0 && item.stock > item.maxStock) {
          overStockList.push({ ...alertObj, statusAlert: 'OVER STOCK (> MAX)' });
        }
        if (item.lastUpdateRaw && (now - new Date(item.lastUpdateRaw)) > sixMonthsMs && item.stock > 0) {
          deadStockList.push({ ...alertObj, statusAlert: 'DEAD STOCK (> 6 BLN)' });
        }
      });

      const { data: recentTrx, error: trxErr } = await supabaseClient
        .from(TABLES.TRANSAKSI)
        .select('tanggal_waktu, part_number, qty, qty_diterima')
        .gte('tanggal_waktu', sevenDaysAgo.toISOString());

      if (!trxErr && Array.isArray(recentTrx)) {
        recentTrx.forEach(row => {
          const trxDate = row.tanggal_waktu ? new Date(row.tanggal_waktu) : null;
          if (!trxDate || isNaN(trxDate.getTime())) return;
          const pnKey = String(row.part_number || '').trim().toUpperCase();
          const qtyEfektif = Math.abs(Number(row.qty_diterima) || Number(row.qty) || 0);

          if (trxDate >= sevenDaysAgo && slowMap[pnKey]) {
            slowMap[pnKey].trxCount += 1;
            slowMap[pnKey].totalMovedQty += qtyEfektif;
          }
          if (trxDate >= threeDaysAgo && fastMap[pnKey]) {
            fastMap[pnKey].trxCount += 1;
            fastMap[pnKey].totalMovedQty += qtyEfektif;
          }
        });
      }

      const fastMovingList = Object.values(fastMap)
        .filter(m => m.totalMovedQty > 0)
        .sort((a, b) => b.totalMovedQty - a.totalMovedQty || b.trxCount - a.trxCount)
        .slice(0, 15);

      const slowMovingList = Object.values(slowMap)
        .filter(m => m.stock > 0)
        .sort((a, b) => a.totalMovedQty - b.totalMovedQty || a.trxCount - b.trxCount)
        .slice(0, 15);

      return {
        totalItem,
        totalStock,
        reorderCount: reorderList.length,
        overStockCount: overStockList.length,
        deadStockCount: deadStockList.length,
        fastMovingCount: fastMovingList.length,
        slowMovingCount: slowMovingList.length,
        reorderList,
        overStockList,
        deadStockList,
        fastMovingList,
        slowMovingList
      };
    },

    async submitTransaction(payload) {
      const normalizedPayload = {
        ...(payload || {}),
        keterangan: String((payload && payload.keterangan) || '').trim() ||
          (String((payload && payload.tipe) || '').toUpperCase() === 'MUTASI' ? 'stock gudang tambang' : '')
      };

      const { data, error } = await supabaseClient.rpc('submit_wms_transaction', {
        p_payload: normalizedPayload
      });
      if (error) throw new Error(error.message);
      return data;
    },

    async submitRplRequest(payload) {
      const p = payload || {};
      const items = Array.isArray(p.items) ? p.items : [];
      if (items.length === 0) {
        return { success: false, message: 'Keranjang RPL masih kosong.' };
      }
      return this.submitTransaction({
        tipe: 'RPL_REQUEST',
        source: 'RPL_PORTAL',
        kepada: String(p.unit || p.kepada || 'Gudang Site TCM').trim(),
        unit: String(p.unit || '').trim(),
        noLambung: String(p.noLambung || p.unit || '').trim(),
        karyawan: String(p.mekanik || p.karyawan || '').trim(),
        keterangan: String(p.keterangan || '[RPL] Permintaan sparepart').trim(),
        user: String(p.user || 'RPL').trim(),
        items: items.map(it => ({
          partNumber: it.partNumber,
          namaPart: it.namaPart,
          lokasi: it.lokasi || '-',
          satuan: it.satuan || 'Pcs',
          qty: Math.max(1, Number(it.qty) || 1),
          qtyDiterima: 0,
          selisihManual: '',
          keteranganItem: String(p.keterangan || '[RPL] Permintaan sparepart').trim()
        }))
      });
    },

    async submitStockOpname(payload) {
      const { data, error } = await supabaseClient.rpc('submit_wms_stock_opname', {
        p_payload: payload
      });
      if (error) throw new Error(error.message);
      return data;
    },

    async getRecapTransactions(filter) {
      const f = filter || {};
      const todayStr = formatDateYmd(new Date());
      const startDate = String(f.startDate || todayStr);
      const endDate = String(f.endDate || todayStr);

      const startIso = `${startDate}T00:00:00+08:00`;
      const endIso = `${endDate}T23:59:59.999+08:00`;

      let query = supabaseClient
        .from(TABLES.TRANSAKSI)
        .select('*')
        .gte('tanggal_waktu', startIso)
        .lte('tanggal_waktu', endIso)
        .order('tanggal_waktu', { ascending: false });

      const tipeFilter = String(f.tipe || 'ALL').trim();
      if (tipeFilter !== 'ALL') {
        query = query.eq('tipe', tipeFilter);
      }

      const { data, error } = await query;
      if (error) throw new Error(error.message);

      const kw = String(f.keyword || '').toLowerCase().trim();
      const rows = (data || []).filter(r => {
        if (!kw) return true;
        return [
          r.no_transaksi,
          r.part_number,
          r.nama_part,
          r.lokasi,
          r.no_lambung,
          r.unit,
          r.keterangan_ref,
          r.user_nama
        ].some(val => String(val || '').toLowerCase().includes(kw));
      });

      return rows.map(r => {
        const ketVal = String(r.keterangan_ref || '');
        const cleanKet = String(r.tipe || '').toUpperCase() === 'MUTASI' && ketVal.toLowerCase() === 'general/tool'
          ? 'stock gudang tambang'
          : ketVal;

        return {
          noTrx: r.no_transaksi,
          statusBarang: r.status_barang || '',
          waktu: formatDateTimeDmyHm(r.tanggal_waktu),
          tipe: r.tipe,
          partNumber: r.part_number,
          namaPart: r.nama_part,
          lokasi: r.lokasi,
          noLambung: r.no_lambung || r.unit || '',
          unit: r.unit || r.no_lambung || '',
          qty: Number(r.qty) || 0,
          qtyDiterima: r.qty_diterima === null || r.qty_diterima === undefined ? '' : (Number(r.qty_diterima) || 0),
          selisihTerima: r.selisih_terima === null || r.selisih_terima === undefined ? '' : r.selisih_terima,
          satuan: r.satuan,
          stockSebelum: Number(r.stock_sebelum) || 0,
          stockSesudah: Number(r.stock_sesudah) || 0,
          keterangan: cleanKet,
          user: r.user_nama || ''
        };
      });
    }
  };
})();