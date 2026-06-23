// Service « notifications push » côté client : opt-in depuis l'UI (Ma Journée).
// Flux : demander la permission → récupérer la clé VAPID publique du serveur →
// créer l'abonnement PushManager via le service worker → l'envoyer au serveur.
// Tout est best-effort : sur navigateur non compatible (iOS hors PWA installée,
// etc.) on renvoie un statut explicite plutôt qu'une erreur.

// La clé VAPID est en base64url ; PushManager.subscribe veut un Uint8Array.
function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64)
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)))
}

async function call(path, options) {
  const res = await fetch(path, options)
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`)
  return data
}

// Le navigateur sait-il faire du Web Push ? (Service worker + PushManager + API
// Notification.) iOS ne l'expose QUE dans une PWA ajoutée à l'écran d'accueil.
export function isSupported() {
  return typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
}

// Statut courant : { supported, permission, subscribed }.
export async function getStatus() {
  if (!isSupported()) return { supported: false, permission: 'unsupported', subscribed: false }
  let subscribed = false
  try {
    const reg = await navigator.serviceWorker.ready
    subscribed = !!(await reg.pushManager.getSubscription())
  } catch { /* SW pas prêt : considéré non abonné */ }
  return { supported: true, permission: Notification.permission, subscribed }
}

// Active les notifications : permission → abonnement → enregistrement serveur.
// Renvoie true si abonné, lève une erreur explicite sinon.
export async function enable() {
  if (!isSupported()) throw new Error("Ce navigateur ne gère pas les notifications. Sur iPhone, ajoute d'abord l'app à l'écran d'accueil.")
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Notifications refusées dans les réglages du navigateur.')

  const { configured, key } = await call('/api/push/key')
  if (!configured || !key) throw new Error('Le serveur n\'a pas de clé de notification configurée (VAPID).')

  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    })
  }
  await call('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sub),
  })
  return true
}

// Désactive : retire l'abonnement côté navigateur et côté serveur.
export async function disable() {
  if (!isSupported()) return
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.getSubscription()
  if (!sub) return
  const endpoint = sub.endpoint
  await sub.unsubscribe().catch(() => {})
  await call('/api/push/unsubscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  }).catch(() => {})
}

// Envoie un push de test à tous les appareils abonnés (bouton « tester »).
export const sendTest = () => call('/api/push/test', { method: 'POST' })
