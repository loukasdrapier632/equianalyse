-- EquiAnalyse — résumés de course générés par IA EN LOCAL (server/summarize.mjs,
-- via l'abonnement Claude Code `claude -p`, donc AUCUN coût token côté app) puis
-- stockés ici. L'app en prod (Render) les LIT seulement (clé anon, select public).
-- À exécuter une fois dans Supabase : SQL Editor → coller → Run.

create table if not exists course_summary (
  date       date not null,
  r          int  not null,        -- numéro de réunion (R)
  c          int  not null,        -- numéro de course (C)
  hippodrome text,
  libelle    text,
  summary    text not null,        -- texte du résumé (français)
  model      text,                 -- modèle ayant généré (traçabilité)
  created_at timestamptz default now(),
  primary key (date, r, c)
);

-- Lecture publique via la clé anon (l'app est protégée par lien secret ?token=) ;
-- l'écriture passe par la clé service_role du générateur local.
alter table course_summary enable row level security;
drop policy if exists "lecture publique course_summary" on course_summary;
create policy "lecture publique course_summary" on course_summary for select using (true);
