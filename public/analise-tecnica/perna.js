// Stiff e terras: pé firme e distância da barra até a frente da canela. Sem DOM: testável em Node.
// Embaixo, o braço (e na academia a anilha) tapa a canela e o modelo chuta o tornozelo. O pé não sai do lugar durante a repetição:
// a posição vem de quando o aluno está em pé, com a perna à vista.
import { Anilha } from './anilha.js'

export const COM_BARRA = ['stiff', 'terra', 'sumo']
/** Exercícios em que o peso é marcado e seguido no vídeo. */
export const COM_PESO = [...COM_BARRA, 'agachamento', 'remada']
const SHIN_M = 0.4 // canela em metros (só para pôr o tornozelo no 3D)
const med = (v) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1] }

export class Perna {
  constructor() { this.zera() }
  /** vista: ângulo da câmera; fx: quanto a imagem em cinza foi esticada na horizontal (na diagonal a anilha vira elipse; esticada, volta a ser círculo). */
  zera(vista = 'lado', fx = 1) { this.vista = vista; this.fx = fx; this.t = null; this.dm = []; this.dmId = null; this.certa = null; this.l = [{ em: [], an: null }, { em: [], an: null }]; this.a = new Anilha() }

  /** F: quadro; g: cinza w×h (null sem imagem); lado: perna da câmera. Corrige os pontos e preenche F.barra = { x, y, frente, d } (d em canelas). */
  push(F, g, w, h, lado, id = 'terra', guarda = false) {
    const t = F.t
    if (this.t != null && (t < this.t || t - this.t > 1)) this.zera(this.vista, this.fx)
    this.t = t
    if (guarda && g) F.cz = { g, w, h }
    if (!F.lm) return F
    const lm = (F.lm = F.lm.slice()), wl = (F.wl = F.wl ? F.wl.slice() : null)
    const P = (i) => ({ x: lm[i].x * F.W, y: lm[i].y * F.H }), V = (i) => lm[i].visibility ?? 0
    if (this.vista === 'frente') {
      // de frente a barra é a linha entre as mãos (no agachamento, entre os ombros)
      const [a, b] = id === 'agachamento' ? [11, 12] : [15, 16]
      if (Math.min(V(a), V(b)) >= 0.5) { const p = P(a), q = P(b); F.peso = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, anilha: false } }
      return F
    }
    if (COM_BARRA.includes(id)) for (const s of [0, 1]) this.pe(F, lm, wl, P, V, s, t)
    this.barra(F, g, w, h, P, V, lado, t, id)
    return F
  }

  pe(F, lm, wl, P, V, s, t) {
    const L = this.l[s], [om, qu, jo, to, ca, po] = [11, 23, 25, 27, 29, 31].map((i) => i + s)
    if (Math.min(V(om), V(qu)) < 0.5) return
    const o = P(om), q = P(qu), j = P(jo), a = P(to)
    const emPe = q.y - o.y > 3 * Math.abs(q.x - o.x) && a.y > j.y && j.y > q.y
    if (emPe && V(to) >= 0.7 && V(jo) >= 0.7) {
      L.em.push({ t, a, c: P(ca), f: P(po), can: Math.hypot(a.x - j.x, a.y - j.y) })
      while (L.em[0].t < t - 1) L.em.shift()
      const m = (k, e) => med(L.em.map((x) => x[k][e])), can = med(L.em.map((x) => x.can))
      const xs = L.em.map((x) => x.a.x)
      if (L.em.length >= 4 && Math.max(...xs) - Math.min(...xs) < 0.15 * can) L.an = { a: { x: m('a', 'x'), y: m('a', 'y') }, c: { x: m('c', 'x'), y: m('c', 'y') }, f: { x: m('f', 'x'), y: m('f', 'y') }, can, firme: t - L.em[0].t >= 0.45 } // parado em pé quase meio segundo: serve para medir a barra
      L.longe = null
      return
    }
    L.em = []
    const n = L.an
    if (!n) return
    const d = Math.hypot(a.x - n.a.x, a.y - n.a.y) / n.can
    // tornozelo bem visível e longe do apoio por 0,4 s: o aluno andou; esquece a posição antiga
    if (V(to) >= 0.85 && d > 0.5) { L.longe ??= t; if (t - L.longe > 0.4) { L.an = null; return } } else L.longe = null
    // perto do apoio vale a leitura; quanto mais longe ou menos nítido, mais vale o apoio
    const k = V(to) < 0.6 ? 0 : Math.max(0, Math.min(1, (0.25 - d) / 0.15))
    const mix = (i, b, v) => { const p = P(i); lm[i] = { ...lm[i], x: (b.x + (p.x - b.x) * k) / F.W, y: (b.y + (p.y - b.y) * k) / F.H, visibility: v } }
    const fraco = k < 1
    if (fraco) {
      mix(to, n.a, Math.max(0.9, V(to)))
      mix(ca, n.c, 0.45); mix(po, n.f, 0.9) // calcanhar segurado aparece, mas não é avaliado
    }
    // a canela não estica: joelho lido no antebraço volta para o lugar
    const A = P(to), J = P(jo), c = Math.hypot(J.x - A.x, J.y - A.y), torto = c > 1.08 * n.can
    if (torto) lm[jo] = { ...lm[jo], x: (A.x + ((J.x - A.x) * 1.08 * n.can) / c) / F.W, y: (A.y + ((J.y - A.y) * 1.08 * n.can) / c) / F.H }
    if (wl && (fraco || torto)) {
      const e = SHIN_M / n.can, K = P(jo), Q = P(qu), de = (i, b, p, r) => { wl[i] = { ...wl[i], x: b.x + (p.x - r.x) * e, y: b.y + (p.y - r.y) * e, z: b.z ?? 0 } }
      if (torto) de(jo, wl[qu], K, Q)
      de(to, wl[jo], P(to), K); de(ca, wl[to], P(ca), P(to)); de(po, wl[to], P(po), P(to))
    }
  }

  /** Centro da anilha (ou da mão, sem anilha à vista) e distância até a frente da canela, na altura da barra. */
  barra(F, g, w, h, P, V, s, t, id) {
    const n = this.l[s].an, k = F.H / h, kx = F.W / w, [om, qu, jo, to, pu] = [11, 23, 25, 27, 15].map((i) => i + s)
    const vis = V(pu) >= 0.5, a = P(17 + s), b = P(19 + s), o = P(om), q = P(qu), T = Math.hypot(o.x - q.x, o.y - q.y)
    // agachamento: a barra anda com o ombro (a mão some atrás da anilha)
    const mao = id === 'agachamento' ? (V(om) >= 0.5 ? o : null) : vis ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null
    let an = null
    if (g && V(om) >= 0.5 && V(qu) >= 0.5) {
      const e = (p) => ({ x: p.x / kx, y: p.y / k })
      an = this.a.push(g, w, h, t, e(o), e(q), mao ? e(mao) : null)
      if (an) an = { x: an.x * kx, y: an.y * k, cob: an.cob, id: an.id }
      // só é anilha se for um círculo quase inteiro e andar grudada na mão; senão vale a mão
      if (an && mao) {
        if (an.id !== this.dmId) { this.dm = []; this.dmId = an.id }
        this.dm.push({ t, x: an.x - mao.x, y: an.y - mao.y, my: mao.y }); while (this.dm[0].t < t - 2.5) this.dm.shift()
        const fx = (e) => { const v = this.dm.map((p) => p[e]).sort((a, b) => a - b), c = Math.floor(v.length * 0.1); return v[v.length - 1 - c] - v[c] }
        const junto = this.dm.length >= 6 && fx('x') <= 0.14 * T && fx('y') <= 0.18 * T
        if (junto && an.cob >= 0.8 && fx('my') >= 0.25 * T) this.certa = an.id
        if (!junto || this.certa !== an.id) an = null
      } else if (an && !this.dm.length) an = null
    }
    const B = an ?? mao
    if (B) F.peso = { x: B.x, y: B.y, anilha: !!an, mx: mao?.x ?? null, my: mao?.y ?? null }
    if (!COM_BARRA.includes(id)) return
    if (!B || !n?.firme || V(jo) < 0.5 || V(qu) < 0.5) return
    const J = P(jo), A = P(to), dir = Math.sign(n.f.x - n.c.x) || 1
    const [c, d] = B.y < J.y ? [q, J] : [J, A], u = Math.max(0, Math.min(1, (B.y - c.y) / (d.y - c.y || 1)))
    const grosso = (0.16 + (B.y < J.y ? 0.12 * (1 - u) : 0)) * n.can // do osso até a frente da perna
    const frente = c.x + (d.x - c.x) * u + dir * grosso
    // só com o tronco inclinado: em pé a barra encosta na coxa e não há o que corrigir
    F.barra = { x: B.x, y: B.y, frente, anilha: !!an, d: Math.abs(o.x - q.x) > 0.5 * T ? ((B.x - frente) * dir) / n.can : null }
  }
}
