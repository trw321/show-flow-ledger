-- Renting out gear: how many of each you own and what it rents for.
alter table public.equipment
  add column if not exists quantity  numeric,
  add column if not exists day_rate  numeric,
  add column if not exists week_rate numeric;

-- One rental: who has it, for which days, and what. The items keep the name
-- and rates they were rented at, so changing or removing the gear later does
-- not change an old rental.
create table if not exists public.gear_rentals (
  id           uuid primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  client       text not null,
  phone        text,
  start_date   date not null,
  end_date     date not null,
  items        jsonb not null default '[]'::jsonb,
  price        numeric,
  deposit      numeric,
  deposit_back boolean,
  out_on       date,
  back_on      date,
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  modified_at  timestamptz,
  deleted_at   timestamptz
);

alter table public.gear_rentals enable row level security;

create policy "Users read own gear rentals"   on public.gear_rentals for select using (auth.uid() = user_id);
create policy "Users insert own gear rentals" on public.gear_rentals for insert with check (auth.uid() = user_id);
create policy "Users update own gear rentals" on public.gear_rentals for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users delete own gear rentals" on public.gear_rentals for delete using (auth.uid() = user_id);

create or replace trigger gear_rentals_updated_at  before update on public.gear_rentals for each row execute function public.set_updated_at();
create or replace trigger gear_rentals_keep_newest before update on public.gear_rentals for each row execute function public.keep_newest_edit();

create index if not exists gear_rentals_user_updated on public.gear_rentals (user_id, updated_at);
