// Segue a anilha (a parte da barra que a câmera sempre vê) mesmo com a mão ou a canela tapada.
// Sem DOM: recebe a imagem pequena em cinza. Acha círculos perto da mão, segue cada um e fica com o que sobe e desce como repetição.

const RMIN = 0.26, RMAX = 0.62 // raio aceito, em troncos
const MOVE = 0.25 // a barra só é reconhecida depois de se mover isso na vertical (em troncos)
const K = 5

/** Círculos (votação pela direção da borda) até 1,5 tronco do ombro e não além do meio do tronco para o lado do quadril. */
export function circulos(g, w, h, omb, qua, n = K, mao = null, caixa = null) {
  const T = Math.hypot(omb.x - qua.x, omb.y - qua.y)
  if (T < 12) return []
  const ux = (qua.x - omb.x) / T, uy = (qua.y - omb.y) / T
  const r0 = Math.max(5, Math.round(RMIN * T)), r1 = Math.round(RMAX * T), nr = r1 - r0 + 1
  // com a mão dada (stiff, terra): a anilha está junto dela
  const cen = mao ?? omb, raio = mao ? 0.4 * T : 1.5 * T
  const vale = caixa ? (x, y) => Math.abs(x - mao.x) <= caixa.rx && Math.abs(y - mao.y) <= caixa.ry : mao ? (x, y) => Math.hypot(x - mao.x, y - mao.y) <= raio : (x, y) => { const dx = x - omb.x, dy = y - omb.y; const d = Math.hypot(dx, dy); return d <= 1.5 * T && d >= 0.45 * T && dx * ux + dy * uy <= 0.5 * T }
  const ac = new Float32Array(w * h), bordas = []
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x
    const gx = g[i + 1] - g[i - 1], gy = g[i + w] - g[i - w], m = Math.hypot(gx, gy)
    if (m < 28 || (caixa ? Math.abs(x - cen.x) > caixa.rx + r1 : Math.hypot(x - cen.x, y - cen.y) > raio + r1)) continue
    const nx = gx / m, ny = gy / m
    bordas.push(x, y, nx, ny)
    for (const s of [1, -1]) for (let r = r0; r <= r1; r++) {
      const cx = Math.round(x + s * r * nx), cy = Math.round(y + s * r * ny)
      if (cx > 1 && cy > 1 && cx < w - 2 && cy < h - 2) ac[cy * w + cx] += 1 / r
    }
  }
  const soma = (x, y) => { let v = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) v += ac[(y + j) * w + x + i]; return v }
  const cand = []
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) if (ac[y * w + x] > 0 && vale(x, y)) { const v = soma(x, y); if (v > 1.5) cand.push({ x, y, v }) }
  cand.sort((a, b) => b.v - a.v)
  // dos mais votados, fica quem tem borda na volta toda: anilha é um círculo inteiro; braço, rosto e banco, só pedaços
  const SET = 24, volta = new Uint8Array(SET * nr), ini = []
  for (const c of cand) {
    if (ini.length >= (caixa ? 60 : 24)) break
    if (!ini.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 0.1 * T)) ini.push(c)
  }
  const mede = (c) => {
    volta.fill(0)
    for (let k = 0; k < bordas.length; k += 4) {
      const dx = bordas[k] - c.x, dy = bordas[k + 1] - c.y, d = Math.hypot(dx, dy)
      if (d >= r0 && d < r1 + 0.5 && Math.abs(dx * bordas[k + 2] + dy * bordas[k + 3]) > 0.9 * d) volta[(Math.round(d) - r0) * SET + (Math.floor(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * SET) % SET)] = 1
    }
    c.v = 0; c.r = r0; c.cob = 0
    for (let q = 0; q < nr; q++) {
      let n = 0
      for (let j = 0; j < SET; j++) { let tem = 0; for (let e = -1; e <= 1; e++) if (q + e >= 0 && q + e < nr && volta[(q + e) * SET + j]) tem = 1; n += tem }
      const cob = n / SET, v = cob * Math.sqrt((q + r0) / T)
      if (cob >= 0.6 && v > c.v) { c.v = v; c.r = q + r0; c.cob = cob }
    }
    return c
  }
  ini.forEach(mede)
  // acerta o centro dos melhores: é dele que sai a distância da barra
  const passo = Math.max(1, Math.round(0.04 * T))
  for (const c of [...ini].sort((p, q) => q.v - p.v).slice(0, caixa ? 0 : 6)) {
    if (!c.v) continue
    for (let p = passo, voltas = 0; p >= 1 && voltas < 14; voltas++) {
      let m = c
      for (const [i, j] of [[p, 0], [-p, 0], [0, p], [0, -p], [p, p], [-p, -p], [p, -p], [-p, p]]) { const q = mede({ x: c.x + i, y: c.y + j }); if (q.v > m.v + 1e-6) m = q }
      if (m === c) { if (p === 1) break; p = Math.max(1, p >> 1) } else Object.assign(c, m)
    }
  }
  const out = []
  for (const c of ini.filter((q) => q.v > 0).sort((p, q) => q.v - p.v)) {
    if (out.length >= n) break
    if (!out.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 0.3 * T)) out.push(c)
  }
  return out
}

/** Um ponto seguido por comparação de imagem (média removida: aguenta mudança de luz). */
class Trilha {
  constructor(g, w, c, t) {
    this.x = c.x; this.y = c.y; this.r = c.r; this.v = c.v; this.cob = c.cob; this.vy = 0; this.vx = 0; this.ruim = 0; this.h = [{ t, x: c.x, y: c.y }]
    this.lado = Math.max(6, Math.min(16, Math.round(c.r * 0.9))); this.passo = this.lado > 9 ? 2 : 1
    this.molde = this.pega(g, w, Math.round(c.x), Math.round(c.y)); this.base = this.molde?.slice()
  }
  pega(g, w, cx, cy) {
    const H = g.length / w, L = this.lado, p = this.passo
    if (cx - L < 0 || cy - L < 0 || cx + L >= w || cy + L >= H) return null
    const o = []; let m = 0
    for (let y = -L; y <= L; y += p) for (let x = -L; x <= L; x += p) { const v = g[(cy + y) * w + cx + x]; o.push(v); m += v }
    m /= o.length
    let s = 0
    for (let i = 0; i < o.length; i++) { o[i] -= m; s += o[i] * o[i] }
    s = Math.sqrt(s) || 1
    for (let i = 0; i < o.length; i++) o[i] /= s
    return o
  }
  push(g, w, t, T) {
    if (!this.molde) return
    const dt = t - this.h.at(-1).t, jan = Math.max(3, Math.round(Math.min(0.5, 0.06 + 2.5 * dt) * T))
    let best = -2, bx = 0, by = 0
    const px = Math.round(this.x), py = Math.round(this.y), jx = Math.max(2, Math.round(jan * 0.6)), nota = {}
    const mede = (x, y) => {
      const k = `${x},${y}`
      if (nota[k] != null) return nota[k]
      const q = this.pega(g, w, x, y); let a = -1
      if (q) { a = 0; let b = 0; for (let i = 0; i < q.length; i++) { a += q[i] * this.molde[i]; b += q[i] * this.base[i] } a = 0.6 * a + 0.4 * b }
      return (nota[k] = a)
    }
    const testa = (x, y) => { const v = mede(x, y); if (v > best) { best = v; bx = x; by = y } }
    for (let y = py - jan; y <= py + jan; y += 2) for (let x = px - jx; x <= px + jx; x += 2) testa(x, y)
    for (const [cx, cy] of [[bx, by]]) for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) testa(x, y)
    this.nota = best
    if (best < 0.45) { this.ruim += dt; this.h.push({ t, x: this.x, y: this.y }); return }
    this.ruim = 0
    // meio pixel: parábola pelos vizinhos
    const sub = (a, b, c) => { const d = a - 2 * b + c; return d < -1e-6 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0 }
    this.x = bx + sub(mede(bx - 1, by), best, mede(bx + 1, by)); this.y = by + sub(mede(bx, by - 1), best, mede(bx, by + 1))
    if (best > 0.7) { const q = this.pega(g, w, bx, by); if (q) for (let i = 0; i < q.length; i++) this.molde[i] = 0.9 * this.molde[i] + 0.1 * q[i] }
    this.h.push({ t, x: this.x, y: this.y })
    while (this.h[0].t < t - 12) this.h.shift()
  }
  /** Quanto se moveu na vertical (sem os extremos de um quadro só). */
  curso(e = 'y', dur = 12) { const t0 = this.h.at(-1).t - dur, y = this.h.filter((p) => p.t >= t0).map((p) => p[e]).sort((a, b) => a - b), k = Math.min(2, Math.floor(y.length / 8)); return y[y.length - 1 - k] - y[k] }
}

export class Anilha {
  constructor() { this.zera() }
  zera() { this.tr = null; this.T = 0; this.t = null; this.sel = null; this.busca = -1; this.certa = false }
  /** g: cinza w×h; omb/qua: ombro e quadril nessa imagem (null se não vistos). Devolve { x, y, r } da anilha que se move, ou null. */
  push(g, w, h, t, omb, qua, mao = null) {
    if (this.t != null && (t < this.t || t - this.t > 1)) this.zera()
    this.t = t
    if (omb && qua) { const T = Math.hypot(omb.x - qua.x, omb.y - qua.y); this.T = this.T ? 0.95 * this.T + 0.05 * T : T }
    for (const k of this.tr ?? []) k.push(g, w, t, this.T)
    if (this.tr) this.tr = this.tr.filter((k) => k.molde && k.ruim < 0.6)
    if (this.sel && !this.tr.includes(this.sel)) this.sel = null
    // procura (de novo a cada 1 s) enquanto nenhuma se moveu como repetição
    if (!this.certa && omb && qua && t - this.busca >= 1) {
      this.busca = t
      for (const c of circulos(g, w, h, omb, qua, K, mao)) {
        if ((this.tr ??= []).some((k) => Math.hypot(k.x - c.x, k.y - c.y) < 0.3 * this.T)) continue
        if (this.tr.length < 8) this.tr.push(new Trilha(g, w, c, t))
        else { const f = this.tr.filter((k) => k !== this.sel).sort((p, q) => p.v - q.v)[0]; if (f && f.v < c.v) this.tr[this.tr.indexOf(f)] = new Trilha(g, w, c, t) }
      }
    }
    // até a primeira repetição, fica com a que mais anda na vertical (não de lado) nos últimos 4 s
    if (!this.certa) {
      const forte = 0.7 * Math.max(0, ...(this.tr ?? []).map((k) => k.v)), anda = (k) => k.curso('y', 4)
      const m = (this.tr ?? []).filter((k) => (!mao || Math.hypot(k.x - mao.x, k.y - mao.y) <= 0.45 * this.T) && k.v >= forte && k.nota > 0.6 && anda(k) >= MOVE * this.T && k.curso('x', 4) <= 0.8 * anda(k)).sort((a, b) => anda(b) - anda(a))[0]
      if (m && m !== this.sel && (!this.sel || anda(m) > 1.4 * anda(this.sel))) this.sel = m
    }
    const s = this.sel
    return s ? { x: s.x, y: s.y, r: s.r, cob: s.cob, h: s.h, id: s } : null
  }
}
