// Journal de paris FICTIFS. Aucune transaction réelle.
// Règlement automatique via ordreArrivee + rapports définitifs PMU réels.
import { loadUser, saveUser } from './storage.js'
import { getOrdreArrivee, getRapports, parseArrivee } from './pmu.js'

let bets = loadUser('journal', [])
const listeners = new Set()

function persist() {
  saveUser('journal', bets)
  listeners.forEach((fn) => fn())
}

export function onJournalChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Recharge depuis localStorage (après une sync Supabase) et notifie les abonnés.
export function reloadJournal() {
  bets = loadUser('journal', [])
  listeners.forEach((fn) => fn())
}

export const BET_TYPES = ['Gagnant', 'Placé', 'Couplé', 'Tiercé', 'Quarté', 'Quinté']

export function allBets() {
  return [...bets].sort((a, b) => (b.placedAt || '').localeCompare(a.placedAt || ''))
}

export function addBet(bet) {
  bets.push({ ...bet, id: crypto.randomUUID(), placedAt: new Date().toISOString(), status: 'pending' })
  persist()
}

export function deleteBet(id) {
  bets = bets.filter((b) => b.id !== id)
  persist()
}

// Mapping type de pari -> famille de rapports PMU.
const RAPPORT_FAMILY = {
  Gagnant: 'E_SIMPLE_GAGNANT', Placé: 'E_SIMPLE_PLACE',
  Couplé: 'E_COUPLE_GAGNANT', Tiercé: 'E_TIERCE', Quarté: 'E_QUARTE', Quinté: 'E_QUINTE',
}

function findRapport(rapportsData, type, nums) {
  const wanted = RAPPORT_FAMILY[type]
  const all = Array.isArray(rapportsData) ? rapportsData : []
  const fam = all.find((r) => (r.typePari || '') === wanted) ||
    all.find((r) => (r.typePari || '').includes(wanted.replace('E_', '')))
  if (!fam) return null
  const sorted = [...nums].sort((a, b) => a - b)
  for (const rap of fam.rapports || []) {
    const combo = (rap.combinaison || '').split(/[^0-9]+/).filter(Boolean).map(Number)
    const isOrdre = (rap.libelle || '').toLowerCase().includes('ordre') && !(rap.libelle || '').toLowerCase().includes('désordre')
    const match = isOrdre
      ? combo.join('-') === nums.join('-')
      : [...combo].sort((a, b) => a - b).join('-') === sorted.join('-')
    if (match) return rap.dividendePourUnEuro != null ? rap.dividendePourUnEuro / 100 : null
  }
  return 0 // famille trouvée mais combinaison absente = perdu
}

// Règle un pari avec les données réelles. Renvoie true si réglé.
export async function settleBet(bet) {
  const arrData = await getOrdreArrivee(bet.pmuDate, bet.R, bet.C)
  if (!arrData) return false
  const arrivee = parseArrivee(arrData)
  if (!arrivee.length) return false

  const nums = bet.nums // [n1, n2...] dans l'ordre joué
  let won = false
  let dividende = null

  if (bet.type === 'Gagnant') won = arrivee[0]?.num === nums[0]
  else if (bet.type === 'Placé') {
    const nbPlaces = (bet.nbPartants || 8) >= 8 ? 3 : 2
    won = arrivee.slice(0, nbPlaces).some((a) => a.num === nums[0])
  } else {
    const top = arrivee.slice(0, nums.length).map((a) => a.num)
    won = nums.every((n) => top.includes(n))
  }

  if (won) {
    const rapData = await getRapports(bet.pmuDate, bet.R, bet.C)
    dividende = rapData ? findRapport(rapData, bet.type, nums) : null
    if (dividende == null || dividende === 0) {
      // Pas de rapport exploitable : approx par la cote enregistrée (réelle).
      dividende = bet.type === 'Gagnant' && bet.cote ? bet.cote
        : bet.type === 'Placé' && bet.cote ? Math.max(1.1, bet.cote / 3.5)
        : null
    }
  }

  const b = bets.find((x) => x.id === bet.id)
  if (!b) return false
  b.status = won ? 'won' : 'lost'
  b.dividende = dividende
  b.gain = won && dividende ? Math.round(bet.mise * dividende * 100) / 100 : 0
  b.settledAt = new Date().toISOString()
  persist()
  return true
}

export async function settlePending() {
  let changed = 0
  for (const b of bets.filter((x) => x.status === 'pending')) {
    try {
      if (await settleBet(b)) changed++
    } catch { /* course pas encore arrivée */ }
  }
  return changed
}

export function journalStats() {
  const settled = bets.filter((b) => b.status === 'won' || b.status === 'lost')
  const totalMise = settled.reduce((s, b) => s + b.mise, 0)
  const totalGain = settled.reduce((s, b) => s + (b.gain || 0), 0)
  const byCount = (field) => {
    const m = {}
    for (const b of bets) {
      const v = b[field]
      if (v) m[v] = (m[v] || 0) + 1
    }
    return Object.entries(m).sort((a, b) => b[1] - a[1])[0]?.[0] || '—'
  }
  return {
    total: bets.length,
    pending: bets.filter((b) => b.status === 'pending').length,
    won: settled.filter((b) => b.status === 'won').length,
    settled: settled.length,
    winRate: settled.length ? settled.filter((b) => b.status === 'won').length / settled.length : null,
    totalMise,
    totalGain,
    roi: totalMise ? (totalGain - totalMise) / totalMise : null,
    chevalFavori: byCount('cheval'),
    hippodromeFavori: byCount('hippodrome'),
  }
}
