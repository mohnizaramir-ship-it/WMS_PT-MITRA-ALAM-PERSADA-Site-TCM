async getDailyStockRows() {
  try {
    const client = typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient;
    if (!client) return null;
    const { data, error } = await client
      .from('daily_stock_list')
      .select('*')
      .order('row_order', { ascending: true });
    if (error) return null;
    return Array.isArray(data) ? data : null;
  } catch (e) {
    return null;
  }
},

async saveDailyStockRows(rows) {
  try {
    const client = typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient;
    if (!client) return { success: false, message: 'Client Supabase tidak ditemukan.' };
    const cleanRows = (Array.isArray(rows) ? rows : []).map((r, idx) => ({
      id: r.id || `${r.side || 'LEFT'}_${idx + 1}`,
      side: r.side || 'LEFT',
      row_order: idx + 1,
      kategori: String(r.kategori || '').trim(),
      part_number: String(r.partNumber || '').trim(),
      item_name: String(r.item || '').trim()
    }));

    const { error } = await client
      .from('daily_stock_list')
      .upsert(cleanRows, { onConflict: 'id' });

    if (error) {
      return { success: false, message: error.message };
    }
    return { success: true };
  } catch (e) {
    return { success: false, message: e && e.message ? e.message : 'Gagal simpan ke Supabase.' };
  }
}