-- =====================================================================
-- 0016 — Histórico da análise de técnica (só números e textos, sem vídeo). Acréscimo.
-- =====================================================================
create table if not exists public.analysis_history (
  trainer_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  primary key (trainer_id, id)
);
alter table public.analysis_history enable row level security;
drop policy if exists trainer_analysis_history on public.analysis_history;
create policy trainer_analysis_history on public.analysis_history for all
  using (is_trainer() and trainer_id = auth.uid())
  with check (is_trainer() and trainer_id = auth.uid());
grant select, insert on public.analysis_history to authenticated;
