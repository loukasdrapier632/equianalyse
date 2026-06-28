-- EquiAnalyse — Aptitude distance des POULINIÈRES (mères) : rendement des produits
-- par tranche de distance, agrégé sur tout l'index PMU (pmu_perf). Pendant maternel
-- de supabase_sire_distance_stats.sql. À exécuter dans Supabase (SQL Editor → Run)
-- APRÈS supabase_schema.sql (colonnes mere/mere_norm) et un (re-)crawl peuplant mere.
--
-- Les tranches DOIVENT rester alignées avec distanceBucket() côté front
-- (src/services/stats.js) : sprint <1600, mile 1600-2000, inter 2000-2400,
-- long 2400-3000, stayer ≥3000.

drop function if exists dam_distance_stats(int);
drop function if exists dam_distance_stats(int, text);
create or replace function dam_distance_stats(min_runs int default 30, fam text default null)
returns table (
  mere      text,
  runs      bigint,
  wins      bigint,
  podiums   bigint,
  taux      numeric,
  distances jsonb
)
language sql stable as $$
  with base as (
    select
      mere,
      rang,
      case
        when distance < 1600 then 'sprint'
        when distance < 2000 then 'mile'
        when distance < 2400 then 'inter'
        when distance < 3000 then 'long'
        else 'stayer'
      end as tranche
    from pmu_perf
    where mere is not null and mere <> '' and rang is not null and distance is not null
      and (fam is null
        or (fam = 'plat'     and discipline = 'PLAT')
        or (fam = 'obstacle' and discipline in ('HAIE', 'STEEPLECHASE', 'CROSS'))
        or (fam = 'trot'     and discipline in ('ATTELE', 'MONTE')))
  ),
  per_tr as (
    select mere, tranche,
      count(*)                          as runs,
      count(*) filter (where rang <= 3) as podiums,
      count(*) filter (where rang = 1)  as wins
    from base
    group by mere, tranche
  ),
  tr_json as (
    select mere,
      jsonb_object_agg(tranche, jsonb_build_object('runs', runs, 'podiums', podiums, 'wins', wins)) as distances
    from per_tr
    group by mere
  ),
  totals as (
    select mere,
      count(*)                          as runs,
      count(*) filter (where rang = 1)  as wins,
      count(*) filter (where rang <= 3) as podiums
    from base
    group by mere
  )
  select
    t.mere, t.runs, t.wins, t.podiums,
    round(t.wins::numeric / nullif(t.runs, 0), 4) as taux,
    coalesce(j.distances, '{}'::jsonb)            as distances
  from totals t
  left join tr_json j using (mere)
  where t.runs >= min_runs
  order by t.wins desc, taux desc
  limit 100;
$$;

grant execute on function dam_distance_stats(int, text) to anon;
