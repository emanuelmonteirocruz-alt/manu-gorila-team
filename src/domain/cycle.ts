/**
 * CICLO DE CADA ALUNO DA CONSULTORIA
 * A semana do aluno começa no dia da semana do PRIMEIRO treino colado (ex.: quarta → quarta a terça).
 * Alunos antigos têm os treinos gravados na segunda: continuam de segunda a domingo.
 * Pode ser mudado na ficha (fica gravado como "ciclo:AAAA-MM-DD" na tabela followups, que sincroniza).
 */
import { addDays, parseISODate } from '../engine/metrics'

export const DOW_NAME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const cap = (t: string) => t[0].toUpperCase() + t.slice(1)

/** "Quarta a terça". */
export function cycleLabel(dow: number): string {
  return `${cap(DOW_NAME[dow])} a ${DOW_NAME[(dow + 6) % 7]}`
}

/** Início do ciclo que contém a data (dow: 0 domingo … 6 sábado; padrão segunda). */
export function cycleStart(date: string, dow = 1): string {
  const d = parseISODate(date).getDay()
  return addDays(date, -((d - dow + 7) % 7))
}

/**
 * Dia da semana do ciclo do aluno: o escolhido na ficha (registro "ciclo:" mais recente) ou o do primeiro
 * treino colado. Sem nenhum dos dois: null (o primeiro treino colado define).
 */
export function resolveCycleDow(pastedDates: string[], cycleKeys: { key: string; updated_at: string }[] = []): number | null {
  const set = cycleKeys.filter((k) => /^ciclo:\d{4}-\d{2}-\d{2}$/.test(k.key)).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]
  if (set) return parseISODate(set.key.slice(6)).getDay()
  const first = [...pastedDates].sort()[0]
  return first ? parseISODate(first).getDay() : null
}

// dia do ciclo de cada aluno já calculado (preenchido ao ler os treinos do aluno); sem registro = segunda
const known = new Map<string, number>()
export function rememberCycleDow(studentId: string, dow: number | null) {
  if (dow == null) known.delete(studentId)
  else known.set(studentId, dow)
}
export function cycleDowOf(studentId: string): number {
  return known.get(studentId) ?? 1
}
