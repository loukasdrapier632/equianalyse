-- EquiAnalyse — Tendances « hot/cold » (onglet Tendances).
-- À exécuter une fois dans Supabase : SQL Editor → coller → Run.
-- Prérequis : table pmu_perf (supabase_schema.sql) alimentée par server/indexer.mjs,
-- ET un rafraîchissement quotidien de l'index (run-index.cmd) pour que la fenêtre
-- « derniers jours » ne soit pas vide.
--
-- Idée : qui SUR- ou SOUS-performe en ce moment ? Pour chaque jockey / entraîneur /
-- cheval on calcule la réussite sur les `days` derniers jours ET sa réussite de
-- référence (tout l'historique indexé, même famille) ; le « delta » = écart entre les
-- deux. Delta > 0 = chaud (en forme), delta < 0 = froid. 100 % données réelles PMU.

drop function if exists form_trends(int, text);
create or replace function form_trends(days int default 30, fam text default null)
returns jsonb
language sql
stable
as $$
  with rws as (
    select jockey, entraineur, cheval, rang,
           (date >= current_date - days) as recent
    from pmu_perf
    where pays = 'FRANCE'              -- courses françaises uniquement (pas l'étranger)
      and (fam is null
        or (fam = 'plat'     and discipline = 'PLAT')
        or (fam = 'trot'     and discipline in ('ATTELE', 'MONTE'))
        or (fam = 'obstacle' and discipline in ('HAIE', 'STEEPLECHASE', 'CROSS')))
  ),
  -- Agrégat générique (récent + référence) pour un type d'acteur donné.
  jockeys as (
    select jockey as nom,
           count(*) filter (where recent)              as runs,
           count(*) filter (where recent and rang = 1) as wins,
           count(*) filter (where recent and rang <= 3) as podiums,
           count(*)                                    as runs_all,
           count(*) filter (where rang = 1)            as wins_all
    from rws where coalesce(jockey, '') <> ''
    group by jockey
    having count(*) filter (where recent) >= 5 and count(*) >= 20
  ),
  entraineurs as (
    select entraineur as nom,
           count(*) filter (where recent)              as runs,
           count(*) filter (where recent and rang = 1) as wins,
           count(*) filter (where recent and rang <= 3) as podiums,
           count(*)                                    as runs_all,
           count(*) filter (where rang = 1)            as wins_all
    from rws where coalesce(entraineur, '') <> ''
    group by entraineur
    having count(*) filter (where recent) >= 5 and count(*) >= 20
  ),
  chevaux as (
    select cheval as nom,
           count(*) filter (where recent)              as runs,
           count(*) filter (where recent and rang = 1) as wins,
           count(*) filter (where recent and rang <= 3) as podiums,
           count(*)                                    as runs_all,
           count(*) filter (where rang = 1)            as wins_all
    from rws where coalesce(cheval, '') <> ''
    group by cheval
    having count(*) filter (where recent) >= 2 and count(*) >= 3
  )
  select jsonb_build_object(
    'days', days,
    'topJockeys',     coalesce((select jsonb_agg(jsonb_build_object(
        'nom', nom, 'runs', runs, 'wins', wins, 'podiums', podiums,
        'taux', taux, 'tauxBase', taux_base, 'delta', taux - taux_base
      ) order by taux desc, wins desc) from (
        select nom, runs, wins, podiums,
               round(wins::numeric / runs, 4) as taux,
               round(wins_all::numeric / runs_all, 4) as taux_base
        from jockeys order by wins::numeric / runs desc, wins desc limit 15) s), '[]'::jsonb),
    'topEntraineurs', coalesce((select jsonb_agg(jsonb_build_object(
        'nom', nom, 'runs', runs, 'wins', wins, 'podiums', podiums,
        'taux', taux, 'tauxBase', taux_base, 'delta', taux - taux_base
      ) order by taux desc, wins desc) from (
        select nom, runs, wins, podiums,
               round(wins::numeric / runs, 4) as taux,
               round(wins_all::numeric / runs_all, 4) as taux_base
        from entraineurs order by wins::numeric / runs desc, wins desc limit 15) s), '[]'::jsonb),
    'topChevaux',     coalesce((select jsonb_agg(jsonb_build_object(
        'nom', nom, 'runs', runs, 'wins', wins, 'podiums', podiums,
        'taux', taux, 'tauxBase', taux_base, 'delta', taux - taux_base
      ) order by taux desc, wins desc) from (
        select nom, runs, wins, podiums,
               round(wins::numeric / runs, 4) as taux,
               round(wins_all::numeric / runs_all, 4) as taux_base
        from chevaux order by wins::numeric / runs desc, wins desc limit 15) s), '[]'::jsonb)
  );
$$;

grant execute on function form_trends(int, text) to anon;
