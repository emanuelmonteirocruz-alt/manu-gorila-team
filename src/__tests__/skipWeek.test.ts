import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db, uid } from '../data/db'
import { setWeekSkipped, studentSessions } from '../data/repo'
import { buildWeek, listWeeks } from '../data/reportData'
import type { Session, SessionExercise, Student } from '../domain/types'

const ex = (key: string, kg: number): SessionExercise => ({
  id: uid(), position: 0, exercise_key: key, display_name: key, valid_sets: 3, warmup_sets: 0, heavy_sets: 0,
  reps: [{ min: 10, max: 10 }], load_kg: kg, drop_set: false,
})
const st: Student = { id: 'sk1', trainer_id: 't', full_name: 'Aluno Teste', sex: 'M', modality: 'online', hourly_rate_manual: false, payment_status: 'em_dia', archived: false, created_at: '2026-01-01', updated_at: '' }
const sess = (date: string, kg: number): Session => ({ id: uid(), student_id: 'sk1', date, label: 'Treino A', source: 'whatsapp', muscle_groups: [], exercises: [ex('supino', kg)], created_at: date + 'T10:00:00Z', updated_at: '' })

describe('semana "não executou"', () => {
  it('fica fora das contas e a semana seguinte compara com a última executada', async () => {
    await db.students.put(st)
    await db.sessions.bulkPut([sess('2026-11-09', 40), sess('2026-11-16', 40), sess('2026-11-23', 45)])
    await setWeekSkipped('sk1', '2026-11-16', true)
    expect((await studentSessions(st)).map((s) => s.date)).toEqual(['2026-11-09', '2026-11-23'])
    expect((await studentSessions(st, undefined, undefined, { withSkipped: true })).length).toBe(3)
    expect((await listWeeks(st)).map((w) => w.wk)).toEqual(['2026-11-23', '2026-11-09'])
    expect((await listWeeks(st, true)).find((w) => w.wk === '2026-11-16')?.skipped).toBe(true)
    const w = await buildWeek(st, '2026-11-23')
    expect(w.prev).toBeDefined() // pulou a semana marcada e usou 09/11
    await setWeekSkipped('sk1', '2026-11-16', false)
    expect((await studentSessions(st)).length).toBe(3)
  })
})
