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
