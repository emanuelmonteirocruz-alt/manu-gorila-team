import type { ScheduleItem } from './types'
import { addDays, parseISODate } from '../engine/metrics'

export const DOW_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
export const DOW_LONG = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

export interface Slot { itemId: string; studentId: string; date: string; time: string; minutes: number; kind: 'fixo' | 'avulso' }

/** Aulas de um dia: horários fixos daquele dia da semana (menos os cancelados nesse dia) + avulsos da data. */
export function slotsFor(items: ScheduleItem[], date: string): Slot[] {
  const live = items.filter((x) => !x._deleted)
  const dow = parseISODate(date).getDay()
  const cancelled = new Set(live.filter((x) => x.kind === 'cancelado' && x.date === date).map((x) => `${x.student_id}|${x.time}`))
  const fixed = live.filter((x) => x.kind === 'fixo' && x.dow === dow && !cancelled.has(`${x.student_id}|${x.time}`))
  const extra = live.filter((x) => x.kind === 'avulso' && x.date === date)
  return [...fixed, ...extra]
    .map((x) => ({ itemId: x.id, studentId: x.student_id, date, time: x.time, minutes: x.minutes, kind: x.kind as 'fixo' | 'avulso' }))
    .sort((a, b) => a.time.localeCompare(b.time))
}

/** Os 7 dias a partir de `from` com as aulas de cada um. */
export function weekSlots(items: ScheduleItem[], from: string): { date: string; slots: Slot[] }[] {
  return Array.from({ length: 7 }, (_, i) => { const date = addDays(from, i); return { date, slots: slotsFor(items, date) } })
}

/** "07:00" + 60 min → "08:00". */
export function endTime(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number)
  const t = h * 60 + m + minutes
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}
