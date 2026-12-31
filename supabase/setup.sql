-- ตารางทั้งหมดของระบบเช็คสต็อก · ตัวติดตั้งรันให้ครั้งเดียวตอนติดตั้งครั้งแรก
-- ทุกตารางปิดการเข้าถึงจากภายนอก (RLS) อ่านเขียนได้เฉพาะผ่านฟังก์ชัน api
begin;
create extension if not exists pgcrypto;
create or replace function crypt_hash(plain text)
returns text language sql as $$
  select crypt(plain, gen_salt('bf'));
$$;

create or replace function crypt_check(plain text, hash text)
returns boolean language sql as $$
  select crypt(plain, hash) = hash;
$$;
create table if not exists branches (
  id              text primary key,              -- human-readable id (matches today's scheme)
  name            text not null,
  staff_password_hash text not null,
  created_at      timestamptz not null default now()
);
create table if not exists items (
  id          uuid primary key default gen_random_uuid(),
  branch_id   text references branches(id) on delete cascade,  -- NULL = central/shared
  category    text not null,
  is_header   boolean not null default false,
  name        text not null,
  unit        text,
  sort_order  integer not null default 0,
  active      boolean not null default true,       -- soft delete, matches current deleteItem behavior
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists items_scope_key_active
  on items (coalesce(branch_id, ''), category, name)
  where active;

create index if not exists items_branch_active_idx on items (branch_id, active);
create table if not exists check_records (
  id            uuid primary key default gen_random_uuid(),
  branch_id     text not null references branches(id),
  category      text not null,
  checker_name  text,
  date          timestamptz not null,
  line_text     text,                              -- exact LINE report text as sent, kept for history/debugging
  edit_history  jsonb not null default '[]',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz
);
create index if not exists check_records_branch_cat_date_idx
  on check_records (branch_id, category, date desc);

create table if not exists check_record_items (
  id             bigint generated always as identity primary key,
  record_id      uuid not null references check_records(id) on delete cascade,
  item_name      text not null,
  quantity       numeric not null,
  quantity_base  numeric,
  unit           text,
  note           text,
  waste_qty      numeric
);
create index if not exists check_record_items_name_idx on check_record_items (item_name, record_id);
create or replace function append_edit_history(p_record_id uuid, p_entry jsonb)
returns void language sql as $$
  update check_records
  set edit_history = edit_history || jsonb_build_array(p_entry),
      updated_at = now()
  where id = p_record_id;
$$;
create table if not exists stock_movements (
  id            uuid primary key default gen_random_uuid(),
  branch_id     text not null references branches(id),
  checker_name  text,
  date          timestamptz not null,
  line_text     text,
  created_at    timestamptz not null default now()
);
create table if not exists stock_movement_lines (
  id            bigint generated always as identity primary key,
  movement_id   uuid not null references stock_movements(id) on delete cascade,
  item_name     text not null,
  direction     text not null check (direction in ('in', 'out', 'adjust', 'waste')),
  quantity      numeric not null,
  unit          text
);
create index if not exists stock_movement_lines_name_idx on stock_movement_lines (item_name, movement_id);
create table if not exists admin_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  action     text not null,
  details    jsonb not null default '{}'
);
create table if not exists app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);
alter table branches enable row level security;
alter table items enable row level security;
alter table check_records enable row level security;
alter table check_record_items enable row level security;
alter table stock_movements enable row level security;
alter table stock_movement_lines enable row level security;
alter table admin_log enable row level security;
alter table app_settings enable row level security;
create table if not exists translation_cache (
  lang        text primary key,
  dict        jsonb not null,
  updated_at  timestamptz not null default now()
);
create table if not exists ai_import_jobs (
  job_id      text primary key,
  status      text not null default 'pending' check (status in ('pending', 'done', 'error')),
  items       jsonb,
  error       text,
  created_at  timestamptz not null default now()
);

alter table translation_cache enable row level security;
alter table ai_import_jobs enable row level security;
create table if not exists reorder_round_state (
  branch_id           text primary key references branches(id) on delete cascade,
  tracking_date       date not null default current_date,
  categories_checked  text[] not null default '{}',
  pending_items       text[] not null default '{}',
  rounds_since_alert  integer not null default 0,
  ready_for_combined  boolean not null default false,
  updated_at          timestamptz not null default now()
);

alter table reorder_round_state enable row level security;

alter table branches add column if not exists hidden_categories jsonb not null default '[]'::jsonb;

alter table items add column if not exists sku text;
alter table items add column if not exists image_url text;
insert into storage.buckets (id, name, public)
values ('item-images', 'item-images', true)
on conflict (id) do nothing;

alter table branches add column if not exists hidden_items jsonb not null default '[]'::jsonb;
alter table check_record_items add column if not exists is_low boolean;
alter table check_record_items add column if not exists predicted_qty numeric;
alter table items add column if not exists location text;
create table if not exists tts_cache (
  name        text primary key,
  audio_b64   text not null,
  mime_type   text not null default 'audio/wav',
  updated_at  timestamptz not null default now()
);

alter table tts_cache enable row level security;

drop function if exists get_current_stock_levels(text);

create function get_current_stock_levels(p_branch_id text)
returns table (
  item_name     text,
  category      text,
  unit          text,
  qty           numeric,
  has_baseline  boolean,
  predicted_qty numeric
) language sql stable as $$
  with effective_items as (
    select coalesce(b.name, c.name) as name,
           coalesce(b.category, c.category) as category,
           coalesce(b.unit, c.unit) as unit
    from items c
    left join items b
      on b.branch_id = p_branch_id and b.active and b.name = c.name and b.category = c.category
    where c.branch_id is null and c.active and coalesce(c.is_header, false) = false
    union
    select i.name, i.category, i.unit
    from items i
    where i.branch_id = p_branch_id and i.active and coalesce(i.is_header, false) = false
      and not exists (
        select 1 from items c2
        where c2.branch_id is null and c2.active and c2.name = i.name and c2.category = i.category
      )
  ),
  latest_check_per_category as (
    select distinct on (category) id, category, date
    from check_records
    where branch_id = p_branch_id
    order by category, date desc
  ),
  base_qty as (
    select ei.name as item_name, ei.category, ei.unit,
           lc.date as base_date,
           cri.quantity_base as base_value,
           cri.predicted_qty as base_predicted_qty
    from effective_items ei
    left join latest_check_per_category lc on lc.category = ei.category
    left join check_record_items cri on cri.record_id = lc.id and cri.item_name = ei.name
  ),
  movements_after as (
    select bq.item_name, sml.direction, sml.quantity, sm.date
    from base_qty bq
    join stock_movement_lines sml on sml.item_name = bq.item_name
    join stock_movements sm on sm.id = sml.movement_id
    where sm.branch_id = p_branch_id
      and (bq.base_date is null or sm.date > bq.base_date)
  ),
  folded as (
    select item_name,
           (array_agg(
              case direction when 'adjust' then quantity else null end
              order by date desc
            ) filter (where direction = 'adjust'))[1] as last_adjust,
           max(date) filter (where direction = 'adjust') as last_adjust_date,
           sum(case when direction = 'in' then quantity
                    when direction in ('out', 'waste') then -quantity
                    else 0 end) as net_in_out,
           sum(case when direction = 'in' then quantity
                    when direction in ('out', 'waste') then -quantity
                    else 0 end) filter (
             where date > coalesce(
               (select max(date) from movements_after m2
                where m2.item_name = movements_after.item_name and m2.direction = 'adjust'),
               '-infinity'::timestamptz)
           ) as net_in_out_after_adjust
    from movements_after
    group by item_name
  )
  select bq.item_name,
         bq.category,
         bq.unit,
         coalesce(
           case when f.last_adjust is not null then f.last_adjust + coalesce(f.net_in_out_after_adjust, 0)
                else coalesce(bq.base_value, 0) + coalesce(f.net_in_out, 0) end,
           bq.base_value, 0
         ) as qty,
         (bq.base_value is not null or f.item_name is not null) as has_baseline,
         (case when f.last_adjust is not null then null else bq.base_predicted_qty end) as predicted_qty
  from base_qty bq
  left join folded f on f.item_name = bq.item_name;
$$;

revoke execute on function crypt_hash(text), crypt_check(text, text), append_edit_history(uuid, jsonb), get_current_stock_levels(text) from public, anon, authenticated;
grant execute on function crypt_hash(text), crypt_check(text, text), append_edit_history(uuid, jsonb), get_current_stock_levels(text) to service_role;

-- โปรเจกต์ Supabase รุ่นใหม่ไม่ให้สิทธิ์ตารางใหม่อัตโนมัติ ให้เฉพาะระบบหลังบ้าน (service_role) เท่านั้น
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

insert into app_settings (key, value) values ('stock_kit', '1'::jsonb);
commit;
