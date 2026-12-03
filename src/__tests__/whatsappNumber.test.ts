import { expect, test } from 'vitest'
import { waLink, waNumber } from '../domain/whatsapp'

test.each([
  ['(11) 98765-4321', '5511987654321'], ['11987654321', '5511987654321'], ['+55 11 98765-4321', '5511987654321'],
  ['55 11 98765-4321', '5511987654321'], ['0 11 98765-4321', '5511987654321'], ['011987654321', '5511987654321'],
  ['0 15 11 98765-4321', '5511987654321'], ['(31) 3333-4444', '553133334444'], ['+351 912 345 678', '351912345678'],
  ['98765-4321', ''], ['', ''], ['123', ''],
])('%s → %s', (inp, out) => expect(waNumber(inp)).toBe(out))

test('link com texto', () => expect(waLink('11 98765-4321', 'Oi, Ana!')).toBe('https://wa.me/5511987654321?text=Oi%2C%20Ana!'))

import { feedbackMsg } from '../ui/components/FollowUps'
import type { Student } from '../domain/types'
test('check-in muda com o plano', () => {
  const st = (p: Student['plan_period']) => ({ full_name: 'Rafa Souza', plan_period: p }) as Student
  expect(feedbackMsg(st('semanal'))).toContain('check-in da semana')
  expect(feedbackMsg(st('semanal'))).toContain('na próxima semana?')
  expect(feedbackMsg(st('quinzenal'))).toContain('check-in da quinzena')
  expect(feedbackMsg(st('quinzenal'))).toContain('nessas duas semanas?')
  expect(feedbackMsg(st('mensal'))).toContain('check-in do mês')
  expect(feedbackMsg(st('mensal'))).toContain('Oi, Rafa!')
})

import { checkinOf } from '../ui/components/FollowUps'
test('rápido no meio do ciclo, completo antes da troca', () => {
  const st = (p: Student['plan_period'], ch: string) => ({ id: 'x', full_name: 'Lia', plan_period: p, next_change_date: ch }) as Student
  expect(checkinOf(st('mensal', '2026-12-20'), '2026-11-23').full).toBe(false)
  // completo só a partir de 2 dias antes da troca (troca domingo 06/12 → sexta 04/12)
  expect(checkinOf(st('mensal', '2026-12-06'), '2026-11-23').full).toBe(false)
  expect(checkinOf(st('mensal', '2026-12-06'), '2026-12-04').full).toBe(true)
  expect(checkinOf(st('semanal', '2026-12-20'), '2026-11-23').full).toBe(true)
  expect(checkinOf(st('quinzenal', '2026-12-13'), '2026-11-23').text).toContain('Passando para saber')
})

import { migrateFeedbackKeys } from '../ui/components/FollowUps'
test('marcações antigas de check-in continuam valendo', () => {
  const m = migrateFeedbackKeys(['abc:2026-11-22', 'def:2026-11-23', 'ghi:f:2026-11-23'])
  expect(m).toContain('abc:f:2026-11-23'); expect(m).toContain('def:q:2026-11-23'); expect(m).toContain('ghi:f:2026-11-23')
  expect(m.some((k) => k === 'abc:2026-11-22')).toBe(false)
})

test('check-in pergunta do cardio', () => {
  const st = { id: 'x', full_name: 'Lia', plan_period: 'mensal', next_change_date: '2026-12-20' } as Student
  expect(feedbackMsg(st)).toContain('Fez cardio? Quantas vezes e quantos minutos?')
  expect(checkinOf(st, '2026-11-23').text).toContain('Fez cardio?')
})

import { firstCheckinMsg } from '../ui/components/FollowUps'
test('primeiro check-in do aluno novo tem perguntas de ajuste, uma vez só', () => {
  const s = { id: 'n1', full_name: 'teste novo', modality: 'online', plan_period: 'semanal', created_at: '2026-11-10T10:00:00Z' } as never
  expect(checkinOf(s, '2026-11-23', []).text).toBe(firstCheckinMsg(s))
  expect(checkinOf(s, '2026-11-23', []).first).toBe(true)
  // já recebeu um check-in antes: volta ao normal
  expect(checkinOf(s, '2026-11-30', ['n1:f:2026-11-23']).first).toBeUndefined()
  // aluno antigo sem marcação: normal
  const old = { ...(s as object), created_at: '2025-01-10T10:00:00Z' } as never
  expect(checkinOf(old, '2026-11-23', []).first).toBeUndefined()
})

import { canMarkPaid, paidUpdate } from '../domain/plan'
test('botão Pagou aparece até 7 dias antes do vencimento e mantém o dia', () => {
  expect(canMarkPaid({ due_date: '2026-12-01', payment_status: 'em_dia' }, '2026-11-30')).toBe(true)
  expect(canMarkPaid({ due_date: '2026-12-20', payment_status: 'em_dia' }, '2026-11-30')).toBe(true)
  expect(canMarkPaid({ due_date: '2026-12-30', payment_status: 'em_dia' }, '2026-11-30')).toBe(false) // acabou de pagar
  expect(canMarkPaid({ due_date: '2026-12-20', payment_status: 'pendente' }, '2026-11-30')).toBe(true)
  expect(paidUpdate({ due_date: '2026-12-01', due_day: 1 }, '2026-11-30').due_date).toBe('2027-01-01')
})
