import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS da página de análise de técnica (sem tipos)
import { Perna } from '../../public/analise-tecnica/perna.js'
// @ts-expect-error módulo JS sem tipos
import { anguloCamera, preparaVista, aplicaSaida, dicas } from '../../public/analise-tecnica/vista.js'
// @ts-expect-error módulo JS sem tipos
import { Session, getExercise, EXERCISES } from '../../public/analise-tecnica/engine.js'
// @ts-expect-error módulo JS sem tipos
import { Corretor } from '../../public/analise-tecnica/bank.js'

const W = 720, H = 1280, w = 180, h = 320, DT = 1 / 12, PX = 520 // px por metro
type P3 = [number, number, number] // frente, altura, lado (metros)
type Fr = { t: number; W: number; H: number; lm: { x: number; y: number; visibility: number }[]; wl: null; peso?: { x: number; y: number; anilha: boolean }; barra?: { d: number | null }; sigF?: number }
const mix = (a: number, b: number, u: number) => a + (b - a) * u
/** Aluno inventado em 3D, visto com a câmera girada `ang` graus. u: 0 em pé, 1 embaixo. */
function quadro(t: number, u: number, ang: number, o: { deita?: number; longe?: number; joelho?: number; agacha?: boolean }) {
  const th = (ang * Math.PI) / 180, lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }))
  const pr = ([f, a, l]: P3) => ({ x: W / 2 + (f * Math.cos(th) + l * Math.sin(th)) * PX, y: 1150 - a * PX })
  const quad: P3 = o.agacha ? [mix(0, -0.35, u), mix(0.86, 0.44, u), 0] : [mix(0, -0.32, u), mix(0.86, 0.66, u), 0]
  const joe: P3 = o.agacha ? [mix(0.02, 0.14, u), mix(0.45, 0.42, u), 0] : [mix(0.02, 0.06, u), 0.45, 0]
  const inc = (o.agacha ? 0.7 * u : 1.05 * Math.min(1, u / 0.5)) + ((o.deita ?? 0) * Math.PI / 180) * Math.max(0, 1 - Math.abs(u - 0.75) / 0.25), omb: P3 = [quad[0] + 0.5 * Math.sin(inc), quad[1] + 0.5 * Math.cos(inc), 0]
  const by = o.agacha ? omb[1] : mix(0.8, 0.25, u)
  const canela = by < 0.45 ? 0.06 * (by - 0.05) / 0.4 : mix(joe[0], quad[0], (by - 0.45) / Math.max(0.05, quad[1] - 0.45))
  const barra = canela + (by < 0.45 ? 0.064 : mix(0.064, 0.112, Math.min(1, (by - 0.45) / 0.41))) + (o.longe ?? 0) * u
  const bx = o.agacha ? omb[0] : barra
  const poe = (i: number, p: P3, meia: number) => { for (const s of [0, 1]) { const q = pr([p[0], p[1], s ? meia : -meia]); lm[i + s] = { x: q.x / W, y: q.y / H, visibility: 0.95 } } }
  poe(11, omb, 0.19); poe(23, quad, 0.12); poe(25, joe, 0.13 * (1 - (o.joelho ?? 0) * u)); poe(27, [0, 0.05, 0], 0.13); poe(29, [-0.05, 0.02, 0], 0.13); poe(31, [0.17, 0.01, 0], 0.15)
  poe(13, [(omb[0] + bx) / 2, (omb[1] + by) / 2, 0], 0.22); for (const i of [15, 17, 19]) poe(i, [bx, by, 0], 0.22)
  // anilha a 60 cm do centro: círculo de lado, elipse na diagonal
  const c = pr([bx, by, 0.6]), k = w / W, g = new Uint8Array(w * h)
  const cosA = Math.max(0.1, Math.cos(th))
  const pinta = (G: Uint8Array, ww: number, esc: number) => { for (let y = 0; y < h; y++) for (let x = 0; x < ww; x++) { const d = Math.hypot((x / esc - c.x * k) / cosA, y - c.y * k); G[y * ww + x] = d < 28 ? (d < 4 ? 210 : d < 15 ? 45 : d < 17 ? 110 : 30) : 150 + ((x * 7 + y * 13) % 17) } }
  pinta(g, w, 1)
  return { F: { t, W, H, lm, wl: null } as Fr, g, c }
}
function video(ang: number, id: string, o: Parameters<typeof quadro>[3] = {}, reps = 3) {
  const p = new Perna(), cam = ang < 15 ? 'lado' : ang < 42 ? 'diagonal' : 'frente', Fs: Fr[] = [], cz: Uint8Array[] = [], cs: { x: number; y: number }[] = []
  p.zera(cam)
  const baixo = id === 'terra' // terra começa com a barra no chão
  for (let t = 0; t < 1.5 + reps * 3; t += DT) {
    const f = t < 1 ? 0 : ((t - 1) % 3) / 3, s = (1 - Math.cos(2 * Math.PI * f)) / 2
    const q = quadro(t, t < 1 || t > 1 + reps * 3 ? (baixo ? 1 : 0) : baixo ? 1 - s : s, ang, o)
    Fs.push(p.push(q.F, q.g, w, h, 1, id)); cz.push(q.g); cs.push(q.c)
  }
  const c = preparaVista(Fs, id, 1, cam === 'frente' ? null : cz, w, h), ex = getExercise(id)
  const op = { diag: c.vista === 'diagonal', frente: c.vista === 'frente' }, S = new Session(ex, { side: 1, ...op }), C = new Corretor(ex, op)
  for (const F of Fs) { S.push(F); C.push(F, S) }
  S.flush()
  return { Fs, cs, c, S, ids: [...new Set(C.log.map((l: { id: string }) => l.id))] }
}
const embaixo = (Fs: Fr[]) => Math.max(...Fs.map((F) => F.barra?.d ?? -9)) * 40

describe('ângulo da câmera', { timeout: 60000 }, () => {
  it('reconhece lado, diagonal e frente', () => {
    for (const [a, v] of [[0, 'lado'], [30, 'diagonal'], [85, 'frente']] as const) expect(anguloCamera(video(a, 'stiff').Fs).vista).toBe(v)
  })
  it('diagonal: segue o centro da anilha mesmo em elipse', () => {
    const { Fs, cs } = video(30, 'stiff'), n = Fs.length
    expect(Fs.filter((F) => F.peso?.anilha).length).toBeGreaterThan(0.9 * n)
    const er = Fs.map((F, i) => Math.hypot(F.peso!.x - cs[i].x, F.peso!.y - cs[i].y)).sort((a, b) => a - b)
    expect(er[Math.floor(0.9 * n)]).toBeLessThan(0.05 * PX)
  })
  it('diagonal: barra rente passa e barra 18 cm longe é erro, no stiff e no terra', () => {
    for (const id of ['stiff', 'terra']) {
      const ok = video(30, id), ruim = video(30, id, { longe: 0.18 })
      expect(ok.S.reps.length).toBe(3); expect(ok.ids).not.toContain('close')
      expect(ruim.ids).toContain('close')
      expect(embaixo(ruim.Fs) - embaixo(ok.Fs)).toBeGreaterThan(12)
    }
  })
  it('terra e sumô: tronco deitando na saída é erro em cada repetição; saída junta passa', () => {
    for (const id of ['terra', 'sumo']) for (const a of [0, 30]) {
      const m = (deita: number) => { const v = video(a, id === 'sumo' ? 'terra' : id, { deita }); return aplicaSaida(v.S.reps, v.Fs, 'terra', 1).map((x: { v: number }) => x.v > 8) }
      expect([id, a, m(0)]).toEqual([id, a, [false, false, false]]); expect([id, a, m(18)]).toEqual([id, a, [true, true, true]])
    }
  })
  it('de frente: conta e acusa só o que dá para ver de frente', () => {
    for (const [id, o] of [['terra', {}], ['stiff', {}], ['agachamento', { agacha: true }]] as const) {
      const v = video(90, id, o)
      expect([id, v.S.reps.length]).toEqual([id, 3]); expect(v.ids).toEqual([])
      expect(v.S.reps[1].checks.some((c: { id: string; measured: boolean }) => c.measured && c.id === 'centro')).toBe(true)
    }
    expect(video(90, 'agachamento', { agacha: true, joelho: 0.35 }).ids).toEqual(['knees'])
  })
  it('sumô: conta na diagonal e de frente', () => {
    for (const a of [30, 90]) { const v = video(a, 'terra', {}), id = 'sumo'; const c = preparaVista(v.Fs, id, 1), S = new Session(getExercise(id), { diag: c.vista === 'diagonal', frente: c.vista === 'frente' }); for (const F of v.Fs) S.push(F); S.flush(); expect([a, S.reps.length]).toEqual([a, 3]) }
  })
  it('dicas: no máximo 3 e nada quando está tudo certo', () => {
    const ex = getExercise('stiff'), rep = (n: number, ecc: number, ok = true) => ({ n, ecc, conT: 1, rom: 80, complete: true, checks: [{ id: 'close', measured: true, ok }] })
    expect(dicas([rep(1, 2), rep(2, 2), rep(3, 2)], ex)).toEqual([])
    const d = dicas([rep(1, 2.1), rep(2, 2, false), rep(3, 1.2, false)], ex)
    expect(d[0]).toContain('nas 2ª e 3ª'); expect(d[1]).toBe('Descida acelerou: 2,1 s na 1ª, 1,2 s na 3ª.')
  })
  it('página do aluno: a linha diz a forma correta, sem nome técnico; o relatório do treinador não muda', () => {
    const k = (ex: string, id: string) => getExercise(ex).checks.find((c: { id: string }) => c.id === id)
    expect(k('afundo', 'heel').certo).toBe('Calcanhar no chão'); expect(k('afundo', 'heel').label).toBe('Subida do calcanhar')
    expect(k('afundo', 'ecc').certo).toBe('Descida controlada'); expect(k('puxada', 'ecc').certo).toBe('Volta controlada')
    for (const e of EXERCISES) {
      const n = e.checks.map((c: { certo: string }) => c.certo)
      expect(new Set(n).size, e.id).toBe(n.length) // sem duas linhas com o mesmo nome
      for (const x of n) expect(x, e.id).not.toMatch(/excêntrica|oscilação|desvio|distância|variação|deslocamento|amplitude|flexão m|inclinação|subida do calcanhar/i)
    }
  })
  it('dicas: descida rápida desde a 1ª repetição, só para o treinador', () => {
    const rep = (n: number, ecc: number, solta = false) => ({ n, ecc, conT: 1, rom: 80, complete: true, solta, checks: [] })
    const d = (id: string, ...e: number[]) => dicas(e.map((v, i) => rep(i + 1, v)), getExercise(id))
    expect(d('agachamento', 0.6, 0.7, 0.5)).toEqual(['Descida rápida desde a 1ª repetição: média de 0,6 s. Referência: pelo menos 1 s.'])
    expect(d('puxada', 0.6, 0.7, 0.5)[0]).toContain('Volta rápida')
    for (const id of ['terra', 'sumo', 'pushpress']) expect(d(id, 0.5, 0.5, 0.5)).toEqual([])
    expect(d('stiff', 0.96, 0.97, 0.98)).toEqual([]) // aparece como 1,0 s
    expect(d('stiff', 1.2, 0.9, 0.9)).toEqual([]) // a 1ª foi controlada
    expect(d('stiff', 0.9, 1.2, 1.3)).toEqual([]) // só a 1ª foi rápida
    expect(d('stiff', 0.6, 0.6)).toEqual([]) // poucas repetições
    expect(d('stiff', 0.94, 0.5, 0.5)).toEqual(['Descida acelerou: 0,9 s na 1ª, 0,5 s na 3ª.']) // uma dica de descida só
    expect(dicas([rep(1, 0.6), rep(2, 0.6), rep(3, 0.3, true)], getExercise('elevacao'))).toEqual([]) // largou o peso na última
  })
})

describe('câmera na mão', () => {
  it('mede quanto a imagem escorregou e devolve zero com a câmera parada', async () => {
    // @ts-expect-error módulo JS sem tipos
    const { camera } = await import('../../public/analise-tecnica/anilhaVideo.js')
    const R = 400, mundo = new Uint8Array(R * R)
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
    for (let k = 0; k < 500; k++) { const x = Math.floor(rnd() * 380), y = Math.floor(rnd() * 380), c = Math.floor(rnd() * 255), a = 6 + Math.floor(rnd() * 14); for (let j = y; j < Math.min(R, y + a); j++) for (let i = x; i < Math.min(R, x + a); i++) mundo[j * R + i] = c }
    const foto = (ox: number, oy: number) => { const g = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = mundo[(y + oy) * R + x + ox]; return g }
    const t = Array.from({ length: 24 }, (_, i) => ({ t: i / 6 }))
    expect(camera(t.map(() => foto(20, 20)), w, h, t).anda).toBe(false)
    const c = camera(t.map((_, i) => foto(20 + i, 20 + i * 2)), w, h, t)
    expect(c.anda).toBe(true); expect(Math.abs(c.dx[23] + 23)).toBeLessThan(2); expect(Math.abs(c.dy[23] + 46)).toBeLessThan(2)
  }, 60000)
})
