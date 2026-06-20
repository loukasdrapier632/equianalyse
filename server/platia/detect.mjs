// Détection du type de course (décide quel algo s'applique) + badge affiché.
// Règle : HANDICAP* → handicap ; majorité d'inédits → inedits ;
// sinon conditions (les A_RECLAMER y passent avec un badge dédié).

export function detectType(course, participants = []) {
  const cat = String(course.categorieParticularite || '')
  const partants = participants.filter((p) => p.statut !== 'NON_PARTANT')
  const nbInedits = partants.filter((p) => p.indicateurInedit).length

  if (cat.includes('HANDICAP')) {
    return { algo: 'handicap', badge: badgeFor(course), nbInedits }
  }
  if (partants.length > 0 && nbInedits / partants.length > 0.5) {
    return { algo: 'inedits', badge: 'Inédits', nbInedits }
  }
  return { algo: 'conditions', badge: badgeFor(course), nbInedits }
}

function badgeFor(course) {
  const cat = String(course.categorieParticularite || '')
  const libelle = `${course.libelle || ''} ${course.conditions || ''}`
  if (cat.includes('A_RECLAMER')) return cat.includes('HANDICAP') ? 'Handicap à réclamer' : 'À réclamer'
  if (cat.includes('HANDICAP')) return 'Handicap'
  if (/groupe\s*I{1,3}\b|\bgr\.?\s*[123]\b/i.test(libelle)) return 'Groupe'
  if (/listed/i.test(libelle)) return 'Listed'
  if (cat === 'COURSE_A_CONDITIONS') return 'Conditions'
  return 'Course'
}
