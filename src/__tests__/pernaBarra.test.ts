import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS da página de análise de técnica (sem tipos)
import { Perna } from '../../public/analise-tecnica/perna.js'

const W = 600, H = 960, w = 200, h = 320, DT = 1 / 15
type Pt = { x: number; y: number; visibility: number }
/** Aluno inventado, de lado, virado para a direita: 1,5 s em pé e depois agachado para pegar a barra. */
function quadro(t: number, o: { barra: number; perde?: boolean; anilha?: boolean }) {
  const em = t < 1.5, lm: Pt[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }))
  const p = (i: number, x: number, y: number, v = 0.95) => { for (const k of [i, i + 1]) lm[k] = { x: x / W, y: y / H, visibility: v } }
  const desce = em ? 0 : Math.min(1, (t - 1.5) / 1)
  const by = 500 + 230 * desce, bx = 320 + o.barra * desce
  if (em) { p(11, 300, 340); p(23, 290, 540); p(25, 300, 670) } else { p(11, 380, 480); p(23, 230, 600); p(25, 330, 672) }
  p(27, 290, 800); p(29, 270, 820); p(31, 350, 825)
  if (!em && o.perde) { p(27, 180, 720, 0.5); p(29, 170, 740, 0.5); p(31, 200, 750, 0.5) } // chute do modelo com a canela tapada
  p(13, bx, by - 120); p(15, bx, by - 15); p(17, bx, by); p(19, bx, by)
  const g = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.hypot(x - bx / 3, y - by / 3)
    g[y * w + x] = o.anilha && d < 26 ? (d < 4 ? 210 : d < 14 ? 45 : d < 16 ? 110 : 30) : 150 + ((x * 7 + y * 13) % 17)
  }
  return { F: { t, W, H, lm, wl: null } as { t: number; W: number; H: number; lm: Pt[]; wl: null; barra?: { x: number; d: number | null; anilha: boolean } }, g }
}
function roda(o: { barra: number; perde?: boolean; anilha?: boolean }) {
  const p = new Perna(); let F = quadro(0, o).F
  for (let t = 0; t < 4; t += DT) { const q = quadro(t, o); F = p.push(q.F, q.g, w, h, 1) }
  return F
}

describe('stiff e terras: pé firme e distância da barra', () => {
  it('canela tapada: o tornozelo fica onde o pé está, não onde o modelo chutou', () => {
    const F = roda({ barra: 20, perde: true })
    expect(Math.abs(F.lm[28].x * W - 290)).toBeLessThan(5)
    expect(Math.abs(F.lm[28].y * H - 800)).toBeLessThan(5)
    expect(F.lm[30].visibility).toBeLessThan(0.5) // calcanhar tapado não é avaliado
  })
  it('separa barra rente de barra afastada', () => {
    expect(roda({ barra: 20, perde: true }).barra!.d!).toBeLessThan(0.2)
    expect(roda({ barra: 75, perde: true }).barra!.d!).toBeGreaterThan(0.32)
  })
  it('com anilha à vista, mede pelo centro dela', () => {
    const F = roda({ barra: 20, perde: true, anilha: true })
    expect(F.barra!.anilha).toBe(true)
    expect(Math.abs(F.barra!.x - 340)).toBeLessThan(12)
  })
  it('sem ter visto o aluno em pé, não inventa distância', () => {
    const p = new Perna(); let F = quadro(2, { barra: 20 }).F
    for (let t = 2; t < 4; t += DT) { const q = quadro(t, { barra: 20, perde: true }); F = p.push(q.F, q.g, w, h, 1) }
    expect(F.barra).toBeUndefined()
  })
})
