import { weekStart } from '../engine/metrics'

/**
 * PRESENCIAL: a semana é a do calendário (segunda a domingo) e o rodízio ZERA na segunda:
 * o 1º treino da semana é o A; depois segue a ordem a partir do último feito na semana.
 */
export function presencialNext(sessions: { date: string; label: string }[], today: string, labels: string[]): { next: string; doneThisWeek: string[] } {
  const wk = weekStart(today)
  const thisWeek = sessions.filter((s) => s.date >= wk && s.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  const done = thisWeek.map((s) => s.label)
  if (!done.length) return { next: labels[0], doneThisWeek: [] }
  const i = labels.indexOf(done[done.length - 1])
  return { next: labels[(i + 1) % labels.length] ?? labels[0], doneThisWeek: [...new Set(done)] }
}
