import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db, uid } from '../data/db'
import { mergeIntoStudent, studentSessions } from '../data/repo'
import type { Session, Student } from '../domain/types'

const base = { trainer_id: 't', sex: 'F', hourly_rate_manual: false, payment_status: 'em_dia', archived: false, created_at: '2026-01-01', updated_at: '' } as const
const online: Student = { ...base, id: 'on1', full_name: 'Aluna Teste', modality: 'online' }
const dup: Student = { ...base, id: 'pr1', full_name: 'Aluna Teste', modality: 'presencial', plan_value: 100 }
const sess = (sid: string, date: string, source: Session['source']): Session => ({ id: uid(), student_id: sid, date, label: 'Treino A', source, muscle_groups: [], exercises: [], created_at: date + 'T10:00:00Z', updated_at: '' })

describe('consultoria com atendimento presencial', () => {
  it('atendimento presencial fica fora das semanas da consultoria e aparece só em "Atendimentos presenciais"', async () => {
    await db.students.bulkPut([online, dup])
    await db.sessions.bulkPut([sess('on1', '2026-11-30', 'whatsapp'), sess('on1', '2026-12-02', 'presencial')])
    expect((await studentSessions(online)).map((s) => s.source)).toEqual(['whatsapp'])
    expect((await studentSessions(online, undefined, undefined, { inPerson: 'only' })).map((s) => s.date)).toEqual(['2026-12-02'])
  })
  it('juntar: treinos do cadastro presencial vão para a consultoria e o duplicado fica inativo', async () => {
    await db.sessions.bulkPut([sess('pr1', '2026-11-25', 'presencial'), sess('pr1', '2026-11-27', 'presencial')])
    expect(await mergeIntoStudent(dup, online)).toBe(2)
    expect((await studentSessions(online, undefined, undefined, { inPerson: 'only' })).length).toBe(3)
    expect((await db.students.get('pr1'))?.archived).toBe(true)
  })
})

describe('juntar exercício duplicado', () => {
  it('treinos passam para o exercício certo, o nome antigo vira apelido e o duplicado some', async () => {
    const { mergeProfile } = await import('../engine/classifier')
    const prof = (key: string, name: string) => ({ key, name, aliases: [], muscle_group: 'Tríceps', mechanic: 'multiarticular' as const, implement: 'livre' as const, disputed: false, source: 'ai' as const })
    const a = prof('paralelas para triceps', 'Paralelas para tríceps'), b = prof('paralelas', 'Paralelas')
    await db.exerciseCache.bulkPut([a, b])
    const ex = { id: 'e', position: 0, exercise_key: a.key, display_name: a.name, valid_sets: 3, warmup_sets: 0, heavy_sets: 0, reps: [], drop_set: false }
    await db.sessions.put({ ...sess('on1', '2026-12-01', 'presencial'), id: 'mx', exercises: [ex] })
    expect(await mergeProfile(a, b)).toBe(1)
    expect((await db.sessions.get('mx'))?.exercises[0]).toMatchObject({ exercise_key: 'paralelas', display_name: 'Paralelas' })
    expect(await db.exerciseCache.get(a.key)).toBeUndefined()
    expect((await db.exerciseCache.get('paralelas'))?.aliases).toContain('paralelas para triceps')
  })
})

describe('uma paralela só', () => {
  it('paralelas para peito / assistida / livre viram "Paralelas" nos treinos e no catálogo', async () => {
    const { consolidateDips } = await import('../engine/classifier')
    const prof = (key: string, name: string, source: 'seed' | 'trainer') => ({ key, name, aliases: [], muscle_group: 'Tríceps', mechanic: 'multiarticular' as const, implement: 'livre' as const, disputed: false, source })
    await db.exerciseCache.bulkPut([prof('paralelas para peito', 'Paralelas para peito', 'seed'), prof('paralelas livre', 'Paralelas livre', 'trainer'), prof('triceps banco', 'Tríceps banco', 'seed')])
    const ex = (key: string, name: string) => ({ id: key, position: 0, exercise_key: key, display_name: name, valid_sets: 3, warmup_sets: 0, heavy_sets: 0, reps: [], drop_set: false })
    await db.sessions.put({ ...sess('on1', '2026-12-02', 'presencial'), id: 'dp', exercises: [ex('paralelas para peito', 'Paralelas para peito'), ex('paralelas livre', 'Paralelas livre'), ex('paralela assistida', 'Paralela assistida'), ex('triceps banco', 'Tríceps banco')] })
    await consolidateDips()
    const keys = (await db.sessions.get('dp'))!.exercises.map((e) => e.exercise_key)
    expect(keys).toEqual(['paralelas', 'paralelas', 'paralelas', 'triceps banco'])
    expect(await db.exerciseCache.get('paralelas para peito')).toBeUndefined()
    expect(await db.exerciseCache.get('paralelas livre')).toBeUndefined()
    expect((await db.exerciseCache.get('paralelas'))?.muscle_group).toBe('Peito')
    expect(await db.exerciseCache.get('triceps banco')).toBeDefined()
  })
})
