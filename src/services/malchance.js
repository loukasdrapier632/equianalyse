// Détection de malchance dans les comptes rendus officiels d'après-course
// (PMU, source GENY) : c'est la relecture du replay écrite par des professionnels
// qui visionnent chaque course — on ne fait que scorer ce texte RÉEL, aucune
// donnée inventée. Le replay vidéo reste à un clic pour vérifier à l'image.
//
// Lexique pondéré de tournures françaises :
//   w3 `incident`  = gêne subie pendant la course (gêné, enfermé, bousculé…)
//   w2 `parcours`  = parcours défavorable (sans ouverture, extérieur, lancé tard…)
//   w1 `finish`    = le cheval finissait fort (indice que le rang ment)
//   w3 `verdict`   = le commentateur conclut lui-même au rachat
// Un cheval est retenu si score ≥ 3 avec au moins un signal hors `finish`.

const PATTERNS = [
  // — Incidents subis (mots isolés : garde anti-négation `neg`) —
  // NB : pas de \b final — \b est ASCII en JS et ne voit pas de frontière
  // après un « é » ; on utilise un lookahead négatif sur lettre (accentuée).
  { re: /g[êe]n[ée]e?s?(?![a-zà-öø-ÿ])/gi, label: 'Gêné', w: 3, cat: 'incident', neg: true },
  { re: /enferm[ée]e?s?(?![a-zà-öø-ÿ])/gi, label: 'Enfermé', w: 3, cat: 'incident', neg: true },
  { re: /emmur[ée]e?s?(?![a-zà-öø-ÿ])/gi, label: 'Emmuré', w: 3, cat: 'incident', neg: true },
  // « a coincé » (auxiliaire avoir) = a faibli, pas une gêne subie.
  { re: /coinc[ée]e?s?(?![a-zà-öø-ÿ])/gi, label: 'Coincé', w: 3, cat: 'incident', neg: true, notBefore: /\b(a|avait|ont|avaient)\s+$/i },
  { re: /bouscul[ée]e?s?(?![a-zà-öø-ÿ])/gi, label: 'Bousculé', w: 3, cat: 'incident', neg: true },
  // « s'est heurté à la ténacité de X » = figuré (a buté sur), pas un choc.
  { re: /heurt[ée]e?s?(?![a-zà-öø-ÿ])/gi, label: 'Heurté', w: 3, cat: 'incident', neg: true, notBefore: /s['’]est\s+$/i, notAfter: /^[^.]{0,25}\bà\b/i },
  { re: /bloqu[ée]e?s?(?![a-zà-öø-ÿ])/gi, label: 'Bloqué', w: 3, cat: 'incident', neg: true },
  { re: /contrari[ée]e?s?(?![a-zà-öø-ÿ])/gi, label: 'Contrarié', w: 2, cat: 'incident', neg: true },
  { re: /(rivale?s?|concurrente?s?|chev(al|aux)) à terre/gi, label: 'Cheval à terre sur le parcours', w: 2, cat: 'incident' },
  { re: /serr[ée]e?s? (contre |à |sur )?(la )?(corde|lice)|fait serrer/gi, label: 'Serré à la corde', w: 3, cat: 'incident' },
  { re: /(stopp|arrêt)[ée]e?s? dans (son|sa|leur) (action|effort|élan|progression)/gi, label: 'Stoppé en plein effort', w: 3, cat: 'incident' },
  { re: /malchanc\w*|manque de (chance|réussite)/gi, label: 'Malchanceux', w: 3, cat: 'incident' },
  { re: /(pris|prise) dans (la|une) chute|victime (de la|d'une|d’une) chute/gi, label: 'Pris dans une chute', w: 3, cat: 'incident' },
  { re: /perdu toute chance (au|dès le) départ/gi, label: 'Chances perdues au départ', w: 3, cat: 'incident' },
  { re: /déséquilibr[ée]e?s?(?![a-zà-öø-ÿ])/gi, label: 'Déséquilibré', w: 2, cat: 'incident', neg: true },
  { re: /(dû|obligée? de) (se relancer|changer de trajectoire)|changé de trajectoire/gi, label: 'Trajectoire contrariée', w: 2, cat: 'incident' },

  // — Parcours défavorable —
  { re: /(sans|jamais|pas)[^.]{0,30}?(l['’]ouverture|d['’]ouverture|ouverture|le jour|le passage|se faufiler)/gi, label: 'Sans ouverture', w: 2, cat: 'parcours' },
  { re: /attendu[^.]{0,30}?(ouverture|le jour|le passage|pour se lancer)|(dû|obligée? de|contrainte? de) (temporiser|patienter)/gi, label: 'A dû attendre', w: 2, cat: 'parcours' },
  { re: /englu[ée]e?s?(?![a-zà-öø-ÿ])/gi, label: 'Englué dans le peloton', w: 2, cat: 'parcours' },
  { re: /trouvé (l['’]ouverture|le jour|le passage)[^.]{0,15}tard/gi, label: 'Ouverture trop tardive', w: 2, cat: 'parcours' },
  { re: /parcours (difficile|compliqué|défavorable|mouvementé)|pas eu un parcours facile/gi, label: 'Parcours difficile', w: 2, cat: 'parcours' },
  { re: /sans abri|parcours[^.]{0,20}extérieur/gi, label: 'Parcours à l’extérieur', w: 2, cat: 'parcours' },
  { re: /tourné (très |trop )?large|large (dans le|au) (dernier )?tournant|grande courbe/gi, label: 'Tournant large', w: 2, cat: 'parcours' },
  { re: /rendu (beaucoup |trop )?d[ue] terrain/gi, label: 'Terrain rendu', w: 2, cat: 'parcours' },
  { re: /(lancé|démarré) (trop|bien trop|un peu) tard/gi, label: 'Lancé trop tard', w: 2, cat: 'parcours' },
  { re: /(raté|manqué|perdu) (son|le) départ|départ (raté|manqué)|parti en retard/gi, label: 'Départ raté', w: 2, cat: 'parcours' },
  { re: /mal partie?s?(?![a-zà-öø-ÿ])/gi, label: 'Mal parti', w: 2, cat: 'parcours' },
  // Vocabulaire trot/galop du parcours subi : sans abri face au vent, 3ᵉ épaisseur
  // dans le tournant, pas la place pour s'employer, retard pris derrière un rival.
  { re: /le nez au vent/gi, label: 'Nez au vent', w: 2, cat: 'parcours' },
  { re: /en suspension/gi, label: 'Resté en suspension', w: 2, cat: 'parcours' },
  { re: /(sans avoir|n['’]ayant pas|sans|pas eu)[^.]{0,10}(les coudées franches|toutes ses aises)/gi, label: 'À l’étroit', w: 2, cat: 'parcours' },
  { re: /jailli[^.]{0,30}(passage|ouverture)|lorsqu['’](il|elle) a eu le passage/gi, label: 'Attendu le passage', w: 2, cat: 'parcours' },
  { re: /perdu (un peu de |du |beaucoup de )?temps/gi, label: 'Temps perdu', w: 2, cat: 'parcours' },

  // — Fin de course qui dément le classement —
  { re: /termin(e|é|ant)[^.]{0,15}(bien|fort|vite|en trombe)|finit?[^.]{0,12}(bien|fort|vite|en trombe)|(belle|meilleure) fin de course|revient (très )?(fort|bien) au poteau|(très )?bien sprinté|bien jailli|refait (beaucoup de |du )?terrain|s['’]est (fort |très )?bien relanc[ée]|(très |fort )?bien accélér[ée]/gi, label: 'A fini fort', w: 1, cat: 'finish' },
  { re: /échouant (de peu|d['’]un rien|au pied du podium)/gi, label: 'Battu de peu', w: 1, cat: 'finish' },

  // — Verdict explicite du commentateur —
  { re: /aurait[^.]{0,40}(fini|terminé) (bien )?plus près|valait (bien )?mieux|mérite[^.]{0,15}rachat|à racheter|sans (cette|cet)[^.]{0,15}(gêne|incident)/gi, label: 'Rachat mérité', w: 3, cat: 'verdict' },
  { re: /(possédait|gardait|avait)[^.]{0,20}ressources|semblait avoir des ressources/gi, label: 'Ressources intactes', w: 2, cat: 'verdict' },
]

// Négation dans les ~2 mots qui précèdent (« n'a pas été gêné », « sans être
// enfermé », « jamais coincé ») : on ignore le match.
const NEG_BEFORE = /\b(sans|pas|jamais|ni|non|nullement)['’ ]+(?:\S+['’ ]+){0,2}$/i

// Fusionne des plages [start, end) qui se chevauchent.
function mergeRanges(ranges) {
  const merged = []
  for (const r of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else merged.push([...r])
  }
  return merged
}

// Découpe le texte en segments { text, hit } pour surligner les passages détectés.
function toSegments(text, ranges) {
  const out = []
  let pos = 0
  for (const [s, e] of mergeRanges(ranges)) {
    if (s > pos) out.push({ text: text.slice(pos, s), hit: false })
    out.push({ text: text.slice(s, e), hit: true })
    pos = e
  }
  if (pos < text.length) out.push({ text: text.slice(pos), hit: false })
  return out
}

// Analyse un compte rendu par cheval. Renvoie :
//   { score, hits: [{label, w, cat}], segments: [{text, hit}], retenu }
export function analyseComment(text) {
  const t = String(text || '')
  if (!t.trim()) return { score: 0, hits: [], segments: [{ text: t, hit: false }], retenu: false }

  const byLabel = new Map() // 1 label = compté une seule fois, même répété
  const ranges = []
  for (const p of PATTERNS) {
    for (const m of t.matchAll(p.re)) {
      const before = t.slice(Math.max(0, m.index - 32), m.index)
      const after = t.slice(m.index + m[0].length)
      if (p.neg && NEG_BEFORE.test(before)) continue
      if (p.notBefore && p.notBefore.test(before)) continue
      if (p.notAfter && p.notAfter.test(after)) continue
      ranges.push([m.index, m.index + m[0].length])
      if (!byLabel.has(p.label)) byLabel.set(p.label, { label: p.label, w: p.w, cat: p.cat })
    }
  }

  const hits = [...byLabel.values()].sort((a, b) => b.w - a.w)
  const score = hits.reduce((s, h) => s + h.w, 0)
  const retenu = score >= 3 && hits.some((h) => h.cat !== 'finish')
  return { score, hits, segments: toSegments(t, ranges), retenu }
}
