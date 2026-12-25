import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS sem tipos
import { suaviza, prumo, barraDeFrente } from '../../public/analise-tecnica/estavel.js'
// @ts-expect-error módulo JS sem tipos
import { preparaVista } from '../../public/analise-tecnica/vista.js'
// @ts-expect-error módulo JS sem tipos
import { Session, getExercise } from '../../public/analise-tecnica/engine.js'

const W = 1280, H = 720, w = 320, h = 180
type L = { x: number; y: number; visibility: number }
type P2 = { x: number; y: number }
type Fr = { t: number; W: number; H: number; lm: L[] | null; wl: null; peso?: P2; prumo?: { x: number }; cam?: P2; barraF?: { a: P2; b: P2 } }
const sorte = (s: number) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
/** Aluno inventado de frente no terra: 280 px por metro. torto: desnível real em metros de uma anilha à outra, no alto. */
function frente(o: { torto?: number; anilhas?: number; ruido?: number; dt?: number; escuro?: boolean }) {
  const PX = 280, cx = W / 2, chao = 660, r = sorte(3), g = () => (r() + r() + r() + r() - 2) * 1.73 * (o.ruido ?? 0)
  const Fs: Fr[] = [], cz: Uint8Array[] = [], real: { a: number; b: number }[] = [], fundo = new Uint8Array(w * h), q = sorte(9)
  for (let y = 0; y < h; y += 6) for (let x = 0; x < w; x += 8) { const v = (o.escuro ? 60 : 150) + q() * 60; for (let j = 0; j < 6; j++) for (let i = 0; i < 8; i++) fundo[(y + j) * w + x + i] = v }
  for (let t = 0; t < 10; t += o.dt ?? 1 / 12) {
    const u = t < 1 || t > 9.7 ? 0 : (1 - Math.cos((2 * Math.PI * (t - 1)) / 2.9)) / 2 // 0 no chão, 1 em pé
    const lm: L[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 })), by = 0.23 + 0.55 * u, tt = (o.torto ?? 0) * u
    // lado esquerdo do aluno (índice 0) aparece à direita na imagem
    const poe = (i: number, alt: number, meia: number, dz = 0) => { for (const s of [0, 1]) lm[i + s] = { x: (cx + (s ? -meia : meia) * PX + g()) / W, y: (chao - (alt + (s ? -dz : dz)) * PX + g()) / H, visibility: 0.95 } }
    poe(11, 0.95 + 0.45 * u, 0.19); poe(23, 0.55 + 0.35 * u, 0.12); poe(25, 0.45, 0.14); poe(27, 0.08, 0.14); poe(29, 0.04, 0.13); poe(31, 0.01, 0.17)
    for (const i of [15, 17, 19]) poe(i, by, 0.24, (tt / 2) * (0.24 / 0.75)); poe(13, 0.5 + 0.5 * u, 0.24)
    const im = fundo.slice(), k = w / W, ya = chao - (by + tt / 2) * PX, yb = chao - (by - tt / 2) * PX
    for (const [lado, y] of ([[1, ya], [-1, yb]] as const).slice(0, o.anilhas ?? 2)) {
      const x0 = Math.round((cx + lado * 0.75 * PX) * k)
      for (let Y = Math.round((y - 0.225 * PX) * k); Y < (y + 0.225 * PX) * k; Y++) for (let X = x0 - 5; X <= x0 + 5; X++) if (Y >= 0 && Y < h) im[Y * w + X] = 25
    }
    Fs.push({ t, W, H, lm, wl: null, peso: { x: 0, y: 0 } }); cz.push(im); real.push({ a: ya, b: yb })
  }
  return { Fs, cz, real }
}
const nivel = (o: Parameters<typeof frente>[0], semImagem = false) => {
  const v = frente(o), c = preparaVista(v.Fs, 'terra', 0, semImagem ? null : v.cz, w, h), S = new Session(getExercise('terra'), { side: 0, frente: true })
  for (const F of v.Fs) S.push(F)
  S.flush()
  return { ...v, c, reps: S.reps.length, ruins: S.reps.filter((r: { checks: { id: string; measured: boolean; ok: boolean }[] }) => r.checks.some((k) => k.id === 'level' && k.measured && !k.ok)).length }
}

describe('barra de frente pelas duas anilhas', { timeout: 60000 }, () => {
  it('acha a altura das duas anilhas, com erro menor que 2 cm', () => {
    for (const torto of [0, 0.12, 0.25]) {
      const { Fs, c, real } = nivel({ torto, ruido: 4 })
      expect(c.vista).toBe('frente'); expect([torto, c.anilhas]).toEqual([torto, true])
      const e = Fs.flatMap((F, i) => [Math.abs(F.barraF!.a.y - real[i].a), Math.abs(F.barraF!.b.y - real[i].b)]).sort((a, b) => a - b)
      expect(e[Math.floor(0.9 * e.length)]).toBeLessThan(0.02 * 280)
    }
  })
  it('barra reta passa mesmo com a mão tremendo; barra torta é erro nas 3 repetições', () => {
    const reta = nivel({ ruido: 6 }), torta = nivel({ torto: 0.3, ruido: 6 })
    expect([reta.reps, reta.ruins]).toEqual([3, 0]); expect([torta.reps, torta.ruins]).toEqual([3, 3])
  })
  it('sem as duas anilhas na imagem, continua pela mão', () => {
    for (const anilhas of [0, 1]) { const v = nivel({ anilhas, torto: 0.3 }); expect([anilhas, v.c.anilhas]).toEqual([anilhas, false]); expect(v.Fs.some((F) => F.barraF)).toBe(false); expect(v.ruins).toBe(3) }
    expect(nivel({ torto: 0.3 }, true).ruins).toBe(3)
  })
  it('nada se mexe: não inventa anilha', () => { const v = frente({}); for (const F of v.Fs) F.lm = v.Fs[0].lm; expect(barraDeFrente(v.Fs, v.cz, w, h)).toBe(false) })
})

describe('pontos firmes e linha do meio do pé', () => {
  const um = (f: (t: number) => number, dt: number, ruido = 0) => { const r = sorte(5), Fs: Fr[] = []; for (let t = 0; t < 6; t += dt) Fs.push({ t, W, H, wl: null, lm: Array.from({ length: 33 }, () => ({ x: 0.5, y: f(t) + ((r() + r() + r() + r() - 2) * 1.73 * ruido) / H, visibility: 0.9 })) }); return Fs }
  it('tira o tremor sem encurtar o movimento nem atrasar', () => {
    const f = (t: number) => 0.5 + 0.15 * Math.sin((2 * Math.PI * t) / 1.8)
    for (const dt of [1 / 10, 1 / 15, 1 / 30]) {
      const limpo = um(f, dt); suaviza(limpo)
      for (const F of limpo) expect(Math.abs(F.lm![23].y - f(F.t)) * H).toBeLessThan(1.5)
      const erro = (Fs: Fr[]) => Math.sqrt(Fs.reduce((a, F) => a + ((F.lm![23].y - f(F.t)) * H) ** 2, 0) / Fs.length)
      const a = um(f, dt, 6), antes = erro(a); suaviza(a); expect(erro(a)).toBeLessThan(0.8 * antes)
    }
  })
  it('quadro sem corpo continua sem corpo', () => { const v = um(() => 0.5, 1 / 12); v[10].lm = null; suaviza(v); expect(v[10].lm).toBeNull() })
  it('linha fica parada na série e some quando o aluno anda; na mão, acompanha a câmera', () => {
    const v = frente({ ruido: 4 }).Fs
    expect(prumo(v, 0, true)).toBe(true)
    expect(new Set(v.map((F) => F.prumo!.x)).size).toBe(1); expect(Math.abs(v[0].prumo!.x - W / 2)).toBeLessThan(4)
    const anda = frente({}).Fs; anda.slice(-20).forEach((F) => { F.lm = F.lm!.map((p) => ({ ...p, x: p.x + 0.25 })) })
    prumo(anda, 0, true); expect(anda.at(-1)!.prumo).toBeUndefined(); expect(anda[30].prumo).toBeDefined()
    const mao = frente({}).Fs; mao.forEach((F, i) => { F.cam = { x: i, y: 0 }; F.lm = F.lm!.map((p) => ({ ...p, x: p.x + i / W })) })
    prumo(mao, 0, true); expect(mao[50].prumo!.x - mao[0].prumo!.x).toBeCloseTo(50, 0)
  })
})
