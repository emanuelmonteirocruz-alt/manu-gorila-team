// Acha a anilha com o vídeo inteiro na mão. Sem DOM: testável em Node.
// Academia tem anilha por todo lado (chão, suporte, espelho). A do aluno é a única que sobe e desce junto com ele: é isso que decide, não a distância da mão.
import { circulos } from './anilha.js'
import { mid, percentile } from './engine.js'

const med = (v) => percentile(v, 0.5)
/** Série sem os quadros em que o modelo perdeu o corpo: troca por NaN o que foge da mediana dos vizinhos. */
export function limpa(v, tol, k = 4) {
  return v.map((x, i) => { const m = med(v.slice(Math.max(0, i - k), i + k + 1)); return Math.abs(x - m) <= tol ? x : NaN })
}
/** Preenche os buracos em linha reta. */
export function preenche(v) {
  const o = v.slice(); let a = -1
  for (let i = 0; i < o.length; i++) {
    if (!Number.isFinite(o[i])) continue
    if (a < 0) for (let j = 0; j < i; j++) o[j] = o[i]; else for (let j = a + 1; j < i; j++) o[j] = o[a] + ((o[i] - o[a]) * (j - a)) / (i - a)
    a = i
  }
  if (a >= 0) for (let j = a + 1; j < o.length; j++) o[j] = o[a]
  return o
}
/** Quanto a câmera andou em cada quadro (px do cinza), pelo fundo: vídeo na mão acompanha o aluno e a imagem toda escorrega. Câmera parada = tudo zero.
 *  Lê uns 6 quadros por segundo e completa o resto em linha reta. */
export function camera(cz, w, h, frames) {
  const n = cz.length, xs = Array(n).fill(NaN), ys = Array(n).fill(NaN), L = 8, J = 8, pts = []
  // moldura da imagem: o meio é o aluno, e o fundo de cima e dos lados é o que diz se a câmera andou
  for (let i = 0; i < 9; i++) for (let j = 0; j < 14; j++) { const x = Math.round(((i + 0.5) * w) / 9), y = Math.round(((j + 0.5) * h) / 14); if (y < 0.45 * h || i < 1 || i > 7) pts.push([x, y]) }
  const forca = (g, x, y) => { let e = 0; for (let k = -L; k <= L; k += 2) for (let m = -L; m <= L; m += 2) { const i = (y + k) * w + x + m; e += Math.abs(g[i + 1] - g[i - 1]) + Math.abs(g[i + w] - g[i - w]) } return e }
  const pega = (g) => pts.filter(([x, y]) => x > L + 1 && y > L + 1 && x < w - L - 2 && y < h - L - 2).map(([x, y]) => ({ x, y, e: forca(g, x, y) })).sort((a, b) => b.e - a.e).slice(0, 24).map((p) => ({ ...p, q: recorte(g, w, h, p.x, p.y, L, 2) }))
  let X = 0, Y = 0, px = 0, py = 0, molde = null, ult = -9
  for (let i = 0; i < n; i++) {
    const g = cz[i]
    if (!g || (i < n - 1 && frames[i].t - ult < 0.15)) continue
    ult = frames[i].t
    if (!molde) { molde = pega(g); xs[i] = 0; ys[i] = 0; continue }
    const V = []
    for (const m of molde) {
      let b = 0.7, bx = null, by = 0
      for (let a = -J; a <= J; a++) for (let c = -J; c <= J; c++) { const z = recorte(g, w, h, m.x + px + a, m.y + py + c, L, 2); if (!z) continue; let u = 0; for (let k = 0; k < z.length; k++) u += z[k] * m.q[k]; u -= 0.006 * Math.hypot(a, c); if (u > b) { b = u; bx = px + a; by = py + c } } // fundo repetido (piso, ripas): na dúvida, o menor movimento
      if (bx != null) V.push([bx, by])
    }
    // o deslocamento que mais pedaços do fundo confirmam.
    const votos = (v) => V.filter((u) => Math.abs(u[0] - v[0]) <= 1 && Math.abs(u[1] - v[1]) <= 1)
    let g0 = null
    for (const v of V) { const k = votos(v), p = k.length; if (!g0 || p > g0.p) g0 = { p, k } }
    if (g0 && g0.k.length >= 4) { px = g0.k.reduce((t, v) => t + v[0], 0) / g0.k.length; py = g0.k.reduce((t, v) => t + v[1], 0) / g0.k.length }
    xs[i] = X + px; ys[i] = Y + py
    const rx = Math.round(px), ry = Math.round(py)
    if (V.length < 12 || Math.hypot(px, py) > 8) { X += px; Y += py; px = 0; py = 0; molde = pega(g) } else { px = rx; py = ry }
  }
  const dx = preenche(xs), dy = preenche(ys)
  return { dx, dy, anda: Math.max(...dx) - Math.min(...dx) > 6 || Math.max(...dy) - Math.min(...dy) > 6 }
}
export const recorte = (g, w, h, cx, cy, L, p) => {
  if (cx - L < 0 || cy - L < 0 || cx + L >= w || cy + L >= h) return null
  const o = []; let m = 0
  for (let y = -L; y <= L; y += p) for (let x = -L; x <= L; x += p) { const v = g[(cy + y) * w + cx + x]; o.push(v); m += v }
  m /= o.length
  let s = 0
  for (let i = 0; i < o.length; i++) { o[i] -= m; s += o[i] * o[i] }
  s = Math.sqrt(s) || 1
  for (let i = 0; i < o.length; i++) o[i] /= s
  return o
}

/** Centro da anilha: média das imagens alinhadas (o fundo borra, a anilha fica) e a elipse com borda na volta toda. Devolve o deslocamento até o centro. */
function centro(cz, w, h, A, r) {
  const M = Math.round(1.7 * r), S = 2 * M + 1, g = new Float32Array(S * S), n = new Float32Array(S * S)
  for (const c of A) for (let y = -M; y <= M; y++) for (let x = -M; x <= M; x++) { const X = c.x + x, Y = c.y + y; if (X >= 0 && Y >= 0 && X < w && Y < h) { const i = (y + M) * S + x + M; g[i] += cz[c.j][Y * w + X]; n[i]++ } }
  for (let i = 0; i < g.length; i++) g[i] = n[i] ? g[i] / n[i] : 0
  const at = (x, y) => { const X = Math.max(0, Math.min(S - 2, x + M)), Y = Math.max(0, Math.min(S - 2, y + M)), a = Math.floor(X), b = Math.floor(Y), u = X - a, v = Y - b, i = b * S + a; return (g[i] * (1 - u) + g[i + 1] * u) * (1 - v) + (g[i + S] * (1 - u) + g[i + S + 1] * u) * v }
  const NA = 40, cs = Array.from({ length: NA }, (_, i) => [Math.cos((2 * Math.PI * i) / NA), Math.sin((2 * Math.PI * i) / NA)])
  let best = { s: -1, x: 0, y: 0, r, k: 1 }
  const nota = (x, y, R, k) => {
    // contraste na borda, com o mesmo sinal (claro por dentro ou por fora) na volta quase toda; o pior quarto pesa
    const d = cs.map(([c, s]) => at(x + c * (R + 1.5) * k, y + s * (R + 1.5)) - at(x + c * (R - 1.5) * k, y + s * (R - 1.5)))
    const m = d.reduce((a, b) => a + b, 0), z = d.map((v) => Math.min(40, m > 0 ? v : -v)).sort((a, b) => a - b)
    return z.reduce((a, b) => a + b, 0) / NA + z[NA >> 2]
  }
  const F = Math.round(0.5 * r)
  for (let y = -F; y <= F; y += 2) for (let x = -F; x <= F; x += 2) for (let R = 0.55 * r; R <= 1.15 * r; R += 1.5) for (const k of [1, 0.9, 0.8, 0.7, 0.6]) { const s = nota(x, y, R, k); if (s > best.s) best = { s, x, y, r: R, k } }
  for (let e = 1; e >= 0.5; e /= 2) for (let v = 0; v < 6; v++) { const b0 = best; for (const [dx, dy, dr, dk] of [[e, 0, 0, 0], [-e, 0, 0, 0], [0, e, 0, 0], [0, -e, 0, 0], [0, 0, e, 0], [0, 0, -e, 0], [0, 0, 0, 0.05], [0, 0, 0, -0.05]]) { const c = { x: b0.x + dx, y: b0.y + dy, r: b0.r + dr, k: Math.min(1, b0.k + dk) }, s = nota(c.x, c.y, c.r, c.k); if (s > best.s) best = { s, ...c } } if (best === b0) break }
  return best
}

/** esc: tamanho da anilha procurada (menor que 1 = a do lado de longe, na diagonal).
 *  naMao: a barra está na mão (terra, stiff, remada): anilha longe da altura da mão é outra coisa (porta, quadro, parede).
 *  fase: quais quadros são olhados na busca (0 a 1).
 *  cz: imagens em cinza (uma por quadro ou null), w×h. Devolve por quadro { x, y, r } em pixels do cinza, ou null se nenhuma anilha acompanha o aluno. */
export function achaAnilha(cz, w, h, frames, parte = 'shoulder', cam = null, reps = [], esc = 1, fase = 0.5, naMao = false) {
  const kx = w / frames[0].W, ky = h / frames[0].H
  const P = (F, p) => { const q = F.lm && mid(F, p, 'both'); return q ? { x: q.x * kx, y: q.y * ky } : null }
  const Ts = frames.map((F) => { const o = P(F, 'shoulder'), q = P(F, 'hip'); return o && q ? Math.hypot(o.x - q.x, o.y - q.y) : NaN }), T = percentile(Ts, 0.9)
  if (!(T > 12)) return null
  // câmera na mão: tudo é comparado no lugar do fundo, não da imagem
  const mx_ = (i) => (cam?.anda ? cam.dx[i] : 0), my_ = (i) => (cam?.anda ? cam.dy[i] : 0)
  const bruto = frames.map((F, i) => (P(F, parte)?.y ?? NaN) - my_(i))
  const ry = preenche(limpa(bruto, 0.35 * T)), hx = med(frames.map((F, i) => (P(F, 'hip')?.x ?? NaN) - mx_(i)))
  if (percentile(ry, 0.95) - percentile(ry, 0.05) < 0.4 * T) return null
  // quadros de busca espalhados no vídeo
  // com a câmera andando, só o trecho das repetições: antes e depois o aluno se ajeita e a câmera procura o quadro
  const util = frames.map((_, i) => i).filter((i) => !cam?.anda || !reps.length || (frames[i].t >= reps[0].t0 - 1 && frames[i].t <= reps[reps.length - 1].t1 + 0.3))
  const N = Math.min(26, util.length), ks = []
  for (let i = 0; i < N; i++) { let j = util[Math.min(util.length - 1, Math.round(((i + fase) * util.length) / N))]; while (j < frames.length && !cz[j]) j++; if (j < frames.length && !ks.includes(j)) ks.push(j) }
  const C = []
  for (const j of ks) {
    const cy = h / 2
    // região: até 2 troncos do quadril para os lados, altura toda
    const X = hx + mx_(j)
    for (const c of circulos(cz[j], w, h, { x: X, y: cy - (esc * T) / 2 }, { x: X, y: cy + (esc * T) / 2 }, 12, { x: X, y: cy }, { rx: 2 * T, ry: h })) if (c.cob >= 0.7) C.push({ ...c, j, X: c.x - mx_(j), Y: c.y - my_(j) })
  }
  // par (quadro com o aluno embaixo, quadro com ele em cima) → reta "altura da anilha × altura do aluno"; ganha a que explica mais quadros
  const H = []
  for (const a of C) for (const b of C) {
    const d = ry[a.j] - ry[b.j], dy = a.Y - b.Y
    if (d < 0.35 * T || dy < 0.25 * T || dy > 2.2 * d || dy < 0.3 * d || Math.abs(a.X - b.X) > 0.5 * T || Math.abs(a.r - b.r) > 0.25 * a.r) continue
    const m = dy / d, mx = (a.X - b.X) / d, por = {}
    for (const c of C) {
      const y = b.Y + m * (ry[c.j] - ry[b.j]), x = b.X + mx * (ry[c.j] - ry[b.j]), e = Math.hypot((c.X - x) / 0.18, (c.Y - y) / 0.3) / T
      if (e < 1 && Math.abs(c.r - a.r) < 0.25 * a.r) { const v = c.v * (1 - 0.5 * e); if (!por[c.j] || v > por[c.j].v2) por[c.j] = { ...c, v2: v } }
    }
    const L = Object.values(por), s = L.reduce((t, c) => t + c.v2, 0)
    if (L.length < Math.max(4, 0.3 * ks.length)) continue
    const ig = H.find((q) => Math.abs(q.b.X - b.X) < 0.25 * T && Math.abs(q.yb - (b.Y - m * ry[b.j])) < 0.3 * T && Math.abs(q.m - m) < 0.35)
    if (!ig) H.push({ s, L, m, b, yb: b.Y - m * ry[b.j] }); else if (s > ig.s) Object.assign(ig, { s, L, m, b, yb: b.Y - m * ry[b.j] })
  }
  if (!H.length) return null
  H.sort((a, b) => b.s - a.s)
  // entre as melhores retas, vale a que mostra a MESMA imagem em todos os quadros, subindo e descendo (perna, parede e reflexo não passam)
  let fica = null
  for (const best of H.slice(0, 10)) {
    const r = med(best.L.map((c) => c.r)), L = Math.max(5, Math.round(0.8 * r)), p = L > 9 ? 2 : 1, folga = Math.round(0.35 * T)
    const alinha = (c, q0) => {
      let b = -2, bx = 0, by = 0
      const X0 = Math.round(c.x), Y0 = Math.round(c.y), t = (X, Y) => { const z = recorte(cz[c.j], w, h, X, Y, L, p); if (!z) return; let u = 0; for (let i = 0; i < z.length; i++) u += z[i] * q0[i]; if (u > b) { b = u; bx = X; by = Y } }
      for (let Y = Y0 - folga; Y <= Y0 + folga; Y += 2) for (let X = X0 - folga; X <= X0 + folga; X += 2) t(X, Y)
      for (let Y = by - 1, y1 = by + 1, x1 = bx; Y <= y1; Y++) for (let X = x1 - 1; X <= x1 + 1; X++) t(X, Y)
      return { x: bx, y: by, n: b }
    }
    for (const c of [...best.L].sort((a, b) => b.v2 - a.v2).slice(0, 3)) {
      const q0 = recorte(cz[c.j], w, h, Math.round(c.x), Math.round(c.y), L, p)
      if (!q0) continue
      const A = best.L.map((d) => ({ j: d.j, ...alinha(d, q0) })).filter((d) => d.n > 0.55)
      if (A.length < 4) continue
      // sobe com o aluno?
      for (const d of A) d.Y = d.y - my_(d.j)
      const mx = med(A.map((d) => ry[d.j])), my = med(A.map((d) => d.Y))
      let sxy = 0, sxx = 0, syy = 0
      for (const d of A) { sxy += (ry[d.j] - mx) * (d.Y - my); sxx += (ry[d.j] - mx) ** 2; syy += (d.Y - my) ** 2 }
      const cor = sxy / (Math.sqrt(sxx * syy) || 1), anda = Math.max(...A.map((d) => d.Y)) - Math.min(...A.map((d) => d.Y))
      if (naMao) { const v = A.map((d) => { const q = P(frames[d.j], 'wrist'); return q ? d.y - q.y : NaN }).filter(Number.isFinite); if (v.length && (med(v) > 0.95 * T || med(v) < -0.35 * T)) continue }
      if (cor < 0.7 || anda < 0.25 * T || sxy / sxx < 0.3) continue
      const s = A.reduce((t, d) => t + d.n, 0) * cor
      if (!fica || s > fica.s) fica = { s, A, r, L, p }
    }
  }
  if (!fica) return null
  const { L, p } = fica, o = centro(cz, w, h, fica.A, fica.r)
  const sem = fica.A.map((c) => ({ j: c.j, x: Math.round(c.x + o.x), y: Math.round(c.y + o.y) })).map((c) => ({ ...c, q: recorte(cz[c.j], w, h, c.x, c.y, L, p) })).filter((c) => c.q).sort((a, b) => a.j - b.j)
  if (sem.length < 3 || fica.A.length < 0.52 * ks.length) return null // anilha de verdade aparece na maior parte do vídeo; parede e móvel que casam por acaso, não
  const n = cz.length, out = segue(sem, cz, w, h, frames, L, p, T)
  const xs = preenche(limpa(out.map((o) => o?.x ?? NaN), 0.15 * T, 3)), ys = preenche(limpa(out.map((o) => o?.y ?? NaN), 0.3 * T, 3))
  // antes da primeira e depois da última vez em que ela foi vista, não marca
  const i0 = out.findIndex(Boolean), i1 = n - 1 - [...out].reverse().findIndex(Boolean)
  const m3 = (v, i) => (v[Math.max(0, i - 1)] + v[i] + v[Math.min(n - 1, i + 1)]) / 3
  return { r: o.r, k: o.k, T, nota: fica.s / ks.length, sementes: sem.length, lidos: out.filter(Boolean).length / n, pos: xs.map((_, i) => (i < i0 || i > i1 ? null : { x: m3(xs, i), y: m3(ys, i) })) }
}

/** Segue a imagem a partir de cada quadro certo (sem: { j, x, y, q }), para frente e para trás; fica a melhor nota. */
function segue(sem, cz, w, h, frames, L, p, T) {
  const n = cz.length, out = Array(n).fill(null)
  for (const c of sem) for (const dir of [1, -1]) {
    let x = Math.round(c.x), y = Math.round(c.y), q = c.q, ruim = 0
    if (dir > 0) out[c.j] = { x: c.x, y: c.y, v: 2 }
    const lim = dir > 0 ? sem.find((s) => s.j > c.j)?.j ?? n : [...sem].reverse().find((s) => s.j < c.j)?.j ?? -1
    for (let j = c.j + dir; j !== lim && j >= 0 && j < n; j += dir) {
      if (!cz[j]) continue
      const dt = Math.min(0.4, Math.abs(frames[j].t - frames[j - dir].t)), jy = Math.max(3, Math.round((0.05 + 3 * dt) * T)), jx = Math.max(2, Math.round(jy * 0.5))
      let b = -2, bx = x, by = y
      const nota = (X, Y) => { const z = recorte(cz[j], w, h, X, Y, L, p); if (!z) return -1; let u = 0, v = 0; for (let i = 0; i < z.length; i++) { u += z[i] * q[i]; v += z[i] * c.q[i] } return 0.5 * u + 0.5 * v }
      for (let Y = y - jy; Y <= y + jy; Y += 2) for (let X = x - jx; X <= x + jx; X += 2) { const v = nota(X, Y) - 0.004 * Math.hypot(X - x, Y - y) / Math.max(1, 0.05 * T); if (v > b) { b = v; bx = X; by = Y } }
      const cx = bx, cy = by
      for (let Y = cy - 1; Y <= cy + 1; Y++) for (let X = cx - 1; X <= cx + 1; X++) { const v = nota(X, Y); if (v > b) { b = v; bx = X; by = Y } }
      if (b < 0.4) { if (++ruim > 4) break; continue }
      ruim = 0; x = bx; y = by
      if (b > 0.75) q = recorte(cz[j], w, h, x, y, L, p) ?? q
      if (!out[j] || b > out[j].v) out[j] = { x, y, v: b }
    }
  }
  return out
}
/** Segue o que a mão segura (halter) pela imagem. pts: onde o modelo viu a mão em cada quadro (px do cinza, ou null); vários podem estar errados:
 *  valem os que mostram a mesma imagem entre si. Devolve a posição em cada quadro, ou null se não concordam. */
export function segueMao(cz, w, h, frames, pts, T) {
  const L = Math.max(6, Math.round(0.24 * T)), p = L > 9 ? 2 : 1, ks = []
  const util = pts.map((_, i) => i).filter((i) => pts[i] && cz[i]), N = Math.min(24, util.length)
  if (N < 6) return null
  for (let i = 0; i < N; i++) ks.push(util[Math.floor(((i + 0.5) * util.length) / N)])
  const folga = Math.round(0.14 * T)
  let fica = null
  for (const r of ks) {
    const q0 = recorte(cz[r], w, h, Math.round(pts[r].x), Math.round(pts[r].y), L, p)
    if (!q0) continue
    const A = []
    for (const j of ks) {
      const X0 = Math.round(pts[j].x), Y0 = Math.round(pts[j].y)
      let b = 0.5, bx = null, by = 0
      for (let Y = Y0 - folga; Y <= Y0 + folga; Y += 1) for (let X = X0 - folga; X <= X0 + folga; X += 1) { const z = recorte(cz[j], w, h, X, Y, L, p); if (!z) continue; let u = 0; for (let k = 0; k < z.length; k++) u += z[k] * q0[k]; if (u > b) { b = u; bx = X; by = Y } }
      if (bx != null) A.push({ j, x: bx, y: by, n: b })
    }
    const s = A.reduce((t, a) => t + a.n, 0)
    if (!fica || s > fica.s) fica = { s, A }
  }
  if (!fica || fica.A.length < Math.max(4, 0.35 * ks.length)) return null
  const sem = fica.A.map((a) => ({ ...a, q: recorte(cz[a.j], w, h, a.x, a.y, L, p) })).filter((a) => a.q).sort((a, b) => a.j - b.j)
  const o = segue(sem, cz, w, h, frames, L, p, T)
  // alinha pela imagem inteira, acha o meio da mão nela e confere outra vez já na mão
  let q = afina(cz, w, h, o.map((q) => (q && q.v >= 0.45 ? { x: q.x, y: q.y } : null)), T)
  for (let k = 0; k < 2; k++) {
    const e = ateMao(cz, w, h, q, T)
    q = afina(cz, w, h, q.map((q) => q && { x: q.x + e.x, y: q.y + e.y }), T)
  }
  return q
}
/** Segunda passada: a imagem do halter inteiro (mediana dos quadros alinhados) é procurada de novo em volta de cada ponto.
 *  Corrige quando o ponto escorregou ao longo do antebraço, que é parecido consigo mesmo. */
function afina(cz, w, h, pts, T) {
  const L = Math.round(0.46 * T), p = L > 14 ? 3 : 2, B = pts.map((q, i) => (q ? { i, x: Math.round(q.x), y: Math.round(q.y) } : null)).filter(Boolean)
  if (B.length < 8) return pts
  const passo = Math.max(1, Math.floor(B.length / 50)), A = B.filter((_, k) => k % passo === 0).map((a) => recorte(cz[a.i], w, h, a.x, a.y, L, p)).filter(Boolean)
  if (A.length < 8) return pts
  const M = Float32Array.from(A[0], (_, k) => { const v = A.map((a) => a[k]).sort((x, y) => x - y); return v[v.length >> 1] })
  const nm = Math.hypot(...M) || 1, nota = (i, x, y) => { const z = recorte(cz[i], w, h, x, y, L, p); if (!z) return -1; let u = 0; for (let k = 0; k < z.length; k++) u += z[k] * M[k]; return u / nm }
  const G = Math.round(0.42 * T)
  const cheio = preenche(pts.map((q) => q?.x ?? NaN)), cheioY = preenche(pts.map((q) => q?.y ?? NaN))
  return pts.map((q, i) => {
    if (!cz[i]) return q
    const X0 = Math.round(cheio[i]), Y0 = Math.round(cheioY[i])
    let b = -1, bx = X0, by = Y0
    for (let y = Y0 - G; y <= Y0 + G; y += 2) for (let x = X0 - G; x <= X0 + G; x += 2) { const v = nota(i, x, y); if (v > b) { b = v; bx = x; by = y } }
    const cx = bx, cy = by
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) { const v = nota(i, x, y); if (v > b) { b = v; bx = x; by = y } }
    return b >= 0.5 ? { x: bx, y: by } : null
  })
}
/** Quanto falta do ponto seguido até o meio da mão. Com todos os quadros alinhados no ponto, a mediana mostra o braço parado e o fundo borrado:
 *  sobe pelo antebraço enquanto o tom é o mesmo; onde acaba é o alto da mão. Sem um fim claro, não mexe. */
function ateMao(cz, w, h, pts, T) {
  const R = Math.round(0.6 * T), lx = Math.round(0.2 * T), A = pts.map((q, i) => (q ? { i, x: Math.round(q.x), y: Math.round(q.y) } : null)).filter(Boolean)
  const passo = Math.max(1, Math.floor(A.length / 60)), B = A.filter((_, k) => k % passo === 0)
  const tom = (x, y) => { const v = []; for (const a of B) { const X = a.x + x, Y = a.y + y; if (X >= 0 && Y >= 0 && X < w && Y < h) v.push(cz[a.i][Y * w + X]) } return v.length < B.length / 2 ? null : v.sort((p, q) => p - q)[v.length >> 1] }
  const meio = []
  for (let y = 0; y <= Math.round(0.08 * T); y++) for (let x = -2; x <= 2; x++) { const t = tom(x, y); if (t != null) meio.push(t) }
  if (!meio.length) return { x: 0, y: 0 }
  const pele = meio.sort((p, q) => p - q)[meio.length >> 1]
  let cx = 0, topo = 0, fora = 0, xs = []
  for (let y = 0; y >= -R; y--) {
    let s = 0, n = 0
    for (let x = Math.round(cx) - lx; x <= Math.round(cx) + lx; x++) { const t = tom(x, y); if (t != null && Math.abs(t - pele) < 38) { s += x; n++ } }
    if (n >= 0.08 * T) { topo = y; fora = 0; cx = 0.7 * cx + (0.3 * s) / n; xs.push(cx) } else if (++fora > 0.07 * T) return -topo < 0.5 * T ? { x: xs.at(-1) ?? 0, y: Math.min(0, topo + 0.09 * T) } : { x: 0, y: 0 }
  }
  return { x: 0, y: 0 }
}

/** Linha do meio do antebraço em cada quadro: desce da mão até a altura do cotovelo pelo tom da pele do próprio aluno.
 *  Devolve o x do meio do braço na altura do cotovelo (px do cinza), ou null quando não há braço claro para seguir. */
export function eixoAntebraco(cz, w, h, mao, cot, T) {
  const lx = Math.max(3, Math.round(0.17 * T)), y0 = Math.round(0.14 * T)
  const tons = []
  mao.forEach((q, i) => { if (!q || !cz[i]) return; for (let d = y0; d < y0 + 0.12 * T; d++) for (let x = -1; x <= 1; x++) { const X = Math.round(q.x) + x, Y = Math.round(q.y) + d; if (X >= 0 && Y >= 0 && X < w && Y < h) tons.push(cz[i][Y * w + X]) } })
  if (!tons.length) return mao.map(() => null)
  const pele = tons.sort((a, b) => a - b)[tons.length >> 1]
  return mao.map((q, i) => {
    const e = cot[i]
    if (!q || !e || !cz[i] || e.y - q.y < 0.25 * T) return null
    let cx = q.x
    const P = [], fim = Math.min(h - 1, Math.round(e.y - 0.04 * T))
    for (let y = Math.round(q.y) + y0; y <= fim; y++) {
      let s = 0, n = 0
      for (let x = Math.round(cx) - lx; x <= Math.round(cx) + lx; x++) if (x >= 0 && x < w && Math.abs(cz[i][y * w + x] - pele) < 38) { s += x; n++ }
      if (n < 0.07 * T || n > 1.9 * lx) continue // some, ou o fundo tem o mesmo tom
      cx = 0.6 * cx + (0.4 * s) / n; P.push([y, s / n])
    }
    if (P.length < 0.45 * (fim - q.y - y0)) return null
    const my = P.reduce((t, p) => t + p[0], 0) / P.length, mx = P.reduce((t, p) => t + p[1], 0) / P.length
    const b = P.reduce((t, p) => t + (p[0] - my) * (p[1] - mx), 0) / (P.reduce((t, p) => t + (p[0] - my) ** 2, 0) || 1)
    return mx + b * (e.y - my)
  })
}

/** Agachamento: a barra está presa ao aluno, então a anilha fica sempre à mesma distância do ponto seguido nele (P: px do cinza, por quadro; T: tronco).
 *  Junta os círculos que aparecem nessa mesma distância em quadros espalhados, acerta o centro e confere a imagem em cada quadro. null = sem anilha. */
export function anilhaPresa(cz, w, h, P, T) {
  const util = P.map((_, i) => i).filter((i) => P[i] && cz[i]), N = Math.min(24, util.length), C = []
  if (N < 8) return null
  const ks = Array.from({ length: N }, (_, i) => util[Math.floor(((i + 0.5) * util.length) / N)])
  for (const j of ks) {
    const p = P[j]
    for (const c of circulos(cz[j], w, h, { x: p.x, y: p.y - T / 2 }, { x: p.x, y: p.y + T / 2 }, 12, { x: p.x, y: p.y }, { rx: 2.2 * T, ry: 0.8 * T })) if (c.cob >= 0.6 && Math.abs(c.x - p.x) > 0.35 * T) C.push({ ...c, j, X: c.x - p.x, Y: c.y - p.y })
  }
  let best = null
  for (const a of C) {
    const por = {}
    for (const c of C) if (Math.hypot(c.X - a.X, c.Y - a.Y) < 0.22 * T && Math.abs(c.r - a.r) < 0.2 * a.r && !(por[c.j]?.v >= c.v)) por[c.j] = c
    const L = Object.values(por), s = L.reduce((t, c) => t + c.v, 0)
    if (!best || s > best.s) best = { s, L, a }
  }
  if (!best || best.L.length < 0.4 * N) return null
  const r = med(best.L.map((c) => c.r)), L = Math.max(5, Math.round(0.85 * r)), p = L > 9 ? 2 : 1, ox = med(best.L.map((c) => c.X)), oy = med(best.L.map((c) => c.Y))
  // molde: o quadro da junta que mais se parece com os outros; depois, a média dos alinhados
  const acha = (j, q, x0, y0, G) => {
    let b = -1, bx = x0, by = y0
    const t = (x, y) => { const z = recorte(cz[j], w, h, x, y, L, p); if (!z) return; let u = 0; for (let i = 0; i < z.length; i++) u += z[i] * q[i]; if (u > b) { b = u; bx = x; by = y } }
    for (let y = y0 - G; y <= y0 + G; y += 2) for (let x = x0 - G; x <= x0 + G; x += 2) t(x, y)
    const cx = bx, cy = by
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) t(x, y)
    return { j, x: bx, y: by, n: b }
  }
  const G = Math.round(0.22 * T)
  let fica = null
  for (const c of best.L.slice().sort((a, b) => b.v - a.v).slice(0, 5)) {
    const q = recorte(cz[c.j], w, h, Math.round(c.x), Math.round(c.y), L, p)
    if (!q) continue
    const A = best.L.map((d) => acha(d.j, q, Math.round(d.x), Math.round(d.y), G)).filter((d) => d.n > 0.5), s = A.reduce((t, d) => t + d.n, 0)
    if (!fica || s > fica.s) fica = { s, A }
  }
  if (!fica || fica.A.length < 4) return null
  const o = centro(cz, w, h, fica.A, r), soma = []
  for (const a of fica.A) { const z = recorte(cz[a.j], w, h, a.x, a.y, L, p); if (z) z.forEach((v, i) => { soma[i] = (soma[i] ?? 0) + v }) }
  const nm = Math.hypot(...soma) || 1, Q = soma.map((v) => v / nm)
  let dx = ox, dy = oy
  const D = P.map((q, i) => {
    if (!q || !cz[i]) return null
    const m = acha(i, Q, Math.round(q.x + dx), Math.round(q.y + dy), G)
    if (m.n < 0.5 || Math.hypot(m.x - q.x - ox, m.y - q.y - oy) > 0.4 * T) return null
    dx = 0.6 * dx + 0.4 * (m.x - q.x); dy = 0.6 * dy + 0.4 * (m.y - q.y)
    return m
  })
  // onde a imagem não mostra (anilha cortada na beirada), a distância vem dos quadros vizinhos
  const X = preenche(D.map((m, i) => (m ? m.x - P[i].x : NaN))), Y = preenche(D.map((m, i) => (m ? m.y - P[i].y : NaN)))
  return D.filter(Boolean).length < 0.3 * util.length ? null : P.map((q, i) => q && { x: q.x + X[i] + o.x, y: q.y + Y[i] + o.y })
}

/** Câmera de frente: a anilha de um lado (lado -1 = esquerda, 1 = direita da imagem). De frente ela aparece em perspectiva, com a pilha atrás, e não é um círculo.
 *  Vale o que, ao lado do corpo, sobe e desce junto com as mãos (o fundo fica parado). mao: { x, y } das mãos em px do cinza, por quadro; T: tronco em pé.
 *  Devolve a posição por quadro, ou null = não achou com segurança. */
export function anilhaDoLado(cz, w, h, frames, mao, T, lado) {
  const my = preenche(limpa(mao.map((m) => m?.y ?? NaN), 0.35 * T)), mx = med(mao.map((m) => m?.x ?? NaN))
  const ok = my.map((_, i) => i).filter((i) => cz[i] && mao[i]), alto = percentile(my, 0.1), baixo = percentile(my, 0.95)
  if (ok.length < 10 || !(baixo - alto > 0.5 * T)) return null
  const pega = (l, n) => Array.from({ length: Math.min(n, l.length) }, (_, i) => l[Math.floor(((i + 0.5) * l.length) / Math.min(n, l.length))])
  const cima = ok.filter((i) => my[i] < alto + 0.12 * T), meio = ok.filter((i) => my[i] > alto + 0.35 * (baixo - alto)), jt = cima[cima.length >> 1]
  const js = [...pega(cima, 3), ...pega(meio, 7)].filter((j) => j !== jt), L = Math.max(6, Math.round(0.28 * T)), p = L > 9 ? 2 : 1
  if (jt == null || js.length < 6) return null
  // melhor lugar do molde q perto de (x, y)
  const busca = (j, q, x, y, gx, gy) => {
    let b = -1, bx = x, by = y
    const t = (X, Y) => { const z = recorte(cz[j], w, h, X, Y, L, p); if (!z) return; let u = 0; for (let i = 0; i < z.length; i++) u += z[i] * q[i]; if (u > b) { b = u; bx = X; by = Y } }
    for (let Y = y - gy; Y <= y + gy; Y += 2) for (let X = x - gx; X <= x + gx; X += 2) t(X, Y)
    const cx = bx, cy = by
    for (let Y = cy - 1; Y <= cy + 1; Y++) for (let X = cx - 1; X <= cx + 1; X++) t(X, Y)
    return { j, x: bx, y: by, n: b }
  }
  const passo = Math.max(3, Math.round(0.11 * T)), G = []
  for (let a = 1.1 * T; a <= 3.4 * T; a += passo) for (let e = -0.7 * T; e <= 0.8 * T; e += passo) {
    const x = Math.round(mx + lado * a), y = Math.round(my[jt] + e), q = recorte(cz[jt], w, h, x, y, L, p)
    if (!q) continue
    let s = 0, par = 0
    const A = js.map((j) => busca(j, q, x, Math.round(y + my[j] - my[jt]), Math.round(0.3 * T), Math.round(0.2 * T)))
    for (const c of A) { s += c.n; const z = recorte(cz[c.j], w, h, x, y, L, p); if (z && my[c.j] - my[jt] > 0.25 * T) { let u = 0; for (let i = 0; i < z.length; i++) u += z[i] * q[i]; par = Math.max(par, 0) + u } }
    s /= A.length; par /= A.filter((c) => my[c.j] - my[jt] > 0.25 * T).length || 1
    if (s > 0.55 && s - par > 0.15) G.push({ x, y, s, A })
  }
  if (G.length < 5) return null
  // o maior grupo de pontos vizinhos é a anilha
  let gr = []
  const livre = new Set(G)
  for (const g of G) if (livre.has(g)) { const f = [g], o = []; livre.delete(g); while (f.length) { const c = f.pop(); o.push(c); for (const d of livre) if (Math.hypot(d.x - c.x, d.y - c.y) < 1.6 * passo) { livre.delete(d); f.push(d) } } if (o.length > gr.length) gr = o }
  if (gr.length < 5) return null
  const cx = med(gr.map((g) => g.x)), cy = med(gr.map((g) => g.y)), c0 = gr.reduce((a, b) => (Math.hypot(a.x - cx, a.y - cy) <= Math.hypot(b.x - cx, b.y - cy) ? a : b))
  const A = [{ j: jt, x: c0.x, y: c0.y, n: 1 }, ...c0.A.filter((c) => c.n > 0.5)], r = (Math.max(...gr.map((g) => g.y)) - Math.min(...gr.map((g) => g.y))) / 2 + 0.6 * L
  if (A.length < 5) return null
  // centro = meio do que se move junto (a pilha vista em perspectiva); a borda redonda só acerta de leve
  const b0 = centro(cz, w, h, A.map((c) => ({ ...c, x: c.x + Math.round(cx - c0.x), y: c.y + Math.round(cy - c0.y) })), Math.max(0.3 * T, Math.min(0.65 * T, r)))
  const o = Math.hypot(b0.x, b0.y) <= 0.12 * T ? { x: cx - c0.x + b0.x, y: cy - c0.y + b0.y } : { x: cx - c0.x, y: cy - c0.y }
  const sem = A.map((c) => ({ j: c.j, x: Math.round(c.x + o.x), y: Math.round(c.y + o.y) })).map((c) => ({ ...c, q: recorte(cz[c.j], w, h, c.x, c.y, L, p) })).filter((c) => c.q).sort((a, b) => a.j - b.j)
  if (sem.length < 4) return null
  const out = segue(sem, cz, w, h, frames, L, p, T), n = cz.length
  if (out.filter(Boolean).length < 0.6 * n) return null
  const xs = preenche(limpa(out.map((q) => q?.x ?? NaN), 0.15 * T, 3)), ys = preenche(limpa(out.map((q) => q?.y ?? NaN), 0.3 * T, 3)), i0 = out.findIndex(Boolean), i1 = n - 1 - [...out].reverse().findIndex(Boolean)
  const m3 = (v, i) => (v[Math.max(0, i - 1)] + v[i] + v[Math.min(n - 1, i + 1)]) / 3
  return Object.assign(xs.map((_, i) => (i < i0 || i > i1 ? null : { x: m3(xs, i), y: m3(ys, i) })), { pontos: gr.length })
}
