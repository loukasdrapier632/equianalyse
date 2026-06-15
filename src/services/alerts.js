// Alertes in-app de chute de cote. AUCUN réseau propre : on évalue les cotes
// déjà relevées par l'app (CourseView + onglet Baisses, polling 2 min via
// recordOdds) et on signale les chevaux qui décrochent (steam ou grosse baisse).
// Les chevaux suivis sont signalés sur une baisse modérée ; les autres seulement
// sur un mouvement fort. 100 % données réelles (mouvements PMU observés).
import { oddsTrend } from './odds.js'
import { isFollowed } from './watchlist.js'

const MAX = 40 // on garde les 40 alertes les plus récentes (in-memory, pas de quota localStorage)
let alerts = [] // [{id, ts, pmuDate, R, C, hippodrome, libelle, num, nom, from, cote, dropPct, steam, followed, read}]
const seen = new Map() // clé course+num -> plus forte baisse déjà signalée (anti-spam)
const listeners = new Set()

const notify = () => listeners.forEach((fn) => fn())

export function onAlertsChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function getAlerts() {
  return alerts
}

export function unreadCount() {
  return alerts.reduce((n, a) => n + (a.read ? 0 : 1), 0)
}

export function markAllRead() {
  if (!alerts.some((a) => !a.read)) return
  alerts = alerts.map((a) => (a.read ? a : { ...a, read: true }))
  notify()
}

export function dismissAlert(id) {
  const next = alerts.filter((a) => a.id !== id)
  if (next.length !== alerts.length) { alerts = next; notify() }
}

export function clearAlerts() {
  if (!alerts.length && !seen.size) return
  alerts = []
  seen.clear()
  notify()
}

// Seuils de déclenchement (baisse relative depuis le 1er relevé observé).
const FOLLOWED_DROP = 0.15 // cheval suivi : on alerte plus tôt
const OTHER_DROP = 0.30 // autre cheval : seulement les gros décrochages
const REALERT_MARGIN = 0.08 // ne ré-alerte un même cheval que si la baisse s'aggrave d'au moins 8 pts

// Évalue les cotes d'une course (déjà enregistrées dans odds.js via recordOdds,
// appelé juste avant) et crée des alertes pour les décrochages significatifs.
// `parts` = partants normalisés (champ `num`, `nom`, `cote`, `nonPartant`).
export function evaluateOdds({ pmuDate, R, C, hippodrome, libelle }, parts) {
  let changed = false
  for (const p of parts || []) {
    if (p.nonPartant || p.cote == null) continue
    const t = oddsTrend(pmuDate, R, C, p.num, p.cote)
    if (!t || t.direction !== 'down') continue
    const followed = isFollowed(p.nom)
    const strong = t.steam || t.dropPct >= (followed ? FOLLOWED_DROP : OTHER_DROP)
    if (!strong) continue
    const key = `${pmuDate}-R${R}C${C}-${p.num}`
    const prev = seen.get(key) || 0
    if (t.dropPct <= prev + REALERT_MARGIN) continue // déjà signalé à ce niveau
    seen.set(key, t.dropPct)
    alerts = [{
      id: `${key}-${Date.now()}`, ts: Date.now(),
      pmuDate, R, C, hippodrome: hippodrome || '', libelle: libelle || '',
      num: p.num, nom: p.nom, from: t.from, cote: p.cote,
      dropPct: t.dropPct, steam: !!t.steam, followed, read: false,
    }, ...alerts].slice(0, MAX)
    changed = true
  }
  if (changed) notify()
}
