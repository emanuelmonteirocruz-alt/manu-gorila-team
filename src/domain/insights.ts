/**
 * Ajudas do treino presencial (só o treinador vê): conferir números estranhos antes de salvar,
 * recorde pessoal e exercício parado.
 */
import type { SetPoint } from './setCompare'

export interface Best { kg: number; reps: number | null }

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0
}
const kg = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(1).replace('.', ','))

/** Exercícios que quase nunca são "por lado" (polia, cadeira, mesa, máquina de pino). */
const NOT_PER_SIDE = /pulley|polia|corda|cadeira|mesa|extensora|flexora|abdutora|adutora|peck ?deck|voador|crucifixo maquina|panturrilha sentad/

/**
 * Números que parecem erro de digitação, para o treinador conferir antes de salvar:
 *  - série muito acima das outras (mais carga E mais repetições que as demais, ex.: 20 × 65 antes de 12 × 40);
 *  - "por lado" marcado num exercício que não costuma ser por lado, ou diferente da última vez;
 *  - carga muito acima da última vez (+30% e pelo menos 10 kg).
 */
export function checkEntry(name: string, sets: SetPoint[], perSide: boolean, last?: { peak: number; perSide: boolean; date: string }): string[] {
  const out: string[] = []
  const work = sets.map((s, i) => ({ ...s, i })).filter((s) => s.kg != null && s.kg > 0)
  if (work.length >= 3) {
    for (const s of work) {
      const others = work.filter((o) => o.i !== s.i)
      const mk = median(others.map((o) => o.kg!))
      const mr = median(others.filter((o) => o.reps != null).map((o) => o.reps!))
      if (s.kg! >= mk * 1.25 && s.kg! - mk >= 10 && s.reps != null && mr && s.reps > mr) {
        out.push(`S${s.i + 1} (${s.reps} × ${kg(s.kg!)} kg) está bem acima das outras séries`)
      }
    }
  }
  const k = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  if (perSide && last && !last.perSide) out.push('"Por lado" marcado; na última vez não era')
  else if (perSide && !last && NOT_PER_SIDE.test(k)) out.push('"Por lado" marcado: confira (a carga conta em dobro)')
  else if (!perSide && last?.perSide) out.push('Na última vez era "por lado"')
  const peak = Math.max(0, ...work.map((s) => s.kg!))
  if (last && peak > 0 && peak >= last.peak * 1.3 && peak - last.peak >= 10 && perSide === last.perSide) {
    out.push(`Maior carga ${kg(peak - last.peak)} kg acima da última vez (${kg(last.peak)} kg)`)
  }
  return out
}

/** Melhor série de um exercício: maior carga; empate na carga, mais repetições. */
export function bestOf(sets: SetPoint[]): Best | null {
  let b: Best | null = null
  for (const s of sets) {
    if (s.kg == null || s.kg <= 0) continue
    if (!b || s.kg > b.kg || (s.kg === b.kg && (s.reps ?? 0) > (b.reps ?? 0))) b = { kg: s.kg, reps: s.reps }
  }
  return b
}

/** Recorde pessoal: série de hoje com carga maior que a melhor de sempre, ou a mesma carga com mais repetições. */
export function recordOf(sets: SetPoint[], prevBest: Best | null | undefined): Best | null {
  if (!prevBest) return null
  const b = bestOf(sets)
  if (!b) return null
  if (b.kg > prevBest.kg) return b
  const sameKg = sets.filter((s) => s.kg === prevBest.kg && s.reps != null).map((s) => s.reps!)
  if (prevBest.reps != null && sameKg.length && Math.max(...sameKg) > prevBest.reps) return { kg: prevBest.kg, reps: Math.max(...sameKg) }
  return null
}

/**
 * Exercício parado: sem recorde (nem carga nem repetições) há 3 semanas ou mais, com pelo menos 3 treinos
 * desse exercício nesse tempo. `history` em ordem de data. Retorna as semanas paradas, ou null.
 */
export function stalledWeeks(history: { date: string; best: Best | null }[], today: string): number | null {
  let top: Best | null = null
  let since = ''
  let count = 0
  for (const h of history) {
    if (!h.best) continue
    if (!top || h.best.kg > top.kg || (h.best.kg === top.kg && (h.best.reps ?? 0) > (top.reps ?? 0))) { top = h.best; since = h.date; count = 0 } else count++
  }
  if (!since || count < 3) return null
  const days = Math.round((new Date(today + 'T12:00:00').getTime() - new Date(since + 'T12:00:00').getTime()) / 86400000)
  return days >= 21 ? Math.floor(days / 7) : null
}
