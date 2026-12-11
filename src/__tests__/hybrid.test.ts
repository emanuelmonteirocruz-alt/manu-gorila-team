import { describe, it, expect } from 'vitest'
import { HYBRIDS, hybridKcal, hybridMinutes } from '../engine/hybrid'
import { aggregateSessions, setDayHybrid } from '../engine/metrics'

const h = (k: string) => HYBRIDS.find((x) => x.key === k)!

describe('híbridos: só calorias', () => {
  it('tempo direto, distância e repetições viram minutos; kcal = MET × peso × horas', () => {
    expect(hybridMinutes(h('pular-corda'), 3, 60)).toBe(3)
    expect(hybridKcal(h('pular-corda'), 3, 60, 80)).toBe(Math.round(11.8 * 80 * (3 / 60)))
    expect(hybridMinutes(h('fazendeiro'), 4, 20)).toBeCloseTo(1.6)
    expect(hybridMinutes(h('burpee'), 3, 15)).toBe(3)
    expect(h('pular-corda').estimated).toBe(false)
    expect(h('fazendeiro').estimated).toBe(true)
  })
  it('somam nas kcal do treino daquele dia, uma vez só, sem mexer em séries', () => {
    const s = { id: 's1', student_id: 'a', date: '2026-12-11', label: 'Treino A', source: 'presencial' as const, muscle_groups: [], exercises: [], created_at: '', updated_at: '' }
    const base = aggregateSessions([s], () => undefined)
    setDayHybrid('a', '2026-12-11', { kcal: 120, minutes: 10 })
    const withH = aggregateSessions([s, { ...s, id: 's2' }], () => undefined)
    expect(withH.kcal - base.kcal * 2).toBe(120)
    expect(withH.validSets).toBe(0)
    setDayHybrid('a', '2026-12-11', null)
  })
})
