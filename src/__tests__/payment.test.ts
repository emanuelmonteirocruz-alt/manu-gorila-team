import { expect, test } from 'vitest'
import { dueOverdue, nextMonthSameDay, paidUpdate } from '../domain/plan'

test('mês seguinte', () => {
  expect(nextMonthSameDay('2026-11-10')).toBe('2026-12-10')
  expect(nextMonthSameDay('2026-12-15')).toBe('2027-01-15')
  expect(nextMonthSameDay('2027-01-31')).toBe('2027-02-28')
})
test('pagou', () => {
  expect(paidUpdate({ due_date: '2026-11-16' })).toEqual({ due_date: '2026-12-16', payment_status: 'em_dia' })
  expect(paidUpdate({ due_date: null, due_day: 5 }, '2026-11-28').due_date).toBe('2026-12-05')
})
test('vencido com status em dia', () => {
  expect(dueOverdue({ due_date: '2026-11-16', payment_status: 'em_dia' }, '2026-11-28')).toBe(true)
  expect(dueOverdue({ due_date: '2026-12-16', payment_status: 'em_dia' }, '2026-11-28')).toBe(false)
  expect(dueOverdue({ due_date: '2026-11-16', payment_status: 'atrasado' }, '2026-11-28')).toBe(false)
})
import { prevMonthSameDay } from '../domain/plan'
test('último pagamento ↔ vencimento', () => {
  expect(prevMonthSameDay('2026-12-04')).toBe('2026-11-04')
  expect(prevMonthSameDay('2027-01-10')).toBe('2026-12-10')
})
import { nextWeekToPaste } from '../domain/plan'
import { suggestWeekFor } from '../data/reportData'
test('treino colado no fim de semana é o da semana seguinte', () => {
  expect(nextWeekToPaste('semanal', null, '2026-11-28')).toBe('2026-11-30') // sábado
  expect(nextWeekToPaste('semanal', null, '2026-11-29')).toBe('2026-11-30') // domingo
  expect(nextWeekToPaste('semanal', null, '2026-11-27')).toBe('2026-11-23') // sexta
  expect(suggestWeekFor('2026-11-28')).toBe('2026-11-30')
})
import { consultState } from '../ui/components/ConsultancyBar'
import type { Student } from '../domain/types'
test('domingo: semana de 30/11 enviada conta como em dia', () => {
  const st = { plan_period: 'semanal' } as Student
  expect(consultState(st, { weeks: new Set(['2026-11-16', '2026-11-30']), dow: 1 }, '2026-11-29').covered).toBe(true)
  expect(consultState(st, { weeks: new Set(['2026-11-16', '2026-11-30']), dow: 1 }, '2026-11-29').next).toBe('2026-12-07')
  expect(consultState(st, { weeks: new Set(['2026-11-23']), dow: 1 }, '2026-11-25').covered).toBe(true) // quarta, semana atual colada
})
