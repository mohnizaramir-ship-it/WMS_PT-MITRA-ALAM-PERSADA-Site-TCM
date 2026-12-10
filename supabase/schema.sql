
-- ============================================================================
-- WMS LOGISTIK - PT MITRA ALAM PERSADA (SITE TCM)
-- Skema PostgreSQL & Supabase
-- Tabel, Index, Trigger, RPC, Storage & RLS
-- Versi perbaikan: kolom PERIODE menggunakan TRIGGER (bukan generated column)
-- ============================================================================

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. TABEL USERS
-- ============================================================================

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  password text not null,
  nama text not null,
  role text not null default 'ADMIN',
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 2. TABEL MASTER BARANG
-- ============================================================================

create table if not exists public.master_barang (
  id uuid primary key default gen_random_uuid(),
  part_number text not null unique,
  nama_part text not null,
  type_unit text not null default 'General / Tools',
  jenis_part text not null default 'General',
  lokasi text not null,
  satuan text not null,
  min_stock numeric not null default 0,
  max_stock numeric not null default 0,
  dimensi text not null default '',
  deskripsi text not null default '',
  foto_url text not null default '',
  stock numeric not null default 0,
  stock_tambang numeric not null default 0,
  last_update timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_master_barang_pn
on public.master_barang (upper(part_number));

create index if not exists idx_master_barang_jenis
on public.master_barang (jenis_part);

create index if not exists idx_master_barang_last_update
on public.master_barang (last_update);

-- ============================================================================
-- 3. TABEL TRANSAKSI
-- PERIODE DIISI OTOMATIS OLEH TRIGGER
-- ============================================================================

create table if not exists public.transaksi (
  id uuid primary key default gen_random_uuid(),
  no_transaksi text not null,
  tanggal_waktu timestamptz not null default now(),

  -- Kolom biasa, bukan generated column.
  -- Nilainya akan diisi otomatis oleh trigger di bawah.
  periode text not null default '',

  tipe text not null,
  part_number text not null,
  nama_part text not null,
  type_unit text not null default '',
  lokasi text not null default '',
  qty numeric not null default 0,
  qty_diterima numeric,
  selisih_terima text,
  satuan text not null default '',
  stock_sebelum numeric not null default 0,
  stock_sesudah numeric not null default 0,
  keterangan_ref text not null default '',
  user_nama text not null default '',
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 3A. MIGRASI KOLOM PERIODE UNTUK DATABASE YANG SUDAH ADA
-- Aman untuk kolom periode lama yang sebelumnya GENERATED.
-- Data transaksi tidak dihapus.
-- ============================================================================

do $$
begin
  -- Jika kolom periode belum ada, buat kolom biasa.
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'transaksi'
      and column_name = 'periode'
  ) then

    alter table public.transaksi
    add column periode text not null default '';

  -- Jika kolom periode masih GENERATED, ubah menjadi kolom biasa.
  elsif exists (
    select 1
    from pg_attribute
    where attrelid = 'public.transaksi'::regclass
      and attname = 'periode'
      and attgenerated = 's'
      and not attisdropped
  ) then

    alter table public.transaksi
    alter column periode drop expression;

  end if;
end;
$$;

-- Perbarui periode untuk seluruh transaksi yang sudah tersimpan.
update public.transaksi
set periode = to_char(
  tanggal_waktu at time zone 'Asia/Makassar',
  'YYYY-MM'
);

-- ============================================================================
-- 3B. FUNGSI OTOMATIS PENGISIAN PERIODE
-- ============================================================================

create or replace function public.set_transaksi_periode()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.periode := to_char(
    new.tanggal_waktu at time zone 'Asia/Makassar',
    'YYYY-MM'
  );

  return new;
end;
$$;

-- Hapus trigger lama jika sudah ada.
drop trigger if exists trg_set_transaksi_periode
on public.transaksi;

-- Buat trigger baru.
create trigger trg_set_transaksi_periode
before insert or update of tanggal_waktu
on public.transaksi
for each row
execute function public.set_transaksi_periode();

-- Index transaksi.
create index if not exists idx_transaksi_tanggal
on public.transaksi (tanggal_waktu desc);

create index if not exists idx_transaksi_periode
on public.transaksi (periode);

create index if not exists idx_transaksi_pn
on public.transaksi (upper(part_number));

create index if not exists idx_transaksi_tipe
on public.transaksi (tipe);

-- ============================================================================
-- 4. TABEL COUNTER TRANSAKSI ATOMIC
-- ============================================================================

create table if not exists public.counter_transaksi (
  prefix text not null,
  tanggal_str text not null,
  last_number integer not null default 0,
  primary key (prefix, tanggal_str)
);

-- ============================================================================
-- 5. TABEL DAILY STOCK LIST
-- KONFIGURASI KIRI & KANAN
-- ============================================================================

create table if not exists public.daily_stock_list (
  id bigserial primary key,
  urutan integer not null default 0,
  side text not null check (side in ('LEFT', 'RIGHT')),
  kategori text not null default 'GENERAL',
  part_number text not null default '',
  label_item text not null default ''
);

create index if not exists idx_daily_stock_list_order
on public.daily_stock_list (side, urutan);

-- ============================================================================
-- 6. RPC: GENERATE NOMOR TRANSAKSI AMAN (ANTI BENTROK)
-- ============================================================================

create or replace function public.generate_safe_transaction_number(
  p_prefix text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prefix text := upper(trim(coalesce(p_prefix, 'TRX')));
  v_today text := to_char(
    now() at time zone 'Asia/Makassar',
    'YYYYMMDD'
  );
  v_next integer;
begin

  insert into public.counter_transaksi (
    prefix,
    tanggal_str,
    last_number
  )
  values (
    v_prefix,
    v_today,
    1
  )
  on conflict (prefix, tanggal_str)
  do update
  set last_number = public.counter_transaksi.last_number + 1
  returning last_number into v_next;

  return v_prefix || '-TCM-' || v_today || '-' ||
    lpad(v_next::text, 4, '0');

end;
$$;

-- ============================================================================
-- 7. RPC: SUBMIT TRANSAKSI
-- IN / OUT / MUTASI / PAKAI_MUTASI / PIT_OUT
-- ============================================================================

create or replace function public.submit_wms_transaction(
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tipe text := upper(trim(coalesce(p_payload->>'tipe', 'OUT')));
  v_prefix text;
  v_no_trx text;
  v_now timestamptz := now();

  v_waktu_str text := to_char(
    v_now at time zone 'Asia/Makassar',
    'YYYY-MM-DD HH24:MI:SS'
  );

  v_tanggal_str text := to_char(
    v_now at time zone 'Asia/Makassar',
    'DD-MM-YYYY'
  );

  v_keterangan text := coalesce(p_payload->>'keterangan', '');
  v_kepada text := coalesce(
    nullif(trim(p_payload->>'kepada'), ''),
    'TCM - Melak'
  );
  v_karyawan text := coalesce(p_payload->>'karyawan', '');
  v_user text := coalesce(p_payload->>'user', 'User');

  v_item jsonb;
  v_pn text;
  v_qty_input numeric;
  v_qty_diterima numeric;
  v_selisih_manual text;
  v_selisih_final text;

  v_m record;

  v_induk numeric;
  v_stock_before numeric;
  v_pit_before numeric;
  v_stock_after numeric;
  v_pit_after numeric;

  v_label_tipe text;
  v_ket_log text;

  v_receipt jsonb := '[]'::jsonb;
  v_tipe_display text;
  v_status_label text;

begin

  -- Validasi keranjang transaksi.
  -- Dipisah agar jsonb_array_length tidak dipanggil
  -- ketika items bukan berupa array.

  if jsonb_typeof(p_payload->'items') is distinct from 'array' then
    raise exception 'Keranjang transaksi kosong.';
  end if;

  if jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'Keranjang transaksi kosong.';
  end if;

  v_prefix := case
    when v_tipe in ('PAKAI_MUTASI', 'PIT_OUT') then 'PIT'
    else v_tipe
  end;

  v_no_trx := public.generate_safe_transaction_number(v_prefix);

  -- --------------------------------------------------------------------------
  -- VALIDASI STOK TERLEBIH DAHULU
  -- --------------------------------------------------------------------------

  for v_item in
    select * from jsonb_array_elements(p_payload->'items')
  loop

    v_pn := upper(trim(coalesce(v_item->>'partNumber', '')));

    v_qty_input := coalesce(
      (v_item->>'qty')::numeric,
      0
    );

    v_qty_diterima := case
      when coalesce(v_item->>'qtyDiterima', '') = ''
        then v_qty_input
      else coalesce(
        (v_item->>'qtyDiterima')::numeric,
        v_qty_input
      )
    end;

    select *
    into v_m
    from public.master_barang
    where upper(part_number) = v_pn
    for update;

    if not found then
      raise exception 'Part Number % tidak ditemukan.', v_pn;
    end if;

    v_stock_before := coalesce(v_m.stock, 0);
    v_pit_before := coalesce(v_m.stock_tambang, 0);

    v_induk := greatest(
      0,
      v_stock_before - v_pit_before
    );

    if v_tipe = 'OUT' and v_induk < v_qty_diterima then

      raise exception
        'Stok gudang induk % tidak cukup (Sisa Induk: %, Diminta: %).',
        v_pn,
        v_induk,
        v_qty_diterima;

    elsif v_tipe = 'MUTASI' and v_induk < v_qty_diterima then

      raise exception
        'Stok siap mutasi % tidak cukup (Sisa Induk: %, Dimutasi: %).',
        v_pn,
        v_induk,
        v_qty_diterima;

    elsif v_tipe = 'PAKAI_MUTASI'
      and (
        v_pit_before < v_qty_diterima
        or v_stock_before < v_qty_diterima
      )
    then

      raise exception
        'Stok mutasi tambang % tidak cukup (Sisa Mutasi: %, Diminta: %).',
        v_pn,
        v_pit_before,
        v_qty_diterima;

    elsif v_tipe = 'PIT_OUT'
      and v_stock_before < v_qty_diterima
    then

      raise exception
        'Stok keseluruhan % tidak cukup (Sisa Total: %, Diminta: %).',
        v_pn,
        v_stock_before,
        v_qty_diterima;

    end if;

  end loop;

  -- --------------------------------------------------------------------------
  -- EKSEKUSI PEMBARUAN STOK & INSERT TRANSAKSI
  -- --------------------------------------------------------------------------

  for v_item in
    select * from jsonb_array_elements(p_payload->'items')
  loop

    v_pn := upper(trim(coalesce(v_item->>'partNumber', '')));

    v_qty_input := coalesce(
      (v_item->>'qty')::numeric,
      0
    );

    v_qty_diterima := case
      when coalesce(v_item->>'qtyDiterima', '') = ''
        then v_qty_input
      else coalesce(
        (v_item->>'qtyDiterima')::numeric,
        v_qty_input
      )
    end;

    v_selisih_manual := trim(
      coalesce(v_item->>'selisihManual', '')
    );

    v_selisih_final := case
      when v_selisih_manual <> ''
        then v_selisih_manual
      else (v_qty_diterima - v_qty_input)::text
    end;

    select *
    into v_m
    from public.master_barang
    where upper(part_number) = v_pn
    for update;

    v_stock_before := coalesce(v_m.stock, 0);
    v_pit_before := coalesce(v_m.stock_tambang, 0);

    v_stock_after := v_stock_before;
    v_pit_after := v_pit_before;

    v_label_tipe := v_tipe;
    v_ket_log := v_keterangan;

    if v_tipe = 'IN' then

      v_stock_after := v_stock_before + v_qty_diterima;

    elsif v_tipe = 'OUT' then

      v_stock_after := v_stock_before - v_qty_diterima;

    elsif v_tipe = 'MUTASI' then

      v_stock_after := v_stock_before;
      v_pit_after := v_pit_before + v_qty_diterima;

      v_ket_log := trim(
        '[OUT MUTASI KE TAMBANG] ' || v_ket_log
      );

    elsif v_tipe = 'PAKAI_MUTASI' then

      v_stock_after := v_stock_before - v_qty_diterima;
      v_pit_after := greatest(
        0,
        v_pit_before - v_qty_diterima
      );

      v_label_tipe := 'OUT (PAKAI MUTASI)';

      v_ket_log := trim(
        '[PEMAKAIAN UNIT DARI MUTASI] ' || v_ket_log
      );

    elsif v_tipe = 'PIT_OUT' then

      v_stock_after := greatest(
        0,
        v_stock_before - v_qty_diterima
      );

      v_pit_after := greatest(
        0,
        v_pit_before - v_qty_diterima
      );

      v_label_tipe := 'OUT (TAMBANG)';

      v_ket_log := trim(
        '[GUDANG TAMBANG - ' || v_user || '] ' || v_ket_log
      );

    end if;

    -- Update stok master barang.
    update public.master_barang
    set
      stock = v_stock_after,
      stock_tambang = v_pit_after,
      last_update = v_now
    where id = v_m.id;

    -- Simpan transaksi.
    insert into public.transaksi (
      no_transaksi,
      tanggal_waktu,
      tipe,
      part_number,
      nama_part,
      type_unit,
      lokasi,
      qty,
      qty_diterima,
      selisih_terima,
      satuan,
      stock_sebelum,
      stock_sesudah,
      keterangan_ref,
      user_nama
    )
    values (
      v_no_trx,
      v_now,
      v_label_tipe,
      v_m.part_number,
      v_m.nama_part,
      v_m.type_unit,
      v_m.lokasi,
      v_qty_input,
      v_qty_diterima,
      v_selisih_final,
      v_m.satuan,
      v_stock_before,
      v_stock_after,
      v_ket_log,
      v_user
    );

    -- Siapkan data bukti transaksi.
    v_receipt := v_receipt || jsonb_build_array(
      jsonb_build_object(
        'partNumber', v_m.part_number,
        'namaPart', v_m.nama_part,
        'lokasi', v_m.lokasi,
        'qty', v_qty_input,
        'qtyDiterima', v_qty_diterima,
        'selisihTerima', v_selisih_final,
        'satuan', v_m.satuan,
        'noPo', coalesce(v_item->>'noPo', ''),
        'keteranganItem',
          coalesce(
            nullif(trim(v_item->>'keteranganItem'), ''),
            v_keterangan
          )
      )
    );

  end loop;

  v_tipe_display := case
    when v_tipe = 'PIT_OUT' then 'OUT (TAMBANG)'
    when v_tipe = 'PAKAI_MUTASI' then 'OUT (PAKAI MUTASI)'
    else v_tipe
  end;

  v_status_label := case
    when v_tipe = 'MUTASI' then 'Mutasi'
    when v_tipe in ('PIT_OUT', 'PAKAI_MUTASI')
      then 'Keluar Tambang'
    else v_tipe
  end;

  return jsonb_build_object(
    'success', true,
    'noTransaksi', v_no_trx,
    'waktu', v_waktu_str,
    'tanggal', v_tanggal_str,
    'tipe', v_tipe_display,
    'statusLabel', v_status_label,
    'keterangan', v_keterangan,
    'kepada', v_kepada,
    'karyawan', v_karyawan,
    'user', v_user,
    'items', v_receipt
  );

exception
  when others then
    return jsonb_build_object(
      'success', false,
      'message', sqlerrm
    );

end;
$$;

-- ============================================================================
-- 8. RPC: SUBMIT STOCK OPNAME
-- FULL & PIT_BALANCE
-- ============================================================================

create or replace function public.submit_wms_stock_opname(
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare

  v_is_pit boolean :=
    upper(trim(coalesce(p_payload->>'mode', ''))) = 'PIT_BALANCE';

  v_no_ba text;
  v_now timestamptz := now();

  v_catatan text := coalesce(
    nullif(trim(p_payload->>'catatan'), ''),
    '-'
  );

  v_user text := coalesce(p_payload->>'user', 'User');

  v_item jsonb;
  v_pn text;
  v_m record;

  v_stock_before numeric;
  v_pit_before numeric;
  v_fisik numeric;
  v_selisih numeric;
  v_stock_after numeric;

begin

  if jsonb_typeof(p_payload->'items') is distinct from 'array' then
    raise exception 'Daftar item Stock Opname masih kosong.';
  end if;

  if jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'Daftar item Stock Opname masih kosong.';
  end if;

  v_no_ba := public.generate_safe_transaction_number(
    case
      when v_is_pit then 'SO-PIT'
      else 'SO'
    end
  );

  for v_item in
    select * from jsonb_array_elements(p_payload->'items')
  loop

    v_pn := upper(trim(coalesce(v_item->>'partNumber', '')));

    select *
    into v_m
    from public.master_barang
    where upper(part_number) = v_pn
    for update;

    if not found then
      continue;
    end if;

    v_stock_before := coalesce(v_m.stock, 0);
    v_pit_before := coalesce(v_m.stock_tambang, 0);

    v_fisik := greatest(
      0,
      coalesce((v_item->>'fisik')::numeric, 0)
    );

    if v_is_pit then

      v_selisih := v_fisik - v_pit_before;

      v_stock_after := greatest(
        0,
        v_stock_before + v_selisih
      );

      update public.master_barang
      set
        stock = v_stock_after,
        stock_tambang = v_fisik,
        last_update = v_now
      where id = v_m.id;

      insert into public.transaksi (
        no_transaksi,
        tanggal_waktu,
        tipe,
        part_number,
        nama_part,
        type_unit,
        lokasi,
        qty,
        qty_diterima,
        selisih_terima,
        satuan,
        stock_sebelum,
        stock_sesudah,
        keterangan_ref,
        user_nama
      )
      values (
        v_no_ba,
        v_now,
        'SO PIT STOP',
        v_m.part_number,
        v_m.nama_part,
        v_m.type_unit,
        v_m.lokasi,
        v_pit_before,
        v_fisik,
        v_selisih::text,
        v_m.satuan,
        v_stock_before,
        v_stock_after,
        '[GUDANG TAMBANG] Balancing Pit Stop: ' || v_catatan,
        v_user
      );

    else

      v_selisih := v_fisik - v_stock_before;

      update public.master_barang
      set
        stock = v_fisik,
        last_update = v_now
      where id = v_m.id;

      insert into public.transaksi (
        no_transaksi,
        tanggal_waktu,
        tipe,
        part_number,
        nama_part,
        type_unit,
        lokasi,
        qty,
        qty_diterima,
        selisih_terima,
        satuan,
        stock_sebelum,
        stock_sesudah,
        keterangan_ref,
        user_nama
      )
      values (
        v_no_ba,
        v_now,
        'STOCK OPNAME',
        v_m.part_number,
        v_m.nama_part,
        v_m.type_unit,
        v_m.lokasi,
        v_stock_before,
        v_fisik,
        v_selisih::text,
        v_m.satuan,
        v_stock_before,
        v_fisik,
        'BA SO: ' || v_catatan,
        v_user
      );

    end if;

  end loop;

  return jsonb_build_object(
    'success', true,
    'noBeritaAcara', v_no_ba
  );

exception
  when others then
    return jsonb_build_object(
      'success', false,
      'message', sqlerrm
    );

end;
$$;

-- ============================================================================
-- 9. STORAGE BUCKET UNTUK FOTO SPAREPART
-- ============================================================================

insert into storage.buckets (
  id,
  name,
  public
)
values (
  'wms-foto-sparepart',
  'wms-foto-sparepart',
  true
)
on conflict (id) do nothing;

-- ============================================================================
-- 10. ROW LEVEL SECURITY (RLS)
-- ============================================================================

alter table public.app_users enable row level security;
alter table public.master_barang enable row level security;
alter table public.transaksi enable row level security;
alter table public.counter_transaksi enable row level security;
alter table public.daily_stock_list enable row level security;

-- ============================================================================
-- 11. GRANTS
-- ============================================================================

revoke all on all tables in schema public
from anon, authenticated;

grant select, insert, update
on public.app_users
to anon, authenticated;

grant select, insert, update
on public.master_barang
to anon, authenticated;

grant select, insert
on public.transaksi
to anon, authenticated;

grant select
on public.daily_stock_list
to anon, authenticated;

grant execute
on function public.generate_safe_transaction_number(text)
to anon, authenticated;

grant execute
on function public.submit_wms_transaction(jsonb)
to anon, authenticated;

grant execute
on function public.submit_wms_stock_opname(jsonb)
to anon, authenticated;

-- ============================================================================
-- 12. POLICY RLS
-- Policy lama dihapus terlebih dahulu agar skrip bisa dijalankan ulang.
-- ============================================================================

drop policy if exists "wms_users_select_update"
on public.app_users;

drop policy if exists "wms_master_all"
on public.master_barang;

drop policy if exists "wms_transaksi_select_insert"
on public.transaksi;

drop policy if exists "wms_transaksi_insert"
on public.transaksi;

drop policy if exists "wms_daily_list_select"
on public.daily_stock_list;

drop policy if exists "wms_storage_foto_public_read"
on storage.objects;

drop policy if exists "wms_storage_foto_upload"
on storage.objects;

-- USERS
create policy "wms_users_select_update"
on public.app_users
for select
to anon, authenticated
using (true);

-- MASTER BARANG
create policy "wms_master_all"
on public.master_barang
for all
to anon, authenticated
using (true)
with check (true);

-- TRANSAKSI: SELECT
create policy "wms_transaksi_select_insert"
on public.transaksi
for select
to anon, authenticated
using (true);

-- TRANSAKSI: INSERT
create policy "wms_transaksi_insert"
on public.transaksi
for insert
to anon, authenticated
with check (true);

-- DAILY STOCK LIST
create policy "wms_daily_list_select"
on public.daily_stock_list
for select
to anon, authenticated
using (true);

-- STORAGE: FOTO SPAREPART PUBLIC READ
create policy "wms_storage_foto_public_read"
on storage.objects
for select
to anon, authenticated
using (
  bucket_id = 'wms-foto-sparepart'
);

-- STORAGE: UPLOAD FOTO
create policy "wms_storage_foto_upload"
on storage.objects
for insert
to anon, authenticated
with check (
  bucket_id = 'wms-foto-sparepart'
);

-- ============================================================================
-- SELESAI
-- WMS PT MITRA ALAM PERSADA - SITE TCM
-- ============================================================================
