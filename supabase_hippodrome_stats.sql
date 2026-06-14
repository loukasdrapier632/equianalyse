-- EquiAnalyse — Stats GLOBALES par hippodrome (onglet Data).
-- À exécuter une fois dans Supabase : SQL Editor → coller → Run.
-- Prérequis : table pmu_perf (supabase_schema.sql) alimentée par server/indexer.mjs.
-- Les agrégats PostgREST étant désactivés, on passe par une vue + une fonction RPC
-- qui tournent côté Postgres (rapides, même sur 200k+ lignes).

-- Index dédié aux filtres par hippodrome.
create index if not exists idx_pmu_perf_hippo on pmu_perf (hippodrome);

-- Liste des hippodromes indexés, triés par volume → alimente le sélecteur.
create or replace view hippodrome_list as
select
  hippodrome,
  count(distinct (date, r, c)) as courses,
  count(*)                     as partants,
  min(date)                    as from_date,
  max(date)                    as to_date
from pmu_perf
where coalesce(hippodrome, '') <> ''
group by hippodrome
order by courses desc;

grant select on hippodrome_list to anon;

-- Stats détaillées d'un hippodrome (tout l'historique indexé), en un seul appel RPC.
create or replace function hippodrome_stats(hippo text)
returns jsonb
language sql
stable
as $$
  with rws as (
    select * from pmu_perf where hippodrome = hippo
  ),
  races as (
    select date, r, c,
           max(distance)                             as distance,
           max(discipline)                           as discipline,
           count(*)                                  as field,
           min(cote) filter (where cote is not null) as fav_cote
    from rws
    group by date, r, c
  ),
  fav as (  -- le favori (plus petite cote) a-t-il gagné ? (gère les ex æquo)
    select rc.date, rc.r, rc.c,
           bool_or(rw.rang = 1 and rw.cote = rc.fav_cote) as fav_won
    from races rc
    join rws rw using (date, r, c)
    where rc.fav_cote is not null
    group by rc.date, rc.r, rc.c
  ),
  jockeys as (
    select jockey,
           count(*)                          as runs,
           count(*) filter (where rang = 1)  as wins,
           count(*) filter (where rang <= 3) as podiums
    from rws
    where coalesce(jockey, '') <> ''
    group by jockey
    having count(*) >= 15
    order by wins desc, podiums desc
    limit 12
  ),
  entraineurs as (
    select entraineur,
           count(*)                          as runs,
           count(*) filter (where rang = 1)  as wins,
           count(*) filter (where rang <= 3) as podiums
    from rws
    where coalesce(entraineur, '') <> ''
    group by entraineur
    having count(*) >= 15
    order by wins desc, podiums desc
    limit 12
  ),
  distances as (
    select distance, count(*) as courses
    from races
    where distance is not null
    group by distance
    order by courses desc
    limit 10
  ),
  disciplines as (
    select discipline, count(*) as courses
    from races
    where coalesce(discipline, '') <> ''
    group by discipline
    order by courses desc
  )
  select jsonb_build_object(
    'hippodrome',     hippo,
    'courses',        (select count(*) from races),
    'partants',       (select count(*) from rws),
    'from',           (select min(date) from rws),
    'to',             (select max(date) from rws),
    'avgField',       (select round(avg(field)::numeric, 1) from races),
    'favWinRate',     (select round(avg(case when fav_won then 1 else 0 end)::numeric, 4) from fav),
    'topJockeys',     coalesce((select jsonb_agg(jsonb_build_object('nom', jockey,     'runs', runs, 'wins', wins, 'podiums', podiums)) from jockeys),     '[]'::jsonb),
    'topEntraineurs', coalesce((select jsonb_agg(jsonb_build_object('nom', entraineur, 'runs', runs, 'wins', wins, 'podiums', podiums)) from entraineurs), '[]'::jsonb),
    'distances',      coalesce((select jsonb_agg(jsonb_build_object('distance', distance, 'courses', courses)) from distances),     '[]'::jsonb),
    'disciplines',    coalesce((select jsonb_agg(jsonb_build_object('discipline', discipline, 'courses', courses)) from disciplines), '[]'::jsonb)
  );
$$;

grant execute on function hippodrome_stats(text) to anon;
