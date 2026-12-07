/**
 * "Última vez" de um exercício, série a série: cada série comparada com a mesma série da vez anterior.
 * Usado no treino presencial e na página do aluno (treinos já feitos).
 */
import type { LastLoad } from '../../data/repo'
import type { SessionExercise } from '../../domain/types'
import { compareSets, type SetPoint } from '../../domain/setCompare'
import { fmtBR, fmtNum } from '../../engine/metrics'
import { topSetText } from '../format'

export const kgFmt = (k: number) => fmtNum(k, Number.isInteger(k) ? 0 : 1)

/** Séries de trabalho de um exercício (carga e reps de cada uma). */
export function setsOf(e: SessionExercise): SetPoint[] {
  return Array.from({ length: e.valid_sets }, (_, i) => {
    const r = e.reps[i] ?? e.reps[e.reps.length - 1]
    return { kg: e.loads?.[i] ?? e.load_kg ?? null, reps: r && !r.failure ? r.min : null }
  })
}
/** Séries de trabalho da última vez. */
export const prevSetsOf = (last: LastLoad): SetPoint[] => setsOf(last.exercise)

export function LastLoadHint({ last, sets }: { last?: LastLoad; sets: SetPoint[] }) {
  if (!last) return null
  const e = last.exercise
  const prev = prevSetsOf(last)
  const { diffs, tone, summary } = compareSets(sets, prev)
  const top = topSetText(e.loads ?? last.sets.map((x) => x.kg), e.reps, last.perSide)
  return (
    <div className={`last-load ${tone}`}>
      <span><b>Última vez</b> ({fmtBR(last.date).slice(0, 5)}): {top}</span>
      {summary && <b className="ll-diff">{summary}</b>}
      {diffs.some((d) => d.text) ? (
        <span className="ll-sets">{diffs.map((d, i) => d.text ? <span key={i} className={`ll-set ${d.trend}`}>S{i + 1} {d.text}</span> : null)}</span>
      ) : (
        // ainda sem carga hoje (exercício recém-adicionado): mostra cada série da última vez
        <span className="ll-sets">{prev.map((x, i) => <span key={i} className="ll-set">S{i + 1} · {x.reps != null ? `${x.reps} × ` : ''}{x.kg != null ? `${kgFmt(x.kg)} kg` : '—'}</span>)}</span>
      )}
    </div>
  )
}
