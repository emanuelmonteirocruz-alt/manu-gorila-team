// Supino com halteres filmado torto, do lado dos pés: o halter tapa um braço e o corpo aparece inclinado na imagem.
// Lê com a imagem girada até o tronco ficar de pé e avalia só o braço que aparece bem. Sem DOM: testável em Node.
import { percentile, alturaBraco } from './engine.js'
import { limpa, preenche, segueMao, eixoAntebraco } from './anilhaVideo.js'

const med = (v) => percentile(v, 0.5)
/** Quanto girar a imagem (graus) para o tronco ficar de pé, pelas leituras { ang (quadril → ombro, 0 = de pé, + = caído para a direita), v (visibilidade) }. null = não concordam. */
export function giroDoTronco(L) {
  const B = L.filter((x) => x.v >= 0.6)
  if (B.length < 4) return null
  let best = null
  for (const a of B) { const g = B.filter((b) => Math.abs(b.ang - a.ang) <= 20); if (!best || g.length > best.length) best = g }
  return best.length >= Math.max(4, 0.4 * B.length) ? -med(best.map((x) => x.ang)) : null
}

const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
/** Escolhe o braço (0 esquerdo, 1 direito): o que aparece de verdade tem antebraço comprido e apontando para cima, segurando o halter.
 *  O braço tapado sai curto, dobrado sobre o peito e muda de direção a cada quadro. */
export function bracoVisto(frames) {
  const nota = [0, 1].map((s) => {
    let ok = 0, n = 0
    const braco = []
    for (const F of frames) {
      if (!F.lm) continue
      const P = (i) => ({ x: F.lm[i + s].x * F.W, y: F.lm[i + s].y * F.H }), c = P(13), p = P(15), T = D(P(11), P(23)) || 1
      n++; braco.push(D(P(11), c) / T)
      if (D(c, p) >= 0.3 * T && Math.abs(p.x - c.x) <= 0.85 * (c.y - p.y)) ok++
    }
    return n ? (ok / n) * Math.min(1, med(braco) / 0.45) : 0 // tapado: o modelo põe o cotovelo colado no ombro
  })
  return nota[1] > nota[0] ? 1 : 0
}

/** Prepara os quadros para avaliar um braço só: pontos sem saltos, altura da mão sobre o ombro (conta a repetição) e o outro braço fora da conta. */
export function preparaBraco(frames, cz = null, w = 0, h = 0, s = bracoVisto(frames)) {
  const V = frames.filter((F) => F.lm)
  if (V.length < 15) return null
  const ruim = frames.map((F) => !F.lm)
  const g = (i, e) => frames.map((F, k) => (ruim[k] ? NaN : F.lm[i + s][e] * (e === 'x' ? F.W : F.H)))
  const T = med(V.map((F) => Math.hypot((F.lm[11 + s].x - F.lm[23 + s].x) * F.W, (F.lm[11 + s].y - F.lm[23 + s].y) * F.H)))
  const dt = med(frames.slice(1).map((F, i) => F.t - frames[i].t)) || 0.1, k = (seg) => Math.max(2, Math.round(seg / Math.max(0.02, dt)))
  const m = (v, n) => v.map((_, i) => med(v.slice(Math.max(0, i - n), i + n + 1)))
  // o halter é seguido pela imagem; onde o modelo pôs a mão longe dele, aquela leitura inteira não vale
  let mao = null
  if (cz) {
    const kx = w / frames[0].W, ky = h / frames[0].H, mx = g(17, 'x').map((v, i) => (v + g(19, 'x')[i]) / 2), my = g(17, 'y').map((v, i) => (v + g(19, 'y')[i]) / 2)
    mao = segueMao(cz, w, h, frames, mx.map((x, i) => (Number.isFinite(x) ? { x: x * kx, y: my[i] * ky } : null)), T * ky)
    if (mao) { mao = mao.map((q) => (q ? { x: q.x / kx, y: q.y / ky } : null)); mao.forEach((q, i) => { if (q && !ruim[i] && Math.hypot(q.x - mx[i], q.y - my[i]) > 0.22 * T) ruim[i] = true }) }
  }
  // ombro quase não sai do lugar; cotovelo e mão andam: limpezas diferentes
  const P = {}
  for (const [i, tol, jan, sua] of [[11, 0.2, 0.7, 0.4], [23, 0.3, 0.7, 0.4], [13, 0.22, 0.5, 0.1], [15, 0.35, 0.5, 0.1], [17, 0.35, 0.5, 0.1], [19, 0.35, 0.5, 0.1]])
    P[i] = Object.fromEntries(['x', 'y'].map((e) => [e, m(preenche(limpa(g(i, e), tol * T, k(jan))), Math.max(1, Math.round(sua / Math.max(0.02, dt))))]))
  if (mao) {
    const X = m(preenche(mao.map((q) => q?.x ?? NaN)), 1), Y = m(preenche(mao.map((q) => q?.y ?? NaN)), 1)
    // cotovelo no meio do braço que aparece na imagem (o modelo costuma pôr para dentro)
    const kx = w / frames[0].W, ky = h / frames[0].H
    const eixo = eixoAntebraco(cz, w, h, X.map((x, i) => ({ x: x * kx, y: Y[i] * ky })), P[13].x.map((x, i) => ({ x: x * kx, y: P[13].y[i] * ky })), T * ky)
    const dif = eixo.map((v, i) => (v == null ? NaN : v / kx - P[13].x[i])).map((v) => (Math.abs(v) < 0.35 * T ? v : NaN))
    if (dif.filter(Number.isFinite).length > 0.4 * dif.length) { const c = m(preenche(limpa(dif, 0.15 * T, k(0.5))), Math.max(1, Math.round(0.1 / Math.max(0.02, dt)))); P[13].x = P[13].x.map((x, i) => x + c[i]) }
    // dedos na mão que segura o halter; punho logo abaixo, na direção do cotovelo
    X.forEach((x, i) => {
      const ex = P[13].x[i] - x, ey = P[13].y[i] - Y[i], q = Math.min(0.4, (0.13 * T) / (Math.hypot(ex, ey) || 1))
      P[17].x[i] = P[19].x[i] = x; P[17].y[i] = P[19].y[i] = Y[i]
      P[15].x[i] = x + q * ex; P[15].y[i] = Y[i] + q * ey
    })
  }
  const alt = P[11].y.map((y, i) => (y - P[15].y[i]) / T), hi = percentile(alt, 0.93), lo = percentile(alt, 0.07)
  if (hi - lo < 0.25) return null
  frames.forEach((F, i) => {
    const base = F.lm ?? V[0].lm
    F.lm = base.map((p) => ({ ...p, visibility: 0 })); F.wl = null
    for (const j of [11, 13, 15, 17, 19, 23]) F.lm[j + s] = { ...F.lm[j + s], x: P[j].x[i] / F.W, y: P[j].y[i] / F.H, visibility: 0.95 }
    const u = (alt[i] - lo) / (hi - lo)
    F.braco = { s, T, u, ante: (Math.atan2(P[15].x[i] - P[13].x[i], P[13].y[i] - P[15].y[i]) * 180) / Math.PI, desce: (P[13].y[i] - P[11].y[i]) / T }
    F.sigF = 80 + (25 * (u - 0.35)) / 0.35 // 80 e 105 = limites do exercício: passou de 35% e de 70% do caminho do próprio aluno
    F.peso = { x: (P[17].x[i] + P[19].x[i]) / 2, y: (P[17].y[i] + P[19].y[i]) / 2, anilha: false }
    delete F.barra
  })
  return { s, T }
}

/** Exercício de um braço só: qual braço trabalha (0 ou 1)? O que mais abre e fecha o cotovelo levando a mão junto; o outro fica apoiado. */
export function bracoQueTrabalha(frames) {
  const V = frames.filter((F) => F.lm)
  const anda = [0, 1].map((s) => {
    const P = (F, i) => ({ x: F.lm[i + s].x * F.W, y: F.lm[i + s].y * F.H })
    const T = med(V.map((F) => D(P(F, 11), P(F, 23)))) || 1, xs = V.map((F) => P(F, 15).x), ys = V.map((F) => P(F, 15).y)
    return D({ x: percentile(xs, 0.9), y: percentile(ys, 0.9) }, { x: percentile(xs, 0.1), y: percentile(ys, 0.1) }) / T
  })
  return anda[1] > anda[0] ? 1 : 0
}

/** Elevação lateral: um braço sobe e o outro fica parado? Devolve o braço que sobe (0 ou 1) ou null.
 *  apoiado: só vale se o outro braço está aberto, segurando a torre ou na cintura (dois braços alternados, com o outro solto, não é este exercício). */
export function bracoQueSobe(frames, apoiado = false) {
  const V = [0, 1].map((s) => frames.map((F) => (F.lm ? alturaBraco(F, s) : null)).filter((x) => x != null))
  if (V.some((v) => v.length < 5 || v.length < 0.5 * frames.length)) return null
  const anda = V.map((v) => percentile(v, 0.95) - percentile(v, 0.05)), s = anda[1] > anda[0] ? 1 : 0
  return anda[s] >= 45 && anda[1 - s] <= 25 && (!apoiado || med(V[1 - s]) >= 25) ? s : null
}

/** Agachamento com ajudante: em pé, o modelo às vezes para a perna no meio da canela. O pé não sai do chão, então a leitura com o tornozelo
 *  bem acima do lugar dele (nos 2 s em volta) não vale: joelho e pé vêm dos quadros bons vizinhos. */
export function firmaPernas(frames, T) {
  for (const s of [0, 1]) {
    const y = frames.map((F) => (F.lm ? F.lm[27 + s].y * F.H : NaN)), ruim = frames.map((F, i) => {
      if (!F.lm) return true
      const v = y.filter((q, j) => Number.isFinite(q) && Math.abs(frames[j].t - F.t) <= 2)
      return y[i] < percentile(v, 0.8) - 0.12 * T || (F.lm[25 + s].visibility ?? 0) < 0.3
    })
    if (ruim.filter((r) => !r).length < 8) continue
    for (const j of [25, 27, 29, 31]) for (const e of ['x', 'y']) {
      const v = preenche(frames.map((F, i) => (ruim[i] ? NaN : F.lm[j + s][e])))
      frames.forEach((F, i) => { if (F.lm && ruim[i]) F.lm[j + s] = { ...F.lm[j + s], [e]: v[i], visibility: 0.9 } })
    }
  }
}
/** Agachamento com ajudante: conta pelo quanto o ombro desce (o quadril está tapado). Em pé = o mais alto dos 4 s em volta, então andar até o
 *  suporte e a câmera subindo aos poucos não contam. O sinal sai na escala do exercício: 140 e 160 = 50% e 20% da descida típica do aluno. */
export function sinalAltura(frames) {
  const y = preenche(frames.map((F) => (F.pega ? F.pega.y : NaN))).map((_, i, x) => med(x.slice(Math.max(0, i - 2), i + 3)))
  const d = y.map((v, i) => v - percentile(y.filter((_, j) => Math.abs(frames[j].t - frames[i].t) <= 4), 0.15)), D = percentile(d, 0.95)
  if (!(D > 0)) return
  frames.forEach((F, i) => { if (F.lm) F.sigF = 140 + (20 * (0.5 - d[i] / D)) / 0.3 })
}
