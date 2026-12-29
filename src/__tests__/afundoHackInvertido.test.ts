// Afundo e hack invertido: contam pelo joelho e só acusam o que sai do padrão. Aluno inventado.
import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS sem tipos
import { Session, getExercise, pernaDaFrente } from '../../public/analise-tecnica/engine.js'

const G = Math.PI / 180
type P = [number, number]
const quadro = (t: number, pts: Record<number, P>) => {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.95 }))
  for (const [i, [x, y]] of Object.entries(pts)) lm[+i] = { x: x / 720, y: y / 1280, visibility: 0.95 }
  return { t, W: 720, H: 1280, lm, wl: null }
}
/** 6 repetições de 2,2 s. */
const ciclo = (t: number) => { const f = (t - 0.6) / 2.2; return t < 0.6 || f >= 6 ? { n: -1, u: 0, sobe: false } : { n: Math.floor(f), u: (1 - Math.cos((f % 1) * 2 * Math.PI)) / 2, sobe: f % 1 > 0.5 } }
const roda = (id: string, fr: ReturnType<typeof quadro>[], side: number) => { const s = new Session(getExercise(id), { side }); fr.forEach((F) => s.push(F)); s.flush(); return s.reps as { checks: { id: string; ok: boolean }[]; lineFails: { id: string }[] }[] }
const falhas = (r: ReturnType<typeof roda>) => r.map((x) => x.lineFails.map((c) => c.id).join('+'))

/** Afundo de lado, olhando para a direita, perna 1 na frente. fundo: 1 = coxa na paralela. */
function afundo({ fundo = 1, cai = 0, calc = 0, fps = 10, camera = 0 } = {}) {
  const out = []
  for (let i = 0; i <= 14.4 * fps; i++) {
    const t = i / fps, c = ciclo(t), u = c.u * fundo, dy = camera * Math.sin(t)
    const pe: P = [500, 1000 + dy], coxa = (35 + 55 * u) * G, can = (-22 + 40 * u) * G // da vertical
    const j: P = [pe[0] + 160 * Math.sin(can), pe[1] - 160 * Math.cos(can)], q: P = [j[0] - 160 * Math.sin(coxa), j[1] - 160 * Math.cos(coxa)]
    const tr = (4 + cai * c.u) * G, o: P = [q[0] + 190 * Math.sin(tr), q[1] - 190 * Math.cos(tr)], sobe = calc * 160 * c.u
    out.push(quadro(t, { 0: [o[0] + 40, o[1] - 60], 11: [o[0] - 8, o[1]], 12: [o[0] + 8, o[1]], 23: [q[0] - 4, q[1]], 24: [q[0] + 4, q[1]], 26: j, 28: pe, 30: [pe[0] - 20, pe[1] + 20 - sobe], 32: [pe[0] + 60, pe[1] + 25],
      25: [q[0] - 60, q[1] + 140], 27: [pe[0] - 330, pe[1] - 20], 29: [pe[0] - 340, pe[1] - 30], 31: [pe[0] - 300, pe[1] + 10] }))
  }
  return out
}
/** Hack invertido: tronco já inclinado; deita = graus a mais no meio da subida, só nas repetições de `em`. */
function hack({ deita = 0, em = [0, 1, 2, 3, 4, 5], fps = 10 } = {}) {
  const out = []
  for (let i = 0; i <= 14.4 * fps; i++) {
    const t = i / fps, c = ciclo(t), k = (165 - 68 * c.u) * G, can = 24 * G, pe: P = [500, 1000]
    const j: P = [pe[0] - 160 * Math.sin(can), pe[1] - 160 * Math.cos(can)], a = Math.PI - k - can, q: P = [j[0] + 160 * Math.sin(a), j[1] - 160 * Math.cos(a)]
    const extra = c.sobe && em.includes(c.n) ? deita * Math.sin(Math.PI * Math.min(1, (1 - c.u) / 0.9)) : 0
    const tr = (36 + 18 * Math.min(1, c.u * 1.6) + extra) * G, o: P = [q[0] - 190 * Math.sin(tr), q[1] - 190 * Math.cos(tr)]
    out.push(quadro(t, { 0: [o[0] - 40, o[1] - 40], 11: [o[0] - 8, o[1]], 12: [o[0] + 8, o[1]], 23: q, 24: q, 25: j, 26: j, 27: pe, 28: pe, 29: [pe[0] + 20, pe[1] + 20], 30: [pe[0] + 20, pe[1] + 20], 31: [pe[0] - 50, pe[1] + 30], 32: [pe[0] - 50, pe[1] + 30] }))
  }
  return out
}

for (const fps of [10, 30]) describe(`afundo a ${fps}/s`, () => {
  it('acha a perna da frente e conta tudo sem acusar nada, mesmo com a câmera na mão', () => {
    expect(pernaDaFrente(afundo({ fps }))).toBe(1)
    expect(falhas(roda('afundo', afundo({ fps, camera: 60 }), 1))).toEqual(['', '', '', '', '', ''])
  })
  it('repetição curta conta e pede para descer mais', () => expect(falhas(roda('afundo', afundo({ fps, fundo: 0.5 }), 1))).toEqual(Array(6).fill('depth')))
  it('tronco caindo e calcanhar subindo', () => {
    expect(falhas(roda('afundo', afundo({ fps, cai: 28 }), 1))[2]).toBe('trunk')
    expect(falhas(roda('afundo', afundo({ fps, calc: 0.3 }), 1))[2]).toBe('heel')
  })
})
for (const fps of [10, 30]) describe(`hack invertido a ${fps}/s`, () => {
  it('tronco inclinado da máquina não é erro', () => expect(falhas(roda('hackinv', hack({ fps }), 0))).toEqual(['', '', '', '', '', '']))
  it('acusa quando o tronco deita na subida em 2 de 3 repetições', () => expect(falhas(roda('hackinv', hack({ fps, deita: 14, em: [2, 4] }), 0))).toEqual(['', '', 'quadril', '', 'quadril', '']))
  it('uma repetição sozinha não acusa', () => expect(falhas(roda('hackinv', hack({ fps, deita: 14, em: [3] }), 0))).toEqual(['', '', '', '', '', '']))
})
