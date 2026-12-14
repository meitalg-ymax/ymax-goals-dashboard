-- Branch & consultant reports (Ortal's "דוח סניפים" / "דוח יועצות", Dec 2026).
--
-- 1) rapid_treatment_plans: the raw rows of Rapid's "תוכניות טיפול" report
--    (every closed plan, all planners). All money in the branch and
--    consultant tabs comes from here (תקבולים), per Meital 2026-12-14.
--    Replaced in full on every import of a month.
-- 2) branch_targets: monthly target per branch x domain, plus the split of
--    that target into ממומן+אורגני / דיוור / ירוקים / ספה (the percentages
--    in Ortal's "יעדי סניפים" sheet, "נתונים" tab).
-- 3) consultant_targets: monthly target per consultant, with the name as it
--    appears in Rapid's "צוות מכירות" and in Zoho's יועצת field.
--
-- Apply this file alone in the SQL editor (see memory: never db push).

create table public.rapid_treatment_plans (
  id uuid primary key default gen_random_uuid(),
  month date not null,
  created_date date,
  client text,
  plan_name text,
  closed boolean not null default true,
  planned_by text,
  sales_team text,
  total numeric not null default 0,
  receipts numeric not null default 0,
  plan_type text,
  domain text not null check (domain in ('ymax', 'tech', 'body', 'doctor', 'other')),
  is_referral boolean not null default false,
  synced_at timestamptz not null default now()
);
create index rapid_treatment_plans_month_idx on public.rapid_treatment_plans (month);
alter table public.rapid_treatment_plans enable row level security;
create policy "authenticated read rapid_treatment_plans" on public.rapid_treatment_plans
  for select to authenticated using (true);
grant all on table public.rapid_treatment_plans to anon, authenticated, service_role;

create table public.branch_targets (
  id uuid primary key default gen_random_uuid(),
  month date not null,
  branch text not null check (branch in ('ramat_gan', 'rishon', 'jerusalem', 'haifa')),
  domain text not null check (domain in ('ymax', 'tech', 'body', 'doctor', 'products')),
  target numeric not null default 0,
  pct_funded_organic numeric,
  pct_mailing numeric,
  pct_referrals numeric,
  pct_spa numeric,
  updated_at timestamptz not null default now(),
  unique (month, branch, domain)
);
alter table public.branch_targets enable row level security;
create policy "authenticated read branch_targets" on public.branch_targets
  for select to authenticated using (true);
grant all on table public.branch_targets to anon, authenticated, service_role;

create table public.consultant_targets (
  id uuid primary key default gen_random_uuid(),
  month date not null,
  name text not null,
  rapid_name text,
  zoho_name text,
  branch text check (branch in ('ramat_gan', 'rishon', 'jerusalem', 'haifa')),
  target numeric not null default 0,
  updated_at timestamptz not null default now(),
  unique (month, name)
);
alter table public.consultant_targets enable row level security;
create policy "authenticated read consultant_targets" on public.consultant_targets
  for select to authenticated using (true);
grant all on table public.consultant_targets to anon, authenticated, service_role;
