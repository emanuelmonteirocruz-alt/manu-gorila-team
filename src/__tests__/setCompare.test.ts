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

describe('conferir, recorde e exercício parado', () => {
  it('pega a série digitada errada, o "por lado" trocado e o salto de carga', async () => {
    const { checkEntry } = await import('../domain/insights')
    const supino = [{ kg: 65, reps: 20 }, { kg: 40, reps: 12 }, { kg: 50, reps: 8 }, { kg: 60, reps: 5 }]
    expect(checkEntry('Supino reto', supino, true, { peak: 60, perSide: true, date: '2026-12-04' })[0]).toMatch(/S1/)
    expect(checkEntry('Tríceps pulley', [{ kg: 47.5, reps: 20 }, { kg: 62.5, reps: 15 }], true, { peak: 80, perSide: false, date: '' })[0]).toMatch(/carga única/)
    expect(checkEntry('Tríceps pulley', [{ kg: 47.5, reps: 20 }], true)).toHaveLength(1)
    expect(checkEntry('Elevação lateral', [{ kg: 10, reps: 12 }], false)[0]).toMatch(/por lado/)
    expect(checkEntry('Remada baixa', [{ kg: 60, reps: 10 }], true, { peak: 60, perSide: false, date: '' })[0]).toMatch(/última vez/)
    expect(checkEntry('Cadeira extensora', [{ kg: 150, reps: 10 }], false, { peak: 100, perSide: false, date: '' })[0]).toMatch(/50 kg acima/)
    expect(checkEntry('Cadeira extensora', [{ kg: 80, reps: 12 }, { kg: 100, reps: 12 }, { kg: 120, reps: 10 }, { kg: 150, reps: 8 }], false, { peak: 140, perSide: false, date: '' })).toEqual([])
  })
  it('recorde: mais carga, ou mesma carga com mais repetições', async () => {
    const { recordOf } = await import('../domain/insights')
    expect(recordOf([{ kg: 150, reps: 8 }], { kg: 145, reps: 10 })).toEqual({ kg: 150, reps: 8 })
    expect(recordOf([{ kg: 145, reps: 12 }], { kg: 145, reps: 10 })).toEqual({ kg: 145, reps: 12 })
    expect(recordOf([{ kg: 145, reps: 10 }], { kg: 145, reps: 10 })).toBeNull()
    expect(recordOf([{ kg: 100, reps: 10 }], null)).toBeNull()
  })
  it('parado: 3 treinos ou mais sem recorde em 3 semanas', async () => {
    const { stalledWeeks } = await import('../domain/insights')
    const b = { kg: 100, reps: 10 }
    const h = [{ date: '2026-11-01', best: b }, { date: '2026-11-08', best: b }, { date: '2026-11-15', best: { kg: 95, reps: 10 } }, { date: '2026-11-22', best: b }]
    expect(stalledWeeks(h, '2026-11-25')).toBe(3)
    expect(stalledWeeks(h.slice(0, 3), '2026-11-25')).toBeNull()
    expect(stalledWeeks([...h, { date: '2026-11-29', best: { kg: 100, reps: 12 } }], '2026-12-01')).toBeNull()
  })
})

describe('por lado padrão de cada exercício', () => {
  it('decisões do Emanuel', async () => {
    const { perSideDefault } = await import('../domain/insights')
    for (const n of ['Cross over alto', 'Crucifixo na polia', 'Supino reto', 'Supino máquina', 'Hack', 'Elevação lateral', 'Elevação lateral unilateral', 'Rosca alternada', 'Rosca direta barra', 'Rosca direta'])
      expect([n, perSideDefault(n)]).toEqual([n, true])
    for (const n of ['Tríceps pulley', 'Tríceps corda', 'Tríceps no cross', 'Cadeira extensora', 'Mesa flexora', 'Rosca direta na polia'])
      expect([n, perSideDefault(n)]).toEqual([n, false])
    expect(perSideDefault('Remada baixa')).toBeNull()
  })
})
