-- EquiAnalyse — Réussite des entraîneurs avec leurs DÉBUTANTS (premières sorties),
-- agrégée sur tout l'index PMU (pmu_perf). Sert la pastille « 🐣 Écurie qui lance
-- bien » sur les partants inédits. À exécuter dans Supabase (SQL Editor → Run).
-- AUCUN re-crawl requis : on dérive le débutant de la 1ʳᵉ apparition de chaque
-- cheval dans l'index.
--
-- Détection d'un débutant : `distinct on (cheval_norm)` trié par date croissante
-- = la course la plus ancienne connue pour ce cheval, avec l'entraîneur de CE
-- jour-là. Garde anti-censure : on écarte les chevaux dont la 1ʳᵉ apparition tombe
-- dans les 45 premiers jours de la fenêtre indexée (ils avaient probablement déjà
-- couru AVANT le début du backfill → faux débutants). Sur un backfill ~1 an, les
-- vrais débutants restants sont massivement des 2/3 ans qui n'avaient jamais couru.

drop function if exists trainer_debut_stats(int);
create or replace function trainer_debut_stats(min_runs int default 5)
returns table (
  entraineur      text,
  entraineur_norm text,
  debuts          bigint,
  wins            bigint,
  podiums         bigint
)
language sql stable as $$
  with bounds as (select min(date) as d0 from pmu_perf),
  firsts as (
    select distinct on (cheval_norm)
      cheval_norm, entraineur, entraineur_norm, rang, date
    from pmu_perf
    where cheval_norm is not null and cheval_norm <> ''
    order by cheval_norm, date asc
  )
  select
    max(f.entraineur)                     as entraineur,
    f.entraineur_norm,
    count(*)                              as debuts,
    count(*) filter (where f.rang = 1)    as wins,
    count(*) filter (where f.rang <= 3)   as podiums
  from firsts f, bounds b
  where f.entraineur_norm is not null and f.entraineur_norm <> ''
    and f.date > b.d0 + interval '45 days'
  group by f.entraineur_norm
  having count(*) >= min_runs
  order by count(*) filter (where f.rang <= 3)::numeric / count(*) desc;
$$;

grant execute on function trainer_debut_stats(int) to anon;
