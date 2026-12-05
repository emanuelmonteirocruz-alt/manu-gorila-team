/**
 * Lê a mensagem de cargas que o aluno manda pelo app "Manu Team Treino Livre" (WhatsApp).
 *
 *   *Cargas · Treino C · 05/12/2026*
 *   Cadeira extensora: 15×40 · 15×40 · 10×60 · 10×60 · 10×60 kg
 *   Leg press 45°: 12×40 · 12×50 kg por lado
 *   Afundo com halteres: aq 15×10 · 12×14 · 12×14 kg
 *   Barra fixa: 10 · 8 · 8 reps
 *   PSE do treino: 8
 *
 * Cada série é "reps×kg" (repetições antes do kg). "aq" marca aquecimento. Aceita o cabeçalho
 * do WhatsApp ([data, hora] Nome:) e negrito/itálico (*, _).
 */
import { toISODate } from '../engine/metrics'

export interface StudentSet {
  reps: number | null
  kg: number | null
}
export interface StudentExercise {
  name: string
  sets: StudentSet[]
  warmup: StudentSet[]
  perSide: boolean
}
export interface StudentLoads {
  label: string
  date: string // YYYY-MM-DD
  pse: number | null
  exercises: StudentExercise[]
}

const WA_PREFIX = /^‎?\[[^\]]+\]\s*[^:]+:\s?|^‎?\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}\s*-\s*[^:]+:\s?/
const HEADER = /cargas\s*[·•\-–:|]\s*(.+?)\s*[·•\-–|]\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/i
const PSE = /^pse\b[^:\d]*:?\s*(\d{1,2})/i
// "3 × 12×60" (3 séries de 12 com 60 kg)
const REPEAT = /^(\d{1,2})\s*[x×]\s*(\d{1,3})\s*[x×]\s*(\d+(?:[.,]\d+)?)$/i
// "aq 15×20", "12×42,5", "10" (só reps)
const ONE = /^(aq(?:uec\w*)?\.?\s+)?(\d{1,3})(?:\s*[x×]\s*(\d+(?:[.,]\d+)?))?$/i
const SIDE = /por lado|\/\s*lado|cada lado/i

const num = (s: string) => Number(s.replace(',', '.'))
const pad = (n: number) => String(n).padStart(2, '0')

export function parseStudentLoads(raw: string, ref = new Date()): StudentLoads | null {
  const lines = raw.replace(/\r/g, '').split('\n').map((l) => l.replace(WA_PREFIX, '').replace(/[*_~]/g, '').trim()).filter(Boolean)
  let label = ''
  let date = ''
  let pse: number | null = null
  const exercises: StudentExercise[] = []
  for (const l of lines) {
    const h = l.match(HEADER)
    if (h) {
      label = h[1].trim()
      const y = h[4] ? (h[4].length === 2 ? 2000 + Number(h[4]) : Number(h[4])) : ref.getFullYear()
      date = `${y}-${pad(Number(h[3]))}-${pad(Number(h[2]))}`
      continue
    }
    const p = l.match(PSE)
    if (p) {
      pse = Math.max(1, Math.min(10, Number(p[1])))
      continue
    }
    const m = l.match(/^(.+?):\s*(.+)$/)
    if (!m) continue
    const perSide = SIDE.test(m[2])
    const body = m[2].replace(/kg|(de\s+)?cada lado|por lado|\/\s*lado|repeti\w*|reps?/gi, ' ')
    const sets: StudentSet[] = []
    const warmup: StudentSet[] = []
    // "·" separa séries (a vírgula é do decimal: 42,5 kg)
    for (const tok of body.split(/[·•;|]|\s{2,}/).map((t) => t.trim()).filter(Boolean)) {
      const r = tok.match(REPEAT)
      if (r) {
        for (let i = 0; i < Number(r[1]); i++) sets.push({ reps: Number(r[2]), kg: num(r[3]) })
        continue
      }
      const s = tok.match(ONE)
      if (!s) continue
      const set = { reps: Number(s[2]) || null, kg: s[3] ? num(s[3]) : null }
      ;(s[1] ? warmup : sets).push(set)
    }
    if (sets.length || warmup.length) exercises.push({ name: m[1].trim(), sets, warmup, perSide })
  }
  if (!exercises.length) return null
  return { label: label || 'Treino', date: date || toISODate(ref), pse, exercises }
}
