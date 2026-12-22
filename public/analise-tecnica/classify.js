// Palpite do exercício pelo padrão de movimento (regras sobre os pontos da pose). Sem DOM: testável em Node.
// Não decide sozinho quando há dúvida: `sure` = false faz o app perguntar entre os mais prováveis.
import { ang, pt, mid, trunkLean, torsoPx, isLateral } from './engine.js'

const q = (v, p) => { const s = v.slice().sort((a, b) => a - b); return s.length ? s[Math.round((s.length - 1) * p)] : NaN }
const stat = (v) => ({ lo: q(v, 0.1), med: q(v, 0.5), hi: q(v, 0.9), rom: q(v, 0.9) - q(v, 0.1) })

export function features(all) {
  let frames = all.filter((F) => F.lm)
  // descarta quadros longe da posição do exercício (aluno chegando, outra pessoa passando na frente)
  const hips = frames.map((F) => mid(F, 'hip', 'both'))
  const cx = q(hips.filter(Boolean).map((h) => h.x), 0.5), cy = q(hips.filter(Boolean).map((h) => h.y), 0.5)
  const tr = q(frames.map((F) => torsoPx(F, 'both')).filter(Boolean), 0.5)
  frames = frames.filter((F, i) => hips[i] && Math.hypot(hips[i].x - cx, hips[i].y - cy) < 1.2 * tr)
  if (frames.length < 10) return null
  const vis = (s) => frames.reduce((n, F) => n + ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'].filter((p) => pt(F, p, s)).length, 0)
  const side = vis(1) > vis(0) ? 1 : 0
  const col = (fn) => stat(frames.map(fn).filter((x) => x != null && Number.isFinite(x)))
  const torso = q(frames.map((F) => torsoPx(F, 'both')).filter(Boolean), 0.5)
  const rel = (a, b, axis) => col((F) => { const p = pt(F, a, side), r = pt(F, b, side); return p && r ? (p[axis] - r[axis]) / torso : null })
  const y = (part) => col((F) => { const p = mid(F, part, 'both'); return p ? p.y / torso : null })
  const lats = frames.map(isLateral).filter((x) => x != null)
  return {
    lat: lats.filter(Boolean).length > lats.length / 2,
    knee: col((F) => ang(F, ['hip', 'knee', 'ankle'], side)),
    hip: col((F) => ang(F, ['shoulder', 'hip', 'knee'], side)),
    elbow: col((F) => ang(F, ['shoulder', 'elbow', 'wrist'], side)),
    abd: col((F) => ang(F, ['hip', 'shoulder', 'elbow'], side)),
    lean: col((F) => trunkLean(F, side, false)),
    // coxa em relação à vertical: 0 = em pé, 90 = sentado ou na paralela
    thigh: col((F) => { const h = pt(F, 'hip', side), k = pt(F, 'knee', side); return h && k ? (Math.atan2(Math.abs(k.x - h.x), k.y - h.y) * 180) / Math.PI : null }),
    hand: rel('wrist', 'shoulder', 'y'), // + = mão abaixo do ombro, em troncos
    hipY: y('hip'), shY: y('shoulder'),
    // pé à frente (+) ou atrás (−) do joelho, no sentido do rosto
    shin: col((F) => { const a = pt(F, 'ankle', side), k = pt(F, 'knee', side), n = pt(F, 'nose', 0), s = pt(F, 'shoulder', side); return a && k && n && s ? ((a.x - k.x) * (Math.sign(n.x - s.x) || 1)) / torso : null }),
    stance: col((F) => { const a = pt(F, 'ankle', 0), b = pt(F, 'ankle', 1), c = pt(F, 'shoulder', 0), d = pt(F, 'shoulder', 1); return a && b && c && d ? Math.abs(a.x - b.x) / Math.max(1, Math.abs(c.x - d.x)) : null }),
  }
}

// cada linha: sinais que o exercício costuma apresentar
const RULES = {
  agachamento: (f) => [f.knee.rom > 45, f.thigh.hi > 55, f.thigh.lo < 30, f.hipY.rom > 0.3, f.shY.rom > 0.3, Math.abs(f.hand.med) < 0.6, f.elbow.med < 120],
  terra: (f) => [f.hip.rom > 45, f.lean.rom > 25, f.hand.med > 0.7, f.elbow.med > 140, f.hipY.rom > 0.2, f.shY.rom > 0.35, f.knee.rom > 30],
  stiff: (f) => [f.hip.rom > 45, f.lean.rom > 30, f.hand.med > 0.7, f.elbow.med > 140, f.knee.rom < 30, f.shY.rom > 0.35, f.thigh.hi < 35],
  sumo: (f) => [!f.lat, f.stance.med > 1.6, f.knee.rom > 25, f.hand.med > 0.7, f.elbow.med > 140, f.shY.rom > 0.3],
  remada: (f) => [f.lean.med > 30, f.lean.rom < 25, f.elbow.rom > 40, f.knee.rom < 30, f.thigh.med < 55, f.hipY.rom < 0.25, f.hand.med > 0.4],
  remadamaq: (f) => [f.thigh.med > 55, f.hipY.rom < 0.25, f.elbow.rom > 40, f.lean.med < 35, f.hand.med > 0.15, f.hand.med < 1.1, f.knee.rom < 35],
  puxada: (f) => [f.elbow.rom > 45, f.hand.med < 0, f.hand.rom > 0.5, f.hipY.rom < 0.25, f.shY.rom < 0.3, f.thigh.med > 45],
  desenvolvimento: (f) => [f.elbow.rom > 45, f.hand.med < 0, f.hand.rom > 0.5, f.hipY.rom < 0.25, f.shY.rom < 0.3, f.lean.med < 25],
  barrafixa: (f) => [f.elbow.rom > 45, f.hand.med < -0.3, f.shY.rom > 0.4, f.hipY.rom > 0.4, f.hand.rom > 0.5],
  rosca: (f) => [f.thigh.med < 30, f.knee.rom < 25, f.elbow.rom > 60, f.abd.med < 35, f.hand.med > 0.2, f.hand.lo < 0.3, f.elbow.hi > 130],
  tricepspolia: (f) => [f.thigh.med < 30, f.knee.rom < 25, f.elbow.rom > 45, f.abd.med < 40, f.hand.med > 0.4, f.hand.lo > 0.3, f.elbow.lo > 55],
  elevacao: (f) => [!f.lat, f.abd.rom > 45, f.elbow.med > 120, f.elbow.rom < 45, f.thigh.med < 30, f.hipY.rom < 0.2],
  frontal: (f) => [f.lat, f.abd.rom > 45, f.elbow.med > 130, f.elbow.rom < 45, f.thigh.med < 30, f.hipY.rom < 0.2],
  extensora: (f) => [f.thigh.med > 55, f.knee.rom > 40, f.hipY.rom < 0.2, f.elbow.rom < 35, f.shin.hi > 0.45, f.shin.lo > -0.35, f.lean.med < 45],
  flexora: (f) => [f.thigh.med > 55, f.knee.rom > 40, f.hipY.rom < 0.2, f.elbow.rom < 35, f.shin.lo < -0.35 || f.lean.med > 60, f.shin.hi < 0.45 || f.lean.med > 60],
  legpress: (f) => [f.knee.rom > 40, f.hip.rom > 25, f.thigh.med > 60, f.lean.med > 25, f.hipY.rom < 0.25, f.elbow.rom < 35, f.knee.lo < 110],
  pelvica: (f) => [f.lean.med > 55, f.hip.rom > 25, f.knee.med < 130, f.hipY.rom > 0.15, f.shY.rom < 0.25],
  supino: (f) => [f.lat, f.lean.med > 60, f.elbow.rom > 45, f.hipY.rom < 0.2, f.knee.rom < 30],
}

export function classify(frames) {
  const f = features(frames)
  if (!f) return { sure: false, list: [], f }
  const list = Object.entries(RULES).map(([id, rule]) => { const r = rule(f); return { id, score: r.filter(Boolean).length / r.length } }).sort((a, b) => b.score - a.score)
  return { sure: list[0].score >= 0.85 && list[0].score - list[1].score >= 0.14, list, f }
}
