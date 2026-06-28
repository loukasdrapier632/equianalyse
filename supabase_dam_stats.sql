-- EquiAnalyse — Élevage × terrain : performance des POULINIÈRES (mères) par famille
-- de terrain, agrégée sur tout l'index PMU (pmu_perf). Pendant maternel de
-- supabase_sire_stats.sql. À exécuter dans Supabase (SQL Editor → coller → Run)
-- APRÈS supabase_schema.sql (colonnes mere/mere_norm) et APRÈS un (re-)crawl de
-- l'indexeur peuplant mere/mere_norm/terrain (node --env-file=.env server/indexer.mjs).
--
-- Les familles de terrain DOIVENT rester alignées avec terrainFamily() côté front
-- (src/services/stats.js) : l'ordre compte (« très souple » = terrain gras = lourd).

drop function if exists dam_terrain_stats(int);
drop function if exists dam_terrain_stats(int, text);
create or replace function dam_terrain_stats(min_runs int default 30, fam text default null)
returns table (
  mere     text,
  runs     bigint,
  wins     bigint,
  podiums  bigint,
  taux     numeric,
  terrains jsonb
)
language sql stable as $$
  with base as (
    select
      mere,
      rang,
      case
        when terrain ~* 'lourd|collant|tr[eè]s ?souple' then 'lourd'
        when terrain ~* 'souple'                        then 'souple'
        when terrain ~* 'bon|l[ée]ger|ferme'            then 'bon'
        when terrain ~* 'psf|standard|sable|fibre'      then 'psf'
        else null
      end as famille
    from pmu_perf
    where mere is not null and mere <> '' and rang is not null
      -- L'état du terrain n'existe qu'au galop ; fam distingue plat vs obstacle.
      and (fam is null
        or (fam = 'plat'     and discipline = 'PLAT')
        or (fam = 'obstacle' and discipline in ('HAIE', 'STEEPLECHASE', 'CROSS')))
  ),
  per_fam as (
    select mere, famille,
      count(*)                          as runs,
      count(*) filter (where rang <= 3) as podiums,
      count(*) filter (where rang = 1)  as wins
    from base
    where famille is not null
    group by mere, famille
  ),
  fam_json as (
    select mere,
      jsonb_object_agg(famille, jsonb_build_object('runs', runs, 'podiums', podiums, 'wins', wins)) as terrains
    from per_fam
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
    coalesce(f.terrains, '{}'::jsonb)             as terrains
  from totals t
  left join fam_json f using (mere)
  where t.runs >= min_runs
  order by t.wins desc, taux desc
  limit 100;
$$;

grant execute on function dam_terrain_stats(int, text) to anon;
