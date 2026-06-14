-- EquiAnalyse — Stats GLOBALES saison + tendances (onglet Data).
-- À exécuter une fois dans Supabase : SQL Editor → coller → Run.
-- Prérequis : table pmu_perf (supabase_schema.sql) alimentée par server/indexer.mjs.
-- Agrégats PostgREST désactivés → on passe par des fonctions RPC côté Postgres.

-- Tendances de l'index : années dispo (pour le sélecteur), volume mensuel (24 mois),
-- répartition par discipline. Tout l'historique indexé, indépendant de la saison.
create or replace function index_trends()
returns jsonb
language sql
stable
as $$
  with races as (
    select date, r, c, max(discipline) as discipline
    from pmu_perf
    group by date, r, c
  )
  select jsonb_build_object(
    'years', coalesce((
      select jsonb_agg(jsonb_build_object('year', y, 'courses', n) order by y desc)
      from (select extract(year from date)::int as y, count(*) as n from races group by 1) t
    ), '[]'::jsonb),
    'months', coalesce((
      select jsonb_agg(jsonb_build_object('month', m, 'courses', n) order by m)
      from (
        select to_char(date, 'YYYY-MM') as m, count(*) as n
        from races
        where date >= (current_date - interval '24 months')
        group by 1
      ) t
    ), '[]'::jsonb),
    'disciplines', coalesce((
      select jsonb_agg(jsonb_build_object('discipline', discipline, 'courses', n) order by n desc)
      from (select discipline, count(*) as n from races where coalesce(discipline, '') <> '' group by 1) t
    ), '[]'::jsonb)
  );
$$;

grant execute on function index_trends() to anon;

-- Classements d'une saison : meilleurs jockeys, entraîneurs et chevaux par victoires.
-- yr = null → toutes les saisons. fam = 'plat' | 'trot' | 'obstacle' | null (toutes
-- disciplines) pour distinguer les familles (un driver de trot et un jockey de plat
-- n'ont rien à faire dans le même classement). Le filtre de dates exploite l'index PK.
drop function if exists season_stats(int);
create or replace function season_stats(yr int default null, fam text default null)
returns jsonb
language sql
stable
as $$
  with rws as (
    select *
    from pmu_perf
    where (yr is null or (date >= make_date(yr, 1, 1) and date < make_date(yr + 1, 1, 1)))
      and (fam is null
        or (fam = 'plat'     and discipline = 'PLAT')
        or (fam = 'trot'     and discipline in ('ATTELE', 'MONTE'))
        or (fam = 'obstacle' and discipline in ('HAIE', 'STEEPLECHASE', 'CROSS')))
  ),
  races as (select date, r, c from rws group by date, r, c),
  jockeys as (
    select jockey,
           count(*)                          as runs,
           count(*) filter (where rang = 1)  as wins,
           count(*) filter (where rang <= 3) as podiums
    from rws where coalesce(jockey, '') <> ''
    group by jockey having count(*) >= 30
    order by wins desc, podiums desc limit 15
  ),
  entraineurs as (
    select entraineur,
           count(*)                          as runs,
           count(*) filter (where rang = 1)  as wins,
           count(*) filter (where rang <= 3) as podiums
    from rws where coalesce(entraineur, '') <> ''
    group by entraineur having count(*) >= 30
    order by wins desc, podiums desc limit 15
  ),
  chevaux as (
    select cheval,
           count(*)                          as runs,
           count(*) filter (where rang = 1)  as wins,
           count(*) filter (where rang <= 3) as podiums
    from rws where coalesce(cheval, '') <> ''
    group by cheval having count(*) >= 3
    order by wins desc, podiums desc limit 15
  )
  select jsonb_build_object(
    'year',     yr,
    'courses',  (select count(*) from races),
    'partants', (select count(*) from rws),
    'topJockeys',     coalesce((select jsonb_agg(jsonb_build_object('nom', jockey,     'runs', runs, 'wins', wins, 'podiums', podiums)) from jockeys),     '[]'::jsonb),
    'topEntraineurs', coalesce((select jsonb_agg(jsonb_build_object('nom', entraineur, 'runs', runs, 'wins', wins, 'podiums', podiums)) from entraineurs), '[]'::jsonb),
    'topChevaux',     coalesce((select jsonb_agg(jsonb_build_object('nom', cheval,     'runs', runs, 'wins', wins, 'podiums', podiums)) from chevaux),     '[]'::jsonb)
  );
$$;

grant execute on function season_stats(int, text) to anon;

-- Combos Jockey × Entraîneur les plus victorieux sur tout l'index : « quand X drive
-- pour Y : N courses, V victoires, % ». min_runs = seuil mini de courses ensemble.
create or replace function jockey_trainer_combos(min_runs int default 20)
returns jsonb
language sql
stable
as $$
  select coalesce(jsonb_agg(
           jsonb_build_object('jockey', jockey, 'entraineur', entraineur, 'runs', runs, 'wins', wins, 'podiums', podiums)
           order by wins desc, podiums desc
         ), '[]'::jsonb)
  from (
    select jockey, entraineur,
           count(*)                          as runs,
           count(*) filter (where rang = 1)  as wins,
           count(*) filter (where rang <= 3) as podiums
    from pmu_perf
    where coalesce(jockey, '') <> '' and coalesce(entraineur, '') <> ''
    group by jockey, entraineur
    having count(*) >= min_runs and count(*) filter (where rang = 1) >= 1
    order by wins desc, podiums desc
    limit 30
  ) t;
$$;

grant execute on function jockey_trainer_combos(int) to anon;
