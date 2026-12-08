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

describe('tonelagem com o peso do corpo (peso da ficha)', () => {
  it('flexão 64%, com joelhos 49%, paralela e barra 95%; lastro soma; assistida desconta; carga comum não muda', async () => {
    const { tonnage } = await import('../engine/metrics')
    const ex = (name: string, kg: number | undefined) => ({ id: name, position: 0, exercise_key: name.toLowerCase(), display_name: name, valid_sets: 3, warmup_sets: 0, heavy_sets: 0, reps: [{ min: 10, max: 10 }], load_kg: kg, drop_set: false })
    expect(tonnage(ex('Flexão de braço', undefined), 80)).toBeCloseTo(0.64 * 80 * 30)
    expect(tonnage(ex('Flexão de braço', 80), 80)).toBeCloseTo(0.64 * 80 * 30) // digitou o próprio peso
    expect(tonnage(ex('Flexão de braço', 51), 82)).toBeCloseTo(51 * 30) // carga já calculada: vale o que foi digitado
    expect(tonnage(ex('Paralelas', 90), 82)).toBeCloseTo(0.95 * 90 * 30) // peso do dia diferente da ficha
    expect(tonnage(ex('Flexão de joelhos', undefined), 80)).toBeCloseTo(0.49 * 80 * 30)
    expect(tonnage(ex('Paralelas', 10), 80)).toBeCloseTo((0.95 * 80 + 10) * 30) // lastro de 10 kg
    expect(tonnage(ex('Barra fixa', undefined), 80)).toBeCloseTo(0.95 * 80 * 30)
    expect(tonnage(ex('Paralelas assistida', 30), 80)).toBeCloseTo((0.95 * 80 - 30) * 30)
    expect(tonnage(ex('Paralela no banco', 0), 80)).toBe(0)
    expect(tonnage(ex('Flexão de punho', 10), 80)).toBe(300)
    expect(tonnage(ex('Mesa flexora', 40), 80)).toBe(1200)
    expect(tonnage(ex('Rosca direta barra', 20), 80)).toBe(600)
  })
  it('flexão sem carga nas duas vezes: compara as repetições', async () => {
    const { compareSets } = await import('../domain/setCompare')
    expect(compareSets([{ kg: null, reps: 15 }], [{ kg: null, reps: 12 }]).diffs[0].text).toBe('▲ +3 reps')
  })
})

describe('série a série com número diferente de séries', () => {
  it('uma série de aquecimento a mais hoje não deixa tudo vermelho', async () => {
    const { compareSets } = await import('../domain/setCompare')
    const r = compareSets(
      [{ kg: 80, reps: 12 }, { kg: 100, reps: 12 }, { kg: 120, reps: 12 }, { kg: 140, reps: 10 }, { kg: 150, reps: 10 }],
      [{ kg: 100, reps: 12 }, { kg: 120, reps: 12 }, { kg: 140, reps: 10 }, { kg: 145, reps: 10 }],
    )
    expect(r.diffs.map((d) => d.trend)).toEqual(['new', 'same', 'same', 'same', 'up'])
    expect(r.tone).toBe('up')
  })
  it('uma série a menos hoje: compara com as séries mais parecidas', async () => {
    const { compareSets } = await import('../domain/setCompare')
    const r = compareSets([{ kg: 120, reps: 10 }, { kg: 150, reps: 10 }], [{ kg: 100, reps: 10 }, { kg: 120, reps: 10 }, { kg: 140, reps: 10 }])
    expect(r.diffs.map((d) => d.trend)).toEqual(['same', 'up'])
  })
})
