/**
 * "Última vez" de um exercício, série a série: cada série comparada com a mesma série da vez anterior.
 * Usado no treino presencial e na página do aluno (treinos já feitos).
 */
import type { LastLoad } from '../../data/repo'
import type { SessionExercise } from '../../domain/types'
import { compareSets, type SetPoint } from '../../domain/setCompare'
import { fmtBR, fmtNum } from '../../engine/metrics'
import { topSetText } from '../format'
import { checkEntry, recordOf, stalledWeeks } from '../../domain/insights'
import { useState } from 'react'
import { toISODate } from '../../engine/metrics'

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

export function LastLoadHint({ last, sets, date }: { last?: LastLoad; sets: SetPoint[]; date?: string }) {
  if (!last) return null
  const e = last.exercise
  const prev = prevSetsOf(last)
  const { diffs, tone, summary } = compareSets(sets, prev)
  const top = topSetText(e.loads ?? last.sets.map((x) => x.kg), e.reps, last.perSide)
  const rec = recordOf(sets, last.best)
  const stalled = rec ? null : stalledWeeks(last.history ?? [], date ?? toISODate(new Date()))
  return (
    <div className={`last-load ${tone}`}>
      <span><b>Última vez</b> ({fmtBR(last.date).slice(0, 5)}): {top}</span>
      {summary && <b className="ll-diff">{summary}</b>}
      {rec && <span className="tag ok ll-badge">Recorde · {rec.reps != null ? `${rec.reps} × ` : ''}{kgFmt(rec.kg)} kg</span>}
      {stalled && <span className="tag warn ll-badge" title="Sem aumentar carga nem repetições: pense em trocar a variação ou o método">Parado há {stalled} semanas</span>}
      {diffs.some((d) => d.text) ? (
        <span className="ll-sets">{diffs.map((d, i) => d.text ? <span key={i} className={`ll-set ${d.trend}`}>S{i + 1} {d.text}</span> : null)}</span>
      ) : (
        // ainda sem carga hoje (exercício recém-adicionado): mostra cada série da última vez
        <span className="ll-sets">{prev.map((x, i) => <span key={i} className="ll-set">S{i + 1} · {x.reps != null ? `${x.reps} × ` : ''}{x.kg != null ? `${kgFmt(x.kg)} kg` : '—'}</span>)}</span>
      )}
    </div>
  )
}

/** Números que parecem erro de digitação: o treinador confere ou toca em "Está certo". */
export function EntryCheck({ name, sets, perSide, last }: { name: string; sets: SetPoint[]; perSide: boolean; last?: LastLoad }) {
  const [ok, setOk] = useState<string[]>([])
  const list = checkEntry(name, sets, perSide, last).filter((m) => !ok.includes(m))
  if (!list.length) return null
  return (
    <div className="entry-check">
      <b>Conferir</b>
      <span>{list.join(' · ')}</span>
      <button type="button" className="btn sm" onClick={() => setOk((o) => [...o, ...list])}>Está certo</button>
    </div>
  )
}
