// Segue a anilha (a parte da barra que a câmera sempre vê) para contar repetições no supino, mesmo com o braço tapado.
// Sem DOM: recebe a imagem pequena em cinza. Acha círculos perto do ombro, segue cada um e fica com o que sobe e desce como repetição.

const RMIN = 0.26, RMAX = 0.62 // raio aceito, em troncos
const MOVE = 0.25 // a barra só é reconhecida depois de se mover isso na vertical (em troncos)
const K = 5

/** Círculos (votação pela direção da borda) até 1,5 tronco do ombro e não além do meio do tronco para o lado do quadril. */
export function circulos(g, w, h, omb, qua, n = K, mao = null) {
  const T = Math.hypot(omb.x - qua.x, omb.y - qua.y)
  if (T < 12) return []
  const ux = (qua.x - omb.x) / T, uy = (qua.y - omb.y) / T
  const r0 = Math.max(5, Math.round(RMIN * T)), r1 = Math.round(RMAX * T), nr = r1 - r0 + 1
  // com a mão dada (stiff, terra): a anilha está junto dela
  const cen = mao ?? omb, raio = mao ? 0.4 * T : 1.5 * T
  const vale = mao ? (x, y) => Math.hypot(x - mao.x, y - mao.y) <= raio : (x, y) => { const dx = x - omb.x, dy = y - omb.y; const d = Math.hypot(dx, dy); return d <= 1.5 * T && d >= 0.45 * T && dx * ux + dy * uy <= 0.5 * T }
  const ac = new Float32Array(w * h), bordas = []
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x
    const gx = g[i + 1] - g[i - 1], gy = g[i + w] - g[i - w], m = Math.hypot(gx, gy)
    if (m < 28 || Math.hypot(x - cen.x, y - cen.y) > raio + r1) continue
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
    if (ini.length >= 24) break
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
  for (const c of [...ini].sort((p, q) => q.v - p.v).slice(0, 6)) {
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

const REPOUSO = 170 // sinal com a barra em cima
const ALTO = 0.55 // punho lido de verdade: com a barra em cima fica pelo menos isso acima do ombro (em troncos)

/** Altura da barra → sinal da contagem: 170 = em cima, 100 = no fundo típico do próprio aluno. Não usa ângulo fixo. */
class Ritmo {
  constructor(T) { this.T = T; this.h = []; this.fundos = []; this.min = null; this.reps = 0 }
  push(t, v) {
    this.h.push({ t, v }); while (this.h[0].t < t - 8) this.h.shift()
    const s = this.h.map((p) => p.v).sort((a, b) => b - a), topo = s[Math.min(1, s.length - 1)]
    const amp = this.fundos.length ? [...this.fundos].sort((a, b) => a - b)[this.fundos.length >> 1] : 0.35 * this.T
    const n = 1 - (topo - v) / amp
    if (n < 0.29) this.min = Math.min(this.min ?? v, v)
    else if (n > 0.71 && this.min != null) { this.fundos.push(topo - this.min); if (this.fundos.length > 7) this.fundos.shift(); this.min = null; this.reps++ }
    return 100 + (REPOUSO - 100) * n
  }
}

/** Tronco deitado na imagem (até ~40° da horizontal). Sentado no banco ou ajeitando a barra não conta. null = não dá para ver. */
export function deitado(F) {
  const m = (i) => { const v = [F.lm?.[i], F.lm?.[i + 1]].filter((p) => p && (p.visibility ?? 0) >= 0.5); return v.length ? { x: v.reduce((a, p) => a + p.x * F.W, 0) / v.length, y: v.reduce((a, p) => a + p.y * F.H, 0) / v.length } : null }
  const o = m(11), q = m(23)
  return o && q ? Math.abs(o.y - q.y) < 0.64 * Math.hypot(o.x - q.x, o.y - q.y) : null
}

/** Contagem do supino pela barra: segue a anilha; sem anilha à vista, usa o punho (se ele estiver sendo lido de verdade). */
export class Barra {
  constructor() { this.zera() }
  zera() { this.a = new Anilha(); this.fonte = null; this.rit = null; this.alvo = null; this.t = null; this.ph = []; this.braco = true; this.d = 0 }
  /** F: quadro (pontos em 0–1); g: cinza w×h; lado: braço da câmera. Preenche F.sup (sinal), F.an (anilha, em px do vídeo) e F.braco (braço confiável). */
  push(F, g, w, h, lado) {
    const t = F.t
    if (this.t != null && (t < this.t || t - this.t > 1)) { this.zera(); this.ativo = false }
    this.t = t
    // só com o aluno deitado há pelo menos 0,4 s; se levantar, recomeça
    const dt = this.tD == null || t < this.tD ? 0 : Math.min(0.2, t - this.tD), deit = deitado(F)
    this.tD = t
    if (deit != null) this.d = deit ? Math.min(1, Math.max(0, this.d) + dt) : Math.min(0, this.d) - dt
    if (this.d < 0.4 && !this.ativo) { F.sup = REPOUSO; F.braco = false; return F }
    this.ativo = true
    if (this.d < -0.4) { const { d, tD } = this; this.zera(); this.ativo = false; this.d = d; this.tD = tD; F.sup = REPOUSO; F.saiu = true; F.braco = false; return F }
    const P = (i) => { const p = F.lm?.[i + lado]; return p && (p.visibility ?? 0) >= 0.5 ? { x: p.x * w, y: p.y * h } : null }
    const omb = P(11), qua = P(23), pun = P(15), k = F.W / w
    const an = this.a.push(g, w, h, t, omb, qua), T = this.a.T
    F.sup = REPOUSO
    if (!T) return F
    // punho: altura acima do ombro nos últimos 5 s
    if (omb && pun) this.ph.push({ t, v: omb.y - pun.y, y: pun.y, an: an?.y ?? null })
    while (this.ph.length && this.ph[0].t < t - 5) this.ph.shift()
    const altos = this.ph.filter((p) => p.v >= ALTO * T).length
    const punho = altos >= 4
    // punho lido de verdade e subindo e descendo: vale mais que a anilha (que pode ter grudado em algo parado)
    const faixa = (l) => (l.length > 5 ? Math.max(...l) - Math.min(...l) : 0), pt = this.ph.filter((p) => p.t >= t - 3)
    const vivo = punho && faixa(pt.map((p) => p.v)) >= 0.35 * T, presa = vivo && faixa(pt.filter((p) => p.an != null).map((p) => p.an)) < 0.15 * T
    // troca de fonte só antes de contar por ela
    const quer = vivo && (this.fonte !== 'anilha' || presa) ? 'punho' : an ? 'anilha' : punho ? 'punho' : null
    if (this.rit?.reps > 0 && this.fonte === 'anilha') this.a.certa = true
    if (quer && (quer !== this.fonte || (quer === 'anilha' && an.id !== this.qual)) && !(this.rit?.reps > 0 && !presa)) {
      this.fonte = quer; this.qual = an?.id; this.rit = new Ritmo(T)
      const hist = quer === 'anilha' ? an.h.slice(0, -1).map((p) => ({ ...p, v: -p.y })) : this.ph.slice(0, -1).filter((p) => p.t >= this.ph.find((q) => q.v >= ALTO * T).t)
      // o movimento já tinha começado quando a barra foi reconhecida: refaz o sinal desses quadros
      F.retro = hist.map((p) => ({ t: p.t, a: this.rit.push(p.t, p.v), ...(quer === 'anilha' ? { an: { x: p.x * k, y: p.y * k } } : {}) })).slice(-60)
    }
    if (this.fonte === 'anilha') { if (an) F.an = { x: an.x * k, y: an.y * k, r: an.r * k } }
    const v = this.fonte === 'anilha' ? (an ? -an.y : null) : this.fonte === 'punho' ? (omb && pun ? omb.y - pun.y : null) : undefined
    if (v !== undefined) { if (v != null) this.ult = this.rit.push(t, v); F.sup = v == null ? null : this.ult }
    // braço: some do desenho e das contas quando não acompanha a barra
    this.braco = punho && (this.fonte === 'punho' || this.junto(T))
    F.braco = this.braco
    return F
  }
  /** O punho sobe e desce junto com a anilha (só dá para saber depois que ela se move). */
  junto(T) {
    const q = this.ph.filter((p) => p.an != null)
    return acompanha(q.map((p) => p.y), q.map((p) => p.an), 0.25 * T) ?? true
  }
}
/** true/false se a acompanha b (mesma direção e tamanho parecido); null se b quase não se moveu. */
export function acompanha(a, b, min) {
  const n = a.length
  if (n < 6) return null
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n
  if (Math.max(...b) - Math.min(...b) < min) return null
  let ab = 0, aa = 0, bb = 0
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2 }
  const corr = ab / (Math.sqrt(aa * bb) || 1), incl = ab / bb
  return corr >= 0.75 && incl >= 0.5 && incl <= 1.8
}
