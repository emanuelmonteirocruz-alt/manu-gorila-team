/**
 * Comparação SÉRIE A SÉRIE com a última vez (presencial): cada série é comparada com a mesma série do
 * treino anterior. Carga manda; com a mesma carga, as repetições decidem. Assim, baixar a carga nas
 * séries finais por cansaço aparece, mesmo que a 1ª série tenha mantido a maior carga.
 */
export interface SetPoint { kg: number | null; reps: number | null }
export type SetTrend = 'up' | 'down' | 'same' | 'new' | 'none'
export interface SetDiff { trend: SetTrend; text: string }

const fmt = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(1).replace('.', ','))

export function compareSet(cur: SetPoint, last: SetPoint | undefined): SetDiff {
  // sem carga nas duas (ex.: flexão só com o peso do corpo): as repetições decidem
  if (cur.kg == null && last?.kg == null && cur.reps != null && last?.reps != null) {
    const dr = cur.reps - last.reps
    return dr > 0 ? { trend: 'up', text: `▲ +${dr} reps` } : dr < 0 ? { trend: 'down', text: `▼ ${-dr} reps` } : { trend: 'same', text: '= igual' }
  }
  if (cur.kg == null) return { trend: 'none', text: '' }
  if (!last || last.kg == null) return { trend: 'new', text: 'nova' }
  const dk = Math.round((cur.kg - last.kg) * 10) / 10
  if (dk > 0) return { trend: 'up', text: `▲ +${fmt(dk)} kg` }
  if (dk < 0) return { trend: 'down', text: `▼ ${fmt(-dk)} kg` }
  if (cur.reps != null && last.reps != null && cur.reps !== last.reps) {
    const dr = cur.reps - last.reps
    return dr > 0 ? { trend: 'up', text: `▲ +${dr} reps` } : { trend: 'down', text: `▼ ${-dr} reps` }
  }
  return { trend: 'same', text: '= igual' }
}

/** Todas as séries + o resumo; a cor segue a maioria das séries. */
export function compareSets(cur: SetPoint[], last: SetPoint[]): { diffs: SetDiff[]; tone: 'up' | 'down' | 'same' | ''; summary: string } {
  const diffs = cur.map((c, i) => compareSet(c, last[i]))
  const n = (t: SetTrend) => diffs.filter((d) => d.trend === t).length
  const down = n('down'), up = n('up'), same = n('same')
  const s = (k: number, w: string) => `${k} ${k === 1 ? 'série' : 'séries'} ${w}`
  const summary = [down ? s(down, 'abaixo') : '', up ? s(up, 'acima') : '', same ? s(same, 'igual') : ''].filter(Boolean).join(' · ')
  // cor pela MAIORIA: mais séries iguais ou acima do que abaixo = verde; mais abaixo = vermelho; empate = neutro
  const good = up + same
  const tone = !down && !good ? '' : down > good ? 'down' : down === good ? 'same' : up ? 'up' : 'same'
  return { diffs, tone, summary }
}
