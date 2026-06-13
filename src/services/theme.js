// Préférence de thème clair/sombre. Locale à l'appareil (non synchronisée
// Supabase) : c'est un réglage d'affichage, pas une donnée perso.
const KEY = 'ea2:theme'

export function getTheme() {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* localStorage indisponible */ }
  // Défaut : préférence système.
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

export function setTheme(theme) {
  try { localStorage.setItem(KEY, theme) } catch { /* ignore */ }
  applyTheme(theme)
}

// Applique le thème enregistré le plus tôt possible (évite le flash au chargement).
export function initTheme() {
  applyTheme(getTheme())
}
