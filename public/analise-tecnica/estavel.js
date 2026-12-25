// Pontos firmes e linha do meio do pé. Sem DOM: testável em Node.
// Roda depois da leitura, com o vídeo inteiro na mão: cada quadro usa os vizinhos de antes E de depois, então o traço não atrasa.
import { mid, percentile, torsoPx } from './engine.js'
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

/** Movimento da câmera pelo fundo (vídeo na mão). Põe F.cam e diz se ela andou. */
export function poeCamera(frames, cz, w, h) {
  const cam = camera(cz, w, h, frames)
  if (cam.anda) frames.forEach((F, i) => { F.cam = { x: (cam.dx[i] * F.W) / w, y: (cam.dy[i] * F.H) / h } })
  return cam
}
