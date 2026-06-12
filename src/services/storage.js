// Adapter de stockage des données PERSONNELLES (suivis, notes, journal,
// notations). Implémentation actuelle : localStorage. Le jour du déploiement
// multi-appareils, brancher ici un backend Supabase sans toucher au reste.
const PREFIX = 'ea2:user:'

export function loadUser(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

export function saveUser(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch (e) {
    console.error('storage', e)
  }
}

// Export/import manuel de secours (avant la sync cloud).
export function exportAll() {
  const out = {}
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith(PREFIX)) out[k.slice(PREFIX.length)] = JSON.parse(localStorage.getItem(k))
  }
  return out
}
