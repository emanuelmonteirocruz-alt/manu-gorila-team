import { expect, test } from 'vitest'
import { closingRow, parsePayments, paymentKey } from '../domain/payments'

const st = (o: object) => ({ id: 's1', full_name: 'Aluno Teste', modality: 'online', plan_value: 200, payment_status: 'em_dia', ...o }) as never
const pay = (due: string, paidOn: string) => parsePayments([{ id: 'x', student_id: 's1', key: paymentKey(due, paidOn, 200), created_at: '', updated_at: '', _deleted: 0 } as never])

test('pagou adiantado (31/12, vencia 01/01): entra no recebido de dezembro e não de novo em janeiro', () => {
  const p = pay('2027-01-01', '2026-12-31')
  const s = st({ due_date: '2027-02-01' }) // vencimento já foi para o mês seguinte
  expect(closingRow(s, p, '2026-12', '2026-12-31')).toMatchObject({ state: 'pago', received: 200, open: 0 })
  expect(closingRow(s, p, '2027-01', '2027-01-10')).toMatchObject({ state: 'pago_antes', received: 0, open: 0 })
})

test('fechamento zerado: pagamento registrado antes de 01/12/2026 não conta', () => {
  expect(pay('2026-12-01', '2026-11-30')).toEqual([])
  expect(closingRow(st({ due_date: '2026-12-30' }), pay('2026-11-30', '2026-11-30'), '2026-12', '2026-12-03')).toMatchObject({ state: 'aberto', received: 0, open: 200 })
})

test('vencimento no mês sem baixa = a receber; vencido = atrasado', () => {
  expect(closingRow(st({ due_date: '2026-11-28' }), [], '2026-11', '2026-11-30')).toMatchObject({ state: 'atrasado', open: 200, received: 0 })
  expect(closingRow(st({ due_date: '2026-12-05' }), [], '2026-12', '2026-12-01')).toMatchObject({ state: 'aberto', open: 200 })
})

test('sem registro de pagamento não conta como recebido (nem presencial sem vencimento)', () => {
  expect(closingRow(st({ due_date: '2026-12-15' }), [], '2026-11', '2026-11-30')).toMatchObject({ state: 'sem_baixa', received: 0, open: 200 })
  expect(closingRow(st({ modality: 'presencial', due_date: undefined }), [], '2026-12', '2026-12-03')).toMatchObject({ state: 'sem_baixa', received: 0, open: 200 })
})

import { dualPrimary, muscleShares } from '../engine/exerciseSeed'
test('paralelas: principal do cadastro = 1; o outro e o ombro = 0,5; no banco só tríceps', () => {
  expect(dualPrimary('Paralelas para peito', 'Peito')).toEqual(['Peito'])
  expect(muscleShares('Paralelas para peito', 'Peito')).toEqual([{ group: 'Peito', share: 1 }, { group: 'Tríceps', share: 0.5 }, { group: 'Ombro', share: 0.5 }])
  expect(muscleShares('Paralelas', 'Tríceps')).toEqual([{ group: 'Tríceps', share: 1 }, { group: 'Peito', share: 0.5 }, { group: 'Ombro', share: 0.5 }])
  expect(muscleShares('Tríceps banco', 'Tríceps')).toEqual([{ group: 'Tríceps', share: 1 }])
})
