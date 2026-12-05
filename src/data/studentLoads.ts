/**
 * Cargas que o aluno da consultoria manda pelo app dele. O treino registrado aqui manda:
 * séries, repetições e exercícios ficam como estão; só as cargas entram, série a série, na ordem.
 */
import { db, nowISO, save, uid } from './db'
import { linesToExercises, studentSessions } from './repo'
import { normalizeKey } from '../engine/exerciseSeed'
import { addDays, weekStart } from '../engine/metrics'
import type { Session, SessionExercise, Student } from '../domain/types'
import type { StudentExercise, StudentLoads } from '../parser/studentLoads'

export interface LoadRowMatch {
  ex: StudentExercise
  target: SessionExercise | null
}

const tokens = (s: string) => normalizeKey(s).split(' ').filter((t) => t.length > 1)
export const labelKey = (s: string) => normalizeKey(s).replace(/^treino /, '')

/** Treinos candidatos: mesma letra, do mais próximo da data para trás (no máximo 6). */
export async function candidateSessions(student: Student, p: StudentLoads): Promise<Session[]> {
  const all = await studentSessions(student)
  const same = all.filter((s) => labelKey(s.label) === labelKey(p.label))
  const wk = weekStart(p.date)
  const dist = (s: Session) => Math.abs(new Date(s.date).getTime() - new Date(p.date).getTime())
  const inWeek = same.filter((s) => weekStart(s.date) === wk).sort((a, b) => dist(a) - dist(b))
  const before = same.filter((s) => s.date <= p.date && weekStart(s.date) !== wk).sort((a, b) => b.date.localeCompare(a.date))
  return [...inWeek, ...before].slice(0, 6)
}

/** Treinos de uma semana do ciclo (aberta pela ficha do aluno): mesma letra primeiro. */
export async function weekCandidates(student: Student, p: StudentLoads, wk: string): Promise<Session[]> {
  const ws = await studentSessions(student, wk, addDays(wk, 6))
  const same = ws.filter((s) => labelKey(s.label) === labelKey(p.label))
  return [...same, ...ws.filter((s) => !same.includes(s))]
}

/** Liga cada exercício da mensagem a um exercício do treino: nome igual, depois palavras em comum. */
export function matchExercises(session: Session | null, p: StudentLoads): LoadRowMatch[] {
  const used = new Set<string>()
  return p.exercises.map((ex) => {
    if (!session) return { ex, target: null }
    const k = normalizeKey(ex.name)
    let target = session.exercises.find((e) => !used.has(e.id) && (normalizeKey(e.display_name) === k || e.exercise_key === k)) ?? null
    if (!target) {
      const a = tokens(ex.name)
      let best = 0
      for (const e of session.exercises) {
        if (used.has(e.id)) continue
        const b = tokens(e.display_name)
        const inter = a.filter((t) => b.includes(t)).length
        const score = inter / Math.min(a.length, b.length || 1)
        if (inter > 0 && score >= 0.6 && score > best) { best = score; target = e }
      }
    }
    if (target) used.add(target.id)
    return { ex, target }
  })
}

/** Só as cargas: série i do treino recebe a carga da série i do aluno. Séries e reps do treino não mudam. */
export function applyLoads(e: SessionExercise, ex: StudentExercise): SessionExercise {
  const loads = Array.from({ length: e.valid_sets }, (_, i) => ex.sets[i]?.kg ?? null)
  const peak = Math.max(0, ...loads.map((k) => k ?? 0))
  const warm = ex.warmup.filter((w) => w.kg != null)
  return {
    ...e,
    loads,
    load_kg: peak || null,
    per_side: ex.perSide || undefined,
    warmup_detail: warm.length && e.warmup_sets ? warm.slice(0, e.warmup_sets).map((w) => ({ kg: w.kg, reps: { min: w.reps ?? 0, max: w.reps ?? 0 } })) : e.warmup_detail,
  }
}

/** Treino novo (o aluno não tem esse treino registrado): aí as séries vêm da mensagem. */
async function newExercises(list: StudentExercise[]): Promise<SessionExercise[]> {
  if (!list.length) return []
  const made = await linesToExercises(list.map((x) => ({
    names: [x.name], validSets: x.sets.length, warmupSets: x.warmup.length,
    reps: x.sets.map((s) => (s.reps ? { min: s.reps, max: s.reps } : { min: 0, max: 0, failure: true })), heavySets: 0, dropSet: false, loadKg: null, notes: '',
  })), [])
  return made.map((e, i) => applyLoads(e, list[i]))
}

/**
 * Grava as cargas no treino registrado. `links` diz, para cada exercício da mensagem (na ordem),
 * o id do exercício do treino que recebe as cargas, ou null para ignorar.
 * Sem treino (`target` null), cria um treino novo na data da mensagem com o que o aluno mandou.
 */
export async function saveStudentLoads(student: Student, p: StudentLoads, target: Session | null, raw: string, links?: (string | null)[]): Promise<{ sessionId: string; updated: number; ignored: number }> {
  let session: Session
  let updated = 0
  if (target) {
    const auto = matchExercises(target, p).map((r) => r.target?.id ?? null)
    const ids = links ?? auto
    const byId = new Map<string, StudentExercise>()
    ids.forEach((id, i) => { if (id && !byId.has(id)) byId.set(id, p.exercises[i]) })
    updated = byId.size
    const exercises = target.exercises.map((e) => (byId.has(e.id) ? applyLoads(e, byId.get(e.id)!) : e))
    session = await save(db.sessions, { ...target, exercises })
  } else {
    const exercises = await newExercises(p.exercises)
    updated = exercises.length
    session = await save(db.sessions, {
      id: uid(), student_id: student.id, date: p.date, label: p.label, source: 'whatsapp', muscle_groups: [],
      raw_text: raw, exercises: exercises.map((e, i) => ({ ...e, position: i })), created_at: nowISO(), updated_at: nowISO(),
    })
  }
  if (p.pse != null) {
    const old = await db.ratings.where('session_id').equals(session.id).filter((r) => r.reported_by === 'student' && !r._deleted).first()
    await save(db.ratings, { id: old?.id ?? uid(), session_id: session.id, pse: p.pse, reported_by: 'student', created_at: old?.created_at ?? nowISO(), updated_at: nowISO() })
  }
  return { sessionId: session.id, updated, ignored: p.exercises.length - updated }
}
