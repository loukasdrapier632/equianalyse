-- EquiAnalyse — index d'historique PMU (alimenté par server/indexer.mjs).
-- À exécuter une fois dans Supabase : SQL Editor → coller → Run.

create table if not exists pmu_perf (
  date            date    not null,
  r               int     not null,   -- numéro de réunion (R)
  c               int     not null,   -- numéro de course (C)
  num             int     not null,   -- numéro PMU du partant
  hippodrome      text,
  pays            text,
  discipline      text,
  distance        int,
  cheval          text,
  cheval_norm     text,               -- nom normalisé (sans accents/casse) pour la recherche
  jockey          text,
  jockey_norm     text,
  entraineur      text,
  entraineur_norm text,
  rang            int,                -- place d'arrivée (null = non placé/non partant)
  cote            numeric,
  nb_partants     int,
  pere            text,               -- étalon (père) du cheval
  pere_norm       text,               -- père normalisé
  mere            text,               -- poulinière (mère) du cheval
  mere_norm       text,               -- mère normalisée
  terrain         text,               -- état du terrain (galop) : pénétromètre/type de piste ; null en trot
  inedit          boolean,            -- 1ʳᵉ sortie en carrière (fiabilise les stats débutants ; null sur les lignes pré-ajout)
  primary key (date, r, c, num)
);

-- Colonnes ajoutées après coup (bases déjà créées) : idempotent.
alter table pmu_perf add column if not exists pere      text;
alter table pmu_perf add column if not exists pere_norm text;
alter table pmu_perf add column if not exists mere      text;
alter table pmu_perf add column if not exists mere_norm text;
alter table pmu_perf add column if not exists terrain   text;
alter table pmu_perf add column if not exists inedit    boolean;

-- Index de lecture par personne / cheval / géniteurs (requêtes des fiches & stats élevage).
create index if not exists idx_pmu_perf_jockey     on pmu_perf (jockey_norm);
create index if not exists idx_pmu_perf_entraineur on pmu_perf (entraineur_norm);
create index if not exists idx_pmu_perf_cheval     on pmu_perf (cheval_norm);
create index if not exists idx_pmu_perf_pere       on pmu_perf (pere_norm);
create index if not exists idx_pmu_perf_mere       on pmu_perf (mere_norm);

-- Lecture publique via la clé anon (l'app n'affiche que des résultats publics PMU) ;
-- l'écriture passe par la clé service_role de l'indexeur (qui contourne la RLS).
alter table pmu_perf enable row level security;
drop policy if exists "lecture publique pmu_perf" on pmu_perf;
create policy "lecture publique pmu_perf" on pmu_perf for select using (true);


-- Données personnelles (suivis, notes, journal, notations) — sync multi-appareils.
-- Écrit/lu par le client via la clé anon (storage.js, upsert onConflict=key).
-- L'app est protégée par un lien secret (?token=), donc lecture+écriture anon assumées.
create table if not exists ea2_user_data (
  key        text primary key,
  value      jsonb,
  updated_at timestamptz default now()
);

alter table ea2_user_data enable row level security;
drop policy if exists "acces anon ea2_user_data" on ea2_user_data;
create policy "acces anon ea2_user_data" on ea2_user_data
  for all using (true) with check (true);
