/**
 * Cargas que o aluno da consultoria manda pelo app dele: acha o treino correspondente
 * (mesma letra, na semana) e grava carga e repetições de cada série, aquecimento e PSE.
 */
import { db, nowISO, save, uid } from './db'
import { linesToExercises, studentSessions } from './repo'
import { normalizeKey } from '../engine/exerciseSeed'
import { isHeavy } from '../engine/prescription'
import { weekStart } from '../engine/metrics'
import type { RepRange, Session, SessionExercise, Student } from '../domain/types'
import type { StudentExercise, StudentLoads } from '../parser/studentLoads'

export interface LoadRowMatch {
  ex: StudentExercise
  target: SessionExercise | null
}

const tokens = (s: string) => normalizeKey(s).split(' ').filter((t) => t.length > 1)
const labelKey = (s: string) => normalizeKey(s).replace(/^treino /, '')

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

function applySets(e: SessionExercise, ex: StudentExercise): SessionExercise {
  const reps: RepRange[] = ex.sets.map((s) => (s.reps ? { min: s.reps, max: s.reps } : { min: 0, max: 0, failure: true }))
  const loads = ex.sets.map((s) => s.kg)
  const peak = Math.max(0, ...loads.map((k) => k ?? 0))
  return {
    ...e,
    valid_sets: ex.sets.length,
    reps,
    heavy_sets: reps.filter(isHeavy).length,
    loads,
    load_kg: peak || null,
    per_side: ex.perSide || undefined,
    warmup_sets: ex.warmup.length,
    warmup_detail: ex.warmup.length ? ex.warmup.map((w) => ({ kg: w.kg, reps: { min: w.reps ?? 0, max: w.reps ?? 0 } })) : undefined,
  }
}

async function newExercises(list: StudentExercise[]): Promise<SessionExercise[]> {
  if (!list.length) return []
  const made = await linesToExercises(list.map((x) => ({ names: [x.name], validSets: x.sets.length, warmupSets: x.warmup.length, reps: [], heavySets: 0, dropSet: false, loadKg: null, notes: '' })), [])
  return made.map((e, i) => applySets(e, list[i]))
}

/**
 * Grava as cargas. `target` = treino a atualizar; null = cria um treino novo na data da mensagem.
 * Exercícios que não estavam no treino entram no fim.
 */
export async function saveStudentLoads(student: Student, p: StudentLoads, target: Session | null, raw: string): Promise<{ sessionId: string; updated: number; added: number }> {
  const rows = matchExercises(target, p)
  const extra = await newExercises(rows.filter((r) => !r.target).map((r) => r.ex))
  let session: Session
  if (target) {
    const byId = new Map(rows.filter((r) => r.target).map((r) => [r.target!.id, r.ex]))
    const exercises = target.exercises.map((e) => (byId.has(e.id) ? applySets(e, byId.get(e.id)!) : e))
    extra.forEach((e, i) => exercises.push({ ...e, position: exercises.length + i }))
    session = await save(db.sessions, { ...target, exercises })
  } else {
    session = await save(db.sessions, {
      id: uid(), student_id: student.id, date: p.date, label: p.label, source: 'whatsapp', muscle_groups: [],
      raw_text: raw, exercises: extra.map((e, i) => ({ ...e, position: i })), created_at: nowISO(), updated_at: nowISO(),
    })
  }
  if (p.pse != null) {
    const old = await db.ratings.where('session_id').equals(session.id).filter((r) => r.reported_by === 'student' && !r._deleted).first()
    await save(db.ratings, { id: old?.id ?? uid(), session_id: session.id, pse: p.pse, reported_by: 'student', created_at: old?.created_at ?? nowISO(), updated_at: nowISO() })
  }
  return { sessionId: session.id, updated: target ? rows.filter((r) => r.target).length : 0, added: extra.length }
}
