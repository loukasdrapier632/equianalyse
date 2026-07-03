// Palette de commandes (Ctrl+K / Cmd+K) : recherche instantanée dans la mémoire
// chevaux locale (horsesDB, données réelles accumulées) + navigation directe vers
// n'importe quel onglet. Zéro réseau : tout est local, résultats immédiats.
// Navigation clavier : ↑/↓ pour choisir, Entrée pour ouvrir, Échap pour fermer.
import { useEffect, useMemo, useRef, useState } from 'react'
import { searchHorses } from '../services/horsesDB.js'
import { prefetchTab } from '../services/prefetch.js'
import { useApp } from './AppContext.jsx'

// Miroir de la liste de Nav.jsx (id, label, icône) — la palette navigue partout.
const TAB_ITEMS = [
  ['aujourdhui', "Aujourd'hui", '📅'],
  ['majournee', 'Ma journée', '☀️'],
  ['recherche', 'Recherche', '🔍'],
  ['hommeschevaux', 'Homme/Chevaux', '👤'],
  ['baisses', 'Baisses', '📉'],
  ['racheter', 'À racheter', '⭐'],
  ['malchance', 'Malchance', '🍀'],
  ['platia', 'Analyse IA', '🤖'],
  ['debuts', 'Débuts', '🌱'],
  ['engagements', 'Engagements', '📋'],
  ['media', 'Média', '📰'],
  ['papier', 'Papier', '📝'],
  ['journal', 'Journal', '📓'],
  ['data', 'Data', '📊'],
]

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

export default function CommandPalette() {
  const { setTab, openHorse } = useApp()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const inputRef = useRef(null)

  // Raccourci global Ctrl+K / Cmd+K (⌘K sur Mac), Échap pour fermer.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
      } else if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('ea2:palette', onOpen) // bouton 🔍 du bandeau (Nav)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('ea2:palette', onOpen) }
  }, [])

  useEffect(() => {
    if (open) { setQ(''); setSel(0); setTimeout(() => inputRef.current?.focus(), 0) }
  }, [open])

  const items = useMemo(() => {
    const nq = norm(q.trim())
    const tabs = TAB_ITEMS
      .filter(([, label]) => !nq || norm(label).includes(nq))
      .map(([id, label, icon]) => ({ kind: 'tab', id, label, icon }))
    const horses = q.trim().length >= 2
      ? searchHorses(q, 8).map((h) => ({
          kind: 'horse', id: h.nom, label: h.nom, icon: '🐎',
          hint: [h.entraineur && `entr. ${h.entraineur}`, h.derniereVue && `vu le ${h.derniereVue}`].filter(Boolean).join(' · '),
          perfCtx: h.perfCtx,
        }))
      : []
    // Chevaux d'abord dès qu'on tape un nom, onglets limités pour ne pas noyer.
    return [...horses, ...(nq ? tabs.slice(0, 4) : tabs)]
  }, [q])

  useEffect(() => { setSel(0) }, [q])

  if (!open) return null

  const go = (item) => {
    setOpen(false)
    if (item.kind === 'tab') { prefetchTab(item.id); setTab(item.id) }
    else openHorse(item.label, item.perfCtx ? { perfCtx: item.perfCtx } : {})
  }

  const onInputKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)) }
    else if (e.key === 'Enter' && items[sel]) { e.preventDefault(); go(items[sel]) }
  }

  return (
    <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)}>
      <div className="absolute inset-0 bg-ink/40" />
      <div
        className="absolute left-1/2 top-[15vh] -translate-x-1/2 w-[min(38rem,calc(100vw-2rem))] card shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-line">
          <span className="text-muted">🔍</span>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onInputKey}
            placeholder="Cheval ou onglet… (↑↓ puis Entrée)"
            className="flex-1 bg-transparent outline-none text-sm text-ink placeholder:text-muted"
          />
          <kbd className="chip border border-line text-[10px] text-muted">Échap</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto py-1">
          {items.length === 0 && (
            <li className="px-4 py-6 text-center text-sm text-muted">
              Aucun résultat — la mémoire chevaux s'enrichit au fil des courses consultées.
            </li>
          )}
          {items.map((item, i) => (
            <li key={`${item.kind}:${item.id}`}>
              <button
                onClick={() => go(item)}
                onMouseEnter={() => setSel(i)}
                className={`w-full flex items-center gap-2.5 px-4 py-2 text-left text-sm transition ${
                  i === sel ? 'bg-green-soft/60 text-green-deep' : 'text-ink'
                }`}
              >
                <span className="text-base leading-none">{item.icon}</span>
                <span className="font-medium">{item.label}</span>
                {item.hint && <span className="text-xs text-muted truncate">{item.hint}</span>}
                <span className="ml-auto text-[10px] text-muted uppercase">{item.kind === 'tab' ? 'onglet' : 'fiche'}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
