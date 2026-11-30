-- =====================================================================
-- 0015 — Agenda do presencial: horários fixos, aulas avulsas e cancelamentos (sincroniza entre aparelhos). Acréscimo.
-- =====================================================================
create table if not exists public.schedule (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.students(id) on delete cascade,
  kind        text not null,            -- fixo | avulso | cancelado
  dow         int,                      -- 0 domingo … 6 sábado (fixo)
  date        date,                     -- avulso / cancelado
  time        text not null,            -- "07:00"
  minutes     int not null default 60,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted     boolean not null default false,
  synced_at   timestamptz not null default clock_timestamp()
);
create index if not exists schedule_synced_at_idx on public.schedule (synced_at);
drop trigger if exists schedule_touch_synced on public.schedule;
create trigger schedule_touch_synced before insert or update on public.schedule
  for each row execute function touch_synced_at();

alter table public.schedule enable row level security;
drop policy if exists trainer_schedule on public.schedule;
create policy trainer_schedule on public.schedule for all
  using (is_trainer() and student_id in (select id from public.students where trainer_id = auth.uid()))
  with check (is_trainer() and student_id in (select id from public.students where trainer_id = auth.uid()));
grant select, insert, update, delete on public.schedule to authenticated;
