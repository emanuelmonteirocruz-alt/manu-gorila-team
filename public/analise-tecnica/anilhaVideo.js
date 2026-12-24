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
const recorte = (g, w, h, cx, cy, L, p) => {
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

/** cz: imagens em cinza (uma por quadro ou null), w×h. Devolve por quadro { x, y, r } em pixels do cinza, ou null se nenhuma anilha acompanha o aluno. */
export function achaAnilha(cz, w, h, frames, parte = 'shoulder') {
  const kx = w / frames[0].W, ky = h / frames[0].H
  const P = (F, p) => { const q = F.lm && mid(F, p, 'both'); return q ? { x: q.x * kx, y: q.y * ky } : null }
  const Ts = frames.map((F) => { const o = P(F, 'shoulder'), q = P(F, 'hip'); return o && q ? Math.hypot(o.x - q.x, o.y - q.y) : NaN }), T = percentile(Ts, 0.9)
  if (!(T > 12)) return null
  const bruto = frames.map((F) => P(F, parte)?.y ?? NaN)
  const ry = preenche(limpa(bruto, 0.35 * T)), hx = med(frames.map((F) => P(F, 'hip')?.x ?? NaN))
  if (percentile(ry, 0.95) - percentile(ry, 0.05) < 0.4 * T) return null
  // quadros de busca espalhados no vídeo
  const N = Math.min(26, frames.length), ks = []
  for (let i = 0; i < N; i++) { let j = Math.round(((i + 0.5) * frames.length) / N); while (j < frames.length && !cz[j]) j++; if (j < frames.length && !ks.includes(j)) ks.push(j) }
  const C = []
  for (const j of ks) {
    const cy = h / 2
    // região: até 2 troncos do quadril para os lados, altura toda
    for (const c of circulos(cz[j], w, h, { x: hx, y: cy - T / 2 }, { x: hx, y: cy + T / 2 }, 12, { x: hx, y: cy }, { rx: 2 * T, ry: h })) if (c.cob >= 0.7) C.push({ ...c, j })
  }
  // par (quadro com o aluno embaixo, quadro com ele em cima) → reta "altura da anilha × altura do aluno"; ganha a que explica mais quadros
  const H = []
  for (const a of C) for (const b of C) {
    const d = ry[a.j] - ry[b.j], dy = a.y - b.y
    if (d < 0.35 * T || dy < 0.25 * T || dy > 2.2 * d || dy < 0.3 * d || Math.abs(a.x - b.x) > 0.5 * T || Math.abs(a.r - b.r) > 0.25 * a.r) continue
    const m = dy / d, mx = (a.x - b.x) / d, por = {}
    for (const c of C) {
      const y = b.y + m * (ry[c.j] - ry[b.j]), x = b.x + mx * (ry[c.j] - ry[b.j]), e = Math.hypot((c.x - x) / 0.18, (c.y - y) / 0.3) / T
      if (e < 1 && Math.abs(c.r - a.r) < 0.25 * a.r) { const v = c.v * (1 - 0.5 * e); if (!por[c.j] || v > por[c.j].v2) por[c.j] = { ...c, v2: v } }
    }
    const L = Object.values(por), s = L.reduce((t, c) => t + c.v2, 0)
    if (L.length < Math.max(4, 0.3 * ks.length)) continue
    const ig = H.find((q) => Math.abs(q.b.x - b.x) < 0.25 * T && Math.abs(q.yb - (b.y - m * ry[b.j])) < 0.3 * T && Math.abs(q.m - m) < 0.35)
    if (!ig) H.push({ s, L, m, b, yb: b.y - m * ry[b.j] }); else if (s > ig.s) Object.assign(ig, { s, L, m, b, yb: b.y - m * ry[b.j] })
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
      const mx = med(A.map((d) => ry[d.j])), my = med(A.map((d) => d.y))
      let sxy = 0, sxx = 0, syy = 0
      for (const d of A) { sxy += (ry[d.j] - mx) * (d.y - my); sxx += (ry[d.j] - mx) ** 2; syy += (d.y - my) ** 2 }
      const cor = sxy / (Math.sqrt(sxx * syy) || 1), anda = Math.max(...A.map((d) => d.y)) - Math.min(...A.map((d) => d.y))
      if (cor < 0.7 || anda < 0.25 * T || sxy / sxx < 0.3) continue
      const s = A.reduce((t, d) => t + d.n, 0) * cor
      if (!fica || s > fica.s) fica = { s, A, r, L, p }
    }
  }
  if (!fica) return null
  const { L, p } = fica, o = centro(cz, w, h, fica.A, fica.r)
  const sem = fica.A.map((c) => ({ j: c.j, x: Math.round(c.x + o.x), y: Math.round(c.y + o.y) })).map((c) => ({ ...c, q: recorte(cz[c.j], w, h, c.x, c.y, L, p) })).filter((c) => c.q).sort((a, b) => a.j - b.j)
  if (sem.length < 3 || fica.A.length < 0.52 * ks.length) return null // anilha de verdade aparece na maior parte do vídeo; parede e móvel que casam por acaso, não
  const n = cz.length, out = Array(n).fill(null)
  // segue a imagem da anilha a partir de cada quadro certo, para frente e para trás; fica a melhor nota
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
  const xs = preenche(limpa(out.map((o) => o?.x ?? NaN), 0.15 * T, 3)), ys = preenche(limpa(out.map((o) => o?.y ?? NaN), 0.3 * T, 3))
  const m3 = (v, i) => (v[Math.max(0, i - 1)] + v[i] + v[Math.min(n - 1, i + 1)]) / 3
  return { r: o.r, k: o.k, T, sementes: sem.length, lidos: out.filter(Boolean).length / n, pos: xs.map((_, i) => ({ x: m3(xs, i), y: m3(ys, i) })) }
}
