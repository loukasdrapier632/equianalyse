// Client Supabase UNIQUE partagé par tous les services (storage, history, summary).
// Avant : 3 createClient() → 3 GoTrueClient sur la même clé de storage → warning
// « Multiple GoTrueClient instances » + risque de comportement indéfini.
// L'app n'utilise jamais l'auth (clé anon, RLS public) → persistSession désactivé.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export const sb = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null
