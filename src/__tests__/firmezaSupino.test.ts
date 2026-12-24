import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS da página de análise de técnica (sem tipos)
import { Firmeza, SEGURO } from '../../public/analise-tecnica/filtro.js'

// @ts-expect-error módulo JS da página de análise de técnica (sem tipos)
import { Session, getExercise } from '../../public/analise-tecnica/engine.js'

type P = { x: number; y: number; z?: number; visibility: number }
const W = 1000, H = 1000, DT = 1 / 15
/** Aluno deitado: ombro em (300,500), quadril em (550,500) (tronco 250 px); a barra sobe e desce 100 px por repetição de 3 s. */
function quadro(t: number, ruido = 0, semente = { s: 1 }) {
  const rnd = () => { semente.s = (semente.s * 16807) % 2147483647; return (semente.s / 2147483647 - 0.5) * 2 * ruido }
  const lm: P[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }))
  const punhoY = 300 + 50 * (1 - Math.cos((2 * Math.PI * t) / 3))
  const poe = (i: number, x: number, y: number) => { for (const k of [i, i + 1]) lm[k] = { x: (x + rnd()) / W, y: (y + rnd()) / H, z: 0, visibility: 0.9 } }
  poe(11, 300, 500); poe(23, 550, 500); poe(13, 310, punhoY + 110); poe(15, 300, punhoY)
  return { lm, punhoY }
}
const tremor = (v: number[]) => v.slice(2).reduce((a, x, i) => a + Math.abs(x - 2 * v[i + 1] + v[i]), 0) / (v.length - 2)

describe('pontos firmes no supino', () => {
  it('corta o tremor sem atrasar a barra nem encurtar a amplitude', () => {
    const f = new Firmeza(), s = { s: 7 }, cru: number[] = [], firme: number[] = [], real: number[] = []
    for (let t = 0; t < 9; t += DT) {
      const q = quadro(t, 6, s), r = f.push(q.lm, null, t, W, H)
      cru.push(q.lm[15].y * H); firme.push(r.lm[15].y * H); real.push(q.punhoY)
    }
    expect(tremor(firme)).toBeLessThan(tremor(cru) * 0.6)
    expect(Math.max(...firme.map((y, i) => Math.abs(y - real[i])))).toBeLessThan(20) // menos de 8% do tronco
    expect(Math.max(...firme) - Math.min(...firme)).toBeGreaterThan(92) // dos 100 px reais
  })
  it('punho que pula para a anilha é segurado, fora das contas, e volta ao normal', () => {
    const f = new Firmeza()
    let t = 0
    for (; t < 3; t += DT) f.push(quadro(t).lm, null, t, W, H)
    const { lm, punhoY } = quadro(t)
    lm[15] = { ...lm[15], x: 0.05, y: 0.1 }
    const r = f.push(lm, null, t, W, H)
    expect(r.lm[15].visibility).toBe(SEGURO)
    expect(Math.abs(r.lm[15].y * H - punhoY)).toBeLessThan(25)
    t += DT
    const n = quadro(t), v = f.push(n.lm, null, t, W, H)
    expect(v.lm[15].visibility).toBe(0.9)
    expect(Math.abs(v.lm[15].y * H - n.punhoY)).toBeLessThan(25)
  })
  it('ponto tapado por muito tempo some em vez de ser inventado', () => {
    const f = new Firmeza()
    let t = 0
    for (; t < 3; t += DT) f.push(quadro(t).lm, null, t, W, H)
    let r
    for (const fim = t + 1; t < fim; t += DT) { const { lm } = quadro(t); lm[15].visibility = 0.2; r = f.push(lm, null, t, W, H) }
    expect(r.lm[15].visibility).toBe(0)
  })
  it('braço pendurado abaixo do banco é descartado', () => {
    const { lm } = quadro(0)
    lm[15] = { ...lm[15], y: 0.62 }
    expect(new Firmeza().push(lm, null, 0, W, H).lm[15].visibility).toBe(0)
  })
  it('não altera os pontos recebidos e recomeça quando o vídeo volta', () => {
    const f = new Firmeza(), a = quadro(5), antes = JSON.stringify(a.lm)
    f.push(a.lm, null, 5, W, H)
    expect(JSON.stringify(a.lm)).toBe(antes)
    const b = quadro(0), r = f.push(b.lm, null, 0, W, H)
    expect(r.lm[15].y).toBeCloseTo(b.lm[15].y, 6)
  })
  it('conta as mesmas repetições, inclusive com o punho pulando de vez em quando', () => {
    const conta = (ruim: boolean, comFiltro: boolean) => {
      const f = new Firmeza(), sess = new Session(getExercise('supino'), { side: 0 }), s = { s: 11 }
      for (let k = 0, t = 0; t < 16; k++, t += DT) {
        const { lm } = quadro(t, 3, s)
        const g = (170 - 45 * (1 - Math.cos((2 * Math.PI * t) / 3))) * (Math.PI / 180) // cotovelo de 170° a 80°
        const a = -Math.PI / 2 - (Math.PI - g) / 2
        const cx = 300 + 160 * Math.cos(a), cy = 500 + 160 * Math.sin(a), b = a + Math.PI - g
        lm[13] = { x: cx / W, y: cy / H, visibility: 0.9 }
        lm[15] = { x: (cx + 125 * Math.cos(b)) / W, y: (cy + 125 * Math.sin(b)) / H, visibility: 0.9 }
        if (ruim && k % 20 === 7) lm[15] = { x: 0.05, y: 0.1, visibility: 0.8 }
        const r = comFiltro ? f.push(lm, null, t, W, H) : { lm, wl: null }
        sess.push({ t, W, H, ...r })
      }
      sess.flush()
      return sess.reps.length
    }
    const base = conta(false, false)
    expect(base).toBeGreaterThanOrEqual(4)
    expect(conta(false, true)).toBe(base)
    expect(conta(true, true)).toBe(base)
  })
})
