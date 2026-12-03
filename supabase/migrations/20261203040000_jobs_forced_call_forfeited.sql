-- A forced call you didn't report when it happened is forfeited: no double time for it.
alter table public.jobs add column if not exists forced_call_forfeited boolean;
