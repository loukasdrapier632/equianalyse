// Génération d'un PDF récapitulatif « Analyse IA » : les 4 premiers choix (classés
// par score déterministe, enrichis presse/IA) de chaque course analysée d'une
// réunion. Repris du backend autonome plat-ia, habillé au thème EquiAnalyse.
// jsPDF (~280 kB) est chargé à la demande au clic, pas à l'ouverture de l'onglet.

const GREEN = [12, 58, 44] // green.deep (#0c3a2c)

let _jsPDF // module mémoïsé (jsPDF + plugin autoTable)
async function loadJsPDF() {
  if (!_jsPDF) {
    const [{ jsPDF }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
    _jsPDF = jsPDF
  }
  return _jsPDF
}

// Construit et renvoie le document PDF. Async : importe jsPDF au premier appel.
export async function construireRecapDoc(date, reunion, analyses) {
  const jsPDF = await loadJsPDF()
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const dateFr = date.split('-').reverse().join('/')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.setTextColor(...GREEN)
  doc.text('EquiAnalyse · Analyse IA — Récapitulatif des choix IA', 14, 16)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(11)
  doc.setTextColor(90)
  doc.text(`R${reunion.reunion} · ${reunion.hippodrome} — ${dateFr}`, 14, 23)

  const cellChoix = (p) =>
    p ? `N°${p.numPmu}  ${p.nom}\n${p.score == null ? '—' : p.score + '/100'}` : '—'

  const body = [...analyses]
    .sort((a, b) => a.course - b.course)
    .map((a) => {
      const top = (a.partants || []).slice(0, 4)
      const courseCell = `C${a.course} · ${a.badge}\n${a.libelle}\n${a.distance} m${a.terrain ? ` · terrain ${a.terrain}` : ''}`
      return [courseCell, cellChoix(top[0]), cellChoix(top[1]), cellChoix(top[2]), cellChoix(top[3])]
    })

  doc.autoTable({
    head: [['Course', '1er choix', '2e choix', '3e choix', '4e choix']],
    body,
    startY: 28,
    styles: { fontSize: 9, cellPadding: 2.2, valign: 'middle', lineColor: [225, 228, 235], lineWidth: 0.1 },
    headStyles: { fillColor: GREEN, textColor: 255, fontStyle: 'bold', halign: 'center' },
    alternateRowStyles: { fillColor: [231, 242, 236] }, // green.soft
    columnStyles: {
      0: { cellWidth: 78, fontStyle: 'bold', textColor: GREEN },
      1: { fontStyle: 'bold' },
    },
  })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(150)
  doc.text(
    'Choix classés par score déterministe (PMU + Geny), analyses enrichies par la presse via Claude. Document indicatif — jouez avec modération.',
    14,
    doc.internal.pageSize.getHeight() - 8
  )

  return doc
}

// `win` : onglet ouvert en amont (geste utilisateur) pour éviter le blocage popup.
export async function genererRecapPdf(date, reunion, analyses, win) {
  const doc = await construireRecapDoc(date, reunion, analyses)
  const url = doc.output('bloburl')
  if (win && !win.closed) win.location = url
  else window.open(url, '_blank')
}
