// Détection de la discipline + du type de course (décide quel algo s'applique)
// et badge affiché.
//   famille 'plat'     → handicap | inedits | conditions
//   famille 'trot'     → trot (attelé / monté)
//   famille 'obstacle' → obstacle (haies / steeple / cross)

// PMU expose course.discipline : PLAT, TROT_ATTELE, TROT_MONTE, STEEPLE_CHASE,
// HAIES, CROSS… On replie tout sur trois familles.
export function disciplineFamily(discipline) {
  const d = String(discipline || '').toUpperCase()
  if (d.includes('TROT') || d.includes('ATTEL') || d.includes('MONTE')) return 'trot'
  if (d.includes('HAIE') || d.includes('STEEPLE') || d.includes('CROSS') || d.includes('OBSTACLE')) return 'obstacle'
  return 'plat'
}

export function detectType(course, participants = []) {
  const family = disciplineFamily(course.discipline)
  const partants = participants.filter((p) => p.statut !== 'NON_PARTANT')
  const nbInedits = partants.filter((p) => p.indicateurInedit).length

  if (family === 'trot') {
    const monte = /MONT/i.test(course.discipline || '') || /MONT/i.test(course.specialite || '')
    return { family, algo: 'trot', badge: badgeTrot(course, monte), nbInedits }
  }
  if (family === 'obstacle') {
    return { family, algo: 'obstacle', badge: badgeObstacle(course), nbInedits }
  }

  // --- Plat : logique d'origine ---------------------------------------------------
  const cat = String(course.categorieParticularite || '')
  if (cat.includes('HANDICAP')) {
    return { family, algo: 'handicap', badge: badgeFor(course), nbInedits }
  }
  if (partants.length > 0 && nbInedits / partants.length > 0.5) {
    return { family, algo: 'inedits', badge: 'Inédits', nbInedits }
  }
  return { family, algo: 'conditions', badge: badgeFor(course), nbInedits }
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

function badgeTrot(course, monte) {
  const cat = String(course.categorieParticularite || '')
  const allure = monte ? 'Trot monté' : 'Trot attelé'
  if (cat.includes('GROUPE') || /groupe\s*I{1,3}\b/i.test(course.libelle || '')) return `${allure} · Groupe`
  return allure
}

function badgeObstacle(course) {
  const d = String(course.discipline || '').toUpperCase()
  if (d.includes('STEEPLE')) return 'Steeple-chase'
  if (d.includes('CROSS')) return 'Cross'
  if (d.includes('HAIE')) return 'Haies'
  return 'Obstacle'
}
