-- Floorguard Contractor Engine (ECOS for FGP) — V1 schema draft.
-- Mirrors the pilot's localStorage document (src/v1/store/seed.js) one collection per table.
-- Money is numeric(12,2). Flexible shapes the pilot keeps as nested objects stay jsonb until they settle.
-- RLS: see the policy sketch at the bottom; every UI gate in src/v1/config/access.js must be enforced here or in RPCs.

create extension if not exists "pgcrypto";

-- ───────────────────────── Platform ─────────────────────────

create table corporate_settings (
  id boolean primary key default true check (id),           -- single row
  membership_pricing jsonb not null default '{"bronze":0,"silver":149,"gold":null}',
  territory_radius_miles numeric not null default 110,      -- stand-in for the 2-hour drive-time radius
  updated_at timestamptz not null default now()
);

create table distributors (
  id text primary key,                                      -- slug; also the referral code (?ref=)
  name text not null,
  address text, city text, state text, zip text,
  lat double precision, lng double precision,
  phone text, email text,
  po_delivery text not null default 'email' check (po_delivery in ('email','pos','both')),
  pos_source text not null default 'none',                  -- 'square', 'csv', 'api', 'none'
  price_levels jsonb not null,                              -- [{id,label,discountPct}]
  price_list_updated_at timestamptz,
  referral_code text unique,
  created_at timestamptz not null default now()
);

-- Distributor price list mapped to FGP SKUs ("productKey:kitSize" in the pilot).
create table distributor_prices (
  distributor_id text references distributors(id) on delete cascade,
  sku text not null,
  unit_price numeric(12,2) not null,
  pos_sku text,
  updated_at timestamptz not null default now(),
  primary key (distributor_id, sku)
);

-- ───────────────────────── Contractors ─────────────────────────

create table companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  zip text not null,
  place text, lat double precision, lng double precision,
  phone text, email text,
  status text not null default 'pending' check (status in ('pending','active','suspended')),
  certified boolean not null default false,
  membership text not null default 'bronze' check (membership in ('bronze','silver','gold')),
  stripe_customer_id text, stripe_subscription_id text,     -- keep the existing Stripe flow; webhook sets membership
  distributor_id text references distributors(id),
  price_level_id text not null default 'list',              -- id within distributors.price_levels, set by the distributor
  routing jsonb not null default '{}',                      -- {status, reason, miles, candidates, overriddenBy}
  customer_class text check (customer_class in ('new','returning','current')),
  last_outside_purchase_at timestamptz,                     -- last FGP/distributor purchase outside ECOS
  fgp_midwest_existing boolean not null default false,      -- excluded from revenue share
  referred_by text references distributors(id),
  settings jsonb not null,                                  -- shop settings: crew rates, burden, overhead, targets, rate table
  brand jsonb not null default '{}',                        -- {primary, accent, logo}
  counters jsonb not null default '{"quote":1000,"job":100,"po":1000}',
  created_at timestamptz not null default now()
);

-- One row per login. auth_user_id links to Supabase Auth.
create table profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete cascade,
  kind text not null check (kind in ('contractor','distributor','corporate')),
  company_id uuid references companies(id) on delete cascade,
  distributor_id text references distributors(id),
  role text not null check (role in ('owner','sales','dispatcher','tech','distributor','corporate')),
  name text not null,
  email text not null,
  phone text,
  pay_rate numeric(8,2),                                    -- owner-set; hidden from everyone but the owner
  commission_pct numeric(5,2),
  color text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((kind = 'contractor') = (company_id is not null)),
  check ((kind = 'distributor') = (distributor_id is not null))
);

create table customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null, phone text, email text, address text, zip text,
  source text not null default 'manual',                    -- manual | lead | ghl
  ghl_contact_id text, qbo_customer_id text,
  created_at timestamptz not null default now()
);

-- ───────────────────────── Systems library ─────────────────────────

create table systems (
  id text primary key,
  code text not null,
  label text not null,
  status text not null check (status in ('review','published','rejected','custom')),
  scope text not null check (scope in ('fgp','company')),
  company_id uuid references companies(id) on delete cascade,  -- custom systems (Silver+)
  primer text not null default 'HyperPrime MVB',            -- MVB is always the primer (FGP policy)
  price_range text,
  layers jsonb not null,                                    -- [{layer, product, notes}]
  source text,                                              -- spreadsheet | TDS pre-fill | contractor custom
  submitted_by uuid references profiles(id),
  reviewed_by uuid references profiles(id),
  published_at timestamptz,
  warnings jsonb not null default '[]',
  check (status <> 'published' or primer ilike '%mvb%' or primer ilike '%mv2112%')
);

-- ───────────────────────── Leads, quotes, jobs ─────────────────────────

create table leads (
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text, email text, zip text not null,
  place text, lat double precision, lng double precision,
  project text, sf numeric,
  source text not null default 'fgp-site',                  -- fgp-site | ghl
  status text not null default 'new' check (status in ('new','contacted','quoted','won','lost')),
  routing jsonb not null default '{}',
  assigned_company_id uuid references companies(id),        -- null = corporate routing queue
  quote_id uuid,
  history jsonb not null default '[]',
  created_at timestamptz not null default now()
);

create table quotes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  number text not null,
  path text not null check (path in ('questionnaire','manual')),
  status text not null check (status in ('draft','pending_approval','approved','sent','accepted','declined')),
  customer_id uuid references customers(id),
  salesperson_id uuid references profiles(id),
  lead_id uuid references leads(id),
  title text, system_key text references systems(id), sf numeric,
  input jsonb,                                              -- questionnaire answers
  calc jsonb,                                               -- engine output at save time
  lines jsonb not null default '[]',                        -- custom/manual lines: {kind, description, qty, unit, unitPrice, unitCost, customerHidden}
  discount jsonb not null default '{"type":"pct","value":0}',
  tax_rate_pct numeric(5,2) not null default 0,
  commission_pct numeric(5,2), contingency_pct numeric(5,2),
  manual jsonb,                                             -- manual-path overhead settings
  base_price_override numeric(12,2),
  totals_snapshot jsonb not null,                           -- revenue, knownCost, profit, profitPct, signal — recompute server-side
  scope text, notes text,
  approval jsonb,                                           -- red go/no-go: {requestedBy, reason, decidedBy, decision}
  job_id uuid,
  created_at timestamptz not null default now(),
  sent_at timestamptz, accepted_at timestamptz,
  unique (company_id, number)
);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  number text not null,
  quote_id uuid references quotes(id),
  customer_id uuid references customers(id),
  title text, address text, system_key text, sf numeric,
  status text not null check (status in ('unscheduled','scheduled','en_route','in_progress','complete','cancelled')),
  revenue numeric(12,2), quoted_cost numeric(12,2), quoted_materials_cost numeric(12,2), quoted_labor_hours numeric,
  scheduled_days int, gap_days int, crew_size int,
  planned_materials jsonb not null default '[]',            -- quantities for the tech job sheet (prices stripped in the tech API)
  notes text,
  status_history jsonb not null default '[]',
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (company_id, number)
);
alter table quotes add constraint quotes_job_fk foreign key (job_id) references jobs(id);
alter table leads add constraint leads_quote_fk foreign key (quote_id) references quotes(id);

-- Days are not always consecutive (cure/recoat gaps).
create table job_days (
  job_id uuid references jobs(id) on delete cascade,
  day date not null,
  tech_ids uuid[] not null default '{}',
  primary key (job_id, day)
);

-- Owner-entered actuals, one row per phase. Price is stored on each line so later price changes don't rewrite history.
create table job_actuals (
  job_id uuid references jobs(id) on delete cascade,
  phase text not null check (phase in ('prep','basecoat','topcoat','flake','closeout')),
  hours numeric, notes text,
  data jsonb not null default '{}',                         -- phase fields: partA/partB/ratio, gallons, lbsBroadcast, lbsLeftover, sku, unitPrice
  lines jsonb not null default '[]',                        -- [{description, qty, unit, unitPrice}]
  entered_by uuid references profiles(id),
  entered_at timestamptz not null default now(),
  primary key (job_id, phase)
);

-- ───────────────────────── Time ─────────────────────────

create table time_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references profiles(id),
  job_id uuid references jobs(id),
  start_at timestamptz not null,
  end_at timestamptz,
  approved boolean not null default false,
  source text not null default 'clock',                     -- clock | manual
  presence jsonb not null default '[]',                     -- "still on site?" confirmations
  check (end_at is null or end_at > start_at)
);
create unique index one_open_entry_per_user on time_entries (user_id) where end_at is null;

-- ───────────────────────── Purchasing ─────────────────────────

create table vendors (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null, email text, phone text
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  kind text not null check (kind in ('fgp','vendor')),
  company_id uuid not null references companies(id),
  distributor_id text references distributors(id),          -- null + status routing_review = corporate queue
  vendor_id uuid references vendors(id),
  job_id uuid references jobs(id),
  source text,                                              -- calculator | manual | job
  status text not null check (status in ('routing_review','submitted','accepted','staged','filled','cancelled','draft','sent')),
  total numeric(12,2) not null,
  filled_amount numeric(12,2),                              -- only filled orders count toward revenue share
  customer_class text check (customer_class in ('new','returning','current')),  -- snapshot at submit
  fgp_midwest_existing boolean not null default false,      -- snapshot at submit
  lines jsonb not null default '[]',                        -- [{sku, product, kitSize, qty, unitCost, lineCost}] at the contractor's price
  notes text,
  pos_pushed boolean not null default false,
  history jsonb not null default '[]',
  submitted_at timestamptz, accepted_at timestamptz, filled_at timestamptz,
  check ((kind = 'vendor') = (vendor_id is not null))
);

-- Monthly reconciliation view for FGP Corporate.
create view rev_share_monthly as
select
  date_trunc('month', filled_at) as month,
  distributor_id,
  company_id,
  customer_class,
  sum(filled_amount) as filled,
  sum(case when fgp_midwest_existing then 0
           when customer_class in ('new','returning') then filled_amount * 0.03
           else filled_amount * 0.01 end) as share_owed
from orders
where kind = 'fgp' and status = 'filled'
group by 1, 2, 3, 4;

-- ───────────────────────── Integrations ─────────────────────────

-- Every GHL / QBO / POS / email side effect lands here first; workers deliver and mark status.
create table outbox (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  system text not null,                                     -- GHL | QBO | Email | Distributor POS
  event text not null,                                      -- quote.sent, job.en_route, po.submitted, ...
  ref text,
  summary text,
  payload jsonb,
  status text not null default 'pending' check (status in ('pending','sent','failed','stub')),
  attempts int not null default 0,
  last_error text
);

-- ───────────────────────── RLS sketch ─────────────────────────
-- Helper: current profile.
create or replace function me() returns profiles language sql stable security definer as $$
  select * from profiles where auth_user_id = auth.uid() limit 1
$$;

alter table companies enable row level security;
alter table profiles enable row level security;
alter table customers enable row level security;
alter table quotes enable row level security;
alter table jobs enable row level security;
alter table job_days enable row level security;
alter table job_actuals enable row level security;
alter table time_entries enable row level security;
alter table orders enable row level security;
alter table vendors enable row level security;
alter table leads enable row level security;
alter table systems enable row level security;
alter table distributor_prices enable row level security;

-- Corporate reads everything.
create policy corp_read_companies on companies for select using ((me()).kind = 'corporate');
create policy corp_read_orders on orders for select using ((me()).kind = 'corporate');

-- Contractors see their own company; distributors see companies routed to them.
create policy own_company on companies for select using (id = (me()).company_id);
create policy dist_companies on companies for select using (distributor_id = (me()).distributor_id);

-- Quotes: owner sees all company quotes; sales sees own; dispatcher/tech none (techs get jobs via a price-free view).
create policy quotes_owner on quotes for all using (company_id = (me()).company_id and (me()).role = 'owner');
create policy quotes_sales on quotes for all using (company_id = (me()).company_id and (me()).role = 'sales' and salesperson_id = (me()).id);
-- NOTE: salespeople must not read cost/margin. Serve quotes to sales through an RPC that strips calc.costs,
-- lines.unitCost and totals_snapshot cost fields, returning only price + go/no-go signal.

-- Jobs: owner/dispatcher see all company jobs; techs only jobs they're on, through a view without money columns.
create policy jobs_mgr on jobs for all using (company_id = (me()).company_id and (me()).role in ('owner','dispatcher'));
create view tech_jobs as
  select j.id, j.number, j.title, j.address, j.system_key, j.sf, j.status, j.notes,
         (select jsonb_agg(jsonb_build_object('product', m->>'product', 'layer', m->>'layer', 'qty', m->'qty', 'kitSize', m->>'kitSize'))
            from jsonb_array_elements(j.planned_materials) m) as planned_materials
  from jobs j
  where exists (select 1 from job_days d where d.job_id = j.id and (me()).id = any(d.tech_ids));

-- Time: techs read/insert their own; owner/dispatcher review company entries.
create policy time_own on time_entries for all using (user_id = (me()).id);
create policy time_mgr on time_entries for all using (company_id = (me()).company_id and (me()).role in ('owner','dispatcher'));

-- Orders: contractor owner sees own; distributor sees orders routed to him and may update status/filled_amount only (enforce in RPC).
create policy orders_owner on orders for all using (company_id = (me()).company_id and (me()).role = 'owner');
create policy orders_dist on orders for select using (distributor_id = (me()).distributor_id);

-- Membership gates (Silver: manual quote, branded estimate, manual/vendor POs, custom systems; Gold: calendar,
-- time clock, dispatch, actuals) must be checked in the RPCs/edge functions that create those records.
