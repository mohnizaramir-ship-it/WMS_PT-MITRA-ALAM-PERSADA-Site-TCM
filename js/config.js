// ============================================================================
// KONFIGURASI APLIKASI WMS LOGISTIK - PT MITRA ALAM PERSADA (SITE TCM)
// ============================================================================
const APP_CONFIG = {
  APP_TITLE: 'WMS PT Mitra Alam Persada - Site TCM',
  SITE_NAME: 'Site TCM',
  SUB_SITE_NAME: 'Muara Begai',
  DEFAULT_KEPADA: 'TCM - Melak',
  TIMEZONE: 'Asia/Makassar',

  // Nomor WhatsApp CS Gudang Induk (format internasional tanpa '+', contoh: 6281234567890)
  CS_GUDANG_INDUK_WA: '6281234567890',

  // Kredensial proyek Supabase
  SUPABASE_URL: 'https://fxiudxmfgmtukyiaqgfb.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_IACHZmbg7Fw5VRluSvigkA_C32-E6G3',
  STORAGE_BUCKET_FOTO: 'wms-foto-sparepart',

  // Referensi ID folder lama dari Google Drive (arsip migrasi)
  LEGACY_FOLDER_FOTO_ID: '18riFBtdzcoCnn1Lgqz-TZGBy3dVRiuic',
  LEGACY_FOLDER_ARSIP_ID: '1EtC16Dt-kOIcQafPejy5gWMb9TeEoM8V',

  TABLES: {
    USERS: 'app_users',
    MASTER: 'master_barang',
    TRANSAKSI: 'transaksi',
    DAILY_STOCK_LIST: 'daily_stock_list',
    RPL_CATALOG: 'rpl_catalog',
    RPL_REQUESTS: 'rpl_requests'
  },

  DAILY_STOCK: {
    SHEET_LABEL: 'Daily_Stock_List',
    SHIFT_1_START_HOUR: 7,
    SHIFT_1_END_HOUR: 19
  },

  TRANSAKSI_HEADERS: [
    'No_Transaksi', 'Tanggal_Waktu', 'Tipe', 'Part_Number',
    'Nama_Part', 'Type_Unit', 'Lokasi', 'Qty', 'Qty_Diterima',
    'Selisih_Terima', 'Satuan', 'Stock_Sebelum', 'Stock_Sesudah',
    'Keterangan_Ref', 'User'
  ]
};

window.APP_CONFIG = APP_CONFIG;
