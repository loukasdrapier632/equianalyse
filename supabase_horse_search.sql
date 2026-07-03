-- EquiAnalyse — Recherche de chevaux dans TOUT l'index PMU (onglet Recherche).
-- À exécuter une fois dans Supabase : SQL Editor → coller → Run.
-- Prérequis : table pmu_perf (supabase_schema.sql) alimentée par server/indexer.mjs.
-- Permet de trouver un cheval JAMAIS croisé dans l'app (à la France Galop) : la
-- fiche se reconstruit ensuite depuis sa dernière course indexée.

-- Recherche « contient » rapide sur le nom normalisé (trigrammes).
create extension if not exists pg_trgm;
create index if not exists idx_pmu_perf_cheval_trgm on pmu_perf using gin (cheval_norm gin_trgm_ops);

-- q DOIT être déjà normalisé côté client (normName de history.js : minuscules,
-- sans accents) — même convention que cheval_norm écrit par l'indexeur.
create or replace function search_chevaux(q text, lim int default 12)
returns jsonb
language sql
stable
as $$
  with matches as (
    select
      cheval_norm,
      max(cheval)                                    as cheval,
      count(*)                                       as runs,
      count(*) filter (where rang = 1)               as wins,
      count(*) filter (where rang <= 3)              as podiums,
      max(date)                                      as last_date,
      (array_agg(hippodrome order by date desc))[1]  as last_hippodrome,
      (array_agg(discipline order by date desc))[1]  as last_discipline,
      (array_agg(rang       order by date desc))[1]  as last_rang,
      (array_agg(entraineur order by date desc))[1]  as entraineur,
      -- les noms qui COMMENCENT par la saisie passent devant ceux qui la contiennent
      min(case when cheval_norm like q || '%' then 0 else 1 end) as pref
    from pmu_perf
    where cheval_norm like '%' || q || '%'
    group by cheval_norm
    order by pref, runs desc, last_date desc
    limit lim
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'nom',            cheval,
    'runs',           runs,
    'wins',           wins,
    'podiums',        podiums,
    'lastDate',       last_date,
    'lastHippodrome', last_hippodrome,
    'lastDiscipline', last_discipline,
    'lastRang',       last_rang,
    'entraineur',     entraineur
  ) order by pref, runs desc), '[]'::jsonb)
  from matches;
$$;

grant execute on function search_chevaux(text, int) to anon;
