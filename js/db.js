// js/db.js
const SUPABASE_CONFIG = {
  url: window.WMS_SUPABASE_URL || "",
  anonKey: window.WMS_SUPABASE_ANON_KEY || "",
  csWhatsappNumber: window.WMS_CS_WA || "6281234567890"
};

const isSupabaseConfigured =
  Boolean(window.supabase) &&
  /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(SUPABASE_CONFIG.url.trim()) &&
  SUPABASE_CONFIG.anonKey.trim().length > 20;

const supabaseClient = isSupabaseConfigured
  ? window.supabase.createClient(SUPABASE_CONFIG.url.trim(), SUPABASE_CONFIG.anonKey.trim())
  : null;

const LOCAL_KEYS = {
  rplCatalog: "wms_tcm_rpl_catalog_v1",
  rplHistory: "wms_tcm_rpl_history_v1",
  rplCart: "wms_tcm_rpl_cart_v1",
  usersCache: "wms_tcm_users_cache_v1"
};

const DEFAULT_RPL_CATALOG = [
  {
    id: "rpl-1",
    part_number: "6012466",
    nama_part: "Flange Screw Heavy Duty",
    unit_model: "HD465",
    lokasi_rak: "RPL-A-01-02",
    unit_qty: "PCS",
    status: "TRANSIT",
    received_at: new Date(Date.now() - 2 * 86400000).toISOString(),
    stock_rpl: 24,
    foto: ""
  },
  {
    id: "rpl-2",
    part_number: "243188",
    nama_part: "Graco Autolube Vent Valve Repair Kit",
    unit_model: "PC500",
    lokasi_rak: "RPL-A-02-05",
    unit_qty: "SET",
    status: "AGING",
    received_at: new Date(Date.now() - 6 * 86400000).toISOString(),
    stock_rpl: 5,
    foto: ""
  },
  {
    id: "rpl-3",
    part_number: "708-2L-00412",
    nama_part: "High Pressure Hydraulic Hose Assy",
    unit_model: "HD465",
    lokasi_rak: "RPL-B-01-01",
    unit_qty: "PCS",
    status: "RECEIVED",
    received_at: new Date().toISOString(),
    stock_rpl: 8,
    foto: ""
  },
  {
    id: "rpl-4",
    part_number: "20Y-60-31120",
    nama_part: "Suction Strainer Element",
    unit_model: "PC500",
    lokasi_rak: "RPL-B-03-04",
    unit_qty: "PCS",
    status: "AGING",
    received_at: new Date(Date.now() - 5 * 86400000).toISOString(),
    stock_rpl: 4,
    foto: ""
  }
];

function readLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

const DB = {
  config: SUPABASE_CONFIG,
  isConnected: Boolean(supabaseClient),

  async authenticateUser(username, password) {
    const rawInput = String(username || "").trim();
    const cleanUser = rawInput.toLowerCase();
    if (!cleanUser || !password) return null;

    if (supabaseClient) {
      const { data, error } = await supabaseClient
        .from("app_users")
        .select("id, username, full_name, role, is_active, password_hash, password")
        .ilike("username", rawInput)
        .limit(1);

      if (!error && Array.isArray(data) && data.length > 0) {
        const user = data[0];
        const expected = user.password_hash ?? user.password ?? "";
        const valid = expected ? String(expected) === String(password) : false;
        if (user.is_active === false || !valid) return null;
        return {
          id: user.id,
          username: user.username,
          full_name: user.full_name || user.username,
          role: String(user.role || "MEKANIK").toUpperCase()
        };
      }
    }

    // Fallback cache jika offline / belum terhubung
    const cached = readLocal(LOCAL_KEYS.usersCache, []);
    const found = cached.find(
      (u) =>
        (String(u.username || "").toLowerCase() === cleanUser ||
          String(u.full_name || "").toLowerCase() === cleanUser) &&
        u.is_active !== false
    );
    if (!found) return null;
    if (found.password_hash || found.password) {
      const expected = found.password_hash ?? found.password;
      if (String(expected) !== String(password)) return null;
    }
    return {
      id: found.id,
      username: found.username,
      full_name: found.full_name || found.username,
      role: String(found.role || "MEKANIK").toUpperCase()
    };
  },

  async fetchMainWarehouseData() {
    const result = {
      masterBarang: [],
      dailyStock: [],
      transaksi: [],
      users: []
    };
    if (!supabaseClient) return result;

    const [masterRes, dailyRes, trxRes, usersRes] = await Promise.allSettled([
      supabaseClient.from("master_barang").select("*").limit(500),
      supabaseClient.from("daily_stock_list").select("*").limit(500),
      supabaseClient.from("transaksi").select("*").order("created_at", { ascending: false }).limit(200),
      supabaseClient.from("app_users").select("id, username, full_name, role, is_active").order("username")
    ]);

    if (masterRes.status === "fulfilled" && !masterRes.value.error) {
      result.masterBarang = masterRes.value.data || [];
    }
    if (dailyRes.status === "fulfilled" && !dailyRes.value.error) {
      result.dailyStock = dailyRes.value.data || [];
    }
    if (trxRes.status === "fulfilled" && !trxRes.value.error) {
      result.transaksi = trxRes.value.data || [];
    }
    if (usersRes.status === "fulfilled" && !usersRes.value.error) {
      result.users = usersRes.value.data || [];
      writeLocal(LOCAL_KEYS.usersCache, result.users);
    }

    return result;
  },

  async insertTransaksi(payload) {
    if (!supabaseClient) {
      return { ok: false, error: "Supabase belum dikonfigurasi." };
    }
    const { data, error } = await supabaseClient.from("transaksi").insert([payload]).select().single();
    if (error) return { ok: false, error: error.message };
    return { ok: true, data };
  },

  async upsertUserRpc(payload) {
    if (!supabaseClient) {
      return { ok: false, error: "Supabase belum dikonfigurasi." };
    }
    const rpcPayload = {
      p_id: payload.id || null,
      p_username: payload.username,
      p_full_name: payload.full_name,
      p_role: payload.role,
      p_is_active: payload.is_active,
      p_password: payload.password || null
    };
    const { data, error } = await supabaseClient.rpc("wms_upsert_user", rpcPayload);
    if (error) return { ok: false, error: error.message };
    return { ok: true, data };
  },

  async deleteUserRpc(userId) {
    if (!supabaseClient) {
      return { ok: false, error: "Supabase belum dikonfigurasi." };
    }
    const { data, error } = await supabaseClient.rpc("wms_delete_user", { p_id: userId });
    if (error) return { ok: false, error: error.message };
    return { ok: true, data };
  },

  async fetchRplCatalog() {
    if (supabaseClient) {
      const { data, error } = await supabaseClient.from("rpl_catalog").select("*").limit(500);
      if (!error && Array.isArray(data) && data.length > 0) {
        writeLocal(LOCAL_KEYS.rplCatalog, data);
        return data;
      }
    }
    const local = readLocal(LOCAL_KEYS.rplCatalog, null);
    if (Array.isArray(local) && local.length > 0) return local;
    writeLocal(LOCAL_KEYS.rplCatalog, DEFAULT_RPL_CATALOG);
    return DEFAULT_RPL_CATALOG;
  },

  async fetchRplHistory() {
    if (supabaseClient) {
      const { data, error } = await supabaseClient
        .from("rpl_requests")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);
      if (!error && Array.isArray(data)) {
        writeLocal(LOCAL_KEYS.rplHistory, data);
        return data;
      }
    }
    return readLocal(LOCAL_KEYS.rplHistory, []);
  },

  async saveRplRequest(entry) {
    const history = readLocal(LOCAL_KEYS.rplHistory, []);
    const nextHistory = [entry, ...history];
    writeLocal(LOCAL_KEYS.rplHistory, nextHistory);

    if (supabaseClient) {
      const { error } = await supabaseClient.from("rpl_requests").insert([entry]);
      if (error) {
        return { ok: true, synced: false, error: error.message };
      }
    }
    return { ok: true, synced: Boolean(supabaseClient) };
  },

  getCart() {
    const cart = readLocal(LOCAL_KEYS.rplCart, []);
    return Array.isArray(cart) ? cart : [];
  },

  saveCart(items) {
    writeLocal(LOCAL_KEYS.rplCart, Array.isArray(items) ? items : []);
  }
};
