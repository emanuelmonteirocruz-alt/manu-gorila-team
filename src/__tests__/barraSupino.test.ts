import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS da página de análise de técnica (sem tipos)
import { Barra } from '../../public/analise-tecnica/anilha.js'
// @ts-expect-error módulo JS da página de análise de técnica (sem tipos)
import { Session, getExercise } from '../../public/analise-tecnica/engine.js'

const w = 240, h = 180, W = 960, H = 720, DT = 1 / 15
/** Cena inventada: anilha (anéis) na frente do braço, aluno deitado com tronco de 60 px; braço ilegível (tapado). */
function serie(reps: number, senta: [number, number] | null) {
  const b = new Barra(), s = new Session(getExercise('supino'), { side: 0 })
  let braco = true
  const fim = 4 + reps * 3
  for (let t = 0; t < fim; t += DT) {
    const u = t - 3, desce = u > 0 && u < reps * 3 ? 13 * (1 - Math.cos((2 * Math.PI * u) / 3)) : 0
    const cx = 70, cy = 70 + desce, g = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - cx, y - cy)
      g[y * w + x] = d < 5 ? 200 : d < 14 ? 40 : d < 16 ? 110 : d < 25 ? 30 : 150 + ((x * 7 + y * 13) % 17)
    }
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }))
    const emPe = senta && t >= senta[0] && t < senta[1]
    for (const k of [0, 1]) { lm[11 + k] = { x: 90 / w, y: 110 / h, visibility: 0.9 }; lm[23 + k] = emPe ? { x: 95 / w, y: 169 / h, visibility: 0.9 } : { x: 149 / w, y: 120 / h, visibility: 0.9 } }
    const F = b.push({ t, W, H, lm, wl: null }, g, w, h, 0)
    s.push(F); braco = F.braco
  }
  s.flush()
  return { n: s.reps.length, reps: s.reps, braco }
}

describe('supino contado pela barra', () => {
  it('conta com o braço tapado e não inventa medida de cotovelo', () => {
    const r = serie(3, null)
    expect(r.n).toBe(3)
    expect(r.braco).toBe(false)
    for (const p of r.reps) {
      expect(p.rom).toBeNull()
      expect(p.checks.find((c: { id: string }) => c.id === 'depth').measured).toBe(false)
      expect(Math.abs(p.ecc - 1.5)).toBeLessThan(0.5)
    }
  })
  it('barra parada não conta', () => expect(serie(0, null).n).toBe(0))
  it('levantar do banco no meio cancela a repetição em curso', () => expect(serie(1, [4, 9]).n).toBe(0))
})
