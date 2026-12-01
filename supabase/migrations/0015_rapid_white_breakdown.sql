-- YMAX PRO WHITE (new Rapid category from 2026-11, rolled into ymax) split by
-- where the sale came from. Rapid's daily DynamicReport has the customer's
-- CellPhone per line; each WHITE buyer's phone is matched against Zoho Leads
-- closed that month (Lead_Status '1נסגרה עסקה', type ymax). Matched buyers
-- take that lead's channel (paid / organic / mailing via classifyChannel);
-- unmatched buyers are 'spa' -- money that lands in ספה ושדרוגים.
-- Written by the sales-email import (full replace per month).
create table public.rapid_white_breakdown (
  id uuid primary key default gen_random_uuid(),
  month date not null,
  channel text not null check (channel in ('paid', 'organic', 'mailing', 'spa')),
  customers integer not null,
  amount numeric not null,
  synced_at timestamptz not null default now(),
  unique (month, channel)
);

alter table public.rapid_white_breakdown enable row level security;

create policy "authenticated read rapid_white_breakdown" on public.rapid_white_breakdown
  for select to authenticated using (true);

grant all on table public.rapid_white_breakdown to anon, authenticated, service_role;
