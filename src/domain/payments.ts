import type { FollowUp, Student } from './types'

/**
 * PAGAMENTOS: cada "Pagou" vira um registro (na tabela de marcações, que já sincroniza):
 * key "pago:<vencimento pago>|<dia em que pagou>|<valor>". O Fechamento soma pelo dia em que o dinheiro entrou.
 */
export interface Payment { id: string; studentId: string; due: string; paidOn: string; value: number }

/** Fechamento zerado: registros feitos antes desta data (lógica antiga) não contam mais. */
export const PAYMENTS_START = '2026-12-01'

export const paymentKey = (due: string, paidOn: string, value: number) => `pago:${due}|${paidOn}|${value}`

export function parsePayments(rows: FollowUp[]): Payment[] {
  const out: Payment[] = []
  for (const r of rows) {
    if (r._deleted || !r.key.startsWith('pago:')) continue
    const [due, paidOn, value] = r.key.slice(5).split('|')
    if (due && paidOn && paidOn >= PAYMENTS_START) out.push({ id: r.id, studentId: r.student_id, due, paidOn, value: Number(value) || 0 })
  }
  return out
}

export type PayState = 'pago' | 'aberto' | 'atrasado' | 'pago_antes' | 'sem_baixa'
export interface ClosingRow { student: Student; state: PayState; received: number; open: number; paidOn?: string; payments: Payment[] }

/** Fechamento do mês ("2026-11"): recebido = só pagamentos registrados com data no mês; a receber = o resto (sem baixa, pendente, atrasado). */
export function closingRow(s: Student, payments: Payment[], month: string, today: string): ClosingRow {
  const v = s.plan_value ?? 0
  const monthEnd = `${month}-31`
  const mine = payments.filter((p) => p.studentId === s.id)
  const inMonth = mine.filter((p) => p.paidOn.slice(0, 7) === month)
  const dueOpen = !!s.due_date && s.due_date <= monthEnd
  const late = (!!s.due_date && s.due_date < today) || s.payment_status === 'atrasado'
  if (inMonth.length) {
    const received = inMonth.reduce((a, p) => a + (p.value || v), 0)
    return { student: s, state: 'pago', received, open: dueOpen ? v : 0, paidOn: inMonth.map((p) => p.paidOn).sort().pop(), payments: inMonth }
  }
  if (dueOpen || s.payment_status !== 'em_dia') return { student: s, state: late ? 'atrasado' : 'aberto', received: 0, open: v, payments: [] }
  // já pagou este ciclo num mês anterior (pagamento adiantado): não entra de novo no caixa
  if (mine.length) return { student: s, state: 'pago_antes', received: 0, open: 0, paidOn: mine.map((p) => p.paidOn).sort().pop(), payments: [] }
  // sem nenhum registro de pagamento: não conta como recebido (o treinador confirma no Fechamento)
  return { student: s, state: 'sem_baixa', received: 0, open: v, payments: [] }
}
