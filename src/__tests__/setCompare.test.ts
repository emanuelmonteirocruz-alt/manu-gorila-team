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
  it('cor pela maioria: 1 abaixo, 1 igual e 2 acima fica verde; empate fica neutro', () => {
    const last = [{ kg: 45, reps: 10 }, { kg: 30, reps: 12 }, { kg: 45, reps: 10 }, { kg: 45, reps: 10 }]
    expect(compareSets([{ kg: 45, reps: 7 }, { kg: 40, reps: 12 }, { kg: 45, reps: 10 }, { kg: 50, reps: 10 }], last).tone).toBe('up')
    expect(compareSets([{ kg: 40, reps: 10 }, { kg: 35, reps: 12 }], last.slice(0, 2)).tone).toBe('same')
    expect(compareSets([{ kg: 40, reps: 10 }, { kg: 25, reps: 12 }, { kg: 45, reps: 10 }], last.slice(0, 3)).tone).toBe('down')
  })
})

describe('tonelagem', () => {
  it('flexão com o peso do corpo não soma; flexão de punho e mesa flexora somam', async () => {
    const { tonnage } = await import('../engine/metrics')
    const ex = (name: string) => ({ id: name, position: 0, exercise_key: name.toLowerCase(), display_name: name, valid_sets: 3, warmup_sets: 0, heavy_sets: 0, reps: [{ min: 10, max: 10 }], load_kg: 80, drop_set: false })
    expect(tonnage(ex('Flexão de braço'))).toBe(0)
    expect(tonnage(ex('Flexão de joelhos'))).toBe(0)
    expect(tonnage(ex('Push up'))).toBe(0)
    expect(tonnage(ex('Flexão de punho'))).toBe(2400)
    expect(tonnage(ex('Mesa flexora'))).toBe(2400)
  })
})
