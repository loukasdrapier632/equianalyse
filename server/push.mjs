// Push notifications « Web Push » (VAPID). Sert deux usages :
//   1. Prod (Render) : expose la clé publique, accepte/retire les abonnements et
//      envoie un push de BIENVENUE dès l'inscription (vérification immédiate sur
//      le téléphone, sans attendre le récap du matin).
//   2. Cron local : après writeDigest, sendDigestPush() envoie le « Top 3 du
//      jour » à tous les abonnés (la machine locale est en ligne à 9h30 et porte
//      la clé privée VAPID).
//
// Les abonnements sont persistés dans server/platia/data/push-subs.json, qui est
// VERSIONNÉ (git) : le disque Render est éphémère (réinitialisé à chaque
// redéploiement), donc seule la copie commitée par le cron local survit. Le cron
// récupère d'abord les abonnements créés côté prod (pull), les fusionne, puis le
// run-platia les commite — la boucle rend les abonnements durables.
import webpush from 'web-push'
import { docGet, docSet, diskGet } from './platia/cache.mjs'

const SUBS_FILE = 'push-subs.json'
const PUBLIC = process.env.VAPID_PUBLIC_KEY || ''
const PRIVATE = process.env.VAPID_PRIVATE_KEY || ''
const SUBJECT = process.env.VAPID_SUBJECT || 'mailto:kairoprono@gmail.com'

export const pushConfigured = () => !!(PUBLIC && PRIVATE)
if (pushConfigured()) webpush.setVapidDetails(SUBJECT, PUBLIC, PRIVATE)

// --- Stockage des abonnements -------------------------------------------------
// Forme d'un abonnement : { endpoint, keys:{p256dh, auth}, addedAt }.
const loadSubs = () => {
  const v = docGet(SUBS_FILE, { subs: [] })
  return Array.isArray(v?.subs) ? v.subs : []
}
const saveSubs = (subs) => docSet(SUBS_FILE, { subs })

// Fusionne des abonnements en dédupliquant par endpoint (un appareil = un
// endpoint). PURE (testable). Conserve le addedAt le plus ancien.
export function mergeSubs(existing, incoming) {
  const byEndpoint = new Map()
  for (const s of [...(existing || []), ...(incoming || [])]) {
    if (!s?.endpoint) continue
    const prev = byEndpoint.get(s.endpoint)
    byEndpoint.set(s.endpoint, {
      endpoint: s.endpoint,
      keys: s.keys || prev?.keys,
      addedAt: Math.min(prev?.addedAt || s.addedAt || Date.now(), s.addedAt || Date.now()),
    })
  }
  return [...byEndpoint.values()].filter((s) => s.keys?.p256dh && s.keys?.auth)
}

export function addSub(sub) {
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
    throw new Error('abonnement invalide')
  }
  const subs = mergeSubs(loadSubs(), [{ ...sub, addedAt: Date.now() }])
  saveSubs(subs)
  return subs.length
}

export function removeSub(endpoint) {
  const subs = loadSubs().filter((s) => s.endpoint !== endpoint)
  saveSubs(subs)
  return subs.length
}

export const listSubs = () => loadSubs()

// --- Payload « Top 3 du jour » à partir du digest -----------------------------
// PURE (testable) : transforme le digest en notification. Renvoie null s'il n'y a
// rien à annoncer (aucun top coup), pour ne pas spammer un jour creux.
const FAMILY_ICON = { plat: '🏇', trot: '🛺', obstacle: '🚧' }
export function buildDigestPayload(digest) {
  const top = digest?.topCoups || []
  if (!top.length) return null
  const ligne = (c, i) => {
    const medal = ['🥇', '🥈', '🥉'][i] || '•'
    const ev = c.isValue && c.edge != null ? ` (value +${Math.round(c.edge * 100)}%)` : ''
    return `${medal} R${c.reunion}C${c.course} ${FAMILY_ICON[c.famille] || ''}${c.nom}${ev}`
  }
  return {
    title: `⭐ Top ${top.length} coups du jour`,
    body: top.map(ligne).join('\n'),
    url: '/?tab=majournee',
    tag: `digest-${digest.date}`,
    date: digest.date,
  }
}

// --- Envoi --------------------------------------------------------------------
// Envoie un payload à tous les abonnés. Retire les abonnements expirés (404/410).
// Renvoie { sent, failed, removed }.
export async function sendToAll(payload) {
  if (!pushConfigured()) throw new Error('VAPID non configuré (VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY)')
  const subs = loadSubs()
  const body = JSON.stringify(payload)
  let sent = 0
  let failed = 0
  const dead = []
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body)
      sent++
    } catch (e) {
      failed++
      if (e?.statusCode === 404 || e?.statusCode === 410) dead.push(s.endpoint)
    }
  }))
  if (dead.length) saveSubs(loadSubs().filter((s) => !dead.includes(s.endpoint)))
  return { sent, failed, removed: dead.length }
}

export function welcomePayload() {
  return {
    title: '✅ Notifications activées',
    body: 'Tu recevras le « Top 3 coups du jour » chaque matin.',
    url: '/?tab=majournee',
    tag: 'welcome',
  }
}

export async function sendWelcome(sub) {
  if (!pushConfigured()) return { sent: 0 }
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: sub.keys },
      JSON.stringify(welcomePayload())
    )
    return { sent: 1 }
  } catch {
    return { sent: 0 }
  }
}

// --- Côté cron local ----------------------------------------------------------
// Récupère les abonnements créés depuis le téléphone (qui ne parle qu'à Render),
// les fusionne avec la copie locale et la réécrit (le run-platia la commitera).
// Best-effort : sans PROD_BASE_URL/ACCESS_TOKEN, on garde la copie locale telle quelle.
export async function pullRemoteSubs(base = process.env.PROD_BASE_URL, token = process.env.PROD_ACCESS_TOKEN) {
  if (!base) return { pulled: 0, total: loadSubs().length, skipped: 'PROD_BASE_URL absent' }
  try {
    const url = `${base.replace(/\/$/, '')}/api/push/list${token ? `?token=${encodeURIComponent(token)}` : ''}`
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
    if (!res.ok) return { pulled: 0, total: loadSubs().length, skipped: `HTTP ${res.status}` }
    const data = await res.json()
    const remote = Array.isArray(data?.subs) ? data.subs : []
    const merged = mergeSubs(loadSubs(), remote)
    saveSubs(merged)
    return { pulled: remote.length, total: merged.length }
  } catch (e) {
    return { pulled: 0, total: loadSubs().length, skipped: String(e.message || e) }
  }
}

// Envoie le « Top 3 du jour » d'une date donnée à tous les abonnés. Lit le digest
// déjà écrit sur disque (aucun recalcul). Renvoie un statut, jamais d'exception
// fatale pour le cron (ne doit pas faire échouer le push des analyses).
export async function sendDigestPush(date) {
  if (!pushConfigured()) return { skipped: 'VAPID non configuré' }
  const dig = diskGet('digest', date)
  const payload = buildDigestPayload(dig)
  if (!payload) return { skipped: 'aucun top coup ce jour' }
  try {
    return await sendToAll(payload)
  } catch (e) {
    return { skipped: String(e.message || e) }
  }
}

export { PUBLIC as vapidPublicKey }
