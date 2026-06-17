-- EquiAnalyse — Aptitude distance des étalons (pères) : rendement des produits par
-- tranche de distance, agrégé sur tout l'index PMU (pmu_perf). Pendant « distance »
-- de l'Élevage × terrain. À exécuter dans Supabase (SQL Editor → coller → Run).
-- AUCUN re-crawl requis : `distance` est déjà indexée par server/indexer.mjs.
--
-- Les tranches DOIVENT rester alignées avec distanceBucket() côté front
-- (src/services/stats.js) : sprint <1600, mile 1600-2000, inter 2000-2400,
-- long 2400-3000, stayer ≥3000.

drop function if exists sire_distance_stats(int);
drop function if exists sire_distance_stats(int, text);
create or replace function sire_distance_stats(min_runs int default 30, fam text default null)
returns table (
  pere      text,
  runs      bigint,
  wins      bigint,
  podiums   bigint,
  taux      numeric,
  distances jsonb
)
language sql stable as $$
  with base as (
    select
      pere,
      rang,
      case
        when distance < 1600 then 'sprint'
        when distance < 2000 then 'mile'
        when distance < 2400 then 'inter'
        when distance < 3000 then 'long'
        else 'stayer'
      end as tranche
    from pmu_perf
    where pere is not null and pere <> '' and rang is not null and distance is not null
      and (fam is null
        or (fam = 'plat'     and discipline = 'PLAT')
        or (fam = 'obstacle' and discipline in ('HAIE', 'STEEPLECHASE', 'CROSS'))
        or (fam = 'trot'     and discipline in ('ATTELE', 'MONTE')))
  ),
  per_tr as (
    select pere, tranche,
      count(*)                          as runs,
      count(*) filter (where rang <= 3) as podiums,
      count(*) filter (where rang = 1)  as wins
    from base
    group by pere, tranche
  ),
  tr_json as (
    select pere,
      jsonb_object_agg(tranche, jsonb_build_object('runs', runs, 'podiums', podiums, 'wins', wins)) as distances
    from per_tr
    group by pere
  ),
  totals as (
    select pere,
      count(*)                          as runs,
      count(*) filter (where rang = 1)  as wins,
      count(*) filter (where rang <= 3) as podiums
    from base
    group by pere
  )
  select
    t.pere, t.runs, t.wins, t.podiums,
    round(t.wins::numeric / nullif(t.runs, 0), 4) as taux,
    coalesce(j.distances, '{}'::jsonb)            as distances
  from totals t
  left join tr_json j using (pere)
  where t.runs >= min_runs
  order by t.wins desc, taux desc
  limit 100;
$$;

grant execute on function sire_distance_stats(int, text) to anon;
