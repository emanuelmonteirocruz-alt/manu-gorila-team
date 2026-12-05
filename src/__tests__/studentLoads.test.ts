import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db, uid } from '../data/db'
import { candidateSessions, matchExercises, saveStudentLoads, weekCandidates } from '../data/studentLoads'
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
const ex = (name: string, sets: number, reps: number, warmup = 0): SessionExercise => ({
  id: uid(), position: 0, exercise_key: name.toLowerCase(), display_name: name, valid_sets: sets, warmup_sets: warmup, heavy_sets: 0,
  reps: Array.from({ length: sets }, () => ({ min: reps, max: reps })), drop_set: false,
})
const sess = (date: string, label: string, exercises: SessionExercise[]): Session => ({ id: uid(), student_id: st.id, date, label, source: 'whatsapp', muscle_groups: [], exercises, created_at: date + 'T10:00:00Z', updated_at: '' })

describe('gravar cargas no treino do aluno', () => {
  it('acha o Treino C da semana, liga os exercícios pelo nome e grava só as cargas, série por série', async () => {
    const prescrito = sess('2026-12-01', 'Treino C', [ex('Banco extensor', 5, 10, 1), ex('Leg45 pés sumo', 3, 12), ex('Barra fixa', 3, 8), ex('Abdutora', 3, 15)])
    await db.students.put(st)
    await db.sessions.bulkPut([sess('2026-11-24', 'Treino C', []), prescrito, sess('2026-12-02', 'Treino A', [])])
    const p = parseStudentLoads(MSG)!
    const cands = await candidateSessions(st, p)
    expect(cands[0].id).toBe(prescrito.id) // mesma letra, mesma semana
    expect(matchExercises(cands[0], p).every((r) => r.target)).toBe(true)

    const r = await saveStudentLoads(st, p, cands[0], MSG)
    expect([r.updated, r.ignored]).toEqual([4, 0])
    const saved = (await db.sessions.get(prescrito.id))!
    const ext = saved.exercises[0]
    expect(ext.valid_sets).toBe(5) // o treino registrado manda
    expect(ext.reps).toEqual(prescrito.exercises[0].reps) // reps prescritas não mudam
    expect(ext.loads).toEqual([40, 40, 60, 60, 60])
    expect(ext.load_kg).toBe(60)
    expect(ext.warmup_detail).toEqual([{ kg: 20, reps: { min: 15, max: 15 } }])
    expect(saved.exercises[1].per_side).toBe(true)
    expect(bestSetOf(ext, saved.date)).toMatchObject({ kg: 60, reps: 10 }) // entra no PDF de progressão
    const rating = await db.ratings.where('session_id').equals(saved.id).first()
    expect([rating?.pse, rating?.reported_by]).toEqual([8, 'student'])
  })

  it('exercício que não está no treino é ignorado; série que o aluno não fez fica sem carga', async () => {
    const prescrito = sess('2026-12-08', 'Treino A', [ex('Supino reto', 4, 10), ex('Crucifixo', 3, 12)])
    await db.sessions.put(prescrito)
    const msg = `*Cargas · Treino A · 09/12/2026*
Supino reto: 10×40 · 10×40 · 8×45 kg
Rosca direta: 12×20 · 12×20 kg`
    const p = parseStudentLoads(msg)!
    const rows = matchExercises(prescrito, p)
    expect(rows.map((x) => x.target?.display_name ?? null)).toEqual(['Supino reto', null])
    const r = await saveStudentLoads(st, p, prescrito, msg)
    expect([r.updated, r.ignored]).toEqual([1, 1])
    const saved = (await db.sessions.get(prescrito.id))!
    expect(saved.exercises).toHaveLength(2) // nada foi criado
    expect(saved.exercises[0].loads).toEqual([40, 40, 45, null])
    expect(saved.exercises[0].valid_sets).toBe(4)
    expect(saved.exercises[1].loads).toBeUndefined()
  })

  it('aberta pela semana: só treinos daquela semana, a mesma letra primeiro', async () => {
    await db.sessions.bulkPut([sess('2026-12-14', 'Treino B', []), sess('2026-12-14', 'Treino A', []), sess('2026-12-21', 'Treino A', [])])
    const p = parseStudentLoads('*Cargas · Treino A · 15/12/2026*\nSupino reto: 10×40 kg')!
    const c = await weekCandidates(st, p, '2026-12-14')
    expect(c.map((x) => [x.label, x.date])).toEqual([['Treino A', '2026-12-14'], ['Treino B', '2026-12-14']])
  })
})
