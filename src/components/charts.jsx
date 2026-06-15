// Enveloppes Recharts au thème clair Equidia.
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, RadarChart, PolarGrid, PolarAngleAxis, Radar,
  ScatterChart, Scatter, ZAxis, Cell,
} from 'recharts'

const GRID = '#e3e8ef'
const MUTED = '#5b6878'
const GREEN = '#0f5132'
const GOLD = '#f4c430'

const tooltipStyle = {
  backgroundColor: '#fff', border: `1px solid ${GRID}`, borderRadius: 8,
  fontSize: 12, color: '#16202e',
}

// Courbe générique : positions (axe inversé, 1 en haut) ou valeur brute (ELO).
export function PositionsLine({ data, rawValue = false }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
        <CartesianGrid stroke={GRID} strokeDasharray="3 3" />
        <XAxis dataKey="date" tick={{ fontSize: 10, fill: MUTED }} />
        {rawValue
          ? <YAxis domain={['dataMin - 20', 'dataMax + 20']} tick={{ fontSize: 10, fill: MUTED }} />
          : <YAxis reversed domain={[1, 'dataMax']} allowDecimals={false} tick={{ fontSize: 10, fill: MUTED }} />}
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(v) => (rawValue ? [v, 'ELO'] : [`${v === 1 ? '1er' : v + 'e'}`, 'Position'])}
          labelFormatter={(l, p) => `${l}${p?.[0]?.payload?.hippodrome ? ' — ' + p[0].payload.hippodrome : ''}`}
        />
        <Line type="monotone" dataKey="position" stroke={GREEN} strokeWidth={2} dot={{ r: 3, fill: GOLD, stroke: GREEN }} />
      </LineChart>
    </ResponsiveContainer>
  )
}

// Sparkline d'évolution de cote (relevés réels). direction colore la courbe :
// baisse (cheval joué) = vert, hausse = rose.
export function OddsSparkline({ data, direction, height = 48 }) {
  const color = direction === 'down' ? '#19c37d' : direction === 'up' ? '#fb7185' : MUTED
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 4, right: 6, left: 6, bottom: 0 }}>
        <YAxis hide domain={['dataMin', 'dataMax']} />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(v) => [v, 'Cote']}
          labelFormatter={(_, p) =>
            p?.[0] ? new Date(p[0].payload.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''}
        />
        <Line type="monotone" dataKey="cote" stroke={color} strokeWidth={2} dot={{ r: 2, fill: color }} />
      </LineChart>
    </ResponsiveContainer>
  )
}

export function Bars({ data, dataKey = 'taux', labelKey = 'label', color = GREEN, height = 200, pct = true }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
        <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey={labelKey} tick={{ fontSize: 10, fill: MUTED }} interval={0} />
        <YAxis
          tick={{ fontSize: 10, fill: MUTED }}
          domain={pct ? [0, (dataMax) => Math.min(1, Math.max(0.25, dataMax))] : [0, 'auto']}
          tickFormatter={(v) => (pct ? Math.round(v * 100) + '%' : v)}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(v, name, item) => [
            pct ? `${Math.round(v * 100)} % (${item?.payload?.victoires ?? '?'}/${item?.payload?.courses ?? '?'})` : v,
            'Victoires',
          ]}
        />
        <Bar dataKey={dataKey} fill={color} radius={[4, 4, 0, 0]} maxBarSize={42} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export function ProfileRadar({ data }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <RadarChart data={data} outerRadius="70%">
        <PolarGrid stroke={GRID} />
        <PolarAngleAxis dataKey="axe" tick={{ fontSize: 11, fill: MUTED }} />
        <Radar dataKey="score" stroke={GREEN} fill={GOLD} fillOpacity={0.45} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v) => [v + ' / 100', 'Profil podium']} />
      </RadarChart>
    </ResponsiveContainer>
  )
}

// Courbe de calibration : x = proba prédite (Score normalisé), y = taux de
// gagnants réellement observé. La diagonale pointillée = calibration parfaite ;
// un point au-dessus = score trop prudent, en-dessous = trop optimiste. La taille
// du point reflète l'échantillon. data = [{ predicted, observed, count }] (0..1).
export function CalibrationChart({ data }) {
  const pts = data.map((d) => ({ x: d.predicted * 100, y: d.observed * 100, count: d.count }))
  const diag = [{ x: 0, y: 0 }, { x: 100, y: 100 }]
  return (
    <ResponsiveContainer width="100%" height={260}>
      <ScatterChart margin={{ top: 8, right: 16, left: -6, bottom: 4 }}>
        <CartesianGrid stroke={GRID} strokeDasharray="3 3" />
        <XAxis type="number" dataKey="x" domain={[0, 100]} tick={{ fontSize: 10, fill: MUTED }} tickFormatter={(v) => v + '%'} label={{ value: 'Probabilité prédite', position: 'insideBottom', offset: -2, fontSize: 11, fill: MUTED }} />
        <YAxis type="number" dataKey="y" domain={[0, 100]} tick={{ fontSize: 10, fill: MUTED }} tickFormatter={(v) => v + '%'} label={{ value: 'Gagnants observés', angle: -90, position: 'insideLeft', fontSize: 11, fill: MUTED }} />
        <ZAxis dataKey="count" range={[50, 340]} name="échantillon" />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ strokeDasharray: '3 3' }}
          content={({ payload }) =>
            payload?.length && payload[0].payload.count != null ? (
              <div style={tooltipStyle} className="px-2 py-1 text-xs">
                prédit <b>{Math.round(payload[0].payload.x)} %</b> · observé <b>{Math.round(payload[0].payload.y)} %</b>
                <br />{payload[0].payload.count} partants
              </div>
            ) : null}
        />
        <Scatter data={diag} line={{ stroke: MUTED, strokeWidth: 1, strokeDasharray: '5 5' }} shape={() => null} isAnimationActive={false} />
        <Scatter data={pts} fill={GREEN} />
      </ScatterChart>
    </ResponsiveContainer>
  )
}

export function FormScatter({ data, xLabel = 'Cote PMU' }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <ScatterChart margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
        <CartesianGrid stroke={GRID} strokeDasharray="3 3" />
        <XAxis type="number" dataKey="x" name={xLabel} domain={['dataMin', 'dataMax']} tick={{ fontSize: 10, fill: MUTED }} label={{ value: xLabel, position: 'insideBottom', offset: -2, fontSize: 11, fill: MUTED }} />
        <YAxis type="number" dataKey="y" name="Forme" domain={[0, 1]} tick={{ fontSize: 10, fill: MUTED }} label={{ value: 'Forme (musique)', angle: -90, position: 'insideLeft', fontSize: 11, fill: MUTED }} />
        <ZAxis range={[60, 60]} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [Math.round(v * 100) / 100, n]} labelFormatter={() => ''} content={({ payload }) => payload?.length ? (
          <div style={tooltipStyle} className="px-2 py-1">
            <b>{payload[0].payload.nom}</b> — {xLabel} {payload[0].payload.x}, forme {Math.round(payload[0].payload.y * 100)}%
          </div>
        ) : null} />
        <Scatter data={data} fill={GREEN}>
          {data.map((d, i) => <Cell key={i} fill={d.y >= 0.6 ? GOLD : GREEN} />)}
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  )
}
