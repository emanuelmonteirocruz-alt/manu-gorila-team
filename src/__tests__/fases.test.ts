import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS sem tipos
import { fasesDaRep, instantes, nomesDasFases } from '../../public/analise-tecnica/fases.js'
// @ts-expect-error módulo JS sem tipos
import { EXERCISES } from '../../public/analise-tecnica/engine.js'

type Ex = { id: string; phases: string[]; key: { part: string } }
const lista: Ex[] = Array.isArray(EXERCISES) ? EXERCISES : Object.values(EXERCISES)
const ex = (id: string) => lista.find((e) => e.id === id)!
const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }))
/** h(t): altura da carga em px (para cima), lida a 12 quadros por segundo. */
const quadros = (h: (t: number) => number, fim: number) => Array.from({ length: Math.round(fim * 12) }, (_, i) => ({ t: i / 12, W: 720, H: 1280, lm, peso: { x: 300, y: 1000 - h(i / 12) } }))
const rampa = (t: number, a: number, b: number) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return (1 - Math.cos(Math.PI * k)) / 2 }

describe('fases da repetição', () => {
  it('terra com 2 s parado em cima: subida, pausa e descida', () => {
    const F = quadros((t) => 400 * (rampa(t, 1, 3) - rampa(t, 5, 6.5)), 8)
    const f = fasesDaRep({ t0: 0.9, tx: 4, t1: 6.6, samples: [] }, F, ex('terra'))
    expect(f.sobe).toBe(true)
    expect(f.ida).toBeGreaterThan(1.2); expect(f.ida).toBeLessThan(2.1)
    expect(f.pausa).toBeGreaterThan(1.8); expect(f.pausa).toBeLessThan(2.8)
    expect(f.volta).toBeGreaterThan(0.9); expect(f.volta).toBeLessThan(1.6)
    const q = instantes(f)
    expect([...q].sort((a, b) => a - b)).toEqual(q)
  })
  it('agachamento sem parar no fundo: sem pausa', () => {
    const F = quadros((t) => 500 - 400 * (rampa(t, 1, 2.5) - rampa(t, 2.5, 3.7)), 5)
    const f = fasesDaRep({ t0: 1, tx: 2.5, t1: 3.7, samples: [] }, F, ex('agachamento'))
    expect(f.sobe).toBe(false)
    expect(f.pausa).toBe(0)
  })
  it('carga que não anda não vira fase', () => {
    expect(fasesDaRep({ t0: 1, tx: 2, t1: 3, samples: [] }, quadros(() => 100, 4), ex('terra'))).toBeNull()
  })
  it('todo exercício tem nome para as quatro fotos', () => {
    for (const e of lista) { const n = nomesDasFases(e); expect(n.fotos.every(Boolean)).toBe(true); expect(n.fotos).toHaveLength(4) }
  })
})
