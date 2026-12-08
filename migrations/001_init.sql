-- Etapa 1: modelo de datos principal (PostgreSQL 15+; Debian 13 trae 17)

create table users (
  id               uuid primary key default gen_random_uuid(),
  username         text not null unique,
  password_hash    text not null,
  role             text not null check (role in ('owner','reseller','customer')),
  parent_id        uuid references users(id),            -- owner -> reseller -> customer
  display_name     text,
  phone            text,
  notes            text,
  credit_balance   int  not null default 0,               -- solo revendedores; puede quedar negativo por contracargo
  daily_demo_limit int,                                   -- null = usa el valor global de settings
  status           text not null default 'active' check (status in ('active','paused','blocked','disabled')),
  suspend_policy   text not null default 'keep_clients' check (suspend_policy in ('keep_clients','pause_network')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index users_parent_idx on users(parent_id);
create index users_role_idx on users(role);

-- Libro contable INALTERABLE: solo INSERT. Las correcciones se hacen con movimientos compensatorios.
create table credit_ledger (
  id              uuid primary key default gen_random_uuid(),
  reseller_id     uuid not null references users(id),
  amount          int  not null check (amount <> 0),
  balance_after   int  not null,
  source          text not null check (source in (
                    'manual_transfer','manual_cash','manual_usdt','manual_adjust','bonus',
                    'mercadopago','mp_refund','spend_new','spend_renew','spend_convert')),
  reference_note  text,
  external_ref    text unique,                            -- idempotencia (ej. mp:<paymentId>)
  customer_id     uuid references users(id),              -- en qué cliente se gastó
  subscription_id uuid,
  actor_id        uuid references users(id),              -- quién hizo el movimiento
  created_at      timestamptz not null default now()
);
create index ledger_reseller_idx on credit_ledger(reseller_id, created_at desc);

create function ledger_is_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'credit_ledger es inalterable: registrá un movimiento compensatorio';
end $$;
create trigger ledger_no_update_delete before update or delete on credit_ledger
  for each row execute function ledger_is_immutable();
create trigger ledger_no_truncate before truncate on credit_ledger
  for each statement execute function ledger_is_immutable();

create table subscriptions (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null unique references users(id),
  created_by_id uuid not null references users(id),
  is_demo       boolean not null,
  demo_hours    int,
  max_screens   int not null check (max_screens between 1 and 3),
  starts_at     timestamptz not null default now(),
  expires_at    timestamptz not null,
  status        text not null default 'active' check (status in ('active','disabled')),
  updated_at    timestamptz not null default now()
);
create index subs_expires_idx on subscriptions(expires_at);

create table devices (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references users(id),
  fingerprint  text not null,
  name         text,
  platform     text,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at   timestamptz,
  unique (customer_id, fingerprint)
);

create table settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

create table credit_packs (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  tier       text,
  credits    int not null check (credits > 0),
  price_ars  numeric(12,2) not null check (price_ars > 0),
  active     boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table transfer_reports (
  id                uuid primary key default gen_random_uuid(),
  reseller_id       uuid not null references users(id),
  amount_ars        numeric(12,2),
  method            text not null check (method in ('transfer','cash','usdt')),
  reference         text,
  credits_requested int not null check (credits_requested > 0),
  status            text not null default 'pending' check (status in ('pending','approved','rejected')),
  credits_granted   int,
  resolved_by       uuid references users(id),
  resolved_at       timestamptz,
  resolution_note   text,
  created_at        timestamptz not null default now()
);

create table catalog_categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  type       text not null check (type in ('live','movie','series')),
  sort_order int not null default 0,
  hidden     boolean not null default false,
  unique (name, type)
);

create table catalog_items (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid references catalog_categories(id) on delete set null,
  type        text not null check (type in ('live','movie','series')),
  title       text not null,
  logo_url    text,
  source_url  text not null unique,     -- NUNCA se expone al cliente
  tvg_id      text,
  featured    boolean not null default false,
  hidden      boolean not null default false,   -- oculto / en mantenimiento
  sort_order  int not null default 0,
  metadata    jsonb not null default '{}',      -- series: {series, season, episode}; películas: {year, poster, ...}
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index items_cat_idx on catalog_items(category_id, sort_order);
create index items_type_idx on catalog_items(type);

create table watch_progress (
  customer_id uuid not null references users(id),
  item_id     uuid not null references catalog_items(id) on delete cascade,
  position_s  int not null,
  duration_s  int,
  updated_at  timestamptz not null default now(),
  primary key (customer_id, item_id)
);

create table favorites (
  customer_id uuid not null references users(id),
  item_id     uuid not null references catalog_items(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (customer_id, item_id)
);

create table app_versions (
  id           uuid primary key default gen_random_uuid(),
  version_code int not null unique,
  version_name text not null,
  apk_url      text not null,
  notes        text,
  mandatory    boolean not null default false,
  created_at   timestamptz not null default now()
);

create table announcements (
  id         uuid primary key default gen_random_uuid(),
  message    text not null,
  starts_at  timestamptz not null default now(),
  ends_at    timestamptz,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

insert into settings (key, value) values
  ('brand_name',               '"TuMarca"'),
  ('days_per_credit',          '30'),
  ('credit_cost_by_screens',   '{"1":1,"2":1,"3":1}'),
  ('demo_hours_allowed',       '[1,2]'),
  ('default_daily_demo_limit', '15'),
  ('apk_download_url',         '"https://tumarca.com/app.apk"'),
  ('downloader_code',          '""'),
  ('web_tv_url',               '"https://tv.tumarca.com"'),
  ('low_balance_threshold',    '2');
