import { expect, test } from 'vitest'
import { endTime, slotsFor } from '../domain/agenda'
import type { ScheduleItem } from '../domain/types'

const it = (o: Partial<ScheduleItem>): ScheduleItem => ({ id: Math.random().toString(), student_id: 'a', kind: 'fixo', time: '07:00', minutes: 60, created_at: '', updated_at: '', ...o })
test('agenda do dia: fixos do dia da semana, sem os cancelados, com avulsos', () => {
  const items = [it({ dow: 1, time: '07:00' }), it({ student_id: 'b', dow: 1, time: '18:00' }), it({ dow: 3 }), it({ kind: 'cancelado', date: '2026-11-30', time: '07:00' }), it({ student_id: 'c', kind: 'avulso', date: '2026-11-30', time: '09:30' })]
  const s = slotsFor(items, '2026-11-30') // segunda
  expect(s.map((x) => `${x.studentId} ${x.time}`)).toEqual(['c 09:30', 'b 18:00'])
  expect(endTime('07:30', 60)).toBe('08:30')
})
