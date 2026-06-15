-- EquiAnalyse — Cordes par hippodrome depuis NOTRE index PMU (pmu_perf).
-- À exécuter dans Supabase (SQL Editor → coller → Run) APRÈS supabase_schema.sql
-- (colonne `corde`) ET un (re-)crawl de l'indexeur peuplant la corde
-- (node --env-file=.env server/indexer.mjs --days 365).
--
-- Complète TurfData : couvre TOUS les hippodromes que PMU fait courir (pas seulement
-- les ~115 de TurfData). La corde compte surtout au plat → discipline filtrée sur PLAT
-- par défaut. 100 % données réelles : on agrège les arrivées officielles PMU.
--
-- Renvoie { runs, cordes:[{corde,runs,wins,podiums}], parDistance:{S,M,I,T,L:[...]} }.
-- Catégories de distance alignées avec categoryForDistance() (src/components/CordesPanel.jsx).

drop function if exists corde_stats(text, text);
create or replace function corde_stats(hippo text, fam text default 'plat')
returns jsonb
language sql
stable
as $$
  with rws as (
    select corde, distance, rang,
      case
        when distance <= 1200 then 'S'
        when distance <= 1700 then 'M'
        when distance <= 2100 then 'I'
        when distance <= 2800 then 'T'
        else 'L'
      end as cat
    from pmu_perf
    where hippodrome = hippo
      and pays = 'FRANCE'
      and corde is not null
      and (fam is null
        or (fam = 'plat'     and discipline = 'PLAT')
        or (fam = 'obstacle' and discipline in ('HAIE', 'STEEPLECHASE', 'CROSS')))
  ),
  -- Agrégat par corde (global, toutes distances).
  glob as (
    select corde,
      count(*)                          as runs,
      count(*) filter (where rang = 1)  as wins,
      count(*) filter (where rang <= 3) as podiums
    from rws group by corde
  ),
  -- Agrégat par corde ET catégorie de distance.
  bycat as (
    select cat, corde,
      count(*)                          as runs,
      count(*) filter (where rang = 1)  as wins,
      count(*) filter (where rang <= 3) as podiums
    from rws group by cat, corde
  )
  select jsonb_build_object(
    'runs', (select count(*) from rws),
    'cordes', coalesce((
      select jsonb_agg(jsonb_build_object('corde', corde, 'runs', runs, 'wins', wins, 'podiums', podiums)
                       order by wins desc, runs desc)
      from glob), '[]'::jsonb),
    'parDistance', coalesce((
      select jsonb_object_agg(cat, arr) from (
        select cat, jsonb_agg(jsonb_build_object('corde', corde, 'runs', runs, 'wins', wins, 'podiums', podiums)
                              order by wins desc, runs desc) as arr
        from bycat group by cat
      ) t), '{}'::jsonb)
  );
$$;

grant execute on function corde_stats(text, text) to anon;
