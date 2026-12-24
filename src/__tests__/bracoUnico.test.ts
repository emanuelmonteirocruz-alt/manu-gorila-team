// @ts-nocheck
import { describe, expect, it } from 'vitest'
import { bracoVisto, preparaBraco } from '../../public/analise-tecnica/deitado.js'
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
