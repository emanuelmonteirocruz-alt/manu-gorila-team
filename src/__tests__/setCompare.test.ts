import { describe, expect, it } from 'vitest'
import { compareSets } from '../domain/setCompare'

describe('última vez: comparação série a série', () => {
  it('1ª série manteve a carga com menos reps e as outras baixaram: tudo aparece', () => {
    const last = Array.from({ length: 4 }, () => ({ kg: 10, reps: 10 }))
    const cur = [{ kg: 10, reps: 8 }, { kg: 5, reps: 10 }, { kg: 5, reps: 10 }, { kg: 5, reps: 10 }]
    const r = compareSets(cur, last)
    expect(r.diffs.map((d) => d.text)).toEqual(['▼ 2 reps', '▼ 5 kg', '▼ 5 kg', '▼ 5 kg'])
    expect(r.tone).toBe('down')
    expect(r.summary).toBe('4 séries abaixo')
  })
  it('subiu, manteve e série nova', () => {
    const r = compareSets([{ kg: 12.5, reps: 10 }, { kg: 10, reps: 10 }, { kg: 10, reps: 12 }, { kg: 10, reps: 10 }], [{ kg: 10, reps: 10 }, { kg: 10, reps: 10 }, { kg: 10, reps: 10 }])
    expect(r.diffs.map((d) => d.text)).toEqual(['▲ +2,5 kg', '= igual', '▲ +2 reps', 'nova'])
    expect(r.tone).toBe('up')
    expect(r.summary).toBe('2 séries acima · 1 série igual')
  })
})
