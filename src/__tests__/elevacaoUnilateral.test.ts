// Elevação lateral unilateral no cross: conta só o braço que sobe e acusa altura, mão e cotovelo.
import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS sem tipos
import { Session, getExercise } from '../../public/analise-tecnica/engine.js'
// @ts-expect-error módulo JS sem tipos
import { bracoQueSobe } from '../../public/analise-tecnica/deitado.js'

const G = Math.PI / 180
type Op = { topo?: number; mao?: number; dobra?: number; lado?: 0 | 1; outro?: 'torre' | 'junto' | 'solto'; fps?: number }
/** Aluno inventado: tronco de 200 px, 4 repetições de 3 s. topo = graus do braço em relação à horizontal; mao = graus do antebraço; dobra = cotovelo dobrando no caminho. */
function serie({ topo = 0, mao = 5, dobra = 0, lado = 0, outro = 'torre', fps = 10 }: Op = {}) {
  const out = []
  for (let i = 0; i <= 13 * fps; i++) {
    const t = i / fps, u = t < 1 ? 0 : (1 - Math.cos(((t - 1) / 3) * 2 * Math.PI)) / 2
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.95 }))
    const P = (j: number, x: number, y: number) => { lm[j] = { x: x / 720, y: y / 1280, visibility: 0.95 } }
    const braco = (s: number, a: number, f: number) => {
      const d = s === 0 ? 1 : -1, ox = 360 + d * 65, oy = 500, cx = ox + d * 100 * Math.cos(a * G), cy = oy - 100 * Math.sin(a * G)
      P(11 + s, ox, oy); P(13 + s, cx, cy); P(15 + s, cx + d * 90 * Math.cos(f * G), cy - 90 * Math.sin(f * G)); P(23 + s, 360 + d * 40, 700)
    }
    const a = -85 + (topo + 85) * u, f = -85 + (mao + 85) * u - dobra * Math.sin(Math.PI * u)
    braco(lado, a, f)
    if (outro === 'junto') braco(1 - lado, a, f); else braco(1 - lado, outro === 'torre' ? -5 : -85, outro === 'torre' ? 5 : -85)
    out.push({ t, W: 720, H: 1280, lm, wl: null })
  }
  return out
}
const roda = (fr: ReturnType<typeof serie>) => { const s = new Session(getExercise('elevacaouni'), { side: bracoQueSobe(fr) }); fr.forEach((F) => s.push(F)); s.flush(); return s.reps }
const falhas = (fr: ReturnType<typeof serie>) => roda(fr).map((r: { lineFails: { id: string }[] }) => r.lineFails.map((c) => c.id).join('+'))

describe('elevação lateral unilateral', () => {
  for (const fps of [10, 30]) for (const lado of [0, 1] as const) {
    it(`conta 4 repetições certas do braço ${lado} a ${fps}/s`, () => expect(falhas(serie({ lado, fps }))).toEqual(['', '', '', '']))
    it(`acusa cotovelo alto, mão alta, amplitude curta e cotovelo dobrado (braço ${lado}, ${fps}/s)`, () => {
      expect(falhas(serie({ lado, fps, topo: 20, mao: 15 }))[1]).toBe('cap')
      expect(falhas(serie({ lado, fps, mao: 40 }))[1]).toBe('mao')
      expect(falhas(serie({ lado, fps, topo: -22, mao: -20 }))[1]).toBe('height')
      expect(falhas(serie({ lado, fps, dobra: 90 }))[1]).toContain('alavanca')
    })
  }
  it('só troca sozinho quando o outro braço está apoiado e parado', () => {
    expect(bracoQueSobe(serie({ lado: 1 }), true)).toBe(1)
    expect(bracoQueSobe(serie({ outro: 'junto' }), true)).toBeNull()
    expect(bracoQueSobe(serie({ outro: 'solto' }), true)).toBeNull()
  })
  it('de 100° a 104° é perto do limite, não erro; acima disso é erro', () => {
    expect(falhas(serie({ topo: 13, mao: 10 }))[1]).toBe('')
    expect(falhas(serie({ topo: 18, mao: 10 }))[1]).toBe('cap')
  })
})

describe('elevação lateral com os dois braços', () => {
  const conta = (fr: ReturnType<typeof serie>) => { const s = new Session(getExercise('elevacao'), {}); fr.forEach((F) => s.push(F)); s.flush(); return s }
  for (const fps of [10, 30]) {
    it(`subida curta conta, com ajuste de altura (${fps}/s)`, () => {
      const s = conta(serie({ outro: 'junto', topo: -32, mao: -30, fps }))
      expect(s.count).toBe(4)
      expect(s.reps[1].lineFails.map((c: { id: string }) => c.id)).toEqual(['height'])
    })
    it(`a última conta mesmo largando o peso na descida (${fps}/s)`, () => {
      // corta no meio da última descida e inclina o corpo para a frente, sem o braço voltar ao começo
      const fr = serie({ outro: 'junto', fps }).filter((F) => F.t <= 12.4), z = fr[fr.length - 1]
      for (let i = 1; i <= fps; i++) fr.push({ ...z, t: 12.4 + i / fps, lm: z.lm.map((p, j) => (j >= 11 && j <= 16 ? { ...p, x: p.x + 0.25 * (i / fps), y: p.y + 0.12 * (i / fps) } : p)) })
      expect(conta(fr).count).toBe(4)
    })
  }
})
