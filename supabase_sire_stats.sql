-- EquiAnalyse — Élevage × terrain : performance des étalons (pères) par famille de
-- terrain, agrégée sur tout l'index PMU (pmu_perf). À exécuter dans Supabase
-- (SQL Editor → coller → Run) APRÈS supabase_schema.sql et APRÈS un (re-)crawl de
-- l'indexeur peuplant pere/pere_norm/terrain (node --env-file=.env server/indexer.mjs).
--
-- Les familles de terrain DOIVENT rester alignées avec terrainFamily() côté front
-- (src/services/stats.js) : l'ordre compte (« très souple » = terrain gras = lourd).

drop function if exists sire_terrain_stats(int);
drop function if exists sire_terrain_stats(int, text);
create or replace function sire_terrain_stats(min_runs int default 30, fam text default null)
returns table (
  pere     text,
  runs     bigint,
  wins     bigint,
  podiums  bigint,
  taux     numeric,
  terrains jsonb
)
language sql stable as $$
  with base as (
    select
      pere,
      rang,
      case
        when terrain ~* 'lourd|collant|tr[eè]s ?souple' then 'lourd'
        when terrain ~* 'souple'                        then 'souple'
        when terrain ~* 'bon|l[ée]ger|ferme'            then 'bon'
        when terrain ~* 'psf|standard|sable|fibre'      then 'psf'
        else null
      end as famille
    from pmu_perf
    where pere is not null and pere <> '' and rang is not null
      -- L'état du terrain n'existe qu'au galop ; fam distingue plat vs obstacle.
      and (fam is null
        or (fam = 'plat'     and discipline = 'PLAT')
        or (fam = 'obstacle' and discipline in ('HAIE', 'STEEPLECHASE', 'CROSS')))
  ),
  per_fam as (
    select pere, famille,
      count(*)                          as runs,
      count(*) filter (where rang <= 3) as podiums,
      count(*) filter (where rang = 1)  as wins
    from base
    where famille is not null
    group by pere, famille
  ),
  fam_json as (
    select pere,
      jsonb_object_agg(famille, jsonb_build_object('runs', runs, 'podiums', podiums, 'wins', wins)) as terrains
    from per_fam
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
    coalesce(f.terrains, '{}'::jsonb)             as terrains
  from totals t
  left join fam_json f using (pere)
  where t.runs >= min_runs
  order by t.wins desc, taux desc
  limit 100;
$$;

grant execute on function sire_terrain_stats(int, text) to anon;
