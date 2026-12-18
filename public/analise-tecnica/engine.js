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
  let dx = sh.x - hp.x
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
  return { id, label, weight, crit, cue, fix, eval: evalFn, live }
}

const eccCheck = (min, weight, cue) =>
  chk('ecc', 'Fase excêntrica controlada', weight, `≥ ${String(min).replace('.', ',')} s`, cue,
    `Controlar a volta do movimento em pelo menos ${String(min).replace('.', ',')} s`,
    (r) => R(r.ecc, r.ecc >= min, sec(r.ecc)))

const symCheck = (joint, limit, weight, cue) =>
  chk('sym', 'Simetria esquerda/direita', weight, `diferença ≤ ${limit}°`, cue,
    'Igualar os dois lados: mesma amplitude e mesmo ritmo',
    (r) => {
      const v = measure(r.samples, (F) => {
        const a = jointAngle(F, joint, 0), b = jointAngle(F, joint, 1)
        return a == null || b == null ? null : Math.abs(a - b)
      }, MEAN)
      return v == null ? null : R(v, v <= limit, deg(v))
    },
    (F) => {
      const a = jointAngle(F, joint, 0), b = jointAngle(F, joint, 1)
      if (a == null || b == null) return null
      const d = Math.abs(a - b)
      return d <= limit * 1.5 ? { ok: true } : { ok: false, bones: joint.includes('knee') ? [['hip', 'knee'], ['knee', 'ankle']] : [['shoulder', 'elbow'], ['elbow', 'wrist']], msg: `Lados diferentes: ${deg(d)}` }
    })

/**
 * rest: posição de repouso do ângulo principal ('high' = começa estendido).
 * lo/hi: limiares com histerese. Fora do repouso = passou de `lo` (rest high) ou de `hi` (rest low); volta ao repouso só cruzando o outro limiar.
 * alpha: suavização EMA. holdMs: debounce (a condição tem que durar esse tempo). minRepMs: repetição mais curta aceita.
 * phases: [saindo do repouso, extremo, voltando, repouso]. ecc: qual metade é a excêntrica. conDir: +1 = concêntrica sobe, -1 = desce.
 * key: ponto da trajetória/barra; ref: articulação de referência do gráfico de altura.
 */
export const EXERCISES = [
  {
    id: 'agachamento', name: 'Agachamento', view: 'lateral', joint: KNEE, rest: 'high', lo: 140, hi: 160, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Descida', 'Fundo', 'Subida', 'Topo'], ecc: 'leave', conDir: 1,
    key: { part: 'shoulder', label: 'barra (ombros)' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'fundo',
    required: ['shoulder', 'hip', 'knee', 'ankle'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do quadril (~1 m), celular na vertical e apoiado' },
    checks: [
      chk('depth', 'Profundidade', 30, 'joelho ≤ 100° no fundo', 'Desce mais, coxa paralela', 'Descer até o joelho chegar a 100° ou menos (coxa paralela ao chão)',
        (r, c) => { const v = measure(r.samples, (F) => jointAngle(F, KNEE, c.side), MIN); return v == null ? null : R(v, Math.round(v) <= 100, deg(v)) }),
      chk('trunk', 'Inclinação do tronco', 20, '≤ 45° da vertical', 'Peito para cima', 'Manter o tronco mais vertical na descida e na subida (até 45°)',
        (r, c) => { const v = measure(r.samples, (F) => trunkLean(F, c.side, true), MAX); return v == null ? null : R(v, Math.round(v) <= 45, deg(v)) },
        (F, c) => { const v = trunkLean(F, c.side, true); return v == null ? null : v <= 45 ? { ok: true } : { ok: false, bones: [['shoulder', 'hip']], msg: `Tronco ${deg(v)} (máx. 45°)` } }),
      eccCheck(1, 15, 'Desce em 2 tempos'),
      chk('lockout', 'Extensão no topo', 10, 'joelho ≥ 165°', 'Estende tudo em cima', 'Terminar cada repetição com o joelho estendido (165° ou mais)',
        (r, c) => { const v = measure(r.end, (F) => jointAngle(F, KNEE, c.side), MAX); return v == null ? null : R(v, Math.round(v) >= 165, deg(v)) }),
      chk('heel', 'Calcanhar no chão', 15, 'subida ≤ 8% da canela', 'Calcanhar no chão', 'Manter o calcanhar apoiado: peso no meio do pé',
        (r, c) => {
          const s0 = r.samples.slice(0, 3).map((s) => pt(s.F, 'heel', c.side)).filter(Boolean)
          const sh = MEAN(over(r.samples.slice(0, 5), (F) => { const k = pt(F, 'knee', c.side), a = pt(F, 'ankle', c.side); return k && a ? dist(k, a) : null }))
          if (!s0.length || !Number.isFinite(sh)) return null
          const base = MEAN(s0.map((p) => p.y))
          const v = measure(r.samples, (F) => { const h = pt(F, 'heel', c.side); return h ? (base - h.y) / sh : null }, MAX)
          return v == null ? null : R(v, v <= 0.08, pct(Math.max(0, v)))
        }),
      chk('path', 'Barra em linha reta', 10, 'desvio ≤ 15% do tronco', 'Barra em cima do meio do pé', 'Subir e descer a barra na mesma vertical, sem levar para frente',
        (r, c) => { const v = measure(r.samples, (F) => mid(F, 'shoulder', c.side)?.x, RANGE); return v == null || !c.torso ? null : R(v / c.torso, v / c.torso <= 0.15, pct(v / c.torso)) }),
    ],
  },
  {
    id: 'terra', name: 'Levantamento terra', view: 'lateral', joint: HIP, rest: 'low', lo: 115, hi: 155, alpha: 0.4, holdMs: 90, minRepMs: 700,
    phases: ['Subida', 'Lockout', 'Descida', 'Chão'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'topo',
    required: ['shoulder', 'hip', 'knee', 'ankle', 'wrist'],
    tip: { angle: 'De lado (perfil), câmera a 90° do aluno', dist: '2,5 a 3,5 m', height: 'Na altura do joelho/quadril (~70 cm), celular na vertical e apoiado' },
    checks: [
      chk('lockout', 'Quadril estendido no topo', 20, 'quadril ≥ 170°', 'Termina em pé, quadril à frente', 'Terminar em pé com o quadril totalmente estendido (170° ou mais)',
        (r, c) => { const v = measure(r.samples, (F) => jointAngle(F, HIP, c.side), MAX); return v == null ? null : R(v, Math.round(v) >= 170, deg(v)) }),
      chk('close', 'Barra perto das pernas', 25, 'afastamento ≤ 25% do tronco', 'Barra raspando a perna', 'Manter a barra encostada nas pernas durante a subida',
        (r, c) => {
          const v = measure(r.con, (F) => { const w = pt(F, 'wrist', c.side), a = pt(F, 'ankle', c.side); return w && a ? Math.abs(w.x - a.x) : null }, MAX)
          return v == null || !c.torso ? null : R(v / c.torso, v / c.torso <= 0.25, pct(v / c.torso))
        },
        (F, c) => { const w = pt(F, 'wrist', c.side), a = pt(F, 'ankle', c.side); if (!w || !a || !c.torso) return null; const v = Math.abs(w.x - a.x) / c.torso; return v <= 0.25 ? { ok: true } : { ok: false, bones: [['elbow', 'wrist']], msg: `Barra longe da perna: ${pct(v)} do tronco` } }),
      chk('together', 'Quadril e ombro sobem juntos', 20, 'tronco inclina ≤ 5° a mais na saída', 'Peito e quadril sobem juntos', 'Não deixar o quadril subir antes do peito na saída do chão',
        (r, c) => {
          const first = r.con.filter((s) => s.t <= r.t0 + (r.tx - r.t0) * 0.5)
          const start = measure(r.con.slice(0, 4), (F) => trunkLean(F, c.side, true), MEAN)
          const peak = measure(first, (F) => trunkLean(F, c.side, true), MAX)
          if (start == null || peak == null) return null
          const v = Math.max(0, peak - start)
          return R(v, Math.round(v) <= 5, deg(v))
        }),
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
    key: { part: 'wrist', label: 'barra (punhos)' }, ref: { part: 'hip', label: 'quadril' }, keyFrame: 'topo',
    required: ['shoulder', 'hip', 'knee', 'ankle', 'wrist'],
    tip: { angle: 'De frente para o aluno', dist: '3 a 4 m', height: 'Na altura do quadril (~80 cm), celular na vertical e apoiado' },
    checks: [
      chk('knees', 'Joelhos abertos', 25, 'distância joelhos/tornozelos ≥ 0,90', 'Joelhos para fora', 'Empurrar os joelhos para fora, na direção dos pés, na saída',
        (r) => {
          const v = measure(r.con, (F) => { const k0 = pt(F, 'knee', 0), k1 = pt(F, 'knee', 1), a0 = pt(F, 'ankle', 0), a1 = pt(F, 'ankle', 1); if (!k0 || !k1 || !a0 || !a1) return null; const d = Math.abs(a0.x - a1.x); return d ? Math.abs(k0.x - k1.x) / d : null }, MIN)
          return v == null ? null : R(v, v >= 0.9, v.toFixed(2).replace('.', ','))
        },
        (F) => { const k0 = pt(F, 'knee', 0), k1 = pt(F, 'knee', 1), a0 = pt(F, 'ankle', 0), a1 = pt(F, 'ankle', 1); if (!k0 || !k1 || !a0 || !a1) return null; const v = Math.abs(k0.x - k1.x) / Math.max(1, Math.abs(a0.x - a1.x)); return v >= 0.9 ? { ok: true } : { ok: false, bones: [['hip', 'knee'], ['knee', 'ankle']], msg: `Joelhos fechando: ${v.toFixed(2).replace('.', ',')}` } }),
      chk('lockout', 'Extensão completa no topo', 15, 'joelho e quadril ≥ 165°', 'Termina em pé', 'Terminar com joelhos e quadril estendidos (165° ou mais)',
        (r) => {
          const k = measure(r.samples, (F) => ang(F, KNEE, 'both'), MAX), h = measure(r.samples, (F) => ang(F, HIP, 'both'), MAX)
          if (k == null || h == null) return null
          const v = Math.min(k, h)
          return R(v, Math.round(v) >= 165, deg(v))
        }),
      symCheck(KNEE, 10, 20, 'Peso igual nas duas pernas'),
      chk('shift', 'Tronco sem desviar para o lado', 15, '≤ 6° da vertical', 'Tronco no meio', 'Subir com o tronco centralizado, sem pender para um lado',
        (r) => { const v = measure(r.samples, (F) => trunkLean(F, 'both', false), MAX); return v == null ? null : R(v, Math.round(v) <= 6, deg(v)) },
        (F) => { const v = trunkLean(F, 'both', false); return v == null ? null : v <= 6 ? { ok: true } : { ok: false, bones: [['shoulder', 'hip']], msg: `Tronco pendendo ${deg(v)}` } }),
      chk('level', 'Barra nivelada', 15, 'desnível ≤ 6% do tronco', 'Barra reta', 'Puxar com os dois braços igual, barra nivelada',
        (r, c) => { const v = measure(r.samples, (F) => { const a = pt(F, 'wrist', 0), b = pt(F, 'wrist', 1); return a && b ? Math.abs(a.y - b.y) : null }, MAX); return v == null || !c.torso ? null : R(v / c.torso, v / c.torso <= 0.06, pct(v / c.torso)) }),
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
      chk('depth', 'Amplitude (descida)', 25, 'cotovelo ≤ 90° embaixo', 'Leva a barra até o peito', 'Descer a barra até o cotovelo passar de 90°',
        (r, c) => { const v = measure(r.samples, (F) => jointAngle(F, ELBOW, c.side), MIN); return v == null ? null : R(v, Math.round(v) <= 90, deg(v)) }),
      chk('lockout', 'Cotovelo estendido no topo', 15, 'cotovelo ≥ 160°', 'Estende os braços em cima', 'Estender os cotovelos no topo (160° ou mais)',
        (r, c) => { const v = measure(r.end.concat(r.samples.slice(0, 3)), (F) => jointAngle(F, ELBOW, c.side), MAX); return v == null ? null : R(v, Math.round(v) >= 160, deg(v)) }),
      eccCheck(1, 20, 'Desce em 2 tempos'),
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
      chk('shrug', 'Ombros longe das orelhas', 10, 'distância ombro–orelha na contração ≥ início', 'Ombros para baixo', 'Na contração, levar os ombros para baixo, longe das orelhas',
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
      eccCheck(1.2, 15, 'Desce em 2 segundos'),
    ],
  },
  {
    id: 'elevacao', name: 'Elevação lateral', view: 'frontal', joint: ABD, rest: 'low', lo: 35, hi: 60, alpha: 0.4, holdMs: 90, minRepMs: 600, still: { trunk: 30, hip: 0.35 },
    phases: ['Subida', 'Topo', 'Descida', 'Início'], ecc: 'return', conDir: 1,
    key: { part: 'wrist', label: 'punhos' }, ref: { part: 'shoulder', label: 'ombro' }, keyFrame: 'topo',
    required: ['shoulder', 'elbow', 'wrist', 'hip'],
    tip: { angle: 'De frente para o aluno', dist: '2,5 a 3,5 m', height: 'Na altura do peito (~1,2 m), celular na vertical e apoiado' },
    checks: [
      chk('height', 'Altura', 25, 'braço ≥ 80°', 'Sobe até a linha do ombro', 'Subir até o braço chegar a 80° (linha do ombro)',
        (r) => { const v = measure(r.samples, (F) => ang(F, ABD, 'both'), MAX); return v == null ? null : R(v, Math.round(v) >= 80, deg(v)) }),
      chk('cap', 'Sem passar do ombro', 10, 'braço ≤ 105°', 'Para na linha do ombro', 'Parar na linha do ombro (até 105°)',
        (r) => { const v = measure(r.samples, (F) => ang(F, ABD, 'both'), MAX); return v == null ? null : R(v, Math.round(v) <= 105, deg(v)) },
        (F) => { const v = ang(F, ABD, 'both'); return v == null ? null : v <= 105 ? { ok: true } : { ok: false, bones: [['shoulder', 'elbow']], msg: `Acima do ombro: ${deg(v)}` } }),
      symCheck(ABD, 10, 20, 'Sobe os dois braços juntos'),
      chk('sway', 'Tronco parado', 20, 'oscilação ≤ 6°', 'Tronco parado', 'Subir sem balançar o tronco; se precisar balançar, reduzir a carga',
        (r) => { const v = measure(r.samples, (F) => trunkLean(F, 'both', false), RANGE); return v == null ? null : R(v, Math.round(v) <= 6, deg(v)) }),
      eccCheck(1, 15, 'Desce devagar'),
      chk('elbow', 'Cotovelo fixo', 10, 'cotovelo varia ≤ 20°', 'Cotovelo travado', 'Manter o mesmo ângulo de cotovelo a repetição inteira',
        (r) => { const v = measure(r.samples, (F) => ang(F, ELBOW, 'both'), RANGE); return v == null ? null : R(v, Math.round(v) <= 20, deg(v)) }),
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
]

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
  const sides = ex.view === 'frontal' ? [0, 1] : [side]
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
  constructor(ex, { side = 0, heightCm = null } = {}) {
    this.ex = ex
    this.side = ex.view === 'frontal' ? 'both' : side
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

  ctx() { return { side: this.side, torso: this.torso, ex: this.ex } }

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
    const raw = ang(F, ex.joint, this.side)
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
          this.cur = {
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
          else if (this.hold('back', home, t)) { this.partials++; this.cur = null; this.state = 3; delete this.pending.back }
        } else if (this.state === 1) {
          if (this.hold('ret', !out, t)) { this.state = 2; delete this.pending.ret }
        } else {
          if (this.hold('home2', home, t)) {
            delete this.pending.home2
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
        // sinais ao vivo
        for (const k of ex.checks) {
          if (!k.live) continue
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
    if (this.awaitFinal) { const r = this.awaitFinal; this.awaitFinal = null; this.commit(r) }
  }

  /** Fecha a repetição; movimento fora do padrão do exercício (ex.: abaixar para largar o halter) não conta. */
  commit(cur) {
    const r = this.finish(cur)
    if (!r) { this.partials++; return false }
    r.n = this.reps.length + 1
    this.reps.push(r)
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
    if (this.moved(inRep)) return null
    const leave = inRep.filter((x) => x.t <= cur.tx)
    const ret = inRep.filter((x) => x.t >= cur.tx)
    const leaveT = cur.tx - cur.t0, retT = cur.t1 - cur.tx
    const ecc = ex.ecc === 'leave' ? leaveT : retT
    const con = ex.ecc === 'leave' ? retT : leaveT
    const conS = ex.ecc === 'leave' ? ret : leave
    const top = inRep.filter((x) => Math.abs(x.t - cur.tx) <= 0.2)
    const end = all.filter((x) => x.t >= cur.t1 - 0.25)
    const r = {
      n: cur.n, t0: cur.t0, tx: cur.tx, t1: cur.t1, samples: inRep, pre: cur.pre, con: conS, top, end,
      ecc, conT: con, startA: inRep[0]?.a, extremeA: cur.extremeA,
      rom: Math.abs(cur.extremeA - (inRep[0]?.a ?? cur.extremeA)),
      path: cur.path, kpStart: cur.kpStart, kpExt: cur.kpExt, kpEnd: inRep[inRep.length - 1]?.kp ?? null,
      key: cur.key ?? null,
    }
    const vs = conS.map((x) => x.vel).filter((v) => v != null)
    r.peakVel = vs.length ? Math.max(...vs.map((v) => v * ex.conDir)) : null
    const c = this.ctx()
    r.checks = ex.checks.map((k) => {
      let res = null
      try { res = k.eval(r, c) } catch { res = null }
      return { id: k.id, label: k.label, weight: k.weight, crit: k.crit, measured: !!res, ...(res ?? { v: null, ok: null, txt: 'não medido' }) }
    })
    r.score = score(r.checks)
    r.measuredWeight = r.checks.filter((x) => x.measured).reduce((a, b) => a + b.weight, 0)
    this.lastPath = r.path
    return r
  }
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
  const stats = ex.checks.map((k) => {
    const res = reps.map((r) => r.checks.find((c) => c.id === k.id)).filter((c) => c?.measured)
    const pass = res.filter((c) => c.ok).length
    const vals = res.map((c) => c.v).filter(Number.isFinite)
    return { id: k.id, label: k.label, weight: k.weight, crit: k.crit, cue: k.cue, fix: k.fix, measured: res.length, pass, rate: res.length ? pass / res.length : null, mean: vals.length ? MEAN(vals) : null, sample: res[0]?.txt }
  })
  const scores = reps.map((r) => r.score).filter((x) => x != null)
  const vel = reps.map((r) => r.peakVel).filter((x) => x != null)
  const right = stats.filter((s) => s.measured && s.rate >= 0.8)
  const fix = stats.filter((s) => s.measured && s.rate < 0.8).sort((a, b) => b.weight * (1 - b.rate) - a.weight * (1 - a.rate))
  const notMeasured = stats.filter((s) => !s.measured)
  return {
    date: new Date().toISOString(),
    exercise: ex.id, exerciseName: ex.name, ...meta,
    reps: reps.length, partials: session.partials,
    avgScore: scores.length ? Math.round(MEAN(scores)) : null,
    avgRom: reps.length ? MEAN(reps.map((r) => r.rom)) : null,
    avgEcc: reps.length ? MEAN(reps.map((r) => r.ecc)) : null,
    avgCon: reps.length ? MEAN(reps.map((r) => r.conT)) : null,
    avgPeakVel: vel.length ? MEAN(vel) : null,
    calibrated: session.mpp != null,
    invalidPct: session.frames ? session.invalid / session.frames : 0,
    stats, right, fix, notMeasured,
    cue: fix[0]?.cue ?? null,
  }
}

export function lossLines(r) {
  return r.checks.filter((c) => c.measured && !c.ok).map((c) => `−${c.weight} ${c.label} (${c.txt}; critério ${c.crit})`)
}

const fmtN = (v, d = 0) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d).replace('.', ','))

/** Compara duas análises. Limiar de "igual" por métrica. */
export function compare(prev, cur) {
  const rows = []
  const add = (label, a, b, d, unit, eq, higherBetter = true) => {
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) { rows.push({ label, a: fmtN(a, d), b: fmtN(b, d), diff: '—', status: 'sem dado' }); return }
    const diff = b - a
    const status = Math.abs(diff) <= eq ? 'igual' : (diff > 0) === higherBetter ? 'melhorou' : 'piorou'
    rows.push({ label, a: `${fmtN(a, d)}${unit}`, b: `${fmtN(b, d)}${unit}`, diff: `${diff > 0 ? '+' : ''}${fmtN(diff, d)}${unit}`, status })
  }
  add('Nota média', prev.avgScore, cur.avgScore, 0, '', 2)
  add('Amplitude média', prev.avgRom, cur.avgRom, 0, '°', 3)
  add('Excêntrica média', prev.avgEcc, cur.avgEcc, 1, ' s', 0.2)
  add('Velocidade de pico média', prev.avgPeakVel, cur.avgPeakVel, 2, ' m/s', 0.03)
  for (const s of cur.stats) {
    const p = prev.stats?.find((x) => x.id === s.id)
    add(`${s.label} (% de reps dentro)`, p?.rate != null ? p.rate * 100 : null, s.rate != null ? s.rate * 100 : null, 0, ' p.p.', 10)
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

export function summaryText(sum, reps) {
  const L = []
  const head = [sum.exerciseName, sum.student, sum.load != null ? `${fmtN(sum.load, 1)} kg` : null, new Date(sum.date).toLocaleDateString('pt-BR')].filter(Boolean).join(' · ')
  L.push(`*Análise de técnica — ${head}*`)
  L.push(`${sum.reps} repetições · nota média ${sum.avgScore ?? '—'}/100`)
  L.push(`Excêntrica média ${fmtN(sum.avgEcc, 1)} s · concêntrica ${fmtN(sum.avgCon, 1)} s · amplitude ${fmtN(sum.avgRom)}°${sum.avgPeakVel != null ? ` · velocidade de pico ${fmtN(sum.avgPeakVel, 2)} m/s` : ''}`)
  L.push(`Notas por repetição: ${reps.map((r) => r.score ?? '—').join(' · ')}`)
  if (sum.right.length) L.push(`\n✅ Certo: ${sum.right.map((s) => `${s.label} (${s.pass}/${s.measured})`).join('; ')}`)
  if (sum.fix.length) L.push(`\n🔧 Corrigir:\n${sum.fix.map((s, i) => `${i + 1}. ${s.label}: ${s.measured - s.pass}/${s.measured} fora (${s.crit}). ${s.fix}`).join('\n')}`)
  if (sum.cue) L.push(`\n🗣 Comando: "${sum.cue}"`)
  return L.join('\n')
}

export function csv(reps, ex) {
  const head = ['rep', 'tempo_excentrica_s', 'tempo_concentrica_s', 'amplitude_graus', 'velocidade_pico_m_s', 'nota', ...ex.checks.flatMap((k) => [`${k.id}_valor`, `${k.id}_ok`])]
  const rows = reps.map((r) => [r.n, r.ecc.toFixed(2), r.conT.toFixed(2), r.rom.toFixed(0), r.peakVel != null ? r.peakVel.toFixed(2) : '', r.score ?? '',
    ...ex.checks.flatMap((k) => { const c = r.checks.find((x) => x.id === k.id); return c?.measured ? [Number.isFinite(c.v) ? c.v.toFixed(2) : '', c.ok ? 'sim' : 'nao'] : ['nao medido', ''] })])
  return [head, ...rows].map((r) => r.join(';')).join('\n')
}

export function claudePrompt(sum, reps, cmp) {
  const L = []
  L.push(`Sou personal trainer. Analisei por vídeo (1 câmera, MediaPipe) uma série de ${sum.exerciseName}${sum.student ? ` do aluno ${sum.student}` : ''}.`)
  const ficha = [sum.load != null && `carga ${sum.load} kg`, sum.heightCm && `altura ${sum.heightCm} cm`, sum.bodyKg && `peso ${sum.bodyKg} kg`, sum.goal && `objetivo: ${sum.goal}`].filter(Boolean)
  if (ficha.length) L.push(`Dados: ${ficha.join(', ')}.`)
  L.push(`\nResultado: ${sum.reps} repetições, nota média ${sum.avgScore ?? '—'}/100, excêntrica média ${fmtN(sum.avgEcc, 1)} s, concêntrica ${fmtN(sum.avgCon, 1)} s, amplitude média ${fmtN(sum.avgRom)}°${sum.avgPeakVel != null ? `, velocidade de pico média ${fmtN(sum.avgPeakVel, 2)} m/s` : ''}.`)
  L.push('Checagens (reps dentro do critério / medidas; média):')
  for (const s of sum.stats) L.push(`- ${s.label} [${s.crit}]: ${s.measured ? `${s.pass}/${s.measured}; média ${s.sample?.includes('%') ? pct(s.mean) : fmtN(s.mean, s.mean < 3 ? 2 : 0)}` : 'não medido'}`)
  L.push(`Notas por repetição: ${reps.map((r) => r.score ?? '—').join(', ')}.`)
  if (cmp?.length) L.push(`\nComparação com a análise anterior: ${cmp.filter((r) => r.status === 'melhorou' || r.status === 'piorou').map((r) => `${r.label} ${r.a} → ${r.b} (${r.status})`).join('; ') || 'sem mudanças fora da margem'}.`)
  L.push(`\nMonte o treino desta semana para corrigir os pontos fracos acima em ordem de prioridade (${sum.fix.map((s) => s.label).join(', ') || 'nenhum ponto fraco'}): exercícios, séries, repetições, intervalo, cadência e a progressão de carga para o ${sum.exerciseName}. Considere que a câmera mede geometria e tempo, não força nem ativação muscular.`)
  if (sum.bodyKg && sum.goal) L.push(`\nCom peso ${sum.bodyKg} kg${sum.heightCm ? `, altura ${sum.heightCm} cm` : ''} e objetivo "${sum.goal}", ajuste a dieta: calorias diárias, proteína (g/kg e total), e sugestões de pré e pós-treino.`)
  return L.join('\n')
}
