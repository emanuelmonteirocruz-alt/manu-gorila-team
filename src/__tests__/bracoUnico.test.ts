// @ts-nocheck
import { describe, expect, it } from 'vitest'
import { bracoQueTrabalha, bracoVisto, firmaPernas, sinalAltura, preparaBraco } from '../../public/analise-tecnica/deitado.js'
import { segueMao } from '../../public/analise-tecnica/anilhaVideo.js'

const W = 720, H = 1280, FPS = 10, T = 220
/** Supino inclinado na imagem: braço 1 visível (sobe e desce 4 vezes); braço 0 tapado, com o cotovelo colado no ombro. */
function quadros() {
  return Array.from({ length: 160 }, (_, i) => {
    const t = i / FPS, sobe = (1 - Math.cos((2 * Math.PI * t) / 4)) / 2
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.7, z: 0, visibility: 0.6 }))
    const poe = (j, x, y) => { lm[j] = { x: x / W, y: y / H, z: 0, visibility: 0.6 } }
    poe(12, 380, 850); poe(24, 230, 1010); poe(14, 250, 900 - 60 * sobe); poe(16, 250, 780 - 160 * sobe); poe(18, 250, 760 - 160 * sobe); poe(20, 250, 760 - 160 * sobe)
    poe(11, 540, 900); poe(23, 390, 1060); poe(13, 560, 930); poe(15, 560, 840)
    return { t, W, H, lm }
  })
}
describe('supino com um braço à vista', () => {
  it('escolhe o braço que aparece, não o tapado', () => expect(bracoVisto(quadros())).toBe(1))
  it('mede só esse braço e conta o caminho dele', () => {
    const F = quadros()
    expect(preparaBraco(F)).toMatchObject({ s: 1 })
    expect(Math.max(...F.map((f) => Math.abs(f.braco.ante)))).toBeLessThan(5)
    expect(F[20].braco.u).toBeGreaterThan(0.9)
    expect(F[40].braco.u).toBeLessThan(0.1)
    expect(F[20].lm[13].visibility).toBe(0)
  })
  it('segue o halter mesmo com leituras da mão erradas', () => {
    const w = 180, h = 320, N = 60, certo = (i) => ({ x: 70, y: 150 + Math.round(30 * Math.sin(i / 6)) })
    const cz = Array.from({ length: N }, (_, i) => {
      const g = new Uint8Array(w * h), c = certo(i)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = 60 + ((x * 7 + y * 13) % 23)
      for (let y = -25; y <= 25; y++) for (const s of [-1, 1]) for (let x = 12; x <= 24; x++) g[(c.y + y) * w + c.x + s * x] = 10 + (x % 4) * 12
      for (let y = -5; y <= 45; y++) for (let x = -5; x <= 5; x++) g[(c.y + y) * w + c.x + x] = 190 + ((x * x + y) % 9)
      return g
    })
    const q = segueMao(cz, w, h, cz.map((_, i) => ({ t: i / FPS })), cz.map((_, i) => { const c = certo(i); return i % 5 === 0 ? { x: 130, y: 220 } : { x: c.x, y: c.y + 6 } }), 54)
    expect(q).not.toBeNull()
    const erro = q.map((p, i) => (p ? Math.hypot(p.x - certo(i).x, p.y - certo(i).y) : 99))
    expect(erro.filter((e) => e < 6).length).toBeGreaterThan(N * 0.9)
  })
})

describe('remada unilateral e agachamento com ajudante', () => {
  it('acha o braço que puxa', () => {
    const F = quadros().map((f, i) => { const u = Math.sin(i / 6); f.lm[15] = { ...f.lm[15], x: 0.4 + 0.12 * u }; f.lm[16] = { ...f.lm[16], x: 0.35, y: 0.6 }; return f })
    expect(bracoQueTrabalha(F)).toBe(0)
  })
  it('perna parada no meio da canela volta para o pé', () => {
    const F = quadros().map((f, i) => { for (const s of [0, 1]) { f.lm[25 + s] = { x: 0.5, y: 0.75, visibility: 0.9 }; for (const j of [27, 29, 31]) f.lm[j + s] = { x: 0.5, y: i % 4 ? 0.9 : 0.8, visibility: 0.9 } } return f })
    firmaPernas(F, 230)
    expect(Math.min(...F.map((f) => f.lm[27].y))).toBeCloseTo(0.9, 5)
  })
  it('conta pela altura do ombro, sem o quadril', () => {
    const F = Array.from({ length: 80 }, (_, i) => { const y = 400 + (i > 20 && i < 45 ? 150 * Math.sin(((i - 20) / 25) * Math.PI) : 0), lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.8, visibility: 1 })); return { t: i / 10, W, H, lm, pega: { x: 300, y } } })
    sinalAltura(F)
    expect(F[5].sigF).toBeGreaterThan(160); expect(F[32].sigF).toBeLessThan(140); expect(F[70].sigF).toBeGreaterThan(160)
  })
})
