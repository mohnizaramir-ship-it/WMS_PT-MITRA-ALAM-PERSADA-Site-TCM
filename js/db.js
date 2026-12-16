// ============================================================================
// LAPISAN AKSES DATA SUPABASE (js/db.js)
// ============================================================================
(function initWmsDb() {
  const { createClient } = window.supabase || {};
  if (!createClient) {
    console.error('Supabase JS SDK belum dimuat.');
    return;
  }

  const supabaseClient = createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_ANON_KEY);

  function formatDateYmd(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: APP_CONFIG.TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  }

  function formatDateDmy(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: APP_CONFIG.TIMEZONE,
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
      timeZone: APP_CONFIG.TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(d);
    return `${datePart} ${timePart}`;
  }

  function getShiftInfo(nowDate = new Date()) {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: APP_CONFIG.TIMEZONE,
      hour: 'numeric',
      hour12: false
    }).format(nowDate);
    const hour = Number(hourStr) || 0;
    if (hour >= APP_CONFIG.DAILY_STOCK.SHIFT_1_START_HOUR && hour < APP_CONFIG.DAILY_STOCK.SHIFT_1_END_HOUR) {
      return { shiftName: 'SHIFT 1', shiftRange: '07:00 - 19:00' };
    }
    return { shiftName: 'SHIFT 2', shiftRange: '19:00 - 07:00' };
  }

  function mapMasterRow(row, idx = 0) {
    const stock = Number(row.stock) || 0;
    const stockTambang = Number(row.stock_tambang) || 0;
    const stockGudangInduk = Math.max(0, stock - stockTambang);
    return {
      id: row.id,
      row: idx + 2,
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
      fotoUrl: String(row.foto_url || ''),
      stock,
      stockTambang,
      stockGudangInduk,
      lastUpdate: row.last_update ? formatDateYmd(row.last_update) : '',
      lastUpdateRaw: row.last_update || null
    };
  }

  async function uploadFotoSparepart(partNumber, fotoBase64, fotoName) {
    if (!fotoBase64 || !fotoName) return '';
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
    const safeFile = String(fotoName || 'foto.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = `${safePn}/${Date.now()}_${safeFile}`;

    const { error: uploadErr } = await supabaseClient.storage
      .from(APP_CONFIG.STORAGE_BUCKET_FOTO)
      .upload(filePath, bytes, { contentType, upsert: false });

    if (uploadErr) {
      throw new Error('Gagal upload foto sparepart: ' + uploadErr.message);
    }

    const { data: pubData } = supabaseClient.storage
      .from(APP_CONFIG.STORAGE_BUCKET_FOTO)
      .getPublicUrl(filePath);

    return (pubData && pubData.publicUrl) || '';
  }

  window.WmsDb = {
    async loginUser(username, password) {
      const u = String(username || '').trim();
      const p = String(password || '').trim();
      const { data, error } = await supabaseClient
        .from(APP_CONFIG.TABLES.USERS)
        .select('username, password, nama, role')
        .eq('username', u)
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!data || String(data.password).trim() !== p) {
        return { success: false, message: 'Username atau Password salah!' };
      }

      return {
        success: true,
        user: {
          username: String(data.username).trim(),
          nama: String(data.nama).trim(),
          role: String(data.role || 'ADMIN').trim()
        }
      };
    },

    async getAllMasterBarang() {
      const { data, error } = await supabaseClient
        .from(APP_CONFIG.TABLES.MASTER)
        .select('*')
        .order('part_number', { ascending: true });

      if (error) throw new Error(error.message);
      return (data || []).map((r, i) => mapMasterRow(r, i));
    },

    async saveMasterBarang(formObj) {
      const pn = String(formObj.partNumber || '').trim().toUpperCase();
      if (!pn) return { success: false, message: 'Part Number wajib diisi!' };

      const { data: existing, error: checkErr } = await supabaseClient
        .from(APP_CONFIG.TABLES.MASTER)
        .select('id')
        .ilike('part_number', pn)
        .maybeSingle();

      if (checkErr) return { success: false, message: checkErr.message };
      if (existing) return { success: false, message: 'Part Number sudah terdaftar!' };

      let fotoUrl = '';
      if (formObj.fotoBase64 && formObj.fotoName) {
        fotoUrl = await uploadFotoSparepart(pn, formObj.fotoBase64, formObj.fotoName);
      }

      const nowIso = new Date().toISOString();
      const { error: insErr } = await supabaseClient
        .from(APP_CONFIG.TABLES.MASTER)
        .insert({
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
          foto_url: fotoUrl,
          stock: Number(formObj.initialStock) || 0,
          stock_tambang: 0,
          last_update: nowIso
        });

      if (insErr) return { success: false, message: insErr.message };
      return { success: true, message: 'Master Barang berhasil ditambahkan!' };
    },

    async updateMasterBarang(formObj) {
      const originalPn = String(formObj.originalPartNumber || '').trim().toUpperCase();
      const newPn = String(formObj.partNumber || '').trim().toUpperCase();
      if (!newPn) return { success: false, message: 'Part Number wajib diisi!' };

      const { data: currentRow, error: findErr } = await supabaseClient
        .from(APP_CONFIG.TABLES.MASTER)
        .select('*')
        .ilike('part_number', originalPn)
        .maybeSingle();

      if (findErr) return { success: false, message: findErr.message };
      if (!currentRow) return { success: false, message: 'Data barang tidak ditemukan di Master!' };

      if (newPn !== originalPn) {
        const { data: dupRow } = await supabaseClient
          .from(APP_CONFIG.TABLES.MASTER)
          .select('id')
          .ilike('part_number', newPn)
          .neq('id', currentRow.id)
          .maybeSingle();

        if (dupRow) {
          return { success: false, message: `Part Number ${newPn} sudah digunakan barang lain!` };
        }
      }

      let fotoUrl = String(currentRow.foto_url || '');
      if (formObj.fotoBase64 && formObj.fotoName) {
        fotoUrl = await uploadFotoSparepart(newPn, formObj.fotoBase64, formObj.fotoName);
      }

      const updatedStock = (formObj.stock !== undefined && formObj.stock !== '')
        ? (Number(formObj.stock) || 0)
        : (Number(currentRow.stock) || 0);

      const { error: updErr } = await supabaseClient
        .from(APP_CONFIG.TABLES.MASTER)
        .update({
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
          foto_url: fotoUrl,
          stock: updatedStock,
          stock_tambang: Number(currentRow.stock_tambang) || 0,
          last_update: new Date().toISOString()
        })
        .eq('id', currentRow.id);

      if (updErr) return { success: false, message: updErr.message };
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
        .from(APP_CONFIG.TABLES.DAILY_STOCK_LIST)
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
        sheetName: APP_CONFIG.DAILY_STOCK.SHEET_LABEL,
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
      const masterList = await this.getAllMasterBarang();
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

// ============================================================================
// LAPISAN AKSES DATA SUPABASE (js/db.js)
// ============================================================================
(function initWmsDb() {
  const { createClient } = window.supabase || {};
  if (!createClient) {
    console.error('Supabase JS SDK belum dimuat.');
    return;
  }

  const supabaseClient = createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_ANON_KEY);

  function formatDateYmd(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: APP_CONFIG.TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  }

  function formatDateDmy(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: APP_CONFIG.TIMEZONE,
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
      timeZone: APP_CONFIG.TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(d);
    return `${datePart} ${timePart}`;
  }

  function getShiftInfo(nowDate = new Date()) {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: APP_CONFIG.TIMEZONE,
      hour: 'numeric',
      hour12: false
    }).format(nowDate);
    const hour = Number(hourStr) || 0;
    if (hour >= APP_CONFIG.DAILY_STOCK.SHIFT_1_START_HOUR && hour < APP_CONFIG.DAILY_STOCK.SHIFT_1_END_HOUR) {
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

  function mapMasterRow(row, idx = 0) {
    const stock = Number(row.stock) || 0;
    const stockTambang = Number(row.stock_tambang) || 0;
    const stockGudangInduk = Math.max(0, stock - stockTambang);
    const fotoUrls = parseFotoList(row.foto_url);
    return {
      id: row.id,
      row: idx + 2,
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
      .from(APP_CONFIG.STORAGE_BUCKET_FOTO)
      .upload(filePath, bytes, { contentType, upsert: false });

    if (uploadErr) {
      throw new Error('Gagal upload foto sparepart: ' + uploadErr.message);
    }

    const { data: pubData } = supabaseClient.storage
      .from(APP_CONFIG.STORAGE_BUCKET_FOTO)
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
      const { data, error } = await supabaseClient
        .from(APP_CONFIG.TABLES.USERS)
        .select('username, password, nama, role')
        .eq('username', u)
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!data || String(data.password).trim() !== p) {
        return { success: false, message: 'Username atau Password salah!' };
      }

      return {
        success: true,
        user: {
          username: String(data.username).trim(),
          nama: String(data.nama).trim(),
          role: String(data.role || 'ADMIN').trim()
        }
      };
    },

    async getAllMasterBarang() {
      const { data, error } = await supabaseClient
        .from(APP_CONFIG.TABLES.MASTER)
        .select('*')
        .order('part_number', { ascending: true });

      if (error) throw new Error(error.message);
      return (data || []).map((r, i) => mapMasterRow(r, i));
    },

    async saveMasterBarang(formObj) {
      const pn = String(formObj.partNumber || '').trim().toUpperCase();
      if (!pn) return { success: false, message: 'Part Number wajib diisi!' };

      const { data: existing, error: checkErr } = await supabaseClient
        .from(APP_CONFIG.TABLES.MASTER)
        .select('id')
        .ilike('part_number', pn)
        .maybeSingle();

      if (checkErr) return { success: false, message: checkErr.message };
      if (existing) return { success: false, message: 'Part Number sudah terdaftar!' };

      const allUrls = await resolvePhotosForSave_(pn, formObj, []);
      const fotoUrlSerialized = serializeFotoList(allUrls);

      const nowIso = new Date().toISOString();
      const { error: insErr } = await supabaseClient
        .from(APP_CONFIG.TABLES.MASTER)
        .insert({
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

      if (insErr) return { success: false, message: insErr.message };
      return { success: true, message: 'Master Barang berhasil ditambahkan!' };
    },

    async updateMasterBarang(formObj) {
      const originalPn = String(formObj.originalPartNumber || '').trim().toUpperCase();
      const newPn = String(formObj.partNumber || '').trim().toUpperCase();
      if (!newPn) return { success: false, message: 'Part Number wajib diisi!' };

      const { data: currentRow, error: findErr } = await supabaseClient
        .from(APP_CONFIG.TABLES.MASTER)
        .select('*')
        .ilike('part_number', originalPn)
        .maybeSingle();

      if (findErr) return { success: false, message: findErr.message };
      if (!currentRow) return { success: false, message: 'Data barang tidak ditemukan di Master!' };

      if (newPn !== originalPn) {
        const { data: dupRow } = await supabaseClient
          .from(APP_CONFIG.TABLES.MASTER)
          .select('id')
          .ilike('part_number', newPn)
          .neq('id', currentRow.id)
          .maybeSingle();

        if (dupRow) {
          return { success: false, message: `Part Number ${newPn} sudah digunakan barang lain!` };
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
        .from(APP_CONFIG.TABLES.MASTER)
        .update({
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

      if (updErr) return { success: false, message: updErr.message };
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
        .from(APP_CONFIG.TABLES.DAILY_STOCK_LIST)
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
        sheetName: APP_CONFIG.DAILY_STOCK.SHEET_LABEL,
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
      const masterList = await this.getAllMasterBarang();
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
        .from(APP_CONFIG.TABLES.TRANSAKSI)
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
        .from(APP_CONFIG.TABLES.TRANSAKSI)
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
          waktu: formatDateTimeDmyHm(r.tanggal_waktu),
          tipe: r.tipe,
          partNumber: r.part_number,
          namaPart: r.nama_part,
          lokasi: r.lokasi,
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
