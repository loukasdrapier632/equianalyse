import { describe, it, expect } from 'vitest'
import { balancedJson, nextFlightText, parseGenySearch, parseGenyFiche, turfostatsCourseId, parseTurfostatsCote, parseTurfostatsKeyrace, parseAadConfig, extractAutoPostForm, parseFgClassement } from '../server/parsers.mjs'
import { nameCandidates, parsePmuName, pastRides, perfBreakdown, perfPivot, perfWindow } from '../src/services/persons.js'
import { normHippo, findHippoPath, categoryForDistance } from '../src/components/CordesPanel.jsx'

describe('balancedJson', () => {
  it('découpe un objet JSON embarqué dans du texte', () => {
    const txt = 'avant {"a":1,"b":"x}y","c":[1,2]} après'
    expect(balancedJson(txt, txt.indexOf('{'))).toEqual({ a: 1, b: 'x}y', c: [1, 2] })
  })
  it('découpe un tableau avec échappements', () => {
    const txt = 'x ["a\\"b", {"k":"]"}] y'
    expect(balancedJson(txt, txt.indexOf('['))).toEqual(['a"b', { k: ']' }])
  })
})

describe('nextFlightText', () => {
  it('réassemble les chunks RSC dans l’ordre', () => {
    const html = `<script>self.__next_f.push([1,"{\\"performances\\":["])</script>
      <script>self.__next_f.push([1,"{\\"rang\\":1}]}"])</script>`
    expect(nextFlightText(html)).toBe('{"performances":[{"rang":1}]}')
  })
})

describe('parseGenySearch', () => {
  const html = `
    <a href="#" onClick="popUp('fr/jockey/1098538', 'Fiche Jockey', 'jockey');return false;">
      <strong>Jockey - Clément Lecoeuvre</strong>
    <a href="#" onClick="popUp('fr/entraineur/1069014', 'Fiche', 'entraineur');return false;">
      <strong>Entraîneur - Francis-Henri Graffard</strong>
    <a href="#" onClick="popUp('fr/jockey/1069014', 'Fiche', 'jockey');return false;">
      <strong>Entraîneur - Doublon Croisé</strong>`
  it('extrait type, id et nom ; rejette les libellés incohérents', () => {
    expect(parseGenySearch(html)).toEqual([
      { kind: 'jockey', id: 1098538, nom: 'Clément Lecoeuvre' },
      { kind: 'entraineur', id: 1069014, nom: 'Francis-Henri Graffard' },
    ])
  })
})

describe('parseGenyFiche', () => {
  const perf = {
    rang: 2, etatParticipation: 'PARTANT', cheval: { nom: 'Poschiavo' },
    course: { distance: 2000, specialite: 'PLAT', discipline: 'GALOP', typeEtatTerrain: 'BON', corde: 'G', nombrePartants: 12, quintePlus: false, etatCourse: 'ARRIVEE_OFFICIELLE', allocations: { total: 24700 } },
    reunion: { dateReunion: '2026-06-11', hippodrome: { nom: 'ParisLongchamp' } },
    poids: 56,
  }
  const payload = JSON.stringify({
    jsonLd: { '@type': 'Person', name: 'Clément Lecoeuvre', jobTitle: 'Jockey' },
    statistiques: { all: { nbCourses: 907, nbVictoires: 95, reussiteGagne: 10, musique: { musiquePassee: { resume: '0p1p' } } }, top5: null },
    performances: [perf],
  })
  const html = `<script>self.__next_f.push([1,${JSON.stringify(payload)}])</script>`

  it('extrait identité, stats et performances normalisées', () => {
    const fiche = parseGenyFiche(html)
    expect(fiche.identity).toEqual({ nom: 'Clément Lecoeuvre', metier: 'Jockey' })
    expect(fiche.statistiques.all.courses).toBe(907)
    expect(fiche.statistiques.all.musique).toBe('0p1p')
    expect(fiche.performances).toHaveLength(1)
    expect(fiche.performances[0]).toMatchObject({
      date: '2026-06-11', hippodrome: 'ParisLongchamp', cheval: 'Poschiavo',
      rang: 2, distance: 2000, terrain: 'BON', poids: 56, allocation: 24700,
    })
  })
  it('replie l’identité sur le <title> des fiches entraîneur (sans jsonLd)', () => {
    const h = `<title>Profil Francis-Henri Graffard  - Entraîneur, stats &amp; courses | Geny</title>
      <script>self.__next_f.push([1,"{\\"statistiques\\":{\\"all\\":{\\"nbCourses\\":677}}}"])</script>`
    const fiche = parseGenyFiche(h)
    expect(fiche.identity).toEqual({ nom: 'Francis-Henri Graffard', metier: 'Entraîneur' })
    expect(fiche.statistiques.all.courses).toBe(677)
  })
  it('refuse une page sans structure connue', () => {
    expect(() => parseGenyFiche('<html>rien</html>')).toThrow()
  })
})

describe('France Galop — login Microsoft', () => {
  it('parseAadConfig extrait les jetons du $Config', () => {
    const html = `<script>//<![CDATA[\n$Config={"sFT":"AAAtok","sCtx":"ctxval","canary":"cana==","urlPost":"/tenant/login","sErrorCode":"0","sFTName":"flowToken"};\n//]]></script>`
    expect(parseAadConfig(html)).toMatchObject({ sFT: 'AAAtok', sCtx: 'ctxval', canary: 'cana==', urlPost: '/tenant/login', sFTName: 'flowToken' })
  })
  it('extractAutoPostForm récupère action + champs cachés du code', () => {
    const html = `<form name="hiddenform" action="https://www.france-galop.com/fr/openid-connect/sso" method="POST">
      <input type="hidden" name="code" value="C0DE" /><input type="hidden" name="state" value="ST" />
      <input type="hidden" name="session_state" value="SS" /></form>`
    expect(extractAutoPostForm(html)).toEqual({
      action: 'https://www.france-galop.com/fr/openid-connect/sso',
      fields: { code: 'C0DE', state: 'ST', session_state: 'SS' },
    })
  })
  it('extractAutoPostForm ignore une page sans formulaire de code', () => {
    expect(extractAutoPostForm('<form action="/x"><input name="q"></form>')).toBeNull()
  })
})

describe('parseFgClassement', () => {
  const page = `<html><body><table class="tablesorter">
    <thead><tr><th>Rang</th><th>Propriétaire</th><th>Victoires</th><th>Allocation tot.</th></tr></thead>
    <tbody>
      <tr><td>1</td><td><a href="/fr/proprietaire/ABC">WERTHEIMER &amp; FRERE</a></td><td>54</td><td>1.692.981</td></tr>
      <tr><td>2</td><td><a href="/fr/proprietaire/DEF">AGA KHAN STUDS</a></td><td>35</td><td>1.509.889</td></tr>
    </tbody></table></body></html>`
  it('extrait colonnes, lignes et lien de la fiche', () => {
    const { columns, rows } = parseFgClassement(page)
    expect(columns).toEqual(['Rang', 'Propriétaire', 'Victoires', 'Allocation tot.'])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toEqual({ cells: ['1', 'WERTHEIMER & FRERE', '54', '1.692.981'], href: '/fr/proprietaire/ABC' })
  })
  it('lève une erreur taguée AUTH si on retombe sur le login', () => {
    expect(() => parseFgClassement('<input name="loginfmt">')).toThrow(/authentifié/)
    try { parseFgClassement('<form><input name="loginfmt"></form>') } catch (e) { expect(e.code).toBe('AUTH') }
  })
  it('refuse une page sans tableau', () => {
    expect(() => parseFgClassement('<html>rien</html>')).toThrow()
  })
})

describe('nameCandidates (noms PMU → requêtes Geny)', () => {
  it('décline initiales et civilités', () => {
    expect(nameCandidates('C. LECOEUVRE')).toEqual(['C. LECOEUVRE', 'LECOEUVRE', 'LECOEUVRE'].filter((v, i, a) => a.indexOf(v) === i))
    expect(nameCandidates('MLLE A. DUPONT')).toContain('DUPONT')
    expect(nameCandidates('F.-H. Graffard').pop()).toBe('Graffard')
  })
})

describe('parsePmuName (initiale + nom de famille, suffixes (S))', () => {
  it('gère le format galop initiale.NOM avec suffixe (S)', () => {
    expect(parsePmuName('G.MOSSE (S)')).toEqual({ initial: 'G', lastname: 'MOSSE', full: 'MOSSE' })
    expect(parsePmuName('C.SOUMILLON')).toEqual({ initial: 'C', lastname: 'SOUMILLON', full: 'SOUMILLON' })
  })
  it('gère civilités, initiales composées et associations', () => {
    expect(parsePmuName('MLLE A. DUPONT').lastname).toBe('DUPONT')
    expect(parsePmuName('F.-H. Graffard').lastname).toBe('Graffard')
    expect(parsePmuName('CLEMENT & HERMANS (S)').lastname).toBe('HERMANS')
    expect(parsePmuName('CLEMENT & HERMANS (S)').initial).toBe(null)
  })
})

const rides = [
  { etat: 'PARTANT', rang: 1, date: '2026-06-01', hippodrome: 'Deauville', distance: 1400, terrain: 'BON', poids: 55 },
  { etat: 'PARTANT', rang: 3, date: '2026-06-02', hippodrome: 'Deauville', distance: 1600, terrain: 'BON', poids: 57 },
  { etat: 'PARTANT', rang: 10, date: '2026-06-03', hippodrome: 'Chantilly', distance: 1400, terrain: 'SOUPLE', poids: 55 },
  { etat: 'NON_PARTANT', rang: 1, date: '2026-06-04', hippodrome: 'Lyon', distance: 2000, terrain: 'BON', poids: 55 },
]

describe('perfBreakdown', () => {
  it('ventile par hippodrome (les non-partants sont exclus)', () => {
    const rows = perfBreakdown(rides, 'hippodrome')
    expect(rows).toEqual([
      { label: 'Deauville', courses: 2, victoires: 1, places3: 2, pctV: 50, pctP: 100 },
      { label: 'Chantilly', courses: 1, victoires: 0, places3: 0, pctV: 0, pctP: 0 },
    ])
  })
  it('ventile par tranches de distance triées', () => {
    const rows = perfBreakdown(rides, 'distance')
    expect(rows.map((r) => r.label)).toEqual(['1200-1500m', '1500-1800m'])
    expect(rows[0].courses).toBe(2)
  })
  it('ventile par poids', () => {
    const rows = perfBreakdown(rides, 'poids')
    expect(rows).toHaveLength(2)
    expect(rows[0].label).toBe('54-56 kg')
  })
})

describe('perfPivot (hippodrome × année)', () => {
  const deep = [
    { etat: 'PARTANT', rang: 1, date: '2024-05-01', hippodrome: 'Chantilly' },
    { etat: 'PARTANT', rang: 4, date: '2024-06-01', hippodrome: 'Chantilly' },
    { etat: 'PARTANT', rang: 2, date: '2025-05-01', hippodrome: 'Chantilly' },
    { etat: 'PARTANT', rang: 1, date: '2025-05-01', hippodrome: 'Deauville' },
    { etat: 'NON_PARTANT', rang: 1, date: '2025-07-01', hippodrome: 'Deauville' },
  ]
  it('croise courses/victoires/places par année et trie les hippodromes A→Z', () => {
    const { years, rows } = perfPivot(deep)
    expect(years).toEqual(['2024', '2025'])
    expect(rows.map((r) => r.hippodrome)).toEqual(['Chantilly', 'Deauville'])
    const chantilly = rows[0].byYear
    expect(chantilly['2024']).toEqual({ courses: 2, victoires: 1, places3: 1, pctV: 50, pctP: 50 })
    expect(chantilly['2025']).toEqual({ courses: 1, victoires: 0, places3: 1, pctV: 0, pctP: 100 })
    // Deauville n'a couru qu'en 2025 (le non-partant est exclu).
    expect(rows[1].byYear['2024']).toBeUndefined()
    expect(rows[1].byYear['2025'].courses).toBe(1)
  })
  it('agrège un total par année tous hippodromes confondus', () => {
    const { totals } = perfPivot(deep)
    expect(totals['2025']).toEqual({ courses: 2, victoires: 1, places3: 2, pctV: 50, pctP: 100 })
  })
})

describe('pastRides / perfWindow', () => {
  it('trie les courues par date décroissante et borne la période', () => {
    expect(pastRides(rides).map((r) => r.date)).toEqual(['2026-06-03', '2026-06-02', '2026-06-01'])
    expect(perfWindow(rides)).toEqual({ from: '2026-06-01', to: '2026-06-03', n: 3 })
  })
})

describe('TurfOStats (parsers galop)', () => {
  // Reproduit la structure réelle de la page programme.
  const programme = `
    <fullreunion><reunion>R4 - Compiègne</reunion><div class="caseCourse">
      <course><div class="course"><a href="programme.php?id_course=393318">C1</a></div></course>
      <course><div class="course"><a href="programme.php?id_course=205755">C2</a></div></course>
    </div></fullreunion>
    <fullreunion><reunion>R5 - Lyon-Parilly</reunion><div class="caseCourse">
      <course><div class="course"><a href="programme.php?id_course=758112">C1</a></div></course>
    </div></fullreunion>`
  it('résout id_course par hippodrome + n° de course (souple aux accents)', () => {
    expect(turfostatsCourseId(programme, 'Compiègne', 2)).toBe('205755')
    expect(turfostatsCourseId(programme, 'COMPIEGNE', '1')).toBe('393318')
    expect(turfostatsCourseId(programme, 'Lyon-Parilly', 1)).toBe('758112')
  })
  it('renvoie null si l’hippodrome/course n’est pas au programme galop', () => {
    expect(turfostatsCourseId(programme, 'Vincennes', 1)).toBe(null) // trot, absent
    expect(turfostatsCourseId(programme, 'Compiègne', 9)).toBe(null)
  })
  it('extrait la cote (ignore la référence entre parenthèses)', () => {
    expect(parseTurfostatsCote('29(13)')).toBe(29)
    expect(parseTurfostatsCote('6.1 (3)')).toBe(6.1)
    expect(parseTurfostatsCote('—')).toBe(null)
  })
  it('extrait l’indice Keyrace du graphe Chart.js embarqué', () => {
    expect(parseTurfostatsKeyrace("data: [0.594, 0.406] }")).toBe(0.594)
    expect(parseTurfostatsKeyrace('data:[0.000, 1]')).toBe(0)
    expect(parseTurfostatsKeyrace('pas de graphe')).toBe(null)
  })
})

describe('cordes TurfData (helpers)', () => {
  it('normalise les noms d’hippodromes PMU', () => {
    expect(normHippo('Cagnes-sur-Mer')).toBe('cagnessurmer')
    expect(normHippo('PARISLONGCHAMP')).toBe('parislongchamp')
  })
  it('retrouve le path TurfData depuis un nom PMU', () => {
    const list = [
      { libelle: 'Deauville', path: 'deauville' },
      { libelle: 'Cagnes-sur-Mer', path: 'cagnes-sur-mer' },
    ]
    expect(findHippoPath(list, 'DEAUVILLE')?.path).toBe('deauville')
    expect(findHippoPath(list, 'Cagnes sur Mer')?.path).toBe('cagnes-sur-mer')
    expect(findHippoPath(list, 'Vincennes')).toBeNull()
  })
  it('déduit la catégorie de distance', () => {
    expect(categoryForDistance(1100)).toBe('S')
    expect(categoryForDistance(1600)).toBe('M')
    expect(categoryForDistance(1900)).toBe('I')
    expect(categoryForDistance(2400)).toBe('T')
    expect(categoryForDistance(3100)).toBe('L')
  })
})
