/**
 * EXERCÍCIOS HÍBRIDOS (presencial): contam só nas calorias (não entram em séries, tonelagem nem músculos).
 *   kcal = MET × peso (kg) × horas
 * MET: Compendium of Physical Activities (Ainsworth et al. 2011; Herrmann et al. 2024).
 * `estimated: true` = sem linha própria no Compendium: MET da atividade mais parecida (marcado no app).
 * Tempo de cada série: digitado (tempo) ou estimado pela distância (m ÷ velocidade) ou pelas repetições (s por rep).
 */
export type HybridUnit = 'seg' | 'm' | 'reps'
export interface HybridDef {
  key: string
  name: string
  unit: HybridUnit
  met: number
  estimated: boolean
  /** segundos por metro (distância) ou por repetição (reps) para estimar o tempo */
  secPer?: number
  source: string
}

export const HYBRIDS: HybridDef[] = [
  { key: 'fazendeiro', name: 'Caminhada do fazendeiro', unit: 'm', met: 6.5, estimated: true, secPer: 1.2, source: 'carregar carga caminhando (aprox.)' },
  { key: 'agachamento-salto', name: 'Agachamento com salto', unit: 'reps', met: 8.0, estimated: true, secPer: 2.2, source: 'HIIT vigoroso: saltos (aprox.)' },
  { key: 'burpee', name: 'Burpee', unit: 'reps', met: 8.0, estimated: true, secPer: 4, source: 'HIIT vigoroso: burpees (aprox.)' },
  { key: 'kettlebell-swing', name: 'Kettlebell swing', unit: 'reps', met: 9.8, estimated: true, secPer: 1.8, source: 'kettlebell swing (valor citado do Compendium 2024, a confirmar)' },
  { key: 'corda-naval', name: 'Corda naval', unit: 'seg', met: 8.0, estimated: true, source: 'circuito vigoroso (aprox.)' },
  { key: 'treno', name: 'Trenó (sled)', unit: 'm', met: 8.0, estimated: true, secPer: 1.5, source: 'empurrar carga pesada (aprox.)' },
  { key: 'pular-corda', name: 'Pular corda', unit: 'seg', met: 11.8, estimated: false, source: 'Compendium 2011, 15551: pular corda moderado' },
  { key: 'escalador', name: 'Escalador (mountain climber)', unit: 'seg', met: 8.0, estimated: true, source: 'HIIT vigoroso (aprox.)' },
  { key: 'box-jump', name: 'Box jump', unit: 'reps', met: 8.0, estimated: true, secPer: 3, source: 'pliometria vigorosa (aprox.)' },
  { key: 'wall-ball', name: 'Wall ball', unit: 'reps', met: 7.5, estimated: true, secPer: 3, source: 'circuito com peso, vigoroso (aprox.)' },
]
export const HYBRID_KIND = (key: string): `hibrido:${string}` => `hibrido:${key}`
export const isHybridKind = (kind: string) => kind.startsWith('hibrido:')
export const hybridOf = (kind: string) => HYBRIDS.find((h) => HYBRID_KIND(h.key) === kind)
export const UNIT_LABEL: Record<HybridUnit, string> = { seg: 'seg', m: 'm', reps: 'reps' }

/** Minutos de trabalho: séries × valor (tempo direto, ou estimado pela distância/repetições). */
export function hybridMinutes(h: HybridDef, sets: number, value: number): number {
  const sec = h.unit === 'seg' ? value : value * (h.secPer ?? 2)
  return Math.round(((sets * sec) / 60) * 10) / 10
}
export function hybridKcal(h: HybridDef, sets: number, value: number, weightKg: number): number {
  return Math.round(h.met * weightKg * (hybridMinutes(h, sets, value) / 60))
}
