export function euros(n) {
  if (n == null) return '—'
  return n.toLocaleString('fr-FR') + ' €'
}

export function pct(n, digits = 0) {
  if (n == null || Number.isNaN(n)) return '—'
  return (n * 100).toFixed(digits) + ' %'
}

export function cote(c) {
  if (c == null) return '—'
  return Number(c).toLocaleString('fr-FR', { maximumFractionDigits: 1 })
}

export function ordinal(p) {
  if (p == null) return '—'
  return p === 1 ? '1er' : `${p}e`
}

export function metres(d) {
  if (!d) return '—'
  return d.toLocaleString('fr-FR') + ' m'
}

export function csvEscape(v) {
  const s = String(v ?? '')
  return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export function downloadCsv(filename, rows) {
  const csv = rows.map((r) => r.map(csvEscape).join(';')).join('\n')
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}
