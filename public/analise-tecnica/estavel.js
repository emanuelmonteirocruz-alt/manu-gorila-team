// Pontos firmes, linha do meio do pé e barra de frente pelas duas anilhas. Sem DOM: testável em Node.
// Roda depois da leitura, com o vídeo inteiro na mão: cada quadro usa os vizinhos de antes E de depois, então o traço não atrasa.
import { mid, pt, percentile, torsoPx } from './engine.js'
import { camera, limpa, preenche } from './anilhaVideo.js'

const med = (v) => percentile(v, 0.5)
const JAN = 0.2 // segundos para cada lado: tira o tremor sem achatar o quadril subindo antes na saída do chão

/** Valor em 0 da curva de 2º grau que passa pelos vizinhos (t em janelas, w peso). A curva acompanha o fundo e a virada da repetição; a média cortaria os dois. */
function curva(ts, vs, ws) {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, a = 0, b = 0, c = 0
  for (let i = 0; i < ts.length; i++) { const t = ts[i], w = ws[i], v = vs[i], t2 = t * t; s0 += w; s1 += w * t; s2 += w * t2; s3 += w * t2 * t; s4 += w * t2 * t2; a += w * v; b += w * t * v; c += w * t2 * v }
  const m0 = s2 * s4 - s3 * s3, m1 = s1 * s4 - s2 * s3, m2 = s1 * s3 - s2 * s2, D = s0 * m0 - s1 * m1 + s2 * m2
  return Math.abs(D) < 1e-9 ? null : (a * m0 - b * m1 + c * m2) / D
}

/** Tira o tremor de todas as articulações (imagem e 3D). Buraco na leitura não é inventado: só mexe onde há corpo lido. */
export function suaviza(frames) {
  const novo = frames.map((F, i) => {
    if (!F.lm) return null
    const viz = []
    for (const d of [-1, 1]) for (let j = d < 0 ? i : i + 1; j >= 0 && j < frames.length && Math.abs(frames[j].t - F.t) <= JAN + 1e-6; j += d) if (frames[j].lm) viz.push(frames[j])
    if (viz.length < 5 || !viz.some((G) => G.t < F.t) || !viz.some((G) => G.t > F.t)) return null
    const ts = viz.map((G) => (G.t - F.t) / JAN), base = ts.map((t) => 1 - 0.6 * t * t)
    const passa = (k, eixos) => {
      if (!F[k]) return F[k]
      const V = viz.map((G) => G[k])
      if (V.some((L) => !L)) return F[k]
      return F[k].map((p, n) => {
        const ws = base.map((b, i) => b * Math.max(0.05, viz[i].lm[n]?.visibility ?? 0)), o = { ...p } // ponto mal visto pesa menos
        for (const e of eixos) { if (!Number.isFinite(p[e])) continue; const v = curva(ts, V.map((L) => L[n][e]), ws); if (v != null && Number.isFinite(v)) o[e] = v }
        return o
      })
    }
    return { lm: passa('lm', ['x', 'y']), wl: passa('wl', ['x', 'y', 'z']) }
  })
  frames.forEach((F, i) => { if (novo[i]) { F.lm = novo[i].lm; F.wl = novo[i].wl } })
}

/** Linha fixa no meio do pé: F.prumo = { x, y0 (ombro mais alto), y1 (chão) }. O pé não anda na série, então vale a posição típica dele;
 *  onde o aluno está andando (ajeitando ou saindo) não há linha. Câmera na mão: a linha acompanha o fundo. */
export function prumo(frames, s, frente = false) {
  const lados = frente ? [0, 1] : [s], cx = (F) => F.cam?.x ?? 0, cy = (F) => F.cam?.y ?? 0
  for (const F of frames) delete F.prumo
  const pe = frames.map((F) => {
    if (!F.lm) return null
    const p = lados.map((l) => [29 + l, 31 + l].map((i) => F.lm[i])) // o calcanhar segurado (perna.js) tem visibilidade baixa de propósito
    if (p.flat().some((q) => !q || (q.visibility ?? 0) < 0.3)) return null
    const m = (e) => p.flat().reduce((a, q) => a + q[e], 0) / (2 * lados.length)
    return { x: m('x') * F.W - cx(F), y: Math.max(...p.flat().map((q) => q.y)) * F.H - cy(F) }
  })
  const ok = pe.filter(Boolean), T = percentile(frames.map((F) => (F.lm ? torsoPx(F, 'both') ?? NaN : NaN)), 0.8)
  if (ok.length < 10 || !(T > 0)) return false
  const X = med(ok.map((p) => p.x)), Y = med(ok.map((p) => p.y)), perto = ok.filter((p) => Math.abs(p.x - X) < 0.2 * T)
  if (perto.length < 0.5 * ok.length) return false // pé sem lugar certo no vídeo: melhor nenhuma linha
  const x = med(perto.map((p) => p.x)), topo = percentile(frames.map((F) => { const o = F.lm && mid(F, 'shoulder', frente ? 'both' : s); return o ? o.y - cy(F) : NaN }), 0.05)
  const xs = limpa(preenche(pe.map((p) => p?.x ?? NaN)), 0.3 * T)
  frames.forEach((F, i) => { if (F.lm && !(Math.abs(xs[i] - x) > 0.3 * T)) F.prumo = { x: x + cx(F), y0: topo + cy(F), y1: Y + cy(F) } })
  return true
}

/** De frente: as duas anilhas aparecem de quina, uma de cada lado, e sobem e descem com as mãos. Alinha todos os quadros pela altura das mãos:
 *  o que está parado borra, e sobram a borda de cima e a de baixo de cada anilha. O meio entre as duas bordas é a altura da barra daquele lado.
 *  Preenche F.barraF = { a, b } (a: lado da mão esquerda do aluno). Sem as DUAS anilhas, não preenche nada e continua valendo a mão. */
export function barraDeFrente(frames, cz, w, h) {
  for (const F of frames) delete F.barraF
  const n = frames.length, kx = w / frames[0].W, ky = h / frames[0].H
  const T = percentile(frames.map((F) => (F.lm ? torsoPx(F, 'both') ?? NaN : NaN)), 0.9) * ky
  if (!(T > 16) || n < 15) return false
  const mao = (l, e) => { const D = e === 'x' ? 'W' : 'H', k = e === 'x' ? kx : ky; return preenche(limpa(frames.map((F) => { const p = F.lm && pt(F, 'wrist', l); return p ? (p[e] * k) : NaN }), 0.35 * T, 5)) }
  const mx = [mao(0, 'x'), mao(1, 'x')], my = [mao(0, 'y'), mao(1, 'y')], by = my[0].map((y, i) => (y + my[1][i]) / 2)
  if (by.some((y) => !Number.isFinite(y)) || percentile(by, 0.95) - percentile(by, 0.05) < 0.4 * T) return false
  const usa = []; for (let i = 0; i < 60; i++) { const j = Math.floor(((i + 0.5) * n) / 60); if (cz[j] && !usa.includes(j)) usa.push(j) }
  if (usa.length < 12) return false
  // borda horizontal (claro/escuro na vertical), média de 5 colunas
  const borda = (g, x, y) => { if (y < 1 || y >= h - 1) return NaN; let v = 0; for (let a = -2; a <= 2; a++) v += g[(y + 1) * w + x + a] - g[(y - 1) * w + x + a]; return v / 5 }
  const A = Math.round(0.9 * T), R0 = Math.max(5, Math.round(0.18 * T)), R1 = Math.round(0.6 * T), C = Math.round(0.35 * T)
  const acha = (l) => {
    const dir = Math.sign(med(mx[l]) - med(mx[1 - l])) || 1, x0 = med(mx[l])
    let best = null
    for (let q = 0.25 * T; q <= 2 * T; q += 2) {
      const x = Math.round(x0 + dir * q)
      if (x < 3 || x > w - 4) break
      const G = new Float32Array(2 * A + 1)
      for (let d = -A; d <= A; d++) { let v = 0, k = 0; for (const j of usa) { const b = borda(cz[j], x, Math.round(by[j]) + d); if (Number.isFinite(b)) { v += Math.max(-40, Math.min(40, b)); k++ } } G[d + A] = k >= 0.6 * usa.length ? v / k : 0 }
      for (let R = R0; R <= R1; R++) for (let c = -C; c <= C; c++) {
        if (c - R < -A || c + R > A) continue
        const u = G[c - R + A], d = G[c + R + A]
        if (u * d >= 0) continue // de um lado entra na anilha, do outro sai
        const v = Math.min(Math.abs(u), Math.abs(d))
        if (!best || v > best.v) best = { v, x, R, c, su: Math.sign(u), sd: Math.sign(d) }
      }
    }
    return best && best.v >= 6 ? best : null
  }
  const L = [acha(0), acha(1)]
  if (!L[0] || !L[1] || Math.abs(L[0].R - L[1].R) > Math.max(2, 0.2 * Math.max(L[0].R, L[1].R))) return false // as duas anilhas têm o mesmo tamanho
  const segue = (P) => {
    let bons = 0, vistos = 0
    const y = by.map((b, j) => {
      const g = cz[j]
      if (!g) return NaN
      let m = 0, r = NaN
      const nota = (Y) => { const u = borda(g, P.x, Y - P.R) * P.su, d = borda(g, P.x, Y + P.R) * P.sd; return Number.isFinite(u) && Number.isFinite(d) ? Math.min(40, u, d) : -1 }
      const Y0 = Math.round(b + P.c), F = Math.round(0.2 * T)
      for (let e = -F; e <= F; e++) { const v = nota(Y0 + e) - (4 * Math.abs(e)) / F; if (v > m) { m = v; r = Y0 + e } }
      vistos++
      if (m < 0.35 * P.v) return NaN
      bons++
      const p = nota(r - 1), q = nota(r + 1), z = nota(r), D = p - 2 * z + q
      return r + (D < -1e-6 ? Math.max(-0.5, Math.min(0.5, (0.5 * (p - q)) / D)) : 0)
    })
    return bons >= 0.7 * vistos ? preenche(limpa(y, 0.12 * T, 3)) : null
  }
  const Y = L.map(segue)
  if (!Y[0] || !Y[1]) return false
  const m3 = (v, i) => (v[Math.max(0, i - 1)] + v[i] + v[Math.min(n - 1, i + 1)]) / 3
  // o limite de "barra torta" foi feito para a distância entre as mãos; as anilhas ficam mais longe e o desnível cresce junto
  const razao = Math.abs(med(mx[0]) - med(mx[1])) / Math.abs(L[0].x - L[1].x)
  frames.forEach((F, i) => { if (F.lm) F.barraF = { a: { x: L[0].x / kx, y: m3(Y[0], i) / ky }, b: { x: L[1].x / kx, y: m3(Y[1], i) / ky }, r: L[0].R / ky, razao } })
  return true
}

/** Movimento da câmera pelo fundo (vídeo na mão). Põe F.cam e diz se ela andou. */
export function poeCamera(frames, cz, w, h) {
  const cam = camera(cz, w, h, frames)
  if (cam.anda) frames.forEach((F, i) => { F.cam = { x: (cam.dx[i] * F.W) / w, y: (cam.dy[i] * F.H) / h } })
  return cam
}
