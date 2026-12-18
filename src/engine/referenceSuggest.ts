/**
 * Treino presencial começado na letra "errada": acha, pelos exercícios já lançados hoje,
 * o treino recente (outra letra) que mais se parece com o de hoje, para usar de referência
 * ou trocar a letra. Só sugere quando bate mais que o anterior da própria letra.
 */
import type { Session } from '../domain/types'

export function suggestReference(
  todayKeys: string[],
  history: Session[], // treinos anteriores do aluno (já sem a sessão de hoje), em ordem de data
  current: Pick<Session, 'label' | 'date'>,
  days = 21,
): Session | null {
  const keys = new Set(todayKeys.filter(Boolean))
  if (!keys.size) return null
  const from = new Date(current.date + 'T12:00:00')
  from.setDate(from.getDate() - days)
  const min = from.toISOString().slice(0, 10)
  // o mais recente de cada letra
  const latest = new Map<string, Session>()
  for (const s of history) if (s.exercises.length && s.date <= current.date) latest.set(s.label, s)
  const score = (s: Session) => new Set(s.exercises.filter((e) => e.valid_sets > 0 && keys.has(e.exercise_key)).map((e) => e.exercise_key)).size
  const own = latest.get(current.label)
  const ownScore = own ? score(own) : 0
  let best: Session | null = null
  let bestScore = 0
  for (const s of latest.values()) {
    if (s.label === current.label || s.date < min) continue
    const sc = score(s)
    if (sc > bestScore || (sc === bestScore && best && s.date > best.date)) { best = s; bestScore = sc }
  }
  return best && bestScore > ownScore ? best : null
}
