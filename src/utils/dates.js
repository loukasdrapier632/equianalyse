// Dates au format PMU : JJMMAAAA.
export function toPmuDate(d = new Date()) {
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}${mm}${d.getFullYear()}`
}

export function fromPmuDate(pmu) {
  return new Date(+pmu.slice(4), +pmu.slice(2, 4) - 1, +pmu.slice(0, 2))
}

export function isoToPmu(iso) {
  const [y, m, d] = iso.split('-')
  return `${d}${m}${y}`
}

export function pmuToIso(pmu) {
  return `${pmu.slice(4)}-${pmu.slice(2, 4)}-${pmu.slice(0, 2)}`
}

export function frDate(d) {
  return new Date(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export function hhmm(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h')
}

// Statut d'une course selon l'heure (départ + ~6 min = en cours).
export function raceStatus(heureDepart, hasArrivee) {
  if (hasArrivee) return 'terminee'
  if (!heureDepart) return 'avenir'
  const now = Date.now()
  if (now < heureDepart) return 'avenir'
  if (now < heureDepart + 6 * 60e3) return 'encours'
  return 'terminee'
}
