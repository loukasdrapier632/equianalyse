// Exécution de Claude via le CLI Claude Code en mode non-interactif (-p) :
// utilise l'abonnement de l'utilisateur, jamais de clé API facturée.
// Prérequis unique : `claude /login` lancé une fois dans un terminal.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

let cachedBin = null

export function resolveClaudeBin() {
  if (cachedBin) return cachedBin
  if (process.env.PLATIA_CLAUDE_BIN) return (cachedBin = process.env.PLATIA_CLAUDE_BIN)

  // 1. `claude` sur le PATH (installation CLI classique).
  const where = spawnSync('where.exe', ['claude'], { encoding: 'utf8' })
  const onPath = (where.stdout || '').split(/\r?\n/).find((l) => l.trim())
  if (where.status === 0 && onPath) return (cachedBin = onPath.trim())

  // 2. Binaire embarqué par l'app desktop Claude (dossier versionné).
  const root = path.join(process.env.APPDATA || '', 'Claude', 'claude-code')
  if (fs.existsSync(root)) {
    const versions = fs
      .readdirSync(root)
      .filter((v) => fs.existsSync(path.join(root, v, 'claude.exe')))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    if (versions[0]) return (cachedBin = path.join(root, versions[0], 'claude.exe'))
  }

  // 3. Installeur natif (`~/.local/bin`), emplacement par défaut hors PATH.
  const home = process.env.USERPROFILE || process.env.HOME || ''
  for (const name of ['claude.exe', 'claude']) {
    const local = path.join(home, '.local', 'bin', name)
    if (fs.existsSync(local)) return (cachedBin = local)
  }

  throw new Error(
    'CLI claude introuvable. Installe Claude Code (https://claude.com/claude-code) ou définis PLATIA_CLAUDE_BIN.'
  )
}

export function runClaude(prompt, { webSearch = true, timeoutMs = 8 * 60e3 } = {}) {
  return new Promise((resolve, reject) => {
    let bin
    try {
      bin = resolveClaudeBin()
    } catch (e) {
      return reject(e)
    }
    const args = ['-p', '--output-format', 'json']
    if (webSearch) args.push('--allowedTools', 'WebSearch')

    // Env nettoyé : ne pas hériter des marqueurs d'une session Claude Code parente.
    const env = { ...process.env }
    delete env.CLAUDECODE
    delete env.CLAUDE_CODE_ENTRYPOINT
    delete env.CLAUDE_CODE_SSE_PORT

    const child = spawn(bin, args, { env, windowsHide: true })
    let out = ''
    let errOut = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`Claude n'a pas répondu en ${Math.round(timeoutMs / 60e3)} min`))
    }, timeoutMs)

    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (errOut += d))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', () => {
      clearTimeout(timer)
      // stdout = un objet JSON {type:"result", ...} (des warnings peuvent précéder).
      const idx = out.indexOf('{"type":"result"')
      if (idx < 0) {
        return reject(new Error(`Sortie claude illisible : ${(errOut || out).slice(0, 300)}`))
      }
      let obj
      try {
        obj = JSON.parse(out.slice(idx))
      } catch (e) {
        return reject(new Error(`JSON résultat claude invalide : ${e.message}`))
      }
      if (obj.is_error) {
        const msg = String(obj.result || 'erreur inconnue')
        if (/not logged in/i.test(msg)) {
          return reject(new Error(
            'Claude CLI non connecté à ton abonnement. Ouvre un terminal et lance une fois : claude /login'
          ))
        }
        return reject(new Error(`Claude a échoué : ${msg.slice(0, 300)}`))
      }
      resolve(String(obj.result || ''))
    })

    child.stdin.end(prompt)
  })
}

// Extrait le premier objet/tableau JSON d'un texte (gère les fences ```json).
export function extractJson(text) {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const body = fence ? fence[1] : text
  const start = body.search(/[[{]/)
  if (start < 0) throw new Error('aucun JSON dans la réponse de Claude')
  const open = body[start]
  const close = open === '[' ? ']' : '}'
  let depth = 0
  let inStr = false
  for (let i = start; i < body.length; i++) {
    const ch = body[i]
    if (inStr) {
      if (ch === '\\') i++
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) return JSON.parse(body.slice(start, i + 1))
    }
  }
  throw new Error('JSON incomplet dans la réponse de Claude')
}
