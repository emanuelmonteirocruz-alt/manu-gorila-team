// Firmeza dos pontos no supino: suaviza, segura e descarta ponto que pula para a barra, a anilha ou o pescoço.
// Sem DOM: testável em Node. O MediaPipe só suaviza sozinho quando procura 1 pessoa; o app procura até 3.

const PAI = { 13: 11, 14: 12, 15: 13, 16: 14 } // cotovelo ← ombro, punho ← cotovelo
const ORDEM = [11, 12, 23, 24, 13, 14, 15, 16]
const RAZAO = { 13: 0.65, 14: 0.65, 15: 0.51, 16: 0.51 } // braço e antebraço em relação ao tronco (Winter), até aprender os do aluno
const VIS = 0.5 // abaixo disso o ponto não vale
export const SEGURO = 0.45 // ponto segurado: aparece no desenho, mas não entra nas contas (que pedem 0,5)
const SEGURA_S = 0.35 // tempo máximo segurando a última posição boa
const VOLTA_S = 0.2 // posição nova distante só vale se ficar firme por esse tempo
const ABAIXO = { 13: 0.5, 14: 0.5, 15: 0.25, 16: 0.25 } // deitado, cotovelo e punho não ficam pendurados abaixo do ombro (em troncos)
const VEL = 3, FOLGA = 0.15 // deslocamento aceito entre quadros, em troncos: folga + velocidade × tempo

const med = (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] }
const p80 = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length * 0.8)]
const guarda = (l, x, n) => { l.push(x); if (l.length > n) l.shift() }

/** Filtro 1€: firme com o ponto parado, quase sem atraso com ele em movimento. */
class Euro {
  constructor(min = 1.5, beta = 4) { this.min = min; this.beta = beta; this.x = null; this.dx = 0 }
  push(x, dt) {
    if (this.x == null || !(dt > 0)) return (this.x ??= x)
    const a = (fc) => 1 / (1 + 1 / (2 * Math.PI * fc * dt))
    this.dx += a(1.5) * ((x - this.x) / dt - this.dx)
    this.x += a(this.min + this.beta * Math.abs(this.dx)) * (x - this.x)
    return this.x
  }
}

export class Firmeza {
  constructor() { this.zera() }
  zera() { this.t = null; this.p = {}; this.tam = {}; this.troncos = [] }

  /** Recebe os 33 pontos (2D normalizado e 3D em metros) e devolve cópias firmes. */
  push(lm, wl, t, W, H) {
    if (this.t != null && (t < this.t - 1e-6 || t - this.t > 0.6)) this.zera() // voltou o vídeo ou ficou muito tempo sem ver
    if (!lm) return { lm, wl }
    const dt = this.t == null ? 0 : t - this.t
    this.t = t
    const px = (i) => ({ x: lm[i].x * W, y: lm[i].y * H })
    for (const [o, q] of [[11, 23], [12, 24]]) {
      if ((lm[o].visibility ?? 0) >= VIS && (lm[q].visibility ?? 0) >= VIS) { const a = px(o), b = px(q); guarda(this.troncos, Math.hypot(a.x - b.x, a.y - b.y), 90) }
    }
    const T = this.troncos.length ? med(this.troncos) : 0
    if (!T) return { lm, wl }
    const L = lm.slice(), G = wl ? wl.slice() : null
    for (const i of ORDEM) {
      const s = (this.p[i] ??= { ok: null, tOk: 0, cand: null, fx: new Euro(), fy: new Euro(), g: [new Euro(), new Euro(), new Euro()], wl: null })
      const cru = px(i), pai = PAI[i], base = pai != null ? this.p[pai]?.ok : null
      let bom = (lm[i].visibility ?? 0) >= VIS
      // tamanho do osso: maior do que o braço do aluno = o ponto foi parar na barra ou na anilha
      const d = base ? Math.hypot(cru.x - base.x, cru.y - base.y) : null
      if (bom && d != null) {
        const l = this.tam[i] ?? []
        // embaixo o braço encurta na imagem (cotovelo aberto): o limite vem dos quadros em que ele aparece mais comprido
        const teto = 1.8 * RAZAO[i] * T, piso = 1.15 * RAZAO[i] * T
        if (d > (l.length >= 12 ? Math.min(teto, Math.max(piso, 1.25 * p80(l))) : teto)) bom = false
      }
      const omb = pai != null ? this.p[i % 2 ? 11 : 12]?.ok : null
      if (bom && omb && cru.y - omb.y > ABAIXO[i] * T) bom = false // foi parar na perna, no banco ou no chão
      // salto: posição distante só vale depois de ficar firme lá
      let entrou = false
      if (bom && s.ok) {
        const lim = (FOLGA + VEL * dt) * T
        const ref = this.leva(s, base)
        if (Math.hypot(cru.x - ref.x, cru.y - ref.y) > lim) {
          const c = s.cand
          s.cand = c && Math.hypot(cru.x - c.x, cru.y - c.y) <= lim ? { ...cru, t0: c.t0 } : { ...cru, t0: t }
          if (t - s.cand.t0 >= VOLTA_S) entrou = true; else bom = false
        } else s.cand = null
      } else if (!bom) s.cand = null
      if (bom) {
        if (entrou || !s.ok || t - s.tOk > SEGURA_S) { s.fx = new Euro(); s.fy = new Euro(); s.g = [new Euro(), new Euro(), new Euro()]; s.cand = null; s.tF = null; s.T = T }
        const dF = s.tF == null ? 0 : t - s.tF
        s.ok = { x: s.fx.push(cru.x / s.T, dF) * s.T, y: s.fy.push(cru.y / s.T, dF) * s.T }
        s.tF = t; s.tOk = t; s.pai = base ? { ...base } : null
        if (G) { const g = wl[i]; s.wl = { ...g, x: s.g[0].push(g.x * 2, dF) / 2, y: s.g[1].push(g.y * 2, dF) / 2, z: s.g[2].push((g.z ?? 0) * 2, dF) / 2 }; G[i] = s.wl }
        if (d != null) guarda((this.tam[i] ??= []), d, 150)
        L[i] = { ...lm[i], x: s.ok.x / W, y: s.ok.y / H }
      } else if (s.ok && t - s.tOk <= SEGURA_S) {
        const h = this.leva(s, base)
        s.ok = h; s.pai = base ? { ...base } : null
        L[i] = { ...lm[i], x: h.x / W, y: h.y / H, visibility: SEGURO }
        if (G && s.wl) G[i] = s.wl
      } else L[i] = { ...lm[i], visibility: 0 }
    }
    return { lm: L, wl: G }
  }
  /** Última posição boa, acompanhando a articulação de cima. */
  leva(s, base) { return base && s.pai ? { x: s.ok.x + base.x - s.pai.x, y: s.ok.y + base.y - s.pai.y } : { x: s.ok.x, y: s.ok.y } }
}
