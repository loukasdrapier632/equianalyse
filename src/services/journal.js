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

// Catalogue des types de paris : libellé, nb de chevaux conseillé, famille de
// rapports PMU correspondante. Source unique (Journal + Papier). Les 6 premiers
// libellés sont conservés à l'identique pour ne pas casser les paris déjà saisis.
export const BET_DEFS = [
  { type: 'Gagnant', picks: 1, family: 'E_SIMPLE_GAGNANT' },
  { type: 'Placé', picks: 1, family: 'E_SIMPLE_PLACE' },
  { type: 'Couplé', picks: 2, family: 'E_COUPLE_GAGNANT' },
  { type: 'Couplé Ordre', picks: 2, family: 'E_COUPLE_ORDRE' },
  { type: 'Couplé Placé', picks: 2, family: 'E_COUPLE_PLACE' },
  { type: 'Trio', picks: 3, family: 'E_TRIO' },
  { type: 'Tiercé', picks: 3, family: 'E_TIERCE' },
  { type: '2 sur 4', picks: 4, family: 'E_DEUX_SUR_QUATRE' },
  { type: 'Quarté', picks: 4, family: 'E_QUARTE_PLUS' },
  { type: 'Quinté', picks: 5, family: 'E_QUINTE_PLUS' },
  { type: 'Multi', picks: 4, family: 'E_MULTI' },
  { type: 'Pick 5', picks: 5, family: 'E_PICK5' },
]
export const BET_TYPES = BET_DEFS.map((d) => d.type)
export const betDef = (type) => BET_DEFS.find((d) => d.type === type) || null

// Nb de chevaux payés au « placé » selon la taille du peloton (règle PMU).
const placedCount = (nb) => ((nb || 8) >= 8 ? 3 : 2)

// Le pari est-il gagnant ? FONCTION PURE (testée). `arrivee` = [{position, num}]
// triée, `nums` = sélection jouée dans l'ordre, `nbPartants` pour le nb de placés.
export function betWon(type, nums, arrivee, nbPartants) {
  const order = (arrivee || []).map((a) => a.num)
  const inTop = (k, n) => order.slice(0, k).includes(n)
  const places = placedCount(nbPartants)
  switch (type) {
    case 'Gagnant': return order[0] === nums[0]
    case 'Placé': return order.slice(0, places).includes(nums[0])
    case 'Couplé Ordre': return order[0] === nums[0] && order[1] === nums[1]
    case 'Couplé Placé': return nums.length >= 2 && nums.every((n) => order.slice(0, places).includes(n))
    case 'Couplé': return nums.length >= 2 && nums.every((n) => inTop(2, n))
    case 'Trio':
    case 'Tiercé': return nums.length >= 3 && nums.every((n) => inTop(3, n))
    case 'Quarté': return nums.length >= 4 && nums.every((n) => inTop(4, n))
    case 'Quinté': return nums.length >= 5 && nums.every((n) => inTop(5, n))
    case '2 sur 4': return nums.filter((n) => inTop(4, n)).length >= 2
    case 'Multi': return nums.filter((n) => inTop(4, n)).length >= 4
    case 'Pick 5': return nums.filter((n) => inTop(5, n)).length >= 5
    default: return nums.length > 0 && nums.every((n) => inTop(nums.length, n))
  }
}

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

export function findRapport(rapportsData, type, nums) {
  const wanted = betDef(type)?.family
  if (!wanted) return null
  const all = Array.isArray(rapportsData) ? rapportsData : []
  const fam = all.find((r) => (r.typePari || '') === wanted) ||
    all.find((r) => (r.typePari || '').includes(wanted.replace(/^E_/, '').replace(/_PLUS$/, '')))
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
  let dividende = null
  const won = betWon(bet.type, nums, arrivee, bet.nbPartants)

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
