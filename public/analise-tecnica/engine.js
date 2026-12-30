// Engine da análise ao vivo: geometria, exercícios, contagem com histerese, checagens, nota, relatório.
// Sem DOM: testável em Node. Coordenadas em pixels do vídeo (x direita, y para baixo).

export const IDX = {
  nose: [0, 0], ear: [7, 8], shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16],
  hip: [23, 24], knee: [25, 26], ankle: [27, 28], heel: [29, 30], foot: [31, 32],
}
export const VIS = 0.5

// ───────────────────────── geometria
export function pt(F, part, s) {
  const p = F.lm?.[IDX[part][s]]
  if (!p || (p.visibility ?? 0) < VIS || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return null
  return { x: p.x * F.W, y: p.y * F.H }
}
const sidesOf = (side) => (side === 'both' ? [0, 1] : [side])

export function mid(F, part, side) {
  let x = 0, y = 0, n = 0
  for (const s of sidesOf(side)) { const p = pt(F, part, s); if (p) { x += p.x; y += p.y; n++ } }
  return n ? { x: x / n, y: y / n } : null
}

export function angle3(a, b, c) {
  const ux = a.x - b.x, uy = a.y - b.y, uz = (a.z ?? 0) - (b.z ?? 0)
  const wx = c.x - b.x, wy = c.y - b.y, wz = (c.z ?? 0) - (b.z ?? 0)
  const nu = Math.hypot(ux, uy, uz), nw = Math.hypot(wx, wy, wz)
  if (!nu || !nw) return null
  return (Math.acos(Math.max(-1, Math.min(1, (ux * wx + uy * wy + uz * wz) / (nu * nw)))) * 180) / Math.PI
}

/** Ângulo na articulação do meio. Usa os pontos 3D do MediaPipe (metros) quando existem; null se algum ponto não estiver visível. */
export function jointAngle(F, joint, s) {
  const p = joint.map((part) => pt(F, part, s))
  if (p.some((x) => !x)) return null
  const ids = joint.map((part) => IDX[part][s])
  if (F.wl?.[ids[0]]) return angle3(F.wl[ids[0]], F.wl[ids[1]], F.wl[ids[2]])
  return angle3(p[0], p[1], p[2])
}

export function ang(F, joint, side) {
  if (side !== 'both') return jointAngle(F, joint, side)
  const a = jointAngle(F, joint, 0), b = jointAngle(F, joint, 1)
  if (a == null) return b
  if (b == null) return a
  return (a + b) / 2
}

/** Inclinação do tronco (quadril → ombro) em relação à vertical. Com `signed`, positivo = tronco à frente (lado do rosto). */
export function trunkLean(F, side, signed) {
  const sh = mid(F, 'shoulder', side), hp = mid(F, 'hip', side)
  if (!sh || !hp) return null
  let dx = (sh.x - hp.x) * (F.fx ?? 1) // diagonal: a horizontal aparece encolhida (vista.js)
  const dy = sh.y - hp.y
  if (signed) {
    const nose = pt(F, 'nose', 0)
    if (nose) dx *= Math.sign(nose.x - sh.x) || 1
    return (Math.atan2(dx, -dy) * 180) / Math.PI
  }
  return (Math.atan2(Math.abs(dx), -dy) * 180) / Math.PI
}

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

export function torsoPx(F, side) {
  const sh = mid(F, 'shoulder', side), hp = mid(F, 'hip', side)
  return sh && hp ? dist(sh, hp) : null
}

// ───────────────────────── estatística
const over = (samples, fn) => {
  const v = []
  for (const s of samples) { const x = fn(s.F, s); if (x != null && Number.isFinite(x)) v.push(x) }
  return v
}
const enough = (v, samples) => v.length >= Math.max(2, Math.ceil(samples.length * 0.3))
export const MIN = (v) => Math.min(...v)
export const MAX = (v) => Math.max(...v)
export const RANGE = (v) => MAX(v) - MIN(v)
export const MEAN = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN)
function measure(samples, fn, agg) {
  const v = over(samples, fn)
  return enough(v, samples) ? agg(v) : null
}
const deg = (v) => `${Math.round(v)}°`
const sec = (v) => `${v.toFixed(1).replace('.', ',')} s`
const pct = (v) => `${Math.round(v * 100)}%`
const R = (v, ok, txt) => ({ v, ok, txt })

// ───────────────────────── exercícios
const KNEE = ['hip', 'knee', 'ankle']
const HIP = ['shoulder', 'hip', 'knee']
const ELBOW = ['shoulder', 'elbow', 'wrist']
const ABD = ['hip', 'shoulder', 'elbow']

/** Checagem: id, rótulo, peso na nota, critério numérico, comando verbal, correção, avaliação por repetição e sinal ao vivo. */
function chk(id, label, weight, crit, cue, fix, evalFn, live) {
  return { id, label, weight, crit, cue, fix, eval: evalFn, live, pat: false }
}

const eccCheck = (min, weight, cue) =>
  chk('ecc', 'Fase excêntrica controlada', weight, `≥ ${String(min).replace('.', ',')} s`, cue,
    `Controlar a volta do movimento em pelo menos ${String(min).replace('.', ',')} s`,
    (r) => R(r.ecc, r.ecc >= min, sec(r.ecc)))

/** Quadro com os dois membros lidos de verdade: segmentos esquerdo e direito de tamanho parecido (até 1,5×).
 *  Um braço "pulando" para o halter ou para o fundo fica muito mais comprido que o outro: esse quadro não entra na simetria. */
function ladosLidos(F, joint) {
  const segs = [[joint[0], joint[1]], [joint[1], joint[2]]]
  for (const [p, q] of segs) {
    const a0 = pt(F, p, 0), b0 = pt(F, q, 0), a1 = pt(F, p, 1), b1 = pt(F, q, 1)
    if (!a0 || !b0 || !a1 || !b1) return false
    const l0 = dist(a0, b0), l1 = dist(a1, b1)
    if (!l0 || !l1 || Math.max(l0, l1) / Math.min(l0, l1) > 1.5) return false
  }
  return true
}
const symCheck = (joint, limit, weight, cue) =>
  chk('sym', 'Simetria esquerda/direita', weight, `diferença ≤ ${limit}°`, cue,
    'Igualar os dois lados: mesma amplitude e mesmo ritmo',
    (r) => {
      const v = measure(r.samples, (F) => {
        if (!ladosLidos(F, joint)) return null
        const a = jointAngle(F, joint, 0), b = jointAngle(F, joint, 1)
        return a == null || b == null ? null : Math.abs(a - b)
      }, MEAN)
      return v == null ? null : { ...R(v, v <= limit, deg(v)), win: [r.t0, r.t1] }
    },
    (F) => {
      if (!ladosLidos(F, joint)) return null
      const a = jointAngle(F, joint, 0), b = jointAngle(F, joint, 1)
      if (a == null || b == null) return null
      const d = Math.abs(a - b)
      return d <= limit * 1.5 ? { ok: true } : { ok: false, bones: joint.includes('knee') ? [['hip', 'knee'], ['knee', 'ankle']] : [['shoulder', 'elbow'], ['elbow', 'wrist']], msg: `Lados diferentes: ${deg(d)}` }
    })


// ───────────────────────── construtores de checagem (exercícios novos)
const angLE = (id, label, w, what, joint, lim, cue, fix, pick = (r) => r.samples) =>
  chk(id, label, w, `${what} ≤ ${lim}°`, cue, fix, (r, c) => { const v = measure(pick(r), (F) => ang(F, joint, c.side), MIN); return v == null ? null : R(v, Math.round(v) <= lim, deg(v)) })
const angGE = (id, label, w, what, joint, lim, cue, fix, pick = (r) => r.samples) =>
  chk(id, label, w, `${what} ≥ ${lim}°`, cue, fix, (r, c) => { const v = measure(pick(r), (F) => ang(F, joint, c.side), MAX); return v == null ? null : R(v, Math.round(v) >= lim, deg(v)) })
const trunkRange = (id, label, w, lim, cue, fix) =>
  chk(id, label, w, `oscilação ≤ ${lim}°`, cue, fix, (r, c) => { const v = measure(r.samples, (F) => trunkLean(F, c.side, false), RANGE); return v == null ? null : R(v, Math.round(v) <= lim, deg(v)) },
    (F, c, cur) => { const v = measure(cur?.samples ?? [], (G) => trunkLean(G, c.side, false), RANGE); return v == null || Math.round(v) <= lim ? null : { ok: false, bones: [['shoulder', 'hip']], msg: `Tronco balançando: ${deg(v)}` } })
const trunkFwdMax = (id, label, w, lim, cue, fix) =>
  chk(id, label, w, `≤ ${lim}° da vertical`, cue, fix,
    (r, c) => { const v = measure(r.samples, (F) => trunkLean(F, c.side, true), MAX); return v == null ? null : R(v, Math.round(v) <= lim, deg(v)) },
    (F, c) => { const v = trunkLean(F, c.side, true); return v == null ? null : v <= lim + 5 ? { ok: true } : { ok: false, bones: [['shoulder', 'hip']], msg: `Tronco ${deg(v)} (máx. ${lim}°)` } })
const trunkBackMax = (id, label, w, lim, cue, fix, pick = (r) => r.top) =>
  chk(id, label, w, `inclinação para trás ≤ ${lim}°`, cue, fix, (r, c) => { const v = measure(pick(r), (F) => trunkLean(F, c.side, true), MIN); return v == null ? null : R(Math.max(0, -v), -v <= lim, deg(Math.max(0, -v))) })
const xPath = (id, label, w, lim, part, cue, fix, pick = (r) => r.samples) =>
  chk(id, label, w, `desvio horizontal ≤ ${Math.round(lim * 100)}% do tronco`, cue, fix, (r, c) => { const v = measure(pick(r), (F) => mid(F, part, c.side)?.x, RANGE); return v == null || !c.torso ? null : R(v / c.torso, v / c.torso <= lim, pct(v / c.torso)) })
const yRange = (id, label, w, lim, part, cue, fix) =>
  chk(id, label, w, `sobe/desce ≤ ${Math.round(lim * 100)}% do tronco`, cue, fix, (r, c) => { const v = measure(r.samples, (F) => mid(F, part, c.side)?.y, RANGE); return v == null || !c.torso ? null : R(v / c.torso, v / c.torso <= lim, pct(v / c.torso)) })
/** Quadril subindo antes do ombro, na hora: compara quanto cada um já subiu desde o chão, em tamanhos de tronco. */
function hipsFirstLive(F, cur) {
  const s0 = cur?.rise?.[0] ?? cur?.samples?.[0] // fundo de verdade (quadril mais baixo), não o início marcado pelo ângulo
  if (!s0 || F.t > (cur.tx ?? F.t) + 0.1) return null // só na subida
  const h0 = mid(s0.F, 'hip', 'both'), o0 = mid(s0.F, 'shoulder', 'both'), h = mid(F, 'hip', 'both'), o = mid(F, 'shoulder', 'both'), tr = torsoPx(s0.F, 'both')
  if (!h0 || !o0 || !h || !o || !tr) return null
  return (h0.y - h.y) / tr - (o0.y - o.y) / tr <= HIP_LEAD ? { ok: true } : { ok: false, bones: [['shoulder', 'hip'], ['hip', 'knee']], msg: 'Quadril subindo antes do ombro' }
}
/** Quadril à frente do ombro na saída do chão (terra): do quadril mais baixo até a metade da subida, quanto o quadril subiu a mais que o ombro,
 *  em comprimentos de tronco. Só a altura na tela: vale de lado e na diagonal (girar a câmera não muda a altura). 0 = sobem juntos. */
export const HIP_LEAD = 0.15
export function hipLead(seq) {
  const P0 = seq.map((s) => ({ t: s.t, h: mid(s.F, 'hip', 'both'), o: mid(s.F, 'shoulder', 'both') })).filter((p) => p.h && p.o)
  if (P0.length < 4) return null
  // mediana de 3 quadros: um quadro com o ponto pulando não vira o fundo nem o pico (com mais quadros analisados, mais ruído aparece)
  const m3 = (i, k, c) => { const v = [P0[Math.max(0, i - 1)][k][c], P0[i][k][c], P0[Math.min(P0.length - 1, i + 1)][k][c]].sort((x, y) => x - y); return v[1] }
  const P = P0.map((p, i) => ({ t: p.t, h: { x: m3(i, 'h', 'x'), y: m3(i, 'h', 'y') }, o: { x: m3(i, 'o', 'x'), y: m3(i, 'o', 'y') } }))
  let topI = 0
  P.forEach((p, i) => { if (p.h.y < P[topI].h.y) topI = i })
  let bI = 0
  for (let i = 0; i <= topI; i++) if (P[i].h.y > P[bI].h.y) bI = i
  const b = P[bI], tr = dist(b.h, b.o), rise = b.h.y - P[topI].h.y
  if (!tr || rise < 0.2 * tr) return null
  let v = 0, t1 = b.t, hr = 0, sr = 0
  for (let i = bI; i <= topI; i++) {
    const p = P[i]
    if (b.h.y - p.h.y > 0.5 * rise) break
    const e = ((b.h.y - p.h.y) - (b.o.y - p.o.y)) / tr
    if (e >= v) { v = e; hr = (b.h.y - p.h.y) / tr; sr = (b.o.y - p.o.y) / tr }
    t1 = p.t
  }
  // win = trecho medido (do fundo à metade da subida), usado para marcar o erro no vídeo; hr/sr = quanto quadril e ombro subiram no pior instante
  return { v, win: [b.t, t1], hr, sr }
}
const heelChk = (w) =>
  chk('heel', 'Calcanhar no chão', w, 'subida ≤ 8% da canela', 'Calcanhar no chão', 'Manter o calcanhar apoiado: peso no meio do pé',
    (r, c) => {
      const s0 = r.samples.slice(0, 3).map((s) => pt(s.F, 'heel', c.side)).filter(Boolean)
      const sh = MEAN(over(r.samples.slice(0, 5), (F) => { const k = pt(F, 'knee', c.side), a = pt(F, 'ankle', c.side); return k && a ? dist(k, a) : null }))
      if (!s0.length || !Number.isFinite(sh)) return null
      const base = MEAN(s0.map((p) => p.y))
      const v = measure(r.samples, (F) => { const h = pt(F, 'heel', c.side); return h ? (base - h.y) / sh : null }, MAX)
      return v == null ? null : R(v, v <= 0.08, pct(Math.max(0, v)))
    })

/** Vista de lado: largura dos ombros bem menor que o tronco (de frente ≈ 0,8–1,0; de lado < 0,45). */
export function isLateral(F) {
  const s0 = F.lm?.[11], s1 = F.lm?.[12], h0 = F.lm?.[23], h1 = F.lm?.[24]
  if (!s0 || !s1 || !h0 || !h1) return null
  const sw = Math.abs(s0.x - s1.x) * F.W
  const tr = Math.hypot(((s0.x + s1.x) - (h0.x + h1.x)) / 2 * F.W, ((s0.y + s1.y) - (h0.y + h1.y)) / 2 * F.H)
  return tr ? sw / tr < 0.45 : null
}
const lateralRep = (r) => { const v = r.samples.map((s) => isLateral(s.F)).filter((x) => x != null); return v.length > 0 && v.filter(Boolean).length > v.length / 2 }

/** Progresso (0 a 1) de quadril e ombro na subida: quadril adiantado em relação ao ombro = a subida vira um stiff. */
export function riseLead(samples) {
  const hip = (F) => mid(F, 'hip', 'both')?.y, sh = (F) => mid(F, 'shoulder', 'both')?.y
  const pts = samples.map((s) => ({ t: s.t, h: hip(s.F), s: sh(s.F) })).filter((p) => p.h != null && p.s != null)
  if (pts.length < 4) return null
  const a = pts[0], b = pts[pts.length - 1]
  const H = a.h - b.h, S = a.s - b.s
  const tr = Math.hypot(a.h - a.s, 0) || 1
  if (H < 0.15 * tr || S < 0.15 * tr) return null
  return { H, S, series: pts.map((p) => ({ t: p.t, hp: (a.h - p.h) / H, sp: (a.s - p.s) / S, hy: p.h })), a, b }
}

/** Ângulo (3D) entre os dois braços (ombro → cotovelo): 0° = paralelos à frente, ~180° = abertos para os lados. */
function armsSpread(F) {
  const v = []
  for (const s of [0, 1]) {
    const a = pt(F, 'shoulder', s), b = pt(F, 'elbow', s)
    if (!a || !b) return null
    const i = IDX.shoulder[s], j = IDX.elbow[s]
    v.push(F.wl?.[i] && F.wl?.[j] ? { x: F.wl[j].x - F.wl[i].x, y: F.wl[j].y - F.wl[i].y, z: F.wl[j].z - F.wl[i].z } : { x: b.x - a.x, y: b.y - a.y, z: 0 })
  }
  const d = (p, q) => p.x * q.x + p.y * q.y + p.z * q.z, n = (p) => Math.hypot(p.x, p.y, p.z)
  const den = n(v[0]) * n(v[1])
  return den ? (Math.acos(Math.max(-1, Math.min(1, d(v[0], v[1]) / den))) * 180) / Math.PI : null
}


/** Inclinação da coxa (quadril → joelho) em relação à vertical, como sinal 180° (em pé) → 90° (coxa paralela) → menos (mais fundo).
 *  Conta a repetição pela profundidade da coxa, não pelo ângulo do joelho: quem leva o quadril mais para trás (fêmur longo, tornozelo com
 *  pouca mobilidade) flexiona menos o joelho para a mesma profundidade e deixaria de ser contado. */
function thighSignal(F, side) {
  const h = pt(F, 'hip', side), k = pt(F, 'knee', side)
  if (!h || !k) return null
  // de frente a coxa aponta para a câmera: vale a altura do quadril sobre o joelho contra o tamanho da coxa em pé
  if (F.coxa) return 180 - (Math.acos(Math.max(-1, Math.min(1, (k.y - h.y) / F.coxa))) * 180) / Math.PI
  const dx = (k.x - h.x) * (F.fx ?? 1), dy = k.y - h.y, len = Math.hypot(dx, dy)
  if (!len) return null
  return 180 - (Math.acos(Math.max(-1, Math.min(1, dy / len))) * 180) / Math.PI
}
const thighShow = (v) => ['Coxa', `${Math.round(180 - v)}° da vertical`]

/** Supino com halteres de frente (câmera nos pés): altura dos cotovelos em relação aos ombros, em larguras de ombro (100 = na linha do ombro).
 *  Do pé do banco o antebraço aponta para a câmera e o punho some atrás do halter: o ângulo do cotovelo não serve para contar; a altura do cotovelo sim. */
function pressSignal(F) {
  // no fundo o halter cobre ombro e cotovelo: a visibilidade cai, mas a posição estimada continua boa (aceita a partir de 0,2)
  const P = (part, s) => { const p = F.lm?.[IDX[part][s]]; return p && (p.visibility ?? 0) >= 0.2 ? { x: p.x * F.W, y: p.y * F.H } : null }
  const v = []
  const a = P('shoulder', 0), b = P('shoulder', 1)
  if (!a || !b) return null
  const sw = dist(a, b)
  if (!sw) return null
  for (const s of [0, 1]) { const sh = P('shoulder', s), el = P('elbow', s); if (sh && el) v.push((sh.y - el.y) / sw) }
  if (v.length < 2) return null
  return 100 + 100 * Math.max(-1.2, Math.min(1.5, (v[0] + v[1]) / 2))
}
/** Altura do cotovelo acima do ombro, em larguras de ombro (negativo = abaixo), por lado. */
function elbowRise(F, s) {
  const P = (part, k) => { const p = F.lm?.[IDX[part][k]]; return p && (p.visibility ?? 0) >= 0.2 ? { x: p.x * F.W, y: p.y * F.H } : null }
  const a = P('shoulder', 0), b = P('shoulder', 1), sh = P('shoulder', s), el = P('elbow', s)
  if (!a || !b || !sh || !el) return null
  const sw = dist(a, b)
  return sw ? (sh.y - el.y) / sw : null
}
const MEDIAN = (v) => percentile(v, 0.5)
const pressShow = (v) => ['Cotovelos', v >= 100 ? 'acima do ombro' : 'abaixo do ombro']

/** Sinal principal da contagem: ângulo da articulação, ou `sig` quando o exercício não tem uma articulação única (voador). */
export function signal(F, ex, side) { return F.sigF !== undefined ? F.sigF : ex.sig ? ex.sig(F, side) : ang(F, ex.joint, side) }

// ── elevação lateral de um braço só (cross): medida pela imagem, no braço que sobe. O outro fica apoiado na torre e não entra na conta.
/** Altura do braço em graus: 0 = braço para baixo, 90 = cotovelo na linha do ombro. Vem da horizontal, não do tronco, que pode estar inclinado. */
export const alturaBraco = (F, s) => { const o = pt(F, 'shoulder', s), c = pt(F, 'elbow', s); return o && c ? 90 + (Math.atan2(o.y - c.y, Math.abs(c.x - o.x)) * 180) / Math.PI : null }
/** Quanto o antebraço aponta para cima (graus acima da horizontal, para fora do corpo): positivo = mão acima do cotovelo. */
const maoAcima = (F, s) => {
  const c = pt(F, 'elbow', s), m = pt(F, 'wrist', s), o = pt(F, 'shoulder', s)
  return c && m && o ? (Math.atan2(c.y - m.y, (Math.sign(c.x - o.x) || 1) * (m.x - c.x)) * 180) / Math.PI : null
}
/** Abertura do cotovelo: a maior entre a leitura 3D e a da imagem (cada uma, sozinha, às vezes sai mais dobrada do que é). */
const cotoveloAberto = (F, s) => {
  const a = jointAngle(F, ELBOW, s), p = ELBOW.map((x) => pt(F, x, s))
  return a == null || p.some((x) => !x) ? null : Math.max(a, angle3(p[0], p[1], p[2]))
}
/** Leituras no topo: até 8° do ponto mais alto, no máximo 0,4 s em volta dele (sem leitura bastante, os 3 quadros mais próximos). */
const noTopo = (r) => {
  const m = r.samples.reduce((a, b) => (b.raw > a.raw ? b : a)), T = r.samples.filter((x) => Math.abs(x.t - m.t) <= 0.4 && x.raw >= m.raw - 8)
  return T.length >= 3 ? T : r.samples.slice().sort((a, b) => Math.abs(a.t - m.t) - Math.abs(b.t - m.t)).slice(0, 3).sort((a, b) => a.t - b.t)
}
/** Acima da linha do ombro: até 100° certo, até 104° perto do limite (erro normal da câmera), depois disso erro. */
const ALTO = 100, ALTO_ERRO = 104
/** Maior altura mantida por 0,1 s, ligando os quadros por reta: em celular rápido um quadro solto não reprova; em celular lento o topo não se perde entre dois quadros. */
const altoSustentado = (r, fn, d = 0.05) => {
  const q = r.samples.map((x) => ({ t: x.t, v: fn(x.F) })).filter((x) => x.v != null)
  if (q.length < 3) return null
  const em = (t) => { const i = q.findIndex((x) => x.t >= t), b = q[i], p = q[i - 1]; return i <= 0 ? null : p.v + ((b.v - p.v) * (t - p.t)) / Math.max(1e-6, b.t - p.t) }
  let m = null
  for (let t = q[0].t + d; t <= q[q.length - 1].t - d; t += 0.0125) {
    const v = Math.min(em(t - d) ?? 999, em(t + d) ?? 999, ...q.filter((x) => Math.abs(x.t - t) < d).map((x) => x.v))
    if (v < 999 && (!m || v > m.v)) m = { v, t }
  }
  return m && { v: m.v, win: [m.t - 0.15, m.t + 0.35] }
}
const UNI = { baixo: 75, alto: ALTO, mao: 20, cot: 130, de: 50 }
/** Valor sustentado no topo (um quadro solto não decide) e o trecho que fica marcado no vídeo. */
const topoUni = (r, fn, ok) => { const T = noTopo(r), v = over(T, fn); if (!v.length) return null; const x = percentile(v, 0.5); return { ...R(x, ok(Math.round(x)), deg(x)), win: [T[0].t, Math.max(T[T.length - 1].t, T[0].t + 0.5)] } }

/**
 * rest: posição de repouso do ângulo principal ('high' = começa estendido).
 * lo/hi: limiares com histerese. Fora do repouso = passou de `lo` (rest high) ou de `hi` (rest low); volta ao repouso só cruzando o outro limiar.
 * alpha: suavização EMA. holdMs: debounce (a condição tem que durar esse tempo). minRepMs: repetição mais curta aceita.
 * phases: [saindo do repouso, extremo, voltando, repouso]. ecc: qual metade é a excêntrica. conDir: +1 = concêntrica sobe, -1 = desce.
 * key: ponto da trajetória/barra; ref: articulação de referência do gráfico de altura.
 */
/** Barra até a frente da canela (perna.js), em canelas: valor sustentado na repetição (não um quadro só). null sem leitura. */
const barraLonge = (sm) => { const v = sm.map((x) => x.F.barra?.d).filter((x) => x != null); return v.length >= 4 ? percentile(v, 0.85) : null }
const barraR = (sm, lim0) => { const v = barraLonge(sm), lim = lim0 * (sm[0]?.F.fx ? 1.15 : 1); // diagonal: medida menos fina, exige mais
   return v == null ? null : R(v, v <= lim, `~${Math.max(0, Math.round(v * 40))} cm`) }

/** Medidas da câmera de frente (só entram quando o vídeo é de frente). O que já vem torto do ângulo da câmera (F.zero, em pé) é descontado. */
const FR = {
  joelhos: (F) => { const k0 = pt(F, 'knee', 0), k1 = pt(F, 'knee', 1), a0 = pt(F, 'ankle', 0), a1 = pt(F, 'ankle', 1); if (!F.zero || !k0 || !k1 || !a0 || !a1 || (F.sigF ?? 180) > 150) return null; const d = Math.abs(a0.x - a1.x); return d ? Math.abs(k0.x - k1.x) / d : null },
  centro: (F) => { const h = mid(F, 'hip', 'both'), a = pt(F, 'ankle', 0), b = pt(F, 'ankle', 1); return h && a && b && F.zero ? Math.abs(h.x - (a.x + b.x) / 2 - F.zero.centro) / F.zero.tronco : null },
}
const deFr = (id, label, w, m, op, lim, crit, cue, fix, bones, msg) => {
  const bom = (v) => (op === '>=' ? v >= lim : v <= lim), txt = (v) => (m === 'joelhos' ? v.toFixed(2).replace('.', ',') : pct(v))
  const k = chk(id, label, w, crit, cue, fix,
    (r) => { const v = measure(r.samples, FR[m], (x) => percentile(x, op === '>=' ? 0.1 : 0.9)); return v == null ? null : R(v, bom(v), txt(v)) },
    (F) => { const v = FR[m](F); return v == null ? null : { ok: bom(v), quase: op === '>=' ? v < lim * 1.1 : v > lim * 0.75, bones, msg } })
  k.soFrente = true
  return k
}
const frJoelhos = () => deFr('knees', 'Abertura dos joelhos', 25, 'joelhos', '>=', 0.85, 'distância joelhos/tornozelos ≥ 0,85', 'Joelhos para fora', 'Empurrar os joelhos para fora, na direção dos pés', [['hip', 'knee'], ['knee', 'ankle']], 'Joelhos fechando')
const frCentro = () => deFr('centro', 'Desvio lateral do quadril', 15, 'centro', '<=', 0.12, 'desvio ≤ 12% do tronco', 'Peso igual nas duas pernas', 'Manter o quadril no meio dos dois pés, sem fugir para um lado', [['shoulder', 'hip'], ['hip', 'knee']], 'Quadril para um lado')

// ── afundo e hack invertido: contam pelo joelho. No afundo a coxa da frente já sai inclinada em pé, e no hack invertido o corpo inteiro sai inclinado:
// pela coxa (como no agachamento) o topo nunca chegava ao limite e a repetição se perdia.
/** Joelho pela imagem de lado (a leitura 3D sai mais dobrada no topo); de frente, a 3D. */
const joelhoLado = (F, side) => { const p = KNEE.map((x) => pt(F, x, side)); return p.some((x) => !x) ? null : isLateral(F) === false ? jointAngle(F, KNEE, side) : angle3(p[0], p[1], p[2]) }
const joelhoShow = (v) => ['Joelho', `${Math.round(v)}°`]
/** Tronco deitando na subida: graus a mais que no fundo da própria repetição, enquanto o joelho abre (de 10° até 85% do caminho).
 *  Um pico solto não vale: tem que durar 0,05 s e se repetir em 2 de 3 repetições (confirmaSeguidas). Leitura tremendo no fundo (mais de 12° parado) não é medida. */
export const DEITA_HACK = 4
export function troncoSubindo(r, side) {
  const fundo = over(r.samples.filter((x) => Math.abs(x.t - r.tx) <= 0.2), (F) => trunkLean(F, side, false))
  const e = r.extremeA, fim = r.con.length ? Math.max(...r.con.map((x) => x.raw)) : e
  const W = r.con.filter((x) => x.raw >= e + 10 && x.raw <= e + 0.85 * (fim - e))
  if (fundo.length < 2 || W.length < 2 || RANGE(fundo) > 12) return null
  const m = altoSustentado({ samples: r.con.filter((x) => x.t >= W[0].t - 0.12 && x.t <= W[W.length - 1].t + 0.12) }, (F) => trunkLean(F, side, false), 0.025)
  return m && { v: m.v - percentile(fundo, 0.5), win: [W[0].t, Math.max(W[W.length - 1].t, W[0].t + 0.7)] }
}
/** Erro que só vale quando se repete: 2 vezes em 3 repetições seguidas (uma sozinha pode ser tremor da leitura). Refeito a cada repetição. */
export function confirmaSeguidas(reps, ex) {
  for (const k of ex.checks) {
    if (!k.seguidas) continue
    const C = reps.map((r) => r.checks.find((c) => c.id === k.id)), ruim = C.map((c) => !!c?.measured && !!c.bruto)
    C.forEach((c, i) => { if (c?.measured) c.ok = !(ruim[i] && [1, 2].some((d) => ruim[i - d] || ruim[i + d])) })
  }
  for (const r of reps) { r.lineChecks = r.checks.filter((c) => c.pat && c.measured); r.lineFails = r.lineChecks.filter((c) => !c.ok) }
}
/** Tronco no começo da série (topo da 1ª repetição): a referência é o próprio aluno. */
const troncoInicio = (r, c) => { const v = over((c.reps?.[0] ?? r).samples.slice(0, 5), (F) => trunkLean(F, c.side, true)); return v.length ? percentile(v, 0.5) : null }
/** Calcanhar em relação à ponta do mesmo pé, em canelas (positivo = calcanhar mais alto): não muda com a câmera na mão. */
const calcAlto = (F, s) => { const h = pt(F, 'heel', s), f = pt(F, 'foot', s), k = pt(F, 'knee', s), a = pt(F, 'ankle', s); return h && f && k && a ? (f.y - h.y) / (dist(k, a) || 1) : null }
const CAI = 15, COXA = 25, CALC = 0.15
const coxaDaParalela = (F, s) => { const v = thighSignal(F, s); return v == null ? null : v - 90 }
/** Afundo: qual perna está na frente (para onde o rosto aponta). null enquanto os pés estão juntos. */
export function pernaDaFrente(frames) {
  const v = []
  for (const F of frames) {
    if (!F.lm) continue
    const a = pt(F, 'ankle', 0), b = pt(F, 'ankle', 1), h = mid(F, 'hip', 'both'), n = pt(F, 'nose', 0), o = mid(F, 'shoulder', 'both'), T = torsoPx(F, 'both')
    if (a && b && h && n && o && T && Math.abs(a.x - b.x) > 0.6 * T) v.push((b.x - a.x) * (Math.sign(n.x - o.x) || 1) > 0 ? 1 : 0)
  }
  if (v.length < 5) return null
  const um = MEAN(v)
  return um >= 0.7 ? 1 : um <= 0.3 ? 0 : null
}

export const EXERCISES = [
  {
    id: 'agachamento', name: 'Agachamento', view: 'lateral', joint: KNEE, sig: thighSignal, sigShow: thighShow, rest: 'high', lo: 140, hi: 160, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Descida', 'Fundo', 'Subida', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'shoulder', label: 'barra (ombros)' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'fundo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do quadril (~1 m), celular na vertical e apoiado' },
    checks: [
      chk('depth', 'Profundidade da coxa', 30, 'coxa ≥ 75° da vertical no fundo (90° = paralela)', 'Desce até a coxa chegar perto do paralelo', 'Descer até a coxa chegar perto da horizontal (75° ou mais da vertical)',
        (r, c) => { const v = measure(r.samples, (F) => { const s = thighSignal(F, c.side); return s == null ? null : 180 - s }, MAX); return v == null ? null : R(v, Math.round(v) >= 75, deg(v)) }),
      chk('trunk', 'Inclinação do tronco', 20, '≤ 60° da vertical', 'Peito para cima', 'Manter o tronco mais vertical na descida e na subida (até 60°; a média com barra é de 44° a 49°)',
        (r, c) => { const v = measure(r.samples, (F) => trunkLean(F, c.side, true), MAX); return v == null ? null : R(v, Math.round(v) <= 60, deg(v)) },
        (F, c) => { const v = trunkLean(F, c.side, true); return v == null ? null : v <= 60 ? { ok: true, quase: v > 54 } : { ok: false, bones: [['shoulder', 'hip']], msg: `Tronco ${deg(v)} (máx. 60°)` } }),
      eccCheck(1, 15, 'Desça mais devagar'),
      chk('lockout', 'Extensão no topo', 10, 'joelho ≥ 165°', 'Estende tudo em cima', 'Terminar cada repetição com o joelho estendido (165° ou mais)',
        (r, c) => { const v = measure(r.end, (F) => jointAngle(F, KNEE, c.side), MAX); return v == null ? null : R(v, Math.round(v) >= 165, deg(v)) }),
      chk('heel', 'Calcanhar no chão', 15, 'subida ≤ 15% da canela', 'Calcanhar no chão', 'Manter o calcanhar apoiado: peso no meio do pé',
        (r, c) => {
          const s0 = r.samples.slice(0, 3).map((s) => pt(s.F, 'heel', c.side)).filter(Boolean)
          const sh = MEAN(over(r.samples.slice(0, 5), (F) => { const k = pt(F, 'knee', c.side), a = pt(F, 'ankle', c.side); return k && a ? dist(k, a) : null }))
          if (!s0.length || !Number.isFinite(sh)) return null
          const base = MEAN(s0.map((p) => p.y))
          const v = measure(r.samples, (F) => { const h = pt(F, 'heel', c.side); return h ? (base - h.y) / sh : null }, MAX)
          return v == null ? null : R(v, v <= 0.15, pct(Math.max(0, v)))
        }),
      chk('path', 'Barra em linha reta', 10, 'desvio ≤ 20% do tronco', 'Barra em cima do meio do pé', 'Subir e descer a barra na mesma vertical, sem levar para frente',
        (r, c) => { const v = measure(r.samples, (F) => mid(F, 'shoulder', c.side)?.x, RANGE); return v == null || !c.torso ? null : R(v / c.torso, v / c.torso <= 0.2, pct(v / c.torso)) }),
    ],
  },
  {
    id: 'terra', name: 'Levantamento terra', view: 'lateral', joint: HIP, rest: 'low', lo: 115, hi: 155, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Subida', 'Lockout', 'Descida', 'Chão'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'topo',
    required: ['shoulder', 'hip', 'knee', 'ankle', 'wrist'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do joelho/quadril (~70 cm), celular na vertical e apoiado' },
    checks: [
      chk('lockout', 'Quadril estendido no topo', 20, 'quadril ≥ 165°', 'Termina em pé, quadril à frente', 'Terminar em pé com o quadril estendido (165° ou mais na câmera)',
        (r, c) => { const v = measure(r.samples, (F) => jointAngle(F, HIP, c.side), MAX); return v == null ? null : R(v, Math.round(v) >= 165, deg(v)) }),
      chk('close', 'Barra perto das pernas', 25, 'até 13 cm da canela', 'Barra raspando a perna', 'Manter a barra encostada nas pernas durante a subida',
        (r, c) => {
          const b = barraR(r.samples, 0.32); if (b || r.samples[0]?.F.fx) return b
          const v = measure(r.con, (F) => { const w = pt(F, 'wrist', c.side), a = pt(F, 'ankle', c.side); return w && a ? Math.abs(w.x - a.x) : null }, MAX)
          return v == null || !c.torso ? null : R(v / c.torso, v / c.torso <= 0.25, pct(v / c.torso))
        },
        (F, c) => { if (F.barra) return F.barra.d == null ? null : F.barra.d <= 0.32 ? { ok: true } : { ok: false, bones: [['elbow', 'wrist']], msg: 'Barra longe da canela' }; const w = pt(F, 'wrist', c.side), a = pt(F, 'ankle', c.side); if (!w || !a || !c.torso) return null; const v = Math.abs(w.x - a.x) / c.torso; return v <= 0.25 ? { ok: true } : { ok: false, bones: [['elbow', 'wrist']], msg: `Barra longe da perna: ${pct(v)} do tronco` } }),
      chk('together', 'Quadril e ombro sobem juntos', 20, 'tronco deita ≤ 6° na saída do chão', 'Peito e quadril sobem juntos', 'Não deixar o quadril subir antes do peito na saída do chão',
        (r) => {
          const L = hipLead([...(r.rise ?? []), ...r.con])
          return L == null ? null : { ...R(L.v, L.v <= HIP_LEAD, pct(Math.max(0, L.v))), win: L.win, hr: L.hr, sr: L.sr }
        },
        (F, c, cur) => hipsFirstLive(F, cur)),
      chk('arch', 'Sem jogar o tronco para trás', 15, 'inclinação para trás ≤ 10°', 'Termina reto', 'No topo, parar com o tronco vertical, sem inclinar para trás',
        (r, c) => { const v = measure(r.top, (F) => trunkLean(F, c.side, true), MIN); return v == null ? null : R(Math.max(0, -v), -v <= 10, deg(Math.max(0, -v))) }),
      eccCheck(0.8, 10, 'Desce controlando, barra rente'),
      chk('knee', 'Joelho estendido no topo', 10, 'joelho ≥ 165°', 'Estende os joelhos em cima', 'Terminar com os joelhos estendidos (165° ou mais)',
        (r, c) => { const v = measure(r.samples, (F) => jointAngle(F, KNEE, c.side), MAX); return v == null ? null : R(v, Math.round(v) >= 165, deg(v)) }),
    ],
  },
  {
    id: 'sumo', name: 'Terra sumô', view: 'frontal', joint: KNEE, rest: 'low', lo: 140, hi: 160, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Subida', 'Lockout', 'Descida', 'Chão'], ecc: 'return', conDir: 1,
    key: { part: 'hip', label: 'quadril' }, ref: { part: 'ankle', label: 'tornozelo' }, keyFrame: 'topo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado (mede subida do quadril e calcanhar) ou de frente (mede base, joelhos e barra)', dist: '3 a 4 m', height: 'Na altura do quadril (~80 cm), celular na vertical e apoiado' },
    checks: [
      chk('knees', 'Joelhos abertos', 25, 'distância joelhos/tornozelos ≥ 0,85', 'Joelhos para fora', 'Empurrar os joelhos para fora, na direção dos pés, na saída',
        (r) => {
          const v = measure(r.con, (F) => { const k0 = pt(F, 'knee', 0), k1 = pt(F, 'knee', 1), a0 = pt(F, 'ankle', 0), a1 = pt(F, 'ankle', 1); if (!k0 || !k1 || !a0 || !a1) return null; const fl = ang(F, KNEE, 'both'); if (fl == null || fl > 150) return null; // só com joelho dobrado: em pé, perna reta, o joelho fecha sem ser erro
 const d = Math.abs(a0.x - a1.x); return d ? Math.abs(k0.x - k1.x) / d : null }, (x) => percentile(x, 0.1))
          return v == null ? null : R(v, v >= 0.85, v.toFixed(2).replace('.', ','))
        },
        (F) => { const k0 = pt(F, 'knee', 0), k1 = pt(F, 'knee', 1), a0 = pt(F, 'ankle', 0), a1 = pt(F, 'ankle', 1); if (!k0 || !k1 || !a0 || !a1) return null; const fl = ang(F, KNEE, 'both'); if (fl == null || fl > 150) return null; const v = Math.abs(k0.x - k1.x) / Math.max(1, Math.abs(a0.x - a1.x)); return v >= 0.85 ? { ok: true } : { ok: false, bones: [['hip', 'knee'], ['knee', 'ankle']], msg: `Joelhos fechando: ${v.toFixed(2).replace('.', ',')}` } }),
      chk('lockout', 'Extensão completa no topo', 15, 'joelho e quadril ≥ 160°', 'Termina em pé', 'Terminar com joelhos e quadril estendidos (160° ou mais)',
        (r) => {
          const k = measure(r.samples, (F) => ang(F, KNEE, 'both'), MAX), h = measure(r.samples, (F) => ang(F, HIP, 'both'), MAX)
          if (k == null || h == null) return null
          const v = Math.min(k, h)
          return R(v, Math.round(v) >= 160, deg(v))
        }),
      chk('stance', 'Largura da base', 15, 'tornozelos ≥ 1,25× a largura dos ombros', 'Base larga, pés para fora', 'Abrir a base: tornozelos a pelo menos 1,25× a largura dos ombros (no sumô a base é bem mais larga que a do terra convencional)',
        (r) => {
          const v = measure(r.samples.slice(0, 6), (F) => { const a0 = pt(F, 'ankle', 0), a1 = pt(F, 'ankle', 1), s0 = pt(F, 'shoulder', 0), s1 = pt(F, 'shoulder', 1); if (!a0 || !a1 || !s0 || !s1) return null; const sw = Math.abs(s0.x - s1.x); return sw ? Math.abs(a0.x - a1.x) / sw : null }, MEAN)
          return v == null ? null : R(v, v >= 1.25, `${v.toFixed(2).replace('.', ',')}×`)
        }),
      angLE('kneeflex', 'Flexão do joelho na saída', 20, 'joelho', KNEE, 125, 'Dobra os joelhos na saída', 'Sair do chão com os joelhos dobrados (125° ou menos): no sumô o movimento nasce na perna e no quadril, não em pernas retas'),
      symCheck(KNEE, 10, 15, 'Peso igual nas duas pernas'),
      chk('shift', 'Tronco sem desviar para o lado', 15, '≤ 6° da vertical', 'Tronco no meio', 'Subir com o tronco centralizado, sem pender para um lado',
        (r, c) => { const v = measure(r.samples, (F) => (c.torso && torsoPx(F, 'both') < 0.6 * c.torso ? null : trunkLean(F, 'both', false)), (x) => percentile(x, 0.9)); // curvado para a câmera o tronco some: não mede
           return v == null ? null : R(v, Math.round(v) <= 6, deg(v)) },
        (F) => { const v = trunkLean(F, 'both', false); return v == null ? null : v <= 6 ? { ok: true } : { ok: false, bones: [['shoulder', 'hip']], msg: `Tronco pendendo ${deg(v)}` } }),
      chk('hipfirst', 'Quadril sobe junto com o ombro', 25, 'tronco deita ≤ 6° na saída do chão', 'Quadril e ombro sobem juntos', 'Subir com quadril e ombro juntos: se o quadril sobe antes e o tronco fica baixo, a subida vira um stiff. Empurrar o chão com os pés',
        (r) => {
          const L = riseLead(r.con)
          if (!L) return null
          const v = Math.max(...L.series.map((p) => p.hp - p.sp))
          return R(v, v <= 0.3, `${Math.round(Math.max(0, v) * 100)}% à frente`)
        },
        (F, c, cur) => hipsFirstLive(F, cur)),
      chk('hipline', 'Quadril na linha do calcanhar', 20, 'quadril a ≤ 35% do tronco da linha do calcanhar, na saída (só de lado)', 'Quadril sobe na linha do calcanhar', 'Conduzir o quadril para baixo e para cima na vertical do calcanhar, com o tronco mais ereto, em vez de jogar o quadril para trás',
        (r) => {
          if (!lateralRep(r)) return null
          const v = measure(r.samples.slice(0, 8), (F) => {
            const h = mid(F, 'hip', 'both'), a = mid(F, 'heel', 'both') ?? mid(F, 'ankle', 'both'), tr = torsoPx(F, 'both')
            return h && a && tr ? Math.abs(h.x - a.x) / tr : null
          }, MEAN)
          return v == null ? null : R(v, v <= 0.35, pct(v) + ' do tronco')
        }),
      heelChk(10),
      eccCheck(0.8, 10, 'Desce controlando'),
    ],
  },
  {
    id: 'supino', name: 'Supino', view: 'lateral', joint: ELBOW, rest: 'high', lo: 120, hi: 150, alpha: 0.4, holdMs: 90, minRepMs: 600,
    phases: ['Descida', 'Peito', 'Subida', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'fundo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De lado, na altura do banco, perpendicular à barra', dist: '2 a 3 m', height: 'Na altura do banco (~50 cm), celular na horizontal e apoiado' },
    checks: [
      chk('depth', 'Amplitude (descida)', 25, 'cotovelo ≤ 95° embaixo', 'Leva a barra até o peito', 'Descer a barra até o cotovelo passar de 95°',
        (r, c) => { const v = measure(r.samples, (F) => jointAngle(F, ELBOW, c.side), MIN); return v == null ? null : R(v, Math.round(v) <= 95, deg(v)) }),
      chk('lockout', 'Cotovelo estendido no topo', 15, 'cotovelo ≥ 160°', 'Estende os braços em cima', 'Estender os cotovelos no topo (160° ou mais)',
        (r, c) => { const v = measure(r.end.concat(r.samples.slice(0, 3)), (F) => jointAngle(F, ELBOW, c.side), MAX); return v == null ? null : R(v, Math.round(v) >= 160, deg(v)) }),
      eccCheck(1, 20, 'Desça mais devagar'),
      chk('path', 'Barra estável', 20, 'desvio horizontal ≤ 20% do tronco', 'Barra no mesmo trilho', 'Descer e subir a barra no mesmo trajeto, sem oscilar para frente e para trás',
        (r, c) => { const v = measure(r.samples, (F) => pt(F, 'wrist', c.side)?.x, RANGE); return v == null || !c.torso ? null : R(v / c.torso, v / c.torso <= 0.2, pct(v / c.torso)) }),
      chk('hips', 'Quadril no banco', 20, 'subida do quadril ≤ 5% do tronco', 'Quadril no banco', 'Manter o quadril apoiado no banco a repetição inteira',
        (r, c) => {
          const base = measure(r.samples.slice(0, 4), (F) => pt(F, 'hip', c.side)?.y, MEAN)
          const v = measure(r.samples, (F) => { const h = pt(F, 'hip', c.side); return h && base != null ? base - h.y : null }, MAX)
          return v == null || !c.torso ? null : R(Math.max(0, v) / c.torso, v / c.torso <= 0.05, pct(Math.max(0, v) / c.torso))
        }),
    ],
  },
  {
    id: 'puxada', name: 'Puxada', view: 'frontal', joint: ELBOW, rest: 'high', lo: 110, hi: 145, alpha: 0.4, holdMs: 90, minRepMs: 600, still: { trunk: 40, hip: 0.5 },
    phases: ['Puxada', 'Contração', 'Retorno', 'Braços estendidos'], ecc: 'return', conDir: -1,
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'fundo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De costas (ou de frente) para o aluno, centralizado', dist: '2 a 3 m', height: 'Na altura do ombro do aluno sentado (~1,2 m), celular na vertical e apoiado' },
    checks: [
      chk('depth', 'Amplitude da puxada', 25, 'cotovelo ≤ 75° na contração', 'Puxa até o peito', 'Puxar até o cotovelo fechar a 75° ou menos',
        (r) => { const v = measure(r.samples, (F) => ang(F, ELBOW, 'both'), MIN); return v == null ? null : R(v, Math.round(v) <= 75, deg(v)) }),
      chk('extend', 'Braço estendido na volta', 15, 'cotovelo ≥ 150°', 'Estica os braços em cima', 'Voltar até os braços quase estendidos (150° ou mais)',
        (r) => { const v = measure(r.samples.slice(0, 4).concat(r.end), (F) => ang(F, ELBOW, 'both'), MAX); return v == null ? null : R(v, Math.round(v) >= 150, deg(v)) }),
      symCheck(ELBOW, 12, 25, 'Puxa com os dois braços igual'),
      eccCheck(1.2, 15, 'Sobe a barra devagar'),
      chk('sway', 'Tronco parado', 10, 'oscilação ≤ 8°', 'Tronco parado', 'Puxar sem balançar o tronco para os lados',
        (r) => { const v = measure(r.samples, (F) => trunkLean(F, 'both', false), RANGE); return v == null ? null : R(v, Math.round(v) <= 8, deg(v)) }),
      chk('shrug', 'Ombros longe das orelhas', 10, 'distância ombro–orelha na contração ≥ 1,00× a do início', 'Ombros para baixo', 'Na contração, levar os ombros para baixo, longe das orelhas',
        (r) => {
          const d = (F) => { const s = mid(F, 'shoulder', 'both'), e = mid(F, 'ear', 'both'); return s && e ? s.y - e.y : null }
          const a = measure(r.samples.slice(0, 4), d, MEAN), b = measure(r.top, d, MEAN)
          if (a == null || b == null || a <= 0) return null
          const v = b / a
          return R(v, v >= 1, v.toFixed(2).replace('.', ','))
        }),
    ],
  },
  {
    id: 'rosca', name: 'Rosca direta', view: 'lateral', joint: ELBOW, rest: 'high', lo: 90, hi: 140, alpha: 0.4, holdMs: 90, minRepMs: 600, still: { trunk: 35, hip: 0.4 },
    phases: ['Subida', 'Contração', 'Descida', 'Extensão'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'elbow', label: 'cotovelo' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2 a 3 m', height: 'Na altura do cotovelo (~1 m), celular na vertical e apoiado' },
    checks: [
      chk('top', 'Contração completa', 20, 'cotovelo ≤ 50°', 'Sobe até o fim', 'Subir até o cotovelo fechar a 50° ou menos',
        (r, c) => { const v = measure(r.samples, (F) => jointAngle(F, ELBOW, c.side), MIN); return v == null ? null : R(v, Math.round(v) <= 50, deg(v)) }),
      chk('bottom', 'Extensão embaixo', 20, 'cotovelo ≥ 155°', 'Estica o braço embaixo', 'Descer até o cotovelo estender (155° ou mais)',
        (r, c) => { const v = measure(r.samples.slice(0, 4).concat(r.end), (F) => jointAngle(F, ELBOW, c.side), MAX); return v == null ? null : R(v, Math.round(v) >= 155, deg(v)) }),
      chk('arm', 'Cotovelo parado', 20, 'braço move ≤ 20°', 'Cotovelo colado no corpo', 'Manter o cotovelo parado ao lado do corpo; só o antebraço se move',
        (r, c) => { const v = measure(r.samples, (F) => jointAngle(F, ABD, c.side), RANGE); return v == null ? null : R(v, Math.round(v) <= 20, deg(v)) },
        (F, c, cur) => { const a = jointAngle(F, ABD, c.side), b = cur?.ref?.arm; if (a == null || b == null) return null; return Math.abs(a - b) <= 20 ? { ok: true } : { ok: false, bones: [['shoulder', 'elbow']], msg: `Cotovelo saindo: ${deg(Math.abs(a - b))}` } }),
      chk('sway', 'Sem balanço do tronco', 25, 'oscilação ≤ 8°', 'Sem jogar o tronco', 'Subir sem balançar o tronco; se precisar balançar, reduzir a carga',
        (r, c) => { const v = measure(r.samples, (F) => trunkLean(F, c.side, true), RANGE); return v == null ? null : R(v, Math.round(v) <= 8, deg(v)) },
        (F, c, cur) => { const a = trunkLean(F, c.side, true), b = cur?.ref?.trunk; if (a == null || b == null) return null; return Math.abs(a - b) <= 8 ? { ok: true } : { ok: false, bones: [['shoulder', 'hip']], msg: `Tronco balançando: ${deg(Math.abs(a - b))}` } }),
      eccCheck(1.2, 15, 'Desça mais devagar'),
    ],
  },
  {
    id: 'elevacao', name: 'Elevação lateral', view: 'frontal', joint: ABD, rest: 'low', lo: 35, hi: 60, curta: 50, alpha: 0.4, holdMs: 90, minRepMs: 600, still: { trunk: 30, hip: 0.35 },
    phases: ['Subida', 'Topo', 'Descida', 'Início'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'punhos' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De frente para o aluno', dist: '2,5 a 3,5 m', height: 'Na altura do peito (~1,2 m), celular na vertical e apoiado' },
    checks: [
      chk('height', 'Altura', 25, 'braço ≥ 70°', 'Sobe até perto da linha do ombro', 'Subir até o braço chegar a 70° ou mais (a linha do ombro é 90°)',
        (r) => { const v = measure(r.samples, (F) => ang(F, ABD, 'both'), MAX); return v == null ? null : R(v, Math.round(v) >= 70, deg(v)) }),
      chk('cap', 'Sem passar do ombro', 10, `braço ≤ ${ALTO}° (até ${ALTO_ERRO}° = perto do limite)`, 'Para na linha do ombro', 'Pare quando o cotovelo chegar na linha do ombro',
        (r) => { const m = altoSustentado(r, (F) => ang(F, ABD, 'both')); return m && { ...R(m.v, Math.round(m.v) <= ALTO_ERRO, deg(m.v)), win: m.win } },
        (F) => { const v = ang(F, ABD, 'both'); return v == null ? null : Math.round(v) <= ALTO_ERRO ? { ok: true, quase: v > ALTO } : { ok: false, forte: v > ALTO_ERRO + 4, bones: [['shoulder', 'elbow']], msg: `Acima do ombro: ${deg(v)}` } }),
      symCheck(ABD, 10, 20, 'Sobe os dois braços juntos'),
      chk('sway', 'Tronco parado', 20, 'oscilação ≤ 12°', 'Tronco parado', 'Subir sem balançar o tronco; se precisar balançar, reduzir a carga',
        (r) => { const v = measure(r.samples, (F) => trunkLean(F, 'both', false), RANGE); return v == null ? null : R(v, Math.round(v) <= 12, deg(v)) }),
      eccCheck(1, 15, 'Desce devagar'),
      chk('elbow', 'Cotovelo fixo', 10, 'cotovelo varia ≤ 20°', 'Cotovelo travado', 'Manter o mesmo ângulo de cotovelo a repetição inteira',
        (r) => { const v = measure(r.samples, (F) => ang(F, ELBOW, 'both'), RANGE); return v == null ? null : R(v, Math.round(v) <= 20, deg(v)) }),
    ],
  },
  {
    // braço que trabalha: descoberto pelo movimento (o outro segura a torre)
    id: 'elevacaouni', name: 'Elevação lateral unilateral (cross)', hud: 'Elevação unilateral', view: 'frontal', joint: ABD, sig: alturaBraco, sigShow: (v) => ['Altura do braço', `${Math.round(v)}°`], rest: 'low', lo: 35, hi: 60, curta: 50, alpha: 0.6, holdMs: 90, minRepMs: 600, still: { trunk: 30, hip: 0.35 },
    umLado: true, phases: ['Subida', 'Topo', 'Descida', 'Início'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'punho' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De frente para o aluno, com a torre e o braço aberto dentro do quadro', dist: '2,5 a 3,5 m', height: 'Na altura do peito (~1,2 m), celular na vertical e apoiado' },
    note: 'O app descobre sozinho qual braço sobe. Polia perto da altura da mão com o braço embaixo: a carga pesa mais no começo, com o deltoide alongado. A câmera não mede a altura da polia nem a rotação da mão: confira olhando.',
    checks: [
      chk('height', 'Altura do cotovelo no topo', 25, `braço ≥ ${UNI.baixo}° (linha do ombro = 90°)`, 'Cotovelo até a altura do ombro', 'Subir até o cotovelo chegar perto da linha do ombro',
        (r, c) => topoUni(r, (F) => alturaBraco(F, c.side), (v) => v >= UNI.baixo)),
      chk('cap', 'Altura máxima do cotovelo', 20, `braço ≤ ${ALTO}° (até ${ALTO_ERRO}° = perto do limite)`, 'Pare na altura do ombro', 'Pare quando o cotovelo chegar na linha do ombro',
        (r, c) => topoUni(r, (F) => alturaBraco(F, c.side), (v) => v <= ALTO_ERRO),
        (F, c) => { const v = alturaBraco(F, c.side); return v == null || v < UNI.baixo ? null : v <= ALTO_ERRO ? { ok: true, quase: v > ALTO } : { ok: false, forte: v > ALTO_ERRO + 4, bones: [['shoulder', 'elbow']], msg: `Acima do ombro: ${deg(v)}` } }),
      chk('mao', 'Posição da mão no topo', 20, `antebraço ≤ ${UNI.mao}° acima da horizontal`, 'Mão na linha do cotovelo', 'Conduzir pelo cotovelo e deixar a mão na mesma linha dele, sem jogar a mão para cima no final',
        (r, c) => topoUni(r, (F) => maoAcima(F, c.side), (v) => v <= UNI.mao),
        (F, c) => { const a = alturaBraco(F, c.side), v = maoAcima(F, c.side); return a == null || v == null || a < UNI.baixo ? null : v <= UNI.mao ? { ok: true, quase: v > UNI.mao - 5 } : { ok: false, bones: [['elbow', 'wrist']], msg: 'Mão acima do cotovelo' } }),
      chk('alavanca', 'Abertura do cotovelo (alavanca)', 20, `cotovelo ≥ ${UNI.cot}°`, 'Braço longo, cotovelo firme', 'Manter o braço longo, com o cotovelo só levemente dobrado e fixo; dobrar encurta a alavanca e tira carga do deltoide',
        (r, c) => {
          const z = r.samples.filter((x) => x.raw >= UNI.de), v = over(z, (F) => cotoveloAberto(F, c.side))
          if (v.length < 3) return null
          const x = percentile(v, 0.25), ruim = z.filter((q) => (cotoveloAberto(q.F, c.side) ?? 180) < UNI.cot), w = ruim.length ? ruim : z
          return { ...R(x, Math.round(x) >= UNI.cot, deg(x)), win: [w[0].t, Math.max(w[w.length - 1].t, w[0].t + 0.5)] }
        },
        (F, c) => { const a = alturaBraco(F, c.side), v = cotoveloAberto(F, c.side); return a == null || v == null || a < UNI.de ? null : v >= UNI.cot ? { ok: true, quase: v < UNI.cot + 5 } : { ok: false, bones: [['shoulder', 'elbow'], ['elbow', 'wrist']], msg: 'Cotovelo dobrando' } }),
      chk('sway', 'Tronco parado', 20, 'oscilação ≤ 12°', 'Tronco parado', 'Subir sem balançar o tronco (ficar inclinado, segurando a torre, pode); se precisar balançar, reduzir a carga',
        (r) => { const v = measure(r.samples, (F) => trunkLean(F, 'both', false), RANGE); return v == null ? null : R(v, Math.round(v) <= 12, deg(v)) },
        (F, c, cur) => { const v = over([...cur.samples, { F }], (G) => trunkLean(G, 'both', false)); return v.length < 3 ? null : RANGE(v) <= 12 ? { ok: true } : { ok: false, bones: [['shoulder', 'hip']], msg: 'Tronco balançando' } }),
      eccCheck(1, 15, 'Desce devagar'),
    ],
  },
  {
    id: 'pushpress', name: 'Push press', view: 'lateral', joint: ELBOW, rest: 'low', lo: 100, hi: 150, alpha: 0.45, holdMs: 70, minRepMs: 500, pre: 1.2,
    phases: ['Press', 'Lockout', 'Lower', 'Dip'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '3 a 4 m (barra acima da cabeça no quadro)', height: 'Na altura do peito (~1,2 m), celular na vertical e apoiado' },
    homeName: (F, c) => { const k = jointAngle(F, KNEE, c.side); return k != null && k < 160 ? 'Dip' : 'Posição inicial' },
    checks: [
      chk('dip', 'Profundidade do dip', 20, 'joelho entre 125° e 160°', 'Dip curto e rápido', 'Flexionar os joelhos só um pouco (125° a 160°) antes de empurrar',
        (r, c) => { const v = measure(r.pre, (F) => jointAngle(F, KNEE, c.side), MIN); return v == null ? null : R(v, Math.round(v) >= 125 && Math.round(v) <= 160, deg(v)) }),
      chk('dipTrunk', 'Tronco vertical no dip', 20, '≤ 12° da vertical', 'Tronco reto no dip', 'Descer no dip com o tronco reto, sem inclinar para frente',
        (r, c) => { const v = measure(r.pre, (F) => Math.abs(trunkLean(F, c.side, true) ?? NaN), MAX); return v == null ? null : R(v, Math.round(v) <= 12, deg(v)) },
        (F, c) => { const v = trunkLean(F, c.side, true); return v == null ? null : Math.abs(v) <= 15 ? { ok: true } : { ok: false, bones: [['shoulder', 'hip']], msg: `Tronco ${deg(Math.abs(v))}` } }),
      chk('lockout', 'Cotovelo travado no topo', 20, 'cotovelo ≥ 165°', 'Trava os cotovelos em cima', 'Terminar com os cotovelos totalmente estendidos (165° ou mais)',
        (r, c) => { const v = measure(r.samples, (F) => jointAngle(F, ELBOW, c.side), MAX); return v == null ? null : R(v, Math.round(v) >= 165, deg(v)) }),
      chk('path', 'Barra em linha reta', 15, 'desvio ≤ 15% do tronco', 'Barra sobe reta', 'Subir a barra na vertical, tirando a cabeça do caminho',
        (r, c) => { const v = measure(r.con, (F) => pt(F, 'wrist', c.side)?.x, RANGE); return v == null || !c.torso ? null : R(v / c.torso, v / c.torso <= 0.15, pct(v / c.torso)) }),
      chk('arch', 'Sem arquear em cima', 15, 'inclinação para trás ≤ 10°', 'Abdômen firme em cima', 'No topo, ficar com o tronco vertical, sem inclinar para trás',
        (r, c) => { const v = measure(r.top, (F) => trunkLean(F, c.side, true), MIN); return v == null ? null : R(Math.max(0, -v), -v <= 10, deg(Math.max(0, -v))) }),
      eccCheck(0.6, 10, 'Desce a barra controlando'),
    ],
  },
  {
    id: 'legpress', name: 'Leg press 45°', view: 'lateral', joint: KNEE, rest: 'high', lo: 140, hi: 160, alpha: 0.4, holdMs: 90, minRepMs: 800,
    phases: ['Descida', 'Fundo', 'Empurrada', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'ankle', label: 'pés' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'fundo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado (perfil), câmera perpendicular ao aparelho', dist: '2,5 a 3,5 m', height: 'Na altura do quadril (~0,8 m), celular na vertical e apoiado' },
    note: 'Hipertrofia de quadríceps foi semelhante com ~100° e ~154° de flexão do joelho em 8 semanas (Larsen 2025). Descer mais pode ajudar glúteo e adutores, com evidência limitada. O app mede geometria, não ativação.',
    checks: [
      angLE('depth', 'Profundidade', 30, 'joelho', KNEE, 100, 'Desce até 90 a 100°', 'Descer o carrinho até o joelho chegar a 100° ou menos'),
      angGE('lockout', 'Extensão no topo', 10, 'joelho', KNEE, 150, 'Estende as pernas em cima', 'Subir até o joelho chegar a 150° ou mais, sem travar com força', (r) => r.end),
      eccCheck(1, 20, 'Desça mais devagar'),
      trunkRange('back', 'Costas no encosto', 20, 8, 'Costas coladas no encosto', 'Manter costas e quadril apoiados no encosto; se o quadril descolar, reduzir a profundidade'),
      yRange('hips', 'Quadril no banco', 20, 0.1, 'hip', 'Quadril no banco', 'Não deixar o quadril levantar nem rolar para baixo da pelve no fundo'),
    ],
  },
  {
    id: 'hack', name: 'Agachamento no Hack / Smith', view: 'lateral', joint: KNEE, sig: thighSignal, sigShow: thighShow, rest: 'high', lo: 140, hi: 160, alpha: 0.4, holdMs: 90, minRepMs: 800,
    phases: ['Descida', 'Fundo', 'Subida', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'shoulder', label: 'ombros' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'fundo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do quadril (~1 m), celular na vertical e apoiado' },
    note: 'Mesmo critério de profundidade do leg press (joelho ~100°). Trajetória guiada: a barra não precisa de checagem de desvio.',
    checks: [
      angLE('depth', 'Profundidade', 30, 'joelho', KNEE, 100, 'Desce mais', 'Descer até o joelho chegar a 100° ou menos'),
      trunkFwdMax('trunk', 'Inclinação do tronco', 15, 60, 'Peito para cima', 'Manter o tronco mais vertical (até 60°)'),
      eccCheck(1, 15, 'Desça mais devagar'),
      angGE('lockout', 'Extensão no topo', 10, 'joelho', KNEE, 165, 'Estende em cima', 'Terminar com o joelho estendido (165° ou mais)', (r) => r.end),
      heelChk(15),
    ],
  },
  {
    id: 'hackinv', name: 'Hack invertido (de frente para a máquina)', hud: 'Hack invertido', view: 'lateral', joint: KNEE, sig: joelhoLado, sigShow: joelhoShow, rest: 'high', lo: 128, hi: 145, alpha: 0.4, holdMs: 90, minRepMs: 800, perto: true,
    phases: ['Descida', 'Fundo', 'Subida', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'shoulder', label: 'ombros' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'fundo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do quadril (~1 m), celular na vertical e apoiado' },
    note: 'Tronco inclinado é normal aqui: o app só acusa quando ele deita mais na subida. Limites são convenção de treino.',
    checks: [
      Object.assign(chk('quadril', 'Quadril e peito juntos', 30, `tronco deita ≤ ${DEITA_HACK}° na subida (erro quando passa em 2 de 3 repetições)`, 'Suba peito e quadril juntos', 'Empurrar o ombro contra o apoio e subir peito e quadril juntos',
        (r, c) => { const m = troncoSubindo(r, c.side); if (!m) return null; const ok = Math.round(m.v) < DEITA_HACK; return { ...R(m.v, ok, `${m.v > 0 ? '+' : ''}${Math.round(m.v)}°`), bruto: !ok, win: m.win } },
        (F, c, cur) => {
          if (!cur || F.t <= cur.tx + 0.1) return null
          const a = joelhoLado(F, c.side), b = over(cur.samples.filter((x) => Math.abs(x.t - cur.tx) <= 0.2), (G) => trunkLean(G, c.side, false)), v = trunkLean(F, c.side, false)
          if (a == null || v == null || b.length < 2 || a < cur.extremeA + 10 || a > 155) return null
          const g = v - percentile(b, 0.5), alem = Math.round(g) >= DEITA_HACK, antes = !!c.reps?.slice(-2).some((q) => q.checks.find((x) => x.id === 'quadril')?.bruto)
          return alem && antes ? { ok: false, forte: g >= DEITA_HACK + 1, bones: [['shoulder', 'hip']], msg: 'Suba peito e quadril juntos' } : { ok: true, quase: alem }
        }), { seguidas: true }),
      angLE('depth', 'Profundidade', 25, 'joelho', KNEE, 100, 'Desce mais', 'Descer até o joelho chegar a 100° ou menos'),
      eccCheck(1, 15, 'Desça mais devagar'),
      angGE('lockout', 'Extensão no topo', 10, 'joelho', KNEE, 155, 'Estende em cima', 'Terminar com o joelho quase estendido (155° ou mais)', (r) => r.end),
    ],
  },
  {
    id: 'afundo', name: 'Afundo (parado)', hud: 'Afundo', view: 'lateral', joint: KNEE, sig: joelhoLado, sigShow: joelhoShow, rest: 'high', lo: 128, hi: 145, alpha: 0.4, holdMs: 90, minRepMs: 700, perto: true, pernaFrente: true,
    phases: ['Descida', 'Fundo', 'Subida', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'shoulder', label: 'ombros' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'fundo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado, com a perna da FRENTE no lado da câmera', dist: '2,5 a 3,5 m', height: 'Na altura do quadril (~1 m), celular na vertical e apoiado' },
    note: 'Medido na perna da frente. Limites de profundidade e tronco são convenção de treino (não há estudo que fixe valores).',
    checks: [
      chk('depth', 'Coxa até a paralela', 30, `coxa da frente a até ${COXA}° da paralela`, 'Desça mais', 'Descer até a coxa da frente chegar perto da paralela',
        (r, c) => { const v = over(r.top, (F) => coxaDaParalela(F, c.side)); if (v.length < 2) return null; const x = percentile(v, 0.25); return { ...R(x, Math.round(x) <= COXA, deg(Math.max(0, x))), win: [r.tx, r.tx + 0.7] } },
        (F, c, cur) => {
          const a = joelhoLado(F, c.side)
          if (!cur || a == null || F.t <= cur.tx + 0.1 || a < cur.extremeA + 12) return null // só depois que já começou a subir
          const v = over(cur.samples.filter((x) => Math.abs(x.t - cur.tx) <= 0.2), (G) => coxaDaParalela(G, c.side))
          return v.length < 2 ? null : Math.round(percentile(v, 0.25)) <= COXA ? { ok: true } : { ok: false, bones: [['hip', 'knee']], msg: 'Desça mais' }
        }),
      chk('trunk', 'Tronco firme', 25, `inclina ≤ ${CAI}° a mais que no começo da série`, 'Peito pra cima', 'Manter o peito alto do começo ao fim, sem deixar o tronco cair para a frente',
        (r, c) => {
          const b = troncoInicio(r, c), P = r.samples.map((x) => ({ t: x.t, v: trunkLean(x.F, c.side, true) })).filter((x) => x.v != null)
          if (b == null || P.length < 4) return null
          const x = percentile(P.map((p) => p.v), 0.85) - b, W = P.filter((p) => p.v - b > CAI)
          return { ...R(x, Math.round(x) <= CAI, `${x > 0 ? '+' : ''}${Math.round(x)}°`), win: W.length ? [W[0].t, Math.max(W[W.length - 1].t, W[0].t + 0.7)] : [r.t0, r.t1] }
        },
        (F, c, cur) => { const b = cur ? troncoInicio(cur, c) : null, v = trunkLean(F, c.side, true); return b == null || v == null ? null : Math.round(v - b) <= CAI ? { ok: true, quase: v - b > 0.75 * CAI } : { ok: false, bones: [['shoulder', 'hip']], msg: 'Peito pra cima' } }),
      chk('heel', 'Calcanhar no chão', 20, 'calcanhar da frente apoiado', 'Calcanhar no chão', 'Manter o calcanhar da frente apoiado: empurrar o chão com ele',
        (r, c) => {
          const b = over((c.reps?.[0] ?? r).samples.slice(0, 5), (F) => calcAlto(F, c.side)), P = r.samples.map((x) => ({ t: x.t, v: calcAlto(x.F, c.side) })).filter((x) => x.v != null)
          if (!b.length || P.length < 4) return null
          const b0 = percentile(b, 0.5), x = percentile(P.map((p) => p.v), 0.85) - b0, W = P.filter((p) => p.v - b0 > CALC)
          return { ...R(x, x <= CALC, pct(Math.max(0, x))), win: W.length ? [W[0].t, Math.max(W[W.length - 1].t, W[0].t + 0.7)] : [r.t0, r.t1] }
        }),
      eccCheck(1, 15, 'Desça mais devagar'),
    ],
  },
  {
    id: 'bulgaro', name: 'Búlgaro', view: 'lateral', joint: KNEE, sig: thighSignal, sigShow: thighShow, rest: 'high', lo: 140, hi: 160, alpha: 0.4, holdMs: 90, minRepMs: 800,
    phases: ['Descida', 'Fundo', 'Subida', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'shoulder', label: 'ombros' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'fundo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado, com a perna da FRENTE no lado da câmera', dist: '2,5 a 3,5 m', height: 'Na altura do quadril (~1 m), celular na vertical e apoiado' },
    note: 'Limites de profundidade e tronco são de convenção de treino (não há estudo que fixe valores). Mais inclinação do tronco desloca o esforço para o glúteo, mais vertical para o quadríceps: o app só mede, não escolhe a ênfase.',
    checks: [
      angLE('depth', 'Profundidade', 25, 'joelho da frente', KNEE, 100, 'Desce mais', 'Descer até o joelho da frente chegar a 100° ou menos'),
      trunkFwdMax('trunk', 'Inclinação do tronco', 15, 60, 'Tronco firme', 'Manter o tronco sem passar de 60° da vertical'),
      eccCheck(1, 15, 'Desça mais devagar'),
      angGE('lockout', 'Extensão no topo', 10, 'joelho', KNEE, 160, 'Sobe até estender', 'Terminar com o joelho da frente estendido (160° ou mais)', (r) => r.end),
      heelChk(15),
      xPath('path', 'Sem balançar para frente', 20, 0.2, 'shoulder', 'Desce e sobe na vertical', 'Descer e subir na mesma vertical, sem deslocar o corpo para frente e para trás'),
    ],
  },
  {
    id: 'stiff', name: 'Stiff / romeno', view: 'lateral', joint: HIP, rest: 'high', lo: 125, hi: 150, alpha: 0.4, holdMs: 90, minRepMs: 900,
    phases: ['Descida', 'Alongado', 'Subida', 'Em pé'], ecc: 'leave', conDir: 1,
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'fundo',
    required: ['shoulder', 'hip', 'knee', 'ankle', 'wrist'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do joelho (~0,6 m), celular na vertical e apoiado' },
    note: 'Treinar o posterior com o quadril flexionado (músculo alongado) gerou mais hipertrofia que o encurtado em estudo de mesa flexora (Maeo 2021). Para o stiff isso é plausível, não comprovado. Limites de joelho e barra são convenção.',
    checks: [
      angLE('hinge', 'Quadril para trás', 25, 'quadril', HIP, 115, 'Leva o quadril para trás', 'Descer empurrando o quadril para trás até o ângulo do quadril chegar a 115° ou menos'),
      chk('kneefix', 'Joelho quase fixo', 20, 'joelho varia ≤ 25°', 'Joelho quase fixo', 'Manter o mesmo ângulo de joelho (levemente flexionado) a repetição inteira',
        (r, c) => { const v = measure(r.samples, (F) => jointAngle(F, KNEE, c.side), RANGE); return v == null ? null : R(v, Math.round(v) <= 25, deg(v)) }),
      chk('close', 'Barra perto das pernas', 15, 'até 8 cm da canela', 'Barra raspando a perna', 'Deslizar a barra rente às coxas e canelas',
        (r, c) => { const b = barraR(r.samples, 0.2); if (b || r.samples[0]?.F.fx) return b; const v = measure(r.samples, (F) => { const w = pt(F, 'wrist', c.side), a = pt(F, 'ankle', c.side); return w && a ? Math.abs(w.x - a.x) : null }, MAX); return v == null || !c.torso ? null : R(v / c.torso, v / c.torso <= 0.3, pct(v / c.torso)) }),
      angGE('lockout', 'Quadril estendido no topo', 15, 'quadril', HIP, 160, 'Termina em pé', 'Terminar em pé com o quadril estendido (160° ou mais na câmera)', (r) => r.end),
      trunkBackMax('arch', 'Sem jogar o tronco para trás', 10, 10, 'Termina reto', 'No topo, parar com o tronco vertical, sem inclinar para trás', (r) => r.end),
      eccCheck(1.5, 15, 'Desça mais devagar'),
    ],
  },
  {
    id: 'pelvica', name: 'Elevação pélvica', view: 'lateral', joint: HIP, rest: 'low', lo: 135, hi: 158, alpha: 0.4, holdMs: 90, minRepMs: 800,
    phases: ['Subida', 'Topo', 'Descida', 'Embaixo'], ecc: 'return', conDir: 1,
    key: { part: 'hip', label: 'quadril' }, ref: { part: 'ankle', label: 'tornozelo' }, keyFrame: 'topo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do quadril (~0,5 m), celular na vertical e apoiado' },
    note: 'Hip thrust e agachamento deram hipertrofia de glúteo semelhante em 9 semanas (2023), e a ativação EMG maior do hip thrust não previu hipertrofia. Joelho ~90° no topo é convenção de treino, não resultado de estudo.',
    checks: [
      angGE('lockout', 'Quadril estendido no topo', 30, 'quadril', HIP, 170, 'Sobe até alinhar o corpo', 'Subir até o tronco e a coxa ficarem alinhados (quadril a 170° ou mais)', (r) => r.top),
      chk('kneetop', 'Joelho perto de 90° no topo', 20, 'joelho entre 80° e 105°', 'Pés no lugar, canela vertical', 'Ajustar os pés para o joelho ficar perto de 90° no topo',
        (r, c) => { const v = measure(r.top, (F) => jointAngle(F, KNEE, c.side), MEAN); return v == null ? null : R(v, Math.round(v) >= 80 && Math.round(v) <= 105, deg(v)) }),
      angLE('bottom', 'Descida completa', 15, 'quadril', HIP, 140, 'Desce até embaixo', 'Voltar até o quadril chegar a 140° ou menos antes de subir', (r) => r.end),
      eccCheck(1, 20, 'Desce controlando'),
      xPath('feet', 'Pés parados', 15, 0.1, 'ankle', 'Pés fixos', 'Manter os pés no mesmo lugar a repetição inteira'),
    ],
  },
  {
    id: 'barrafixa', name: 'Barra fixa', view: 'frontal', joint: ELBOW, rest: 'high', lo: 100, hi: 145, alpha: 0.4, holdMs: 90, minRepMs: 900,
    phases: ['Subida', 'Topo', 'Descida', 'Pendurado'], ecc: 'return', conDir: 1,
    key: { part: 'nose', label: 'cabeça' }, ref: { part: 'wrist', label: 'mãos' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De frente (ou de costas) para o aluno, centralizado', dist: '3 a 4 m', height: 'Na altura do peito (~1,3 m), celular na vertical e apoiado' },
    note: 'Não há estudo que ligue amplitude completa ou depressão escapular a hipertrofia de dorsal; os critérios de amplitude completa (queixo acima da barra, braço estendido embaixo) são convenção. Pegada mais aberta tende a enfatizar o dorsal e a fechada o bíceps (consenso de treino).',
    checks: [
      chk('chin', 'Cabeça acima da barra', 25, 'nariz acima das mãos (≥ 0% do tronco)', 'Passa o queixo da barra', 'Subir até o queixo passar da barra (nariz acima das mãos)',
        (r, c) => {
          const v = measure(r.samples, (F) => { const n = pt(F, 'nose', 0), w = mid(F, 'wrist', 'both'); return n && w && c.torso ? (w.y - n.y) / c.torso : null }, MAX)
          return v == null ? null : R(v, v >= 0, pct(Math.max(0, v)))
        }),
      angGE('extend', 'Braço estendido embaixo', 20, 'cotovelo', ELBOW, 160, 'Desce até esticar', 'Descer até os cotovelos quase estendidos (160° ou mais)', (r) => r.samples.slice(0, 4).concat(r.end)),
      symCheck(ELBOW, 12, 15, 'Sobe com os dois lados iguais'),
      eccCheck(1.5, 15, 'Desça mais devagar'),
      trunkRange('sway', 'Sem balançar', 15, 10, 'Corpo parado', 'Subir sem balançar o corpo; se precisar de impulso, reduzir repetições ou usar elástico'),
    ],
  },
  {
    id: 'remada', name: 'Remada curvada', view: 'lateral', joint: ELBOW, rest: 'high', lo: 120, hi: 150, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Puxada', 'Contração', 'Descida', 'Braços estendidos'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do quadril (~1 m), celular na vertical e apoiado' },
    note: 'Limites de inclinação e balanço do tronco são convenção (sem estudo que fixe valores). O app mede geometria, não qual músculo trabalhou.',
    checks: [
      angLE('depth', 'Puxada completa', 25, 'cotovelo', ELBOW, 100, 'Puxa a barra ao abdômen', 'Puxar até o cotovelo fechar a 100° ou menos'),
      angGE('extend', 'Braço estendido embaixo', 15, 'cotovelo', ELBOW, 150, 'Estica os braços embaixo', 'Voltar até os braços quase estendidos (150° ou mais)', (r) => r.samples.slice(0, 4).concat(r.end)),
      trunkRange('sway', 'Tronco parado', 25, 15, 'Tronco firme, sem impulso', 'Puxar sem balançar o tronco; se precisar de impulso, reduzir a carga'),
      chk('hinge', 'Tronco inclinado', 20, 'tronco ≥ 25° da vertical', 'Mantém o tronco inclinado', 'Manter o tronco inclinado (25° ou mais) a repetição inteira, sem levantar para puxar',
        (r, c) => { const v = measure(r.samples, (F) => trunkLean(F, c.side, false), MIN); return v == null ? null : R(v, Math.round(v) >= 25, deg(v)) },
        (F, c) => { const v = trunkLean(F, c.side, false); return v == null || Math.round(v) >= 25 ? null : { ok: false, bones: [['shoulder', 'hip']], msg: `Tronco ${deg(v)} (mín. 25°)` } }),
      eccCheck(1, 15, 'Desça mais devagar'),
    ],
  },
  {
    id: 'inclinado', name: 'Supino inclinado', view: 'lateral', joint: ELBOW, rest: 'high', lo: 120, hi: 150, alpha: 0.4, holdMs: 90, minRepMs: 600,
    phases: ['Descida', 'Peito', 'Subida', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'fundo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De lado, na altura do banco, perpendicular à barra', dist: '2 a 3 m', height: 'Na altura do banco (~50 cm), celular na vertical e apoiado. Banco entre 30° e 45°' },
    note: 'Não há estudo que prove ângulo ideal de banco para o peitoral superior; 30° a 45° e cotovelos a 30°–60° do tronco são convenção. A abertura dos cotovelos exige câmera de frente e não é medida aqui.',
    checks: [
      angLE('depth', 'Amplitude (descida)', 25, 'cotovelo', ELBOW, 90, 'Leva a barra ao peito', 'Descer a barra até o cotovelo passar de 90°'),
      angGE('lockout', 'Cotovelo estendido no topo', 15, 'cotovelo', ELBOW, 160, 'Estende os braços em cima', 'Estender os cotovelos no topo (160° ou mais)', (r) => r.end.concat(r.samples.slice(0, 3))),
      eccCheck(1, 20, 'Desça mais devagar'),
      xPath('path', 'Barra estável', 25, 0.25, 'wrist', 'Barra no mesmo trilho', 'Descer e subir a barra no mesmo trajeto, sem oscilar'),
      yRange('hips', 'Quadril no banco', 15, 0.05, 'hip', 'Quadril no banco', 'Manter o quadril apoiado no banco a repetição inteira'),
    ],
  },
  {
    id: 'supinohalter', name: 'Supino com halteres (de frente)', view: 'frontal', joint: ELBOW, sig: pressSignal, sigShow: pressShow, rest: 'high', lo: 80, hi: 105, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Descida', 'Peito', 'Subida', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'wrist', label: 'halteres (punhos)' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'fundo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De frente, pelo lado dos pés, câmera na altura do banco', dist: '2,5 a 3,5 m', height: 'Na altura do banco (~0,5 m), celular na vertical e apoiado' },
    note: 'Do pé do banco o app conta pela altura dos cotovelos em relação aos ombros (o halter esconde o punho e o ângulo do cotovelo não vale para contar). A abertura do cotovelo não é medida nesse ângulo: confira olhando o vídeo.', romDeg: false,
    checks: [
      // Do pé do banco: abertura do cotovelo e ângulo do cotovelo não se medem com confiança (antebraço aponta para a câmera, halter cobre o punho).
      // Valem a altura dos cotovelos (descida e simetria) e a extensão no topo.
      chk('depth', 'Amplitude (descida)', 25, 'cotovelos passam da linha do ombro no fundo', 'Desce até o peito', 'Descer até os cotovelos passarem da linha do ombro',
        (r) => { const v = measure(r.samples, (F) => { const a = elbowRise(F, 0), b = elbowRise(F, 1); return a == null || b == null ? null : (a + b) / 2 }, MIN); return v == null ? null : R(v, v <= -0.1, v <= -0.1 ? 'passou do ombro' : 'parou antes do ombro') }),
      angGE('lockout', 'Cotovelo estendido no topo', 15, 'cotovelo', ELBOW, 150, 'Estende em cima', 'Estender os cotovelos no topo (150° ou mais)', (r) => r.end.concat(r.samples.slice(0, 3))),
      chk('sym', 'Simetria esquerda/direita', 15, 'diferença de altura dos cotovelos ≤ 25% da largura do ombro', 'Sobe os dois lados iguais', 'Subir e descer os dois halteres juntos, na mesma altura',
        (r) => { const v = measure(r.samples, (F) => { const a = elbowRise(F, 0), b = elbowRise(F, 1); return a == null || b == null ? null : Math.abs(a - b) }, MEDIAN); return v == null ? null : { ...R(v, v <= 0.25, pct(v)), win: [r.t0, r.t1] } },
        (F) => { const a = elbowRise(F, 0), b = elbowRise(F, 1); if (a == null || b == null) return null; const d = Math.abs(a - b); return d <= 0.45 ? { ok: true } : { ok: false, bones: [['shoulder', 'elbow'], ['elbow', 'wrist']], msg: 'Um halter mais baixo' } }),
      eccCheck(1, 20, 'Desça mais devagar'),
    ],
  },
  {
    id: 'desenvolvimento', name: 'Desenvolvimento (ombros)', view: 'lateral', joint: ELBOW, rest: 'low', lo: 105, hi: 150, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Subida', 'Topo', 'Descida', 'Ombros'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do peito (~1,2 m), celular na vertical e apoiado' },
    note: 'Convenção de treino: descer até o cotovelo fechar ~90° e travar em cima sem arquear. O app mede geometria, não qual parte do deltoide trabalhou.',
    checks: [
      angGE('lockout', 'Cotovelo estendido no topo', 20, 'cotovelo', ELBOW, 165, 'Estende em cima', 'Terminar com os cotovelos estendidos (165° ou mais)'),
      angLE('depth', 'Descida completa', 20, 'cotovelo', ELBOW, 95, 'Desce até o ombro', 'Descer a barra até o cotovelo fechar a 95° ou menos', (r) => r.samples.slice(0, 4).concat(r.end)),
      trunkBackMax('arch', 'Sem arquear a lombar', 25, 10, 'Abdômen firme', 'No topo, manter o tronco vertical, sem inclinar para trás'),
      xPath('path', 'Barra em linha reta', 20, 0.15, 'wrist', 'Barra sobe reta', 'Subir a barra na vertical, tirando a cabeça do caminho'),
      eccCheck(1, 15, 'Desça mais devagar'),
    ],
  },
  {
    id: 'paralelas', name: 'Paralelas (peito e tríceps)', view: 'lateral', joint: ELBOW, rest: 'high', lo: 110, hi: 145, alpha: 0.4, holdMs: 90, minRepMs: 800,
    phases: ['Descida', 'Fundo', 'Subida', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'shoulder', label: 'ombros' }, ref: { part: 'wrist', label: 'mãos' }, keyFrame: 'fundo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do peito (~1,2 m), celular na vertical e apoiado' },
    note: 'Inclinar o tronco à frente desloca o esforço para o peitoral (consenso de treino). Cotovelo ~90° no fundo é convenção; o risco por profundidade tem evidência fraca (relatos de caso). Quem quer ênfase de tríceps usa tronco mais vertical e vai reprovar a checagem de inclinação.',
    checks: [
      angLE('depth', 'Profundidade', 25, 'cotovelo', ELBOW, 90, 'Desce até 90°', 'Descer até o cotovelo chegar a 90° ou menos'),
      chk('cap', 'Sem afundar demais', 10, 'cotovelo ≥ 60°', 'Não afunda demais', 'Parar a descida antes do cotovelo fechar abaixo de 60°, para poupar o ombro',
        (r, c) => { const v = measure(r.samples, (F) => ang(F, ELBOW, c.side), MIN); return v == null ? null : R(v, Math.round(v) >= 60, deg(v)) }),
      angGE('lockout', 'Cotovelo estendido no topo', 15, 'cotovelo', ELBOW, 160, 'Sobe até estender', 'Terminar com os cotovelos estendidos (160° ou mais)', (r) => r.end),
      chk('lean', 'Tronco inclinado (ênfase peito)', 20, 'tronco entre 15° e 45°', 'Inclina o peito à frente', 'Inclinar o tronco entre 15° e 45° à frente para enfatizar o peitoral',
        (r, c) => { const v = measure(r.samples, (F) => trunkLean(F, c.side, true), MEAN); return v == null ? null : R(v, Math.round(v) >= 15 && Math.round(v) <= 45, deg(v)) }),
      eccCheck(1, 15, 'Desça mais devagar'),
      xPath('sway', 'Sem balançar', 15, 0.15, 'shoulder', 'Corpo parado', 'Descer e subir sem balançar o corpo para frente e para trás'),
    ],
  },
  {
    id: 'frontal', name: 'Elevação frontal', view: 'lateral', joint: ABD, rest: 'low', lo: 35, hi: 60, alpha: 0.4, holdMs: 90, minRepMs: 600, still: { trunk: 30, hip: 0.35 },
    phases: ['Subida', 'Topo', 'Descida', 'Início'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'punho' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De lado (perfil), do lado do braço que sobe', dist: '2,5 a 3,5 m', height: 'Na altura do peito (~1,2 m), celular na vertical e apoiado' },
    note: 'Isolador do deltoide anterior, que já trabalha bastante em supino e desenvolvimento: priorize os compostos. Altura até a linha do ombro é convenção.',
    checks: [
      angGE('height', 'Altura', 25, 'braço', ABD, 80, 'Sobe até a linha do ombro', 'Subir até o braço chegar a 80° (linha do ombro)'),
      chk('cap', 'Sem passar do ombro', 10, 'braço ≤ 105°', 'Para na linha do ombro', 'Parar na linha do ombro (até 105°)',
        (r, c) => { const v = measure(r.samples, (F) => ang(F, ABD, c.side), MAX); return v == null ? null : R(v, Math.round(v) <= 105, deg(v)) }),
      trunkRange('sway', 'Tronco parado', 25, 12, 'Tronco parado', 'Subir sem balançar o tronco; se precisar balançar, reduzir a carga'),
      chk('elbow', 'Cotovelo fixo', 10, 'cotovelo varia ≤ 20°', 'Cotovelo travado', 'Manter o mesmo ângulo de cotovelo a repetição inteira',
        (r, c) => { const v = measure(r.samples, (F) => ang(F, ELBOW, c.side), RANGE); return v == null ? null : R(v, Math.round(v) <= 20, deg(v)) }),
      eccCheck(1, 20, 'Desce devagar'),
    ],
  },
  {
    id: 'voador', name: 'Voador / crucifixo', view: 'frontal', joint: ['elbow', 'shoulder', 'elbow'], sig: (F) => armsSpread(F), rest: 'high', lo: 100, hi: 130, alpha: 0.4, holdMs: 90, minRepMs: 800,
    phases: ['Fechando', 'Contração', 'Abrindo', 'Alongado'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'punhos' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De frente para o aluno, centralizado', dist: '2,5 a 3,5 m', height: 'Na altura do peito (~1,2 m), celular na vertical e apoiado' },
    note: 'Isolador: o ângulo medido é o que os dois braços fazem entre si (aberto ~150°, fechado perto de 0° a 40°). Poucas checagens porque a câmera de frente enxerga pouco da geometria. Compostos (supino, paralelas) têm prioridade.',
    checks: [
      chk('open', 'Abertura (alongamento)', 25, 'ângulo entre os braços ≥ 120°', 'Abre até alongar o peito', 'Abrir os braços até o ângulo entre eles chegar a 120° ou mais, sem forçar o ombro',
        (r) => { const v = measure(r.samples, (F) => armsSpread(F), MAX); return v == null ? null : R(v, Math.round(v) >= 120, deg(v)) }),
      chk('close', 'Fechamento (contração)', 25, 'ângulo entre os braços ≤ 60°', 'Fecha à frente do peito', 'Fechar os braços à frente do peito, até o ângulo entre eles chegar a 60° ou menos',
        (r) => { const v = measure(r.samples, (F) => armsSpread(F), MIN); return v == null ? null : R(v, Math.round(v) <= 60, deg(v)) }),
      chk('elbow', 'Cotovelo semi-flexionado fixo', 20, 'cotovelo varia ≤ 25°', 'Cotovelo no mesmo ângulo', 'Manter o cotovelo levemente flexionado e no mesmo ângulo, como um arco',
        (r) => { const v = measure(r.samples, (F) => ang(F, ELBOW, 'both'), RANGE); return v == null ? null : R(v, Math.round(v) <= 25, deg(v)) }),
      symCheck(ELBOW, 15, 15, 'Abre os dois lados iguais'),
      eccCheck(1.5, 15, 'Abre devagar'),
    ],
  },
  {
    id: 'remadamaq', name: 'Remada sentada (máquina / baixa)', view: 'lateral', joint: ELBOW, rest: 'high', lo: 120, hi: 150, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Puxada', 'Contração', 'Volta', 'Braços estendidos'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'punhos' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2 a 3 m', height: 'Na altura do peito do aluno sentado', },
    note: 'Limites por convenção de treino, ainda não validados em vídeo.',
    checks: [
      angLE('depth', 'Puxada completa', 30, 'cotovelo', ELBOW, 100, 'Puxa até o fim', 'Puxar até o cotovelo fechar a 100° ou menos'),
      angGE('extend', 'Braço estendido na volta', 20, 'cotovelo', ELBOW, 150, 'Estica na volta', 'Voltar até os braços quase estendidos', (r) => r.samples.slice(0, 4).concat(r.end)),
      trunkRange('sway', 'Tronco parado', 35, 15, 'Tronco mexendo', 'Puxar sem balançar o tronco'),
      eccCheck(1, 15, 'Volte mais devagar'),
    ],
  },
  {
    // braço que trabalha: descoberto no vídeo (o que mais anda); vale de lado ou na diagonal da frente
    id: 'remadauni', name: 'Remada unilateral (cabo)', view: 'lateral', joint: ELBOW, rest: 'high', lo: 115, hi: 138, alpha: 0.4, holdMs: 90, minRepMs: 700,
    umLado: true, phases: ['Puxada', 'Contração', 'Volta', 'Braço estendido'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'punho' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De lado ou na diagonal, do lado do braço que puxa', dist: '2 a 3 m', height: 'Na altura do peito do aluno', },
    note: 'O app descobre sozinho qual braço está puxando. Limites por convenção de treino.',
    checks: [
      angLE('depth', 'Puxada completa', 30, 'cotovelo', ELBOW, 100, 'Puxa até o fim', 'Puxar até o cotovelo fechar a 100° ou menos'),
      angGE('extend', 'Braço estendido na volta', 20, 'cotovelo', ELBOW, 145, 'Estica na volta', 'Voltar até o braço quase estendido', (r) => r.samples.slice(0, 4).concat(r.end)),
      trunkRange('sway', 'Tronco parado', 35, 30, 'Tronco mexendo', 'Puxar com o braço e as costas, sem levantar o tronco'),
      eccCheck(1, 15, 'Volte mais devagar'),
    ],
  },
  {
    id: 'extensora', name: 'Cadeira extensora', view: 'lateral', joint: KNEE, rest: 'low', lo: 110, hi: 145, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Subida', 'Topo', 'Descida', 'Embaixo'], ecc: 'return', conDir: 1,
    key: { part: 'ankle', label: 'tornozelo' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'topo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2 a 3 m', height: 'Na altura do joelho', },
    note: 'Limites por convenção de treino, ainda não validados em vídeo.',
    checks: [
      angGE('lockout', 'Extensão no topo', 35, 'joelho', KNEE, 160, 'Estica tudo', 'Estender o joelho no topo', (r) => r.top),
      angLE('depth', 'Descida completa', 25, 'joelho', KNEE, 100, 'Desce mais', 'Descer até o joelho dobrar 100° ou menos', (r) => r.samples.slice(0, 4).concat(r.end)),
      trunkRange('sway', 'Tronco parado', 25, 12, 'Tronco mexendo', 'Manter as costas no encosto'),
      eccCheck(1, 15, 'Desça mais devagar'),
    ],
  },
  {
    id: 'flexora', name: 'Flexora (cadeira ou mesa)', view: 'lateral', joint: KNEE, rest: 'high', lo: 100, hi: 145, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Puxada', 'Contração', 'Volta', 'Estendido'], ecc: 'return', conDir: 1,
    key: { part: 'ankle', label: 'tornozelo' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'topo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2 a 3 m', height: 'Na altura do joelho', },
    note: 'Limites por convenção de treino, ainda não validados em vídeo.',
    checks: [
      angLE('depth', 'Flexão completa', 35, 'joelho', KNEE, 80, 'Dobra mais', 'Dobrar o joelho até 80° ou menos'),
      angGE('extend', 'Volta completa', 25, 'joelho', KNEE, 150, 'Estica na volta', 'Voltar até quase estender', (r) => r.samples.slice(0, 4).concat(r.end)),
      eccCheck(1, 15, 'Volte mais devagar'),
    ],
  },
  {
    id: 'tricepspolia', name: 'Tríceps na polia', view: 'lateral', joint: ELBOW, rest: 'low', lo: 100, hi: 150, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Descida', 'Embaixo', 'Volta', 'Em cima'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'punhos' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2 a 3 m', height: 'Na altura do cotovelo', },
    note: 'Limites por convenção de treino, ainda não validados em vídeo.',
    checks: [
      angGE('lockout', 'Extensão completa', 35, 'cotovelo', ELBOW, 160, 'Estica tudo', 'Estender o cotovelo embaixo', (r) => r.top),
      trunkRange('sway', 'Tronco parado', 30, 10, 'Tronco mexendo', 'Sem jogar o corpo em cima da carga'),
      eccCheck(1, 15, 'Volte mais devagar'),
    ],
  },
]

const GROUP = { agachamento: 'Pernas', supinohalter: 'Peito', legpress: 'Pernas', hack: 'Pernas', hackinv: 'Pernas', afundo: 'Pernas', bulgaro: 'Pernas', stiff: 'Pernas', terra: 'Pernas', sumo: 'Pernas', pelvica: 'Pernas', supino: 'Peito', inclinado: 'Peito', paralelas: 'Peito', voador: 'Peito', puxada: 'Costas', barrafixa: 'Costas', remada: 'Costas', elevacao: 'Ombros', elevacaouni: 'Ombros', frontal: 'Ombros', desenvolvimento: 'Ombros', pushpress: 'Ombros', rosca: 'Braços', remadamaq: 'Costas', remadauni: 'Costas', extensora: 'Pernas', flexora: 'Pernas', tricepspolia: 'Braços' }
for (const e of EXERCISES) e.group = GROUP[e.id] ?? 'Outros'

/**
 * Linha do padrão do exercício: o que define o movimento e não muda com proporções ou mobilidade. Passar dessa linha é outro movimento
 * (ex.: sumô com base estreita, elevação lateral acima da cabeça), e aí o app mostra "fora do padrão do exercício", com o limite.
 * Tudo o que não está aqui (inclinação do tronco, posição do quadril, tempos) é estilo do aluno e só é comparado com o padrão dele.
 * Os limites vêm de literatura quando existe e, senão, de convenção de treino (dito em `lineNote`); ficam largos de propósito.
 */
/** Medidas que só valem com a câmera de frente (largura entre joelhos, base, barra, simetria): de lado ficam "não medido". */
/** Um braço só (supino com halteres torto): descida, antebraço e subida, medidos no braço que aparece. */
const umBraco = (id, label, w, crit, cue, fix, ev, live) => Object.assign(chk(id, label, w, crit, cue, fix, ev, live), { soBraco: true, braco: true })
const ANTE = 20
EXERCISES.find((e) => e.id === 'supinohalter').checks.push(
  umBraco('descida1', 'Descida do cotovelo', 25, 'cotovelo passa da linha do ombro', 'Desce até o peito', 'Descer até o cotovelo passar da linha do ombro',
    (r) => { const v = measure(r.samples, (F) => F.braco?.desce, (x) => percentile(x, 0.9)); return v == null ? null : R(v, v >= 0.05, v >= 0.05 ? 'passou do ombro' : 'parou antes do ombro') }),
  umBraco('antebraco', 'Punho em cima do cotovelo', 20, `antebraço ≤ ${ANTE}° da vertical embaixo`, 'Punho em cima do cotovelo', 'Embaixo, deixar o antebraço em pé: punho na linha do cotovelo',
    (r) => { const b = r.samples.filter((x) => x.F.braco?.u < 0.35), v = b.length >= 3 ? Math.abs(MEDIAN(b.map((x) => x.F.braco.ante))) : null; return v == null ? null : { ...R(v, Math.round(v) <= ANTE, deg(v)), win: [b[0].t, Math.max(b[b.length - 1].t, b[0].t + 0.7)] } },
    (F) => { const b = F.braco; if (!b || b.u >= 0.35) return null; const v = Math.abs(b.ante); return v <= ANTE ? { ok: true, quase: v > 0.75 * ANTE } : { ok: false, bones: [['elbow', 'wrist']], msg: 'Punho fora da linha do cotovelo' } }),
  umBraco('subida1', 'Subida completa', 15, '≥ 80% da melhor subida da série', 'Sobe até o fim', 'Subir todas as repetições até a mesma altura',
    (r) => { const v = measure(r.end.concat(r.samples.slice(-4)), (F) => F.braco?.u, MAX); return v == null ? null : R(v, v >= 0.8, pct(Math.min(1, v))) }))
EXERCISES.find((e) => e.id === 'supinohalter').checks.find((c) => c.id === 'ecc').braco = true
const FRONTAL_ONLY = { sumo: ['knees', 'stance', 'shift', 'sym'] }
for (const ex of EXERCISES) {
  for (const k of ex.checks) {
    if (!FRONTAL_ONLY[ex.id]?.includes(k.id)) continue
    k.frontalOnly = true
    const ev = k.eval, lv = k.live
    k.eval = (r, c) => (lateralRep(r) ? null : ev(r, c))
    if (lv) k.live = (F, c, cur) => (isLateral(F) ? null : lv(F, c, cur))
  }
}
for (const [id, l] of Object.entries({ agachamento: [frJoelhos, frCentro], terra: [frJoelhos, frCentro], stiff: [frCentro] }))
  EXERCISES.find((e) => e.id === id).checks.push(...l.map((f) => f()))
const LINE = {
  hackinv: ['quadril'],
  afundo: ['depth', 'trunk', 'heel'],
  agachamento: ['depth', 'heel', 'path', 'knees', 'centro'],
  sumo: ['knees', 'lockout', 'stance', 'kneeflex', 'hipfirst', 'hipline', 'heel'],
  stiff: ['hinge', 'kneefix', 'close', 'lockout', 'arch', 'centro'],
  supino: ['depth', 'lockout'],
  supinohalter: ['depth', 'lockout', 'descida1', 'antebraco', 'subida1'],
  elevacao: ['height', 'cap', 'sway'],
  elevacaouni: ['height', 'cap', 'mao', 'alavanca', 'sway'],
  remada: ['depth', 'hinge', 'sway'],
  terra: ['together', 'lockout', 'knees', 'centro'],
  remadamaq: ['depth', 'sway'],
  remadauni: ['depth', 'sway'],
  extensora: ['lockout', 'sway'],
  flexora: ['depth'],
  tricepspolia: ['lockout', 'sway'],
}
const LINE_NOTE = {
  hackinv: 'Linha do exercício: na subida, peito e quadril sobem juntos. O tronco inclinado é da máquina e não é erro; erro é ele deitar 4° ou mais em relação ao fundo, em 2 de 3 repetições. Limite é convenção de treino.',
  afundo: 'Linha do exercício: coxa da frente perto da paralela, tronco firme e calcanhar da frente apoiado. A referência do tronco é o começo da série do próprio aluno. Limites são convenção de treino.',
  agachamento: 'Linha do exercício: coxa perto do paralelo, calcanhar apoiado e barra sobre o meio do pé. A inclinação do tronco e a posição do quadril variam com fêmur, tronco e mobilidade de tornozelo, por isso só são comparadas com o padrão do aluno. Profundidade parcial vs total deu hipertrofia de quadríceps semelhante em estudos de leg press; aqui a linha é convenção do agachamento.',
  sumo: 'Linha do exercício: quadril conduzido na vertical do calcanhar (só de lado, limite provisório de 35% do tronco), quadril e ombro sobem juntos (se o quadril sobe antes, vira stiff), calcanhar no chão, base bem mais larga que a do convencional (~70 cm contra ~32 cm em Escamilla 2000, ou seja, mais de 1,25× a largura dos ombros), joelhos abertos na direção dos pés, saída com joelho dobrado. As medidas de base, joelhos e barra só valem com a câmera de frente.',
  stiff: 'Linha do exercício: joelho quase fixo, movimento no quadril, barra rente às pernas e sem hiperextensão no topo. A profundidade exata depende da flexibilidade do posterior. Limites são convenção de treino.',
  supino: 'Linha do exercício: a barra desce até o cotovelo passar de ~95° e sobe até estender. Largura de pegada e arco variam por pessoa. A abertura do cotovelo só se mede com câmera de frente (use "Supino com halteres (de frente)").',
  supinohalter: 'Linha do exercício: cotovelos passam da linha do ombro na descida e o cotovelo estende no topo. Gravado do pé do banco, a abertura do cotovelo não é medida (o antebraço aponta para a câmera): confira olhando o vídeo.',
  elevacao: 'Linha do exercício: braço sobe de ~70° até a linha do ombro (até 104°, com a margem da câmera), sem impulso do tronco. Acima de 90° houve associação com sinais de impacto no ombro em treinados (estudo observacional, não prova causa).',
  elevacaouni: 'Linha do exercício: cotovelo sobe até a linha do ombro (75° a 100°), mão na linha do cotovelo, braço longo e tronco sem balançar. Limites de altura, mão e cotovelo são convenção de treino com margem para o erro da câmera.',
  remada: 'Linha do exercício: tronco inclinado (25° ou mais da vertical, senão vira outro movimento), cotovelo fechando até 100° e sem impulso do tronco. O ângulo exato do tronco é do aluno; não achei estudo que fixe um valor. Limites são convenção de treino.',
}
// Medidas que valem com a câmera na diagonal: alturas, tempos, e inclinações com a horizontal corrigida pelo ângulo da câmera (F.fx).
const DIAG = { terra: ['together', 'close', 'ecc'], sumo: ['hipfirst', 'ecc'], stiff: ['close', 'ecc'], agachamento: ['depth', 'trunk', 'ecc'], remada: ['hinge', 'sway', 'ecc'] }
// De frente: as medidas próprias desse ângulo, a profundidade do agachamento (altura) e os tempos.
const FRENTE = { agachamento: ['depth', 'ecc'], terra: ['ecc'], stiff: ['ecc'], remada: ['ecc'], sumo: ['knees', 'stance', 'shift', 'ecc'] }
for (const e of EXERCISES) {
  for (const c of e.checks) { c.pat = !!LINE[e.id]?.includes(c.id); c.diag = !!DIAG[e.id]?.includes(c.id); c.frente = !!c.soFrente || !!FRENTE[e.id]?.includes(c.id) }
  if (LINE_NOTE[e.id]) e.lineNote = LINE_NOTE[e.id]
}

/** Nomes neutros das medidas: descrevem o que é medido, sem dizer o que é certo (a referência fica em `crit`). */
const NEUTRAL = {
  'Fase excêntrica controlada': 'Tempo da fase excêntrica', 'Calcanhar no chão': 'Subida do calcanhar', 'Barra em linha reta': 'Desvio horizontal da barra',
  'Quadril estendido no topo': 'Extensão do quadril no topo', 'Barra perto das pernas': 'Distância da barra às pernas', 'Quadril e ombro sobem juntos': 'Quadril à frente do ombro na saída',
  'Sem jogar o tronco para trás': 'Inclinação do tronco para trás no topo', 'Joelho estendido no topo': 'Extensão do joelho no topo', 'Joelhos abertos': 'Abertura dos joelhos',
  'Extensão completa no topo': 'Extensão no topo (joelho e quadril)', 'Simetria esquerda/direita': 'Diferença entre esquerda e direita', 'Tronco sem desviar para o lado': 'Inclinação lateral do tronco',
  'Amplitude (descida)': 'Amplitude da descida', 'Barra estável': 'Desvio horizontal da barra', 'Quadril no banco': 'Movimento do quadril',
  'Braço estendido na volta': 'Extensão do braço na volta', 'Tronco parado': 'Oscilação do tronco', 'Ombros longe das orelhas': 'Distância ombro–orelha', 'Contração completa': 'Flexão máxima do cotovelo',
  'Extensão embaixo': 'Extensão do cotovelo embaixo', 'Cotovelo parado': 'Deslocamento do braço', 'Sem balanço do tronco': 'Oscilação do tronco', 'Altura': 'Altura do braço',
  'Sem passar do ombro': 'Altura máxima do braço', 'Cotovelo fixo': 'Variação do ângulo do cotovelo', 'Cotovelo travado no topo': 'Extensão do cotovelo no topo', 'Sem arquear em cima': 'Inclinação para trás no topo',
  'Costas no encosto': 'Oscilação do tronco', 'Sem balançar para frente': 'Deslocamento horizontal do corpo', 'Quadril para trás': 'Flexão do quadril', 'Joelho quase fixo': 'Variação do joelho',
  'Joelho perto de 90° no topo': 'Ângulo do joelho no topo', 'Pés parados': 'Deslocamento dos pés', 'Cabeça acima da barra': 'Altura da cabeça em relação às mãos', 'Braço estendido embaixo': 'Extensão do braço embaixo',
  'Sem balançar': 'Oscilação do corpo', 'Puxada completa': 'Flexão do cotovelo na puxada', 'Tronco inclinado': 'Inclinação do tronco', 'Sem arquear a lombar': 'Inclinação para trás no topo',
  'Sem afundar demais': 'Flexão mínima do cotovelo', 'Tronco inclinado (ênfase peito)': 'Inclinação do tronco', 'Abertura (alongamento)': 'Abertura dos braços', 'Fechamento (contração)': 'Fechamento dos braços',
  'Cotovelo semi-flexionado fixo': 'Variação do ângulo do cotovelo', 'Profundidade do dip': 'Flexão do joelho no dip', 'Tronco vertical no dip': 'Inclinação do tronco no dip', 'Extensão no topo': 'Extensão no topo',
}
/** Página do aluno: a linha diz a forma CORRETA ("Calcanhar no chão"), nunca o que é medido ("Subida do calcanhar" em "Está certo" ensina o contrário).
 *  Vale o nome original da checagem; aqui só os que são técnicos demais para o aluno. */
const ALUNO = {
  'Inclinação do tronco': 'Tronco na posição certa', 'Largura da base': 'Base larga', 'Desvio lateral do quadril': 'Quadril no centro', 'Abertura dos joelhos': 'Joelhos na linha dos pés',
  'Simetria esquerda/direita': 'Os dois lados iguais', 'Flexão do joelho na saída': 'Joelho dobrado na saída', 'Altura': 'Altura do braço', 'Altura máxima do cotovelo': 'Sem passar do ombro',
  'Abertura do cotovelo (alavanca)': 'Cotovelo aberto', 'Amplitude (descida)': 'Descida completa', 'Amplitude da puxada': 'Puxada completa', 'Tronco inclinado (ênfase peito)': 'Tronco inclinado',
  'Abertura (alongamento)': 'Abertura completa', 'Fechamento (contração)': 'Fechamento completo', 'Cotovelo semi-flexionado fixo': 'Cotovelo parado',
  'Sem arquear em cima': 'Sem jogar o tronco para trás', 'Sem arquear a lombar': 'Sem jogar o tronco para trás',
}
const BY_ID = { 'pelvica.bottom': 'Flexão do quadril embaixo', 'desenvolvimento.depth': 'Flexão do cotovelo embaixo' }
for (const e of EXERCISES) for (const c of e.checks) c.certo = c.id === 'ecc' ? `${e.phases[e.ecc === 'leave' ? 0 : 2] === 'Descida' ? 'Descida' : 'Volta'} controlada` : ALUNO[c.label] ?? c.label
for (const e of EXERCISES) for (const c of e.checks) c.label = BY_ID[`${e.id}.${c.id}`] ?? NEUTRAL[c.label] ?? c.label

export const getExercise = (id) => EXERCISES.find((e) => e.id === id)

/** Proporções de segmentos em relação à estatura (Drillis & Contini), para calibrar pixel → metro. */
const SEG = [['hip', 'knee', 0.245], ['knee', 'ankle', 0.246], ['shoulder', 'elbow', 0.186], ['elbow', 'wrist', 0.146], ['shoulder', 'hip', 0.288]]

export function percentile(v, p) {
  const s = v.filter(Number.isFinite).slice().sort((a, b) => a - b)
  if (!s.length) return NaN
  const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i)
  return s[lo] + (s[hi] - s[lo]) * (i - lo)
}

/** Lado (0 esquerdo, 1 direito) com os pontos obrigatórios mais visíveis. */
export function sideScore(F, parts) {
  const sc = [0, 0]
  for (const p of parts) for (const s of [0, 1]) sc[s] += F.lm?.[IDX[p][s]]?.visibility ?? 0
  return sc
}

/** Pontos obrigatórios visíveis (≥ 0,5) e dentro do quadro com margem. */
export function framingOk(F, ex, side) {
  const sides = ex.view === 'frontal' && !ex.umLado ? [0, 1] : [side]
  const miss = []
  for (const p of ex.required) {
    for (const s of sides) {
      const q = F.lm?.[IDX[p][s]]
      if (!q || (q.visibility ?? 0) < VIS || q.x < 0.02 || q.x > 0.98 || q.y < 0.02 || q.y > 0.98) { miss.push(p); break }
    }
  }
  return miss
}

// ───────────────────────── sessão ao vivo
export class Session {
  constructor(ex, { side = 0, heightCm = null, diag = false, frente = false, braco = null, ajuda = false } = {}) {
    this.ex = ex
    this.ajuda = ajuda // alguém ajudando colado: quadril tapado, só extensão e tempo
    this.braco = braco // supino com halteres torto: só o braço que aparece (0 ou 1)
    this.frente = frente // câmera de frente: só as checagens marcadas com frente
    this.diag = diag // câmera na diagonal: só as checagens marcadas com diag
    this.side = braco ?? (ex.view === 'frontal' && !ex.umLado ? 'both' : side)
    this.heightCm = heightCm > 0 ? heightCm : null
    this.state = 'wait'
    this.ema = null
    this.reps = []
    this.partials = 0
    this.cur = null
    this.ring = []
    this.chart = []
    this.pending = {}
    this.hpx = []
    this.torsoBuf = []
    this.vel = null
    this.kpPrev = null
    this.lastKp = null
    this.lastPath = []
    this.invalid = 0
    this.frames = 0
    this.liveIssues = []
    this.awaitFinal = null
  }

  get torso() { return percentile(this.torsoBuf, 0.5) || null }

  /** metro por pixel; null sem altura informada (não inventa medida). */
  get mpp() {
    if (!this.heightCm || this.hpx.length < 10) return null
    const H = percentile(this.hpx, 0.9)
    return H > 0 ? this.heightCm / 100 / H : null
  }

  ctx() { return { side: this.side, torso: this.torso, ex: this.ex, reps: this.reps } }

  calibrate(F) {
    const sides = this.side === 'both' ? [0, 1] : [this.side]
    const est = []
    for (const s of sides) for (const [a, b, k] of SEG) { const p = pt(F, a, s), q = pt(F, b, s); if (p && q) est.push(dist(p, q) / k) }
    if (est.length >= 2) { this.hpx.push(percentile(est, 0.5)); if (this.hpx.length > 400) this.hpx.shift() }
    const tl = torsoPx(F, this.side)
    if (tl) { this.torsoBuf.push(tl); if (this.torsoBuf.length > 300) this.torsoBuf.shift() }
  }

  hold(name, cond, t) {
    if (!cond) { delete this.pending[name]; return false }
    if (this.pending[name] == null) this.pending[name] = t
    return (t - this.pending[name]) * 1000 >= this.ex.holdMs
  }

  phaseName(F) {
    if (this.state === 'wait') return 'Aguardando posição inicial'
    if (this.state === 3) return this.ex.homeName && F ? this.ex.homeName(F, this.ctx()) : this.ex.phases[3]
    return this.ex.phases[this.state]
  }

  /** Processa um quadro. Retorna eventos: 'rep' (repetição fechada), 'extreme' (novo ponto extremo: capturar foto), 'invalid'. */
  push(F) {
    const ev = []
    const ex = this.ex, t = F.t
    this.frames++
    this.calibrate(F)
    const raw = signal(F, ex, this.side)
    this.liveIssues = []
    if (raw == null) {
      this.invalid++
      ev.push('invalid')
      this.finalizeIfDue(t, ev)
      return ev
    }
    this.ema = this.ema == null ? raw : ex.alpha * raw + (1 - ex.alpha) * this.ema
    const a = this.ema

    // ponto principal (barra) e velocidade vertical
    const kp = mid(F, ex.key.part, this.side)
    let vel = null
    if (kp) {
      const prev = this.kpPrev
      const sm = prev ? { x: 0.5 * kp.x + 0.5 * prev.x, y: 0.5 * kp.y + 0.5 * prev.y, t } : { ...kp, t }
      const mpp = this.mpp
      if (prev && mpp && t > prev.t) {
        const v = (-(sm.y - prev.y) * mpp) / (t - prev.t)
        this.vel = this.vel == null ? v : 0.4 * v + 0.6 * this.vel
        vel = this.vel
      }
      this.kpPrev = sm
      this.lastKp = sm
      const ref = mid(F, ex.ref.part, this.side)
      if (ref) {
        const h = ref.y - kp.y
        this.chart.push({ t, h })
        while (this.chart.length && this.chart[0].t < t - 8) this.chart.shift()
      }
    }
    const s = { t, a, raw, F, kp, vel }
    this.ring.push(s)
    while (this.ring.length && this.ring[0].t < t - 3) this.ring.shift()

    const out = ex.rest === 'high' ? a <= ex.lo : a >= ex.hi
    const home = ex.rest === 'high' ? a >= ex.hi : a <= ex.lo
    const c = this.ctx()

    switch (this.state) {
      case 'wait':
        if (this.hold('home', home, t)) this.state = 3
        break
      case 3:
        this.finalizeIfDue(t, ev, !home)
        if (this.awaitFinal) this.awaitFinal.samples.push(s)
        if (this.hold('leave', !home, t)) {
          this.finalizeIfDue(t, ev, true)
          // início real = último instante parado no repouso (ângulo dentro de 2° do extremo de repouso), não o cruzamento do limiar
          const since = this.pending.leave ?? t
          const win = this.ring.filter((x) => x.t >= since - 1.5 && x.t <= since)
          let startT = since
          if (win.length) {
            const best = ex.rest === 'high' ? Math.max(...win.map((x) => x.a)) : Math.min(...win.map((x) => x.a))
            for (const x of win) if (Math.abs(x.a - best) <= 2) startT = x.t
          }
          const start = this.ring.filter((x) => x.t >= startT)
          // fundo de verdade: quadril mais baixo nos 2 s antes do início (o quadril pode subir antes do ângulo do quadril abrir)
          let fl = null
          for (const x of this.ring) { if (x.t < startT - 2 || x.t > startT) continue; const hy = mid(x.F, 'hip', 'both')?.y; if (hy != null && (!fl || hy > fl.hy)) fl = { t: x.t, hy } }
          this.cur = {
            rise: fl ? this.ring.filter((x) => x.t >= fl.t && x.t < startT) : [],
            t0: startT, samples: start.slice(), extremeA: a, tx: t, kpStart: start[0]?.kp ?? kp, kpExt: kp,
            pre: this.ring.filter((x) => x.t >= startT - (ex.pre ?? 0) && x.t <= startT + 0.15),
            ref: { arm: jointAngle(start[0]?.F ?? F, ABD, this.side === 'both' ? 0 : this.side), trunk: trunkLean(start[0]?.F ?? F, this.side, true) },
            path: start.map((x) => x.kp).filter(Boolean),
          }
          this.state = 0
          delete this.pending.leave
        }
        break
      case 0:
      case 1:
      case 2: {
        const cur = this.cur
        cur.samples.push(s)
        if (kp) cur.path.push(kp)
        const better = ex.rest === 'high' ? a < cur.extremeA : a > cur.extremeA
        if (better) { cur.extremeA = a; cur.tx = t; cur.kpExt = kp ?? cur.kpExt; ev.push('extreme') }
        if (this.state === 0) {
          if (this.hold('out', out, t)) { this.state = 1; delete this.pending.out }
          else if (this.hold('back', home, t)) {
            // subida curta conta como repetição (a altura vira ajuste); só um balanço pequeno fica de fora
            if (ex.curta && cur.extremeA >= ex.curta && (t - cur.t0) * 1000 >= ex.minRepMs) { cur.t1 = t; cur.n = this.count + 1; cur.finalAt = t + 0.5; this.finalizeIfDue(t, ev, true); this.awaitFinal = cur } else this.partials++
            this.cur = null; this.state = 3; delete this.pending.back }
        } else if (this.state === 1) {
          if (this.hold('ret', !out, t)) { this.state = 2; cur.back = null; delete this.pending.ret }
        } else {
          // volta incompleta (ex.: braço não estende até o fim) também fecha a repetição: passou da metade do caminho de volta e inverteu.
          // A falha vira avaliação da repetição (checagens de amplitude), não motivo para não contar.
          const hi = ex.rest === 'high'
          cur.back = cur.back == null ? a : hi ? Math.max(cur.back, a) : Math.min(cur.back, a)
          const soft = hi ? ex.lo + 0.5 * (ex.hi - ex.lo) : ex.hi - 0.5 * (ex.hi - ex.lo)
          const past = hi ? cur.back >= soft : cur.back <= soft
          const turned = hi ? a <= cur.back - 6 : a >= cur.back + 6
          if (this.hold('home2', home, t) || this.hold('soft2', past && turned, t)) {
            delete this.pending.home2; delete this.pending.soft2
            if ((t - cur.t0) * 1000 >= ex.minRepMs) {
              cur.t1 = t
              cur.n = this.reps.length + (this.awaitFinal ? 2 : 1)
              cur.finalAt = t + 0.5
              this.finalizeIfDue(t, ev, true)
              this.awaitFinal = cur
            } else this.partials++
            this.cur = null
            this.state = 3
          } else if (this.hold('out2', out, t)) { this.state = 1; delete this.pending.out2 }
        }
        // sinais ao vivo: só os da linha do padrão do exercício (movimento fora do padrão); o resto é estilo do aluno
        for (const k of ex.checks) {
          if (!k.live || !k.pat) continue
          const r = k.live(F, c, cur)
          if (r && !r.ok) this.liveIssues.push({ id: k.id, ...r })
        }
        break
      }
    }
    return ev
  }

  /** Total contado (inclui a repetição que está fechando). */
  get count() { return this.reps.length + (this.awaitFinal ? 1 : 0) }

  finalizeIfDue(t, ev, force = false) {
    const r = this.awaitFinal
    if (!r) return
    if (!force && t < r.finalAt) return
    this.awaitFinal = null
    if (this.commit(r)) ev.push('rep')
  }

  /** Encerrar: fecha a repetição pendente. */
  flush() {
    const ex = this.ex, cur = this.cur
    if (cur && ex.curta && this.state === 1) { // parou a gravação largando o peso: a última repetição não se perde
      const m = cur.samples.reduce((a, b) => (b.raw > a.raw ? b : a)), z = cur.samples.findIndex((x) => x.t > m.t && x.raw <= m.raw - 0.45 * (m.raw - cur.samples[0].raw))
      if (z > 0 && m.raw >= ex.hi) { if (this.awaitFinal) { const p = this.awaitFinal; this.awaitFinal = null; this.commit(p) } cur.t1 = cur.samples[z].t; cur.samples = cur.samples.slice(0, z + 1); cur.solta = true; this.awaitFinal = cur; this.cur = null; this.state = 3 }
    }
    if (cur && this.state === 2 && cur.back != null && cur.tx != null) {
      const hi = ex.rest === 'high', soft = hi ? ex.lo + 0.5 * (ex.hi - ex.lo) : ex.hi - 0.5 * (ex.hi - ex.lo)
      const last = cur.samples[cur.samples.length - 1]
      if ((hi ? cur.back >= soft : cur.back <= soft) && last && (last.t - cur.t0) * 1000 >= ex.minRepMs) {
        cur.t1 = last.t; cur.n = this.reps.length + (this.awaitFinal ? 2 : 1)
        if (this.awaitFinal) { const p = this.awaitFinal; this.awaitFinal = null; this.commit(p) }
        this.awaitFinal = cur; this.cur = null; this.state = 3
      }
    }
    if (this.awaitFinal) { const r = this.awaitFinal; this.awaitFinal = null; this.commit(r) }
  }

  /** Fecha a repetição; movimento fora do padrão do exercício (ex.: abaixar para largar o halter) não conta. */
  commit(cur) {
    const r = this.finish(cur)
    if (!r) { this.partials++; return false }
    r.n = this.reps.length + 1
    this.reps.push(r)
    if (this.ex.checks.some((k) => k.seguidas)) confirmaSeguidas(this.reps, this.ex)
    applyPattern(this.reps) // padrão do próprio aluno, recalculado a cada repetição
    return true
  }

  /** true se o corpo se moveu mais do que o exercício admite (tronco inclinou ou quadril desceu). */
  moved(inRep) {
    const st = this.ex.still
    if (!st) return false
    const tr = [], hy = []
    for (const x of inRep) {
      const t = trunkLean(x.F, this.side, false); if (t != null) tr.push(t)
      const h = mid(x.F, 'hip', this.side); if (h) hy.push(h.y)
    }
    if (tr.length >= 3 && Math.max(...tr) - Math.min(...tr) > st.trunk) return true
    const tl = this.torso
    return !!(tl && hy.length >= 3 && (Math.max(...hy) - Math.min(...hy)) / tl > st.hip)
  }

  finish(cur) {
    const ex = this.ex
    const all = cur.samples
    // fim real = quando o ângulo assenta no repouso (dentro de 2° do extremo), não o cruzamento do limiar
    const after = all.filter((x) => x.t >= cur.tx)
    if (after.length) {
      const best = ex.rest === 'high' ? Math.max(...after.map((x) => x.a)) : Math.min(...after.map((x) => x.a))
      const f = after.find((x) => Math.abs(x.a - best) <= 2)
      if (f) cur.t1 = f.t
    }
    const inRep = all.filter((x) => x.t <= cur.t1)
    if (this.moved(inRep)) {
      // última da série: subiu inteira e, na descida, já foi largar o peso. Vale até onde o corpo ainda estava parado, se o braço já tinha descido metade
      if (!ex.curta) return null
      const topo = inRep.reduce((a, b) => (b.raw > a.raw ? b : a)), base = inRep[0].raw, meta = topo.raw - 0.45 * (topo.raw - base)
      const k = inRep.findIndex((x) => x.t > topo.t && x.raw <= meta)
      if (k < 0 || topo.raw < ex.hi || this.moved(inRep.slice(0, k + 1))) return null
      inRep.length = k + 1; cur.t1 = inRep[k].t; cur.tx = Math.min(cur.tx, topo.t); cur.solta = true
    }
    const leave = inRep.filter((x) => x.t <= cur.tx)
    const ret = inRep.filter((x) => x.t >= cur.tx)
    const leaveT = cur.tx - cur.t0, retT = cur.t1 - cur.tx
    const ecc = ex.ecc === 'leave' ? leaveT : retT
    const con = ex.ecc === 'leave' ? retT : leaveT
    const conS = ex.ecc === 'leave' ? ret : leave
    const top = inRep.filter((x) => Math.abs(x.t - cur.tx) <= 0.2)
    const end = all.filter((x) => x.t >= cur.t1 - 0.25)
    const r = {
      side: this.side, n: cur.n, t0: cur.t0, tx: cur.tx, t1: cur.t1, samples: inRep, pre: cur.pre, rise: cur.rise ?? [], con: conS, top, end,
      ecc, conT: con, solta: !!cur.solta, startA: inRep[0]?.a, extremeA: cur.extremeA,
      rom: Math.abs(cur.extremeA - (inRep[0]?.a ?? cur.extremeA)),
      path: cur.path, kpStart: cur.kpStart, kpExt: cur.kpExt, kpEnd: inRep[inRep.length - 1]?.kp ?? null,
      key: cur.key ?? null,
    }
    const vs = conS.map((x) => x.vel).filter((v) => v != null)
    // amplitude completa = saiu e voltou ao repouso de verdade (não só passou da metade da volta)
    const homeOk = (xs) => xs.length > 0 && (ex.rest === 'high' ? Math.max(...xs.map((x) => x.a)) >= ex.hi : Math.min(...xs.map((x) => x.a)) <= ex.lo)
    r.complete = homeOk(leave) && (cur.solta || homeOk(ret))
    r.peakVel = vs.length ? Math.max(...vs.map((v) => v * ex.conDir)) : null
    const c = this.ctx()
    r.checks = ex.checks.map((k) => {
      let res = null
      const off = this.ajuda ? !['lockout', 'ecc'].includes(k.id) : this.braco != null ? !k.braco : k.soBraco ? true : this.frente ? !k.frente : k.soFrente || (this.diag && !k.diag)
      if (!off && !(cur.solta && ['ecc', 'elbow'].includes(k.id))) try { res = k.eval(r, c) } // última, largando o peso: a descida não é avaliada
      catch { res = null }
      return { id: k.id, label: k.label, cue: k.cue, weight: k.weight, crit: k.crit, pat: !!k.pat, frontalOnly: !!k.frontalOnly, diagOff: off, measured: !!res, ...(res ?? { v: null, ok: null, txt: 'não medido' }) }
    })
    r.target = ex.id === 'sumo' ? hipTarget(r.con) : null
    r.lineChecks = r.checks.filter((c) => c.pat && c.measured)
    r.lineFails = r.lineChecks.filter((c) => !c.ok)
    r.score = null
    r.measuredWeight = r.checks.filter((x) => x.measured).reduce((a, b) => a + b.weight, 0)
    this.lastPath = r.path
    return r
  }
}


/** Trajetória-alvo do quadril (simulação, não medida): na vertical da linha do calcanhar, subindo na mesma proporção do ombro. */
export function hipTarget(samples) {
  const L = riseLead(samples)
  if (!L) return null
  const hx = samples.slice(0, 8).map((s) => (mid(s.F, 'heel', 'both') ?? mid(s.F, 'ankle', 'both'))?.x).filter((x) => x != null)
  const lineX = hx.length ? hx.reduce((p, c) => p + c, 0) / hx.length : null
  const out = []
  for (const s of samples) {
    const h = mid(s.F, 'hip', 'both'), sh = mid(s.F, 'shoulder', 'both')
    if (!h || !sh) continue
    const sp = Math.max(0, Math.min(1, (L.a.s - sh.y) / L.S))
    out.push({ t: s.t, x: lineX ?? h.x, y: L.a.h - L.H * sp, ax: h.x, ay: h.y })
  }
  return out.length > 3 ? out : null
}

// ───────────────────────── padrão biomecânico do próprio aluno (sem certo/errado)
const unitOf = (txt) => (/°\s*$/.test(txt) ? 'deg' : /%\s*$/.test(txt) ? 'pct' : /\ss\s*$/.test(txt) ? 'sec' : 'num')
const FLOOR = { deg: 6, pct: 0.06, sec: 0.35, num: 0.08 }
const fmtU = (v, unit) => (v == null || !Number.isFinite(v) ? '—' : unit === 'deg' ? `${Math.round(v)}°` : unit === 'pct' ? `${Math.round(v * 100)}%` : unit === 'sec' ? `${v.toFixed(1).replace('.', ',')} s` : v.toFixed(2).replace('.', ','))
const med = (v) => percentile(v, 0.5)
export const MIN_PATTERN = 3

/** Tolerância de uma métrica = maior entre o piso do tipo (6°, 0,35 s…), 10% do valor típico e 2 desvios robustos do próprio aluno. */
function tolerance(vals, unit) {
  const m = med(vals), mad = med(vals.map((x) => Math.abs(x - m)))
  return Math.max(FLOOR[unit], 0.1 * Math.abs(m), 2 * 1.4826 * mad)
}

function metricsOf(r) {
  const out = r.checks.filter((c) => c.measured && Number.isFinite(c.v)).map((c) => ({ id: c.id, label: c.label, v: c.v, txt: c.txt, unit: unitOf(c.txt) }))
  if (!r.checks.some((c) => c.id === 'ecc')) out.push({ id: '_ecc', label: 'Tempo da fase excêntrica', v: r.ecc, txt: sec(r.ecc), unit: 'sec' })
  out.push({ id: '_con', label: 'Tempo da fase concêntrica', v: r.conT, txt: sec(r.conT), unit: 'sec' })
  if (r.samples?.[0]?.F.sigF === undefined) out.push({ id: '_rom', label: 'Amplitude do movimento', v: r.rom, txt: deg(r.rom), unit: 'deg' })
  return out
}

/**
 * Compara cada repetição com o valor típico (mediana) do próprio aluno na série. Não existe "certo" ou "errado":
 * o que se mostra é o padrão dele e as repetições que saíram dele. Precisa de pelo menos MIN_PATTERN repetições.
 */
export function applyPattern(reps) {
  const pat = {}
  const all = reps.map(metricsOf)
  for (const ms of all) for (const m of ms) (pat[m.id] ??= { id: m.id, label: m.label, unit: m.unit, vals: [] }).vals.push(m.v)
  for (const p of Object.values(pat)) if (p.vals.length >= MIN_PATTERN) { p.median = med(p.vals); p.tol = tolerance(p.vals, p.unit) }
  reps.forEach((r, i) => {
    const dev = []
    let within = 0, sumAbs = 0
    for (const m of all[i]) {
      const p = pat[m.id]
      if (p.median == null) continue
      const d = (m.v - p.median) / p.tol, inside = Math.abs(d) <= 1
      if (inside) within++
      sumAbs += Math.min(3, Math.abs(d))
      dev.push({ id: m.id, label: m.label, v: m.v, txt: m.txt, unit: m.unit, median: p.median, medianTxt: fmtU(p.median, m.unit), tol: p.tol, d, inside })
      const c = r.checks.find((x) => x.id === m.id)
      if (c) { c.inside = inside; c.dev = d; c.patTxt = fmtU(p.median, m.unit) }
    }
    r.metrics = dev
    r.within = within
    r.measuredN = dev.length
    r.meanAbs = dev.length ? sumAbs / dev.length : null
    r.score = dev.length ? Math.round((100 * within) / dev.length) : null // consistência com o padrão do próprio aluno
  })
  return pat
}

/** Frase curta para o aluno/treinador sobre uma repetição que saiu do padrão. */
export function varyText(m) {
  const dir = m.d > 0 ? 'maior' : 'menor'
  return `${m.label}: ${m.txt} (seu padrão ${m.medianTxt}, ${dir})`
}

/** Melhor execução = a repetição mais próxima do padrão do aluno (mais métricas dentro; desempate pelo menor desvio médio e maior amplitude). */
export function bestRep(reps) {
  const c = reps.filter((r) => r.measuredN > 0)
  if (c.length < MIN_PATTERN) return null
  return c.slice().sort((a, b) => b.within / b.measuredN - a.within / a.measuredN || a.meanAbs - b.meanAbs || b.rom - a.rom)[0]
}

/** Métricas que mudaram do começo para o fim da série mais do que a tolerância (sinal de fadiga ou de perda de controle). */
export function trendOf(reps, pat) {
  const n = reps.length
  if (n < 6) return []
  const k = Math.max(2, Math.floor(n / 3))
  const pick = (rs, id) => rs.map((r) => r.metrics?.find((m) => m.id === id)?.v).filter(Number.isFinite)
  const out = []
  for (const p of Object.values(pat)) {
    if (p.median == null) continue
    const a = med(pick(reps.slice(0, k), p.id)), b = med(pick(reps.slice(-k), p.id))
    if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(b - a) > p.tol) out.push({ id: p.id, label: p.label, from: fmtU(a, p.unit), to: fmtU(b, p.unit), delta: b - a })
  }
  return out
}

export function score(checks) {
  const m = checks.filter((c) => c.measured)
  const W = m.reduce((a, b) => a + b.weight, 0)
  if (!W) return null
  return Math.round((100 * m.filter((c) => c.ok).reduce((a, b) => a + b.weight, 0)) / W)
}

// ───────────────────────── resumo, comparação, textos
export function summarize(session, meta) {
  const ex = session.ex
  const reps = session.reps
  const pat = applyPattern(reps)
  const crit = Object.fromEntries(ex.checks.map((k) => [k.id, k.crit]))
  const stats = Object.values(pat).map((p) => {
    const dev = reps.map((r) => r.metrics?.find((m) => m.id === p.id)).filter(Boolean)
    const out = dev.filter((m) => !m.inside)
    return { id: p.id, label: p.label, unit: p.unit, ref: crit[p.id] ?? null, measured: p.vals.length, median: p.median ?? null, tol: p.tol ?? null, medianTxt: p.median != null ? fmtU(p.median, p.unit) : '—', min: fmtU(Math.min(...p.vals), p.unit), max: fmtU(Math.max(...p.vals), p.unit), outReps: reps.filter((r) => r.metrics?.some((m) => m.id === p.id && !m.inside)).map((r) => r.n), out: out.length }
  })
  const scores = reps.map((r) => r.score).filter((x) => x != null)
  const vel = reps.map((r) => r.peakVel).filter((x) => x != null)
  const best = bestRep(reps)
  const notMeasured = ex.checks.filter((k) => !reps.some((r) => r.checks.find((c) => c.id === k.id)?.measured))
  return {
    date: new Date().toISOString(),
    exercise: ex.id, exerciseName: ex.name, ...meta,
    reps: reps.length, partials: session.partials, incompleteReps: reps.filter((r) => r.complete === false).map((r) => r.n),
    avgScore: scores.length ? Math.round(MEAN(scores)) : null,
    avgRom: reps.length ? MEAN(reps.map((r) => r.rom)) : null,
    avgEcc: reps.length ? MEAN(reps.map((r) => r.ecc)) : null,
    avgCon: reps.length ? MEAN(reps.map((r) => r.conT)) : null,
    avgPeakVel: vel.length ? MEAN(vel) : null,
    calibrated: session.mpp != null,
    invalidPct: session.frames ? session.invalid / session.frames : 0,
    stats, notMeasured: notMeasured.map((k) => ({ id: k.id, label: k.label })),
    line: ex.checks.filter((k) => k.pat).map((k) => {
      const rs = reps.map((r) => ({ n: r.n, c: r.checks.find((c) => c.id === k.id) })).filter((x) => x.c?.measured)
      const bad = rs.filter((x) => !x.c.ok)
      return { id: k.id, label: k.label, crit: k.crit, measured: rs.length, fail: bad.length, failReps: bad.map((x) => x.n), worst: bad.length ? bad.map((x) => x.c.txt).join(' · ') : null }
    }),
    lateral: reps.length > 0 && reps.every((r) => r.checks.some((c) => c.frontalOnly) && lateralRep(r)),
    lineRepsOut: reps.filter((r) => r.lineFails?.length).map((r) => r.n),
    trend: trendOf(reps, pat),
    bestRep: best?.n ?? null,
    bestText: best ? `${best.within} de ${best.measuredN} métricas dentro do padrão` : null,
  }
}

const fmtN = (v, d = 0) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d).replace('.', ','))

/** Compara duas análises. Sem "melhor" ou "pior": só mostra o que mudou em relação à análise anterior do mesmo aluno. */
export function compare(prev, cur) {
  const rows = []
  const add = (label, a, b, d, unit, eq) => {
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) { rows.push({ label, a: fmtN(a, d), b: fmtN(b, d), diff: '—', status: 'sem dado' }); return }
    const diff = b - a
    const status = Math.abs(diff) <= eq ? 'igual' : diff > 0 ? 'maior' : 'menor'
    rows.push({ label, a: `${fmtN(a, d)}${unit}`, b: `${fmtN(b, d)}${unit}`, diff: `${diff > 0 ? '+' : ''}${fmtN(diff, d)}${unit}`, status })
  }
  add('Consistência média (métricas dentro do padrão)', prev.avgScore, cur.avgScore, 0, ' %', 8)
  add('Amplitude média', prev.avgRom, cur.avgRom, 0, '°', 6)
  add('Excêntrica média', prev.avgEcc, cur.avgEcc, 1, ' s', 0.35)
  add('Velocidade de pico média', prev.avgPeakVel, cur.avgPeakVel, 2, ' m/s', 0.05)
  for (const s of cur.stats) {
    const p = prev.stats?.find((x) => x.id === s.id)
    if (s.median == null) continue
    if (s.unit === 'pct') add(`${s.label} (valor típico)`, p?.median != null ? p.median * 100 : null, s.median * 100, 0, ' %', (s.tol ?? 0.06) * 100)
    else if (s.unit === 'sec') add(`${s.label} (valor típico)`, p?.median ?? null, s.median, 1, ' s', s.tol ?? 0.35)
    else if (s.unit === 'deg') add(`${s.label} (valor típico)`, p?.median ?? null, s.median, 0, '°', s.tol ?? 6)
    else add(`${s.label} (valor típico)`, p?.median ?? null, s.median, 2, '', s.tol ?? 0.08)
  }
  if (prev.load != null || cur.load != null) rows.push({ label: 'Carga', a: prev.load != null ? `${fmtN(prev.load, 1)} kg` : '—', b: cur.load != null ? `${fmtN(cur.load, 1)} kg` : '—', diff: prev.load != null && cur.load != null ? `${cur.load - prev.load > 0 ? '+' : ''}${fmtN(cur.load - prev.load, 1)} kg` : '—', status: 'referência' })
  return rows
}

export function findPrevious(history, cur, daysAgo = null) {
  const same = history.filter((h) => h.id !== cur.id && h.exercise === cur.exercise && (h.student || '').trim().toLowerCase() === (cur.student || '').trim().toLowerCase() && h.date < cur.date)
  if (!same.length) return null
  if (daysAgo == null) return same.sort((a, b) => (a.date < b.date ? 1 : -1))[0]
  const target = new Date(cur.date).getTime() - daysAgo * 864e5
  const near = same.map((h) => ({ h, d: Math.abs(new Date(h.date).getTime() - target) / 864e5 })).filter((x) => x.d <= 12).sort((a, b) => a.d - b.d)
  return near[0]?.h ?? null
}

const rangeText = (ns) => {
  const out = []
  for (let i = 0; i < ns.length;) { let j = i; while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++; out.push(j > i + 1 ? `${ns[i]} a ${ns[j]}` : ns.slice(i, j + 1).join(', ')); i = j + 1 }
  return out.join(', ')
}

/** Em que ponto da série o aluno saiu do próprio padrão (consistência < 80%). Não afirma falha muscular nem erro: só aponta o padrão. */
export function fatigueLine(rows) {
  const r = rows.filter((x) => x.score != null)
  if (r.length < 3) return null
  const varied = r.filter((x) => x.score < 80).map((x) => x.n), steady = r.filter((x) => x.score >= 80).map((x) => x.n)
  if (!varied.length) return `As ${r.length} repetições ficaram dentro do padrão do aluno.`
  if (!steady.length) return 'Muita variação entre as repetições: o padrão do aluno ainda não se firmou.'
  const first = varied[0]
  if (steady.every((n) => n < first) && first > r.length / 2) return `Repetições 1 a ${first - 1} dentro do padrão do aluno; a variação começa na ${first} (de ${r.length}). Compatível com fadiga no fim da série.`
  return `Dentro do padrão: ${rangeText(steady)}. Com variação: ${rangeText(varied)}.`
}

export function summaryText(sum, reps) {
  const L = []
  const head = [sum.exerciseName, sum.student, sum.load != null ? `${fmtN(sum.load, 1)} kg` : null, new Date(sum.date).toLocaleDateString('pt-BR')].filter(Boolean).join(' · ')
  L.push(`*Análise de técnica — ${head}*`)
  L.push(`${sum.reps} repetições · ${sum.avgScore != null ? `${sum.avgScore}% das métricas dentro do padrão do aluno (média)` : 'padrão ainda não definido (menos de 3 repetições)'}`)
  L.push(`Excêntrica média ${fmtN(sum.avgEcc, 1)} s · concêntrica ${fmtN(sum.avgCon, 1)} s · amplitude ${fmtN(sum.avgRom)}°${sum.avgPeakVel != null ? ` · velocidade de pico ${fmtN(sum.avgPeakVel, 2)} m/s` : ''}`)
  const fl = fatigueLine(reps.map((r) => ({ n: r.n, score: r.score })))
  if (fl) L.push(fl)
  if (reps.length) L.push(`\nAmplitude por repetição: ${reps.map((r) => `${r.n}ª ${r.complete === false ? 'incompleta' : 'completa'}`).join(' · ')}`)
  if (sum.line?.length) L.push(sum.lineRepsOut.length ? `\n⚠ Fora do padrão do exercício (reps ${sum.lineRepsOut.join(', ')}):\n${sum.line.filter((l) => l.fail).map((l) => `${l.label}: ${l.worst} (referência ${l.crit})`).join('\n')}` : '\n✔ Movimento dentro do padrão do exercício em todas as repetições.')
  const typical = sum.stats.filter((s) => s.median != null && !s.id.startsWith('_')).slice(0, 6)
  if (typical.length) L.push(`\n📐 Padrão do aluno: ${typical.map((s) => `${s.label} ${s.medianTxt}`).join('; ')}`)
  const varied = reps.filter((r) => r.metrics?.some((m) => !m.inside))
  if (varied.length) L.push(`\n↔ Variações:\n${varied.map((r) => `Rep ${r.n}: ${r.metrics.filter((m) => !m.inside).map(varyText).join('; ')}`).join('\n')}`)
  if (sum.trend?.length) L.push(`\n📈 Do começo ao fim da série: ${sum.trend.map((t) => `${t.label} ${t.from} → ${t.to}`).join('; ')}`)
  if (sum.bestRep) L.push(`\n⭐ Melhor execução: rep ${sum.bestRep} (${sum.bestText})`)
  return L.join('\n')
}

export function csv(reps, ex) {
  const head = ['rep', 'tempo_excentrica_s', 'tempo_concentrica_s', 'amplitude_graus', 'velocidade_pico_m_s', 'consistencia_pct', ...ex.checks.flatMap((k) => [`${k.id}_valor`, `${k.id}_no_padrao`])]
  const rows = reps.map((r) => [r.n, r.ecc.toFixed(2), r.conT.toFixed(2), r.rom.toFixed(0), r.peakVel != null ? r.peakVel.toFixed(2) : '', r.score ?? '',
    ...ex.checks.flatMap((k) => { const c = r.checks.find((x) => x.id === k.id); return c?.measured ? [Number.isFinite(c.v) ? c.v.toFixed(2) : '', c.inside == null ? '' : c.inside ? 'sim' : 'nao'] : ['nao medido', ''] })])
  return [head, ...rows].map((r) => r.join(';')).join('\n')
}

export function claudePrompt(sum, reps, cmp) {
  const L = []
  L.push(`Sou personal trainer. Analisei por vídeo (1 câmera, MediaPipe) uma série de ${sum.exerciseName}${sum.student ? ` do aluno ${sum.student}` : ''}.`)
  const ficha = [sum.load != null && `carga ${sum.load} kg`, sum.heightCm && `altura ${sum.heightCm} cm`, sum.bodyKg && `peso ${sum.bodyKg} kg`, sum.goal && `objetivo: ${sum.goal}`].filter(Boolean)
  if (ficha.length) L.push(`Dados: ${ficha.join(', ')}.`)
  L.push('Não existe certo ou errado absoluto: cada pessoa tem proporções (comprimento de fêmur e tronco) e mobilidade (tornozelo, quadril) diferentes, que mudam inclinação do tronco, posição do quadril e profundidade. Separe duas coisas: o padrão do movimento do exercício (o que define o exercício, onde sair é fazer outro movimento) e o padrão do próprio aluno (estilo individual, que não é erro).')
  L.push(`\nResultado: ${sum.reps} repetições, ${sum.avgScore != null ? `${sum.avgScore}% das métricas dentro do padrão do aluno (média)` : 'padrão não definido'}, excêntrica média ${fmtN(sum.avgEcc, 1)} s, concêntrica ${fmtN(sum.avgCon, 1)} s, amplitude média ${fmtN(sum.avgRom)}°${sum.avgPeakVel != null ? `, velocidade de pico média ${fmtN(sum.avgPeakVel, 2)} m/s` : ''}.`)
  if (sum.line?.length) L.push(sum.lineRepsOut.length ? `Fora do padrão do exercício (movimento diferente do exercício, não estilo): ${sum.line.filter((l) => l.fail).map((l) => `${l.label} nas reps ${l.failReps.join(', ')} (${l.worst}; referência ${l.crit})`).join('; ')}.` : 'Movimento dentro do padrão do exercício em todas as repetições.')
  L.push('Padrão do aluno (valor típico; variação medida entre as repetições):')
  for (const s of sum.stats) if (s.median != null) L.push(`- ${s.label}: típico ${s.medianTxt} (de ${s.min} a ${s.max})${s.out ? `; saíram do padrão as reps ${s.outReps.join(', ')}` : ''}`)
  const fl = fatigueLine(reps.map((r) => ({ n: r.n, score: r.score })))
  if (fl) L.push(`\n${fl}`)
  if (sum.trend?.length) L.push(`Do começo ao fim da série: ${sum.trend.map((t) => `${t.label} ${t.from} → ${t.to}`).join('; ')}.`)
  if (cmp?.length) L.push(`\nComparação com a análise anterior: ${cmp.filter((r) => r.status === 'maior' || r.status === 'menor').map((r) => `${r.label} ${r.a} → ${r.b}`).join('; ') || 'sem mudanças fora da margem'}.`)
  L.push(`\nMonte o treino desta semana respeitando a biomecânica individual deste aluno: exercícios e variações que cabem nas proporções e mobilidade dele, séries, repetições, intervalo, cadência e progressão de carga para o ${sum.exerciseName}, com atenção ao ponto da série em que o padrão começa a variar. Considere que a câmera mede geometria e tempo, não força nem ativação muscular.`)
  if (sum.bodyKg && sum.goal) L.push(`\nCom peso ${sum.bodyKg} kg${sum.heightCm ? `, altura ${sum.heightCm} cm` : ''} e objetivo "${sum.goal}", ajuste a dieta: calorias diárias, proteína (g/kg e total), e sugestões de pré e pós-treino.`)
  return L.join('\n')
}
