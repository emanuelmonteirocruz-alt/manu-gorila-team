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

/**
 * Qual série da última vez corresponde a cada série de hoje. Mesmo número de séries: a mesma posição.
 * Número diferente (ex.: uma série de aquecimento a mais hoje): mantém a ordem e escolhe as séries que
 * sobram de forma que as outras fiquem com a carga mais parecida — assim a série extra não empurra
 * todas as outras para a comparação errada.
 */
export function alignSets(cur: SetPoint[], last: SetPoint[]): (number | null)[] {
  const n = cur.length, m = last.length
  if (n === m || !m) return cur.map((_, i) => (i < m ? i : null))
  const d = (a: number | null, b: number | null) => (a == null || b == null ? 0 : Math.abs(a - b)) // série ainda sem número não pesa
  const cost = (i: number, j: number) => d(cur[i].kg, last[j].kg) + d(cur[i].reps, last[j].reps) * 0.1
  // série sobrando no fim é o normal (fez uma a mais/a menos no final); no meio só se as cargas pedirem
  const gap = (atEnd: boolean) => (atEnd ? 0 : 5)
  // dp[i][j]: menor custo casando cur[0..i) com last[0..j), pulando exatamente |n-m| séries do lado maior
  const INF = 1e12
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(INF))
  dp[0][0] = 0
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const v = dp[i][j]
    if (v >= INF) continue
    if (i < n && j < m) dp[i + 1][j + 1] = Math.min(dp[i + 1][j + 1], v + cost(i, j))
    if (n > m && i < n) dp[i + 1][j] = Math.min(dp[i + 1][j], v + gap(j === m)) // série extra hoje
    if (m > n && j < m) dp[i][j + 1] = Math.min(dp[i][j + 1], v + gap(i === n)) // série a menos hoje
  }
  const out: (number | null)[] = new Array(n).fill(null)
  let i = n, j = m
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && Math.abs(dp[i][j] - (dp[i - 1][j - 1] + cost(i - 1, j - 1))) < 1e-9) { out[i - 1] = j - 1; i--; j-- }
    else if (n > m && i > 0 && Math.abs(dp[i][j] - (dp[i - 1][j] + gap(j === m))) < 1e-9) i--
    else j--
  }
  return out
}

/** Todas as séries + o resumo; a cor segue a maioria das séries. */
export function compareSets(cur: SetPoint[], last: SetPoint[]): { diffs: SetDiff[]; tone: 'up' | 'down' | 'same' | ''; summary: string } {
  const match = alignSets(cur, last)
  const diffs = cur.map((c, i) => compareSet(c, match[i] == null ? undefined : last[match[i]!]))
  const n = (t: SetTrend) => diffs.filter((d) => d.trend === t).length
  const down = n('down'), up = n('up'), same = n('same')
  const s = (k: number, w: string) => `${k} ${k === 1 ? 'série' : 'séries'} ${w}`
  const summary = [down ? s(down, 'abaixo') : '', up ? s(up, 'acima') : '', same ? s(same, 'igual') : ''].filter(Boolean).join(' · ')
  // cor pela MAIORIA: mais séries iguais ou acima do que abaixo = verde; mais abaixo = vermelho; empate = neutro
  const good = up + same
  const tone = !down && !good ? '' : down > good ? 'down' : down === good ? 'same' : up ? 'up' : 'same'
  return { diffs, tone, summary }
}
