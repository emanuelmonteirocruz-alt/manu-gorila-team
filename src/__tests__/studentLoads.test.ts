import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db, uid } from '../data/db'
import { candidateSessions, matchExercises, saveStudentLoads } from '../data/studentLoads'
import { bestSetOf } from '../data/reportData'
import { parseStudentLoads } from '../parser/studentLoads'
import type { Session, SessionExercise, Student } from '../domain/types'

const MSG = `[05/12/2026, 19:40] Aluno Teste: *Cargas · Treino C · 05/12/2026*
Banco extensor: aq 15×20 · 15×40 · 15×40 · 10×60 · 10×60 · 10×60 kg
Leg45 pés sumo: 12×40 · 12×42,5 · 12×50 kg por lado
Barra fixa: 10 · 8 · 8 reps
Abdutora: 3 × 15×50
PSE do treino: 8
Enviado pelo app Manu Team`

describe('mensagem de cargas do aluno', () => {
  it('lê treino, data, PSE, séries (reps×kg), aquecimento, por lado e decimal com vírgula', () => {
    const p = parseStudentLoads(MSG)!
    expect([p.label, p.date, p.pse]).toEqual(['Treino C', '2026-12-05', 8])
    const [ext, leg, barra, abd] = p.exercises
    expect(ext.name).toBe('Banco extensor')
    expect(ext.warmup).toEqual([{ reps: 15, kg: 20 }])
    expect(ext.sets.map((s) => [s.reps, s.kg])).toEqual([[15, 40], [15, 40], [10, 60], [10, 60], [10, 60]])
    expect(leg.perSide).toBe(true)
    expect(leg.sets.map((s) => s.kg)).toEqual([40, 42.5, 50])
    expect(barra.sets).toEqual([{ reps: 10, kg: null }, { reps: 8, kg: null }, { reps: 8, kg: null }])
    expect(abd.sets).toHaveLength(3)
    expect(abd.sets[0]).toEqual({ reps: 15, kg: 50 })
  })

  it('texto sem cargas não vira nada', () => {
    expect(parseStudentLoads('Bom treino!')).toBeNull()
  })
})

const st: Student = { id: 'al1', trainer_id: 't', full_name: 'Aluno Teste', sex: 'M', modality: 'online', hourly_rate_manual: false, payment_status: 'em_dia', archived: false, created_at: '2026-01-01', updated_at: '' }
const ex = (name: string, sets: number, reps: number): SessionExercise => ({
  id: uid(), position: 0, exercise_key: name.toLowerCase(), display_name: name, valid_sets: sets, warmup_sets: 0, heavy_sets: 0,
  reps: Array.from({ length: sets }, () => ({ min: reps, max: reps })), drop_set: false,
})
const sess = (date: string, label: string, exercises: SessionExercise[]): Session => ({ id: uid(), student_id: st.id, date, label, source: 'whatsapp', muscle_groups: [], exercises, created_at: date + 'T10:00:00Z', updated_at: '' })

describe('gravar cargas no treino do aluno', () => {
  it('acha o Treino C da semana, liga os exercícios pelo nome e grava carga por série', async () => {
    const prescrito = sess('2026-12-01', 'Treino C', [ex('Banco extensor', 5, 10), ex('Leg45 pés sumo', 3, 12), ex('Barra fixa', 3, 8), ex('Abdutora', 3, 15)])
    await db.students.put(st)
    await db.sessions.bulkPut([sess('2026-11-24', 'Treino C', []), prescrito, sess('2026-12-02', 'Treino A', [])])
    const p = parseStudentLoads(MSG)!
    const cands = await candidateSessions(st, p)
    expect(cands[0].id).toBe(prescrito.id) // mesma letra, mesma semana
    expect(matchExercises(cands[0], p).every((r) => r.target)).toBe(true)

    const r = await saveStudentLoads(st, p, cands[0], MSG)
    expect([r.updated, r.added]).toEqual([4, 0])
    const saved = (await db.sessions.get(prescrito.id))!
    const ext = saved.exercises[0]
    expect(ext.valid_sets).toBe(5)
    expect(ext.loads).toEqual([40, 40, 60, 60, 60])
    expect(ext.load_kg).toBe(60)
    expect(ext.warmup_detail).toEqual([{ kg: 20, reps: { min: 15, max: 15 } }])
    expect(saved.exercises[1].per_side).toBe(true)
    expect(bestSetOf(ext, saved.date)).toMatchObject({ kg: 60, reps: 10 }) // entra no PDF de progressão
    const rating = await db.ratings.where('session_id').equals(saved.id).first()
    expect([rating?.pse, rating?.reported_by]).toEqual([8, 'student'])
  })
})
