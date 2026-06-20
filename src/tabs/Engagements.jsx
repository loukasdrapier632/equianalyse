// Onglet « Engagements » : engagements France Galop (galop / plat). Deux vues —
//   • Courses de groupe : G1/G2/G3 (+ Listed) de toute la saison, ex. l'Arc de
//     Triomphe, avec la liste des chevaux engagés dès qu'elle est publiée.
//   • Par jour : réunions de plat à venir (FG publie avant le PMU) → courses →
//     chevaux engagés. Sert aux jours où le PMU n'a pas encore ses partants.
// 100 % données réelles France Galop, jamais de mock.
import { useState } from 'react'
import { Section } from '../components/ui.jsx'
import { FgGroupRaces, FgReunionsBrowser } from '../components/FgEngages.jsx'

const todayISO = () => new Date().toISOString().slice(0, 10)
// Demain par défaut : c'est là que le PMU n'a en général pas encore les partants.
const tomorrowISO = () => new Date(Date.now() + 864e5).toISOString().slice(0, 10)

export default function Engagements() {
  const [vue, setVue] = useState('groupe') // 'groupe' | 'jour'
  const [date, setDate] = useState(tomorrowISO())

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="heading text-lg text-green-deep mb-1">📋 Engagements</h2>
            <p className="text-xs text-muted">Engagements France Galop (plat) — courses de groupe & programme des jours à venir</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setVue('groupe')}
              className={`chip border font-semibold ${vue === 'groupe' ? 'bg-gold text-ink border-gold' : 'border-green text-green hover:bg-green-soft'}`}>
              🏆 Courses de groupe
            </button>
            <button onClick={() => setVue('jour')}
              className={`chip border font-semibold ${vue === 'jour' ? 'bg-gold text-ink border-gold' : 'border-green text-green hover:bg-green-soft'}`}>
              📅 Par jour
            </button>
          </div>
        </div>

        {vue === 'jour' && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-muted">
              Jour :
              <input type="date" value={date} min={todayISO()} onChange={(e) => setDate(e.target.value)}
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm" />
            </label>
            <span className="text-xs text-muted">France Galop publie les engagements avant que le PMU n'affiche les partants.</span>
          </div>
        )}
      </div>

      {vue === 'groupe'
        ? <Section title="Courses de groupe & Listed — plat"><FgGroupRaces /></Section>
        : <Section title="Réunions de plat à venir (France Galop)"><FgReunionsBrowser date={date} autoOpenSingle /></Section>}
    </div>
  )
}
