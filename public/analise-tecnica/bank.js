// Banco de exercícios orientado a dados + motor único de correção (por quadro, sem depender da contagem de repetições).
// Para cadastrar um exercício novo: adicionar uma entrada em BANK (nome, aliases, equipamento, câmera, erros). Nada de código novo.
// Erro = { id, usa | regra, seg, alvo, msg }
//   usa:  id de uma checagem do exercício em engine.js que tem sinal ao vivo (regra de detecção já validada).
//   regra: { m: métrica, op: '>' | '<', v: limite } sobre METRICAS (abaixo).
//   fase: 'subida' = só acusa na subida de uma repetição em curso (a tabela mede essa checagem só aí).
//   diag: true = vale com a câmera na diagonal (só altura na tela); sem isso, na diagonal o erro não é acusado.
//   seg:  segmentos do corpo que ficam vermelhos (só isso é desenhado; `alvo` não aparece na tela). msg: até 6 palavras.
// Ponto oculto ou sem confiança = métrica nula = nunca vira erro.
import { pt, mid, trunkLean, jointAngle, dist, isLateral } from './engine.js'

const TR = [['shoulder', 'hip']], PERNA = [['hip', 'knee'], ['knee', 'ankle']], BRACO = [['shoulder', 'elbow'], ['elbow', 'wrist']]
const E_ = (id, o) => ({ id, ...o })

export const BANK = {
  agachamento: { nome: 'Agachamento', alias: ['agacho', 'squat', 'agachamento livre'], equip: 'Barra', cam: 'De lado',
    erros: [E_('trunk', { usa: 'trunk', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Peito pro alto' })] },
  hack: { nome: 'Agachamento no Hack / Smith', alias: ['hack', 'smith', 'agachamento smith'], equip: 'Máquina', cam: 'De lado',
    erros: [E_('trunk', { usa: 'trunk', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Peito pro alto' })] },
  bulgaro: { nome: 'Búlgaro / afundo', alias: ['búlgaro', 'bulgaro', 'afundo', 'passada'], equip: 'Halteres ou barra', cam: 'De lado',
    erros: [
      E_('trunk', { usa: 'trunk', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Peito pro alto' }),
      E_('joelho', { regra: { m: 'joelhoAlemPe', op: '>', v: 0.18 }, seg: [['hip', 'knee'], ['knee', 'ankle']], alvo: { p: 'knee', d: 'baixo-tras' }, msg: 'Desce para baixo, não frente.' }),
    ] },
  terra: { nome: 'Levantamento terra', alias: ['terra', 'deadlift', 'terra convencional'], equip: 'Barra', cam: 'De lado',
    erros: [
      E_('together', { diag: true, regra: { m: 'quadrilAntes', op: '>', v: 0.15 }, seg: [['hip', 'knee'], ['shoulder', 'hip']], alvo: { p: 'hip', d: 'baixo' }, msg: 'Glúteo para baixo, peito pro alto' }),
      E_('close', { usa: 'close', fase: 'subida', seg: BRACO, alvo: { p: 'wrist', d: 'tras' }, msg: 'Barra rente à perna' }),
      E_('arch', { regra: { m: 'troncoTrasTopo', op: '>', v: 15 }, seg: TR, alvo: { p: 'shoulder', d: 'frente' }, msg: 'Fique reto, sem inclinar para trás' }),
    ] },
  sumo: { nome: 'Terra sumô', alias: ['sumô', 'sumo', 'terra sumo', 'deadlift sumo'], equip: 'Barra', cam: 'De lado ou de frente',
    erros: [
      E_('hipfirst', { diag: true, regra: { m: 'quadrilAntes', op: '>', v: 0.1 }, seg: [['hip', 'knee'], ['shoulder', 'hip']], alvo: { p: 'hip', d: 'baixo' }, msg: 'Glúteo para baixo, peito pro alto' }),
      E_('gluteo', { regra: { m: 'troncoFundo', op: '>', v: 60 }, seg: TR, msg: 'Peito mais alto na saída' }),
      E_('arch', { regra: { m: 'troncoTrasTopo', op: '>', v: 15 }, seg: TR, msg: 'Fique reto, sem inclinar para trás' }),
      E_('knees', { vista: 'frontal', usa: 'knees', seg: PERNA, alvo: { p: 'knee', d: 'fora' }, msg: 'Joelhos abertos, na linha dos pés' }),
      E_('shift', { vista: 'frontal', usa: 'shift', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Suba com o tronco no centro' }),
      E_('sym', { vista: 'frontal', usa: 'sym', seg: PERNA, alvo: { p: 'knee', d: 'fora' }, msg: 'Suba os dois lados igual' }),
    ] },
  stiff: { nome: 'Stiff / romeno', alias: ['stiff', 'romeno', 'rdl'], equip: 'Barra ou halteres', cam: 'De lado',
    erros: [
      E_('kneefix', { regra: { m: 'joelho', op: '<', v: 125 }, seg: PERNA, alvo: { p: 'knee', d: 'tras' }, msg: 'Menos joelho, quadril para trás' }),
      E_('arch', { regra: { m: 'troncoTrasTopo', op: '>', v: 15 }, seg: TR, alvo: { p: 'shoulder', d: 'frente' }, msg: 'Fique reto, sem inclinar para trás' }),
    ] },
  supino: { nome: 'Supino', alias: ['supino reto', 'bench press'], equip: 'Barra e banco', cam: 'De lado', erros: [] },
  inclinado: { nome: 'Supino inclinado', alias: ['inclinado', 'supino inclinado'], equip: 'Barra ou halteres e banco', cam: 'De lado', erros: [] },
  supinohalter: { nome: 'Supino com halteres (de frente)', alias: ['supino halteres', 'supino com halter'], equip: 'Halteres e banco', cam: 'De frente',
    erros: [E_('sym', { usa: 'sym', seg: BRACO, alvo: { p: 'wrist', d: 'cima' }, msg: 'Suba os dois braços igual' })] },
  desenvolvimento: { nome: 'Desenvolvimento (ombros)', alias: ['desenvolvimento', 'militar', 'shoulder press'], equip: 'Halteres ou barra', cam: 'De lado',
    erros: [E_('arch', { regra: { m: 'troncoTras', op: '>', v: 15 }, seg: TR, alvo: { p: 'shoulder', d: 'frente' }, msg: 'Costelas para baixo, sem arquear' })] },
  pushpress: { nome: 'Push press', alias: ['push press'], equip: 'Barra', cam: 'De lado',
    erros: [E_('dipTrunk', { usa: 'dipTrunk', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Tronco reto na descida' })] },
  paralelas: { nome: 'Paralelas (peito e tríceps)', alias: ['paralelas', 'paralela', 'dips', 'mergulho'], equip: 'Barras paralelas', cam: 'De lado', erros: [] },
  puxada: { nome: 'Puxada', alias: ['puxada', 'pulley', 'puxada alta', 'lat pulldown'], equip: 'Polia', cam: 'De costas ou de frente',
    erros: [
      E_('sym', { usa: 'sym', seg: BRACO, alvo: { p: 'wrist', d: 'baixo' }, msg: 'Puxe os dois lados igual' }),
    ] },
  barrafixa: { nome: 'Barra fixa', alias: ['barra fixa', 'pull up', 'pullup'], equip: 'Barra fixa', cam: 'De frente ou de costas',
    erros: [
      E_('sym', { usa: 'sym', seg: BRACO, alvo: { p: 'wrist', d: 'cima' }, msg: 'Suba os dois lados igual' }),
      E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'hip', d: 'baixo' }, msg: 'Corpo parado, sem balançar' }),
    ] },
  remada: { nome: 'Remada curvada', alias: ['remada curvada', 'remada com barra', 'bent over row'], equip: 'Barra', cam: 'De lado',
    erros: [
      E_('hinge', { usa: 'hinge', seg: TR, alvo: { p: 'shoulder', d: 'baixo' }, msg: 'Tronco inclinado, sem subir' }),
      E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'baixo' }, msg: 'Tronco firme, sem impulso' }),
    ] },
  remadamaq: { nome: 'Remada sentada (máquina / baixa)', alias: ['remada sentada', 'remada baixa', 'remada máquina', 'seated row'], equip: 'Máquina ou polia baixa', cam: 'De lado',
    erros: [E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Tronco parado, puxe com as costas' })] },
  rosca: { nome: 'Rosca direta', alias: ['rosca', 'rosca direta', 'biceps curl'], equip: 'Barra ou halteres', cam: 'De lado',
    erros: [
      E_('arm', { usa: 'arm', seg: [['shoulder', 'elbow']], alvo: { p: 'elbow', d: 'tras' }, msg: 'Cotovelo colado ao corpo' }),
      E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Tronco parado, sem impulso' }),
    ] },
  tricepspolia: { nome: 'Tríceps na polia', alias: ['tríceps polia', 'triceps polia', 'tríceps corda', 'pushdown'], equip: 'Polia', cam: 'De lado',
    erros: [E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Tronco parado, sem impulso' })] },
  elevacao: { nome: 'Elevação lateral', alias: ['elevação lateral', 'lateral raise'], equip: 'Halteres', cam: 'De frente',
    erros: [
      E_('cap', { usa: 'cap', seg: [['shoulder', 'elbow']], alvo: { p: 'elbow', d: 'baixo' }, msg: 'Pare na altura do ombro' }),
      E_('sym', { usa: 'sym', seg: BRACO, alvo: { p: 'wrist', d: 'cima' }, msg: 'Suba os dois braços igual' }),
    ] },
  frontal: { nome: 'Elevação frontal', alias: ['elevação frontal', 'front raise'], equip: 'Halteres', cam: 'De lado',
    erros: [E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Tronco parado, sem impulso' })] },
  voador: { nome: 'Voador / crucifixo', alias: ['voador', 'crucifixo', 'peck deck', 'fly'], equip: 'Máquina ou halteres', cam: 'De frente',
    erros: [E_('sym', { usa: 'sym', seg: BRACO, alvo: { p: 'wrist', d: 'dentro' }, msg: 'Feche os dois braços igual' })] },
  legpress: { nome: 'Leg press 45°', alias: ['leg press', 'leg 45', 'leg'], equip: 'Máquina', cam: 'De lado',
    erros: [E_('back', { usa: 'back', seg: TR, alvo: { p: 'shoulder', d: 'tras' }, msg: 'Quadril e costas no banco' })] },
  extensora: { nome: 'Cadeira extensora', alias: ['extensora', 'cadeira extensora'], equip: 'Máquina', cam: 'De lado',
    erros: [E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'tras' }, msg: 'Costas no encosto' })] },
  flexora: { nome: 'Flexora (cadeira ou mesa)', alias: ['flexora', 'mesa flexora', 'cadeira flexora'], equip: 'Máquina', cam: 'De lado', erros: [] },
  pelvica: { nome: 'Elevação pélvica', alias: ['pélvica', 'elevação pélvica', 'hip thrust'], equip: 'Barra e banco', cam: 'De lado', erros: [] },
}

// ---- métricas por quadro (nulas quando o ponto não está visível: nunca inventam erro)
const lado = (F, s) => (s === 'both' ? ((F.lm?.[24]?.visibility ?? 0) > (F.lm?.[23]?.visibility ?? 0) ? 1 : 0) : s)
/** De frente de verdade (ombros largos em relação ao tronco). Em diagonal conta como lado: uma perna só na tela. */
export function deFrente(F) {
  const a = F.lm?.[11], b = F.lm?.[12], c = F.lm?.[23], d = F.lm?.[24]
  if (!a || !b || !c || !d) return false
  const tr = Math.hypot(((a.x + b.x) - (c.x + d.x)) / 2 * F.W, ((a.y + b.y) - (c.y + d.y)) / 2 * F.H)
  return tr > 0 && Math.abs(a.x - b.x) * F.W / tr >= 0.7
}
/** Ângulo da câmera pela largura dos ombros na imagem (em comprimentos de tronco, mediana dos quadros):
 *  'lado' (< 0,26: perfil), 'diagonal' (até 0,6: ex.: de trás na diagonal, ~0,35) ou 'frente' (de frente ou de costas). */
export function vistaCamera(frames) {
  const r = []
  for (const F of frames) {
    const a = F.lm?.[11], b = F.lm?.[12], c = F.lm?.[23], d = F.lm?.[24]
    if (!a || !b || !c || !d) continue
    const tr = Math.hypot(((a.x + b.x) - (c.x + d.x)) / 2 * F.W, ((a.y + b.y) - (c.y + d.y)) / 2 * F.H)
    if (tr > 0) r.push(Math.abs(a.x - b.x) * F.W / tr)
  }
  if (r.length < 3) return 'lado'
  const m = [...r].sort((p, q) => p - q)[Math.floor(r.length / 2)]
  return m < 0.26 ? 'lado' : m < 0.6 ? 'diagonal' : 'frente'
}
/** Quadril subindo antes do ombro: do fundo desta subida até agora (vale em repetição lenta ou com pausa). Não depende de repetição contada.
 *  Devolve o excesso (em comprimentos de tronco) e o tronco em px. */
function quadrilInfo(F, sess) {
  const h = mid(F, 'hip', 'both'), o = mid(F, 'shoulder', 'both')
  if (!sess || !h || !o) return null
  const agora = Math.hypot(h.x - o.x, h.y - o.y)
  if (!agora) return null
  const m = (sess.subida ??= {})
  // fundo = quadril mais baixo; recomeça quando o quadril volta a descer (próxima repetição)
  if (!m.b || h.y >= m.b.h.y - 0.03 * m.b.tr || h.y - m.topo > 0.12 * m.b.tr) { m.b = { h, o, tr: agora }; m.topo = h.y }
  else m.topo = Math.min(m.topo, h.y)
  const hr = (m.b.h.y - h.y) / m.b.tr, sr = (m.b.o.y - o.y) / m.b.tr
  return hr > 0.08 ? { ex: hr - sr, tr: m.b.tr } : { ex: 0, tr: m.b.tr }
}
/** Tronco quase deitado com a barra embaixo (punho abaixo do joelho): graus da vertical; 0 fora dessa posição. */
function troncoFundo(F, s) {
  const lean = trunkLean(F, s, false), w = pt(F, 'wrist', s), k = pt(F, 'knee', s)
  return lean == null || !w || !k ? null : w.y >= k.y ? Math.abs(lean) : 0
}
const quadrilAntes = (F, s, sess) => quadrilInfo(F, sess)?.ex ?? null
export const METRICAS = {
  quadrilAntes,
  troncoFundo: (F, s) => troncoFundo(F, lado(F, s)),
  troncoTras: (F, s) => { const v = trunkLean(F, s, true); return v == null ? null : -v },
  // só em pé (quadril estendido), como a checagem "Sem jogar o tronco para trás" da tabela, que mede no topo
  troncoTrasTopo: (F, s) => { const q = jointAngle(F, ['shoulder', 'hip', 'knee'], s); return q == null || q < 150 ? null : METRICAS.troncoTras(F, s) },
  joelho: (F, s) => jointAngle(F, ['hip', 'knee', 'ankle'], s),
  joelhoAlemPe: (F, s) => {
    const k = pt(F, 'knee', s), a = pt(F, 'ankle', s), f = pt(F, 'foot', s), n = pt(F, 'nose', 0), h = pt(F, 'hip', s)
    if (!k || !a || !f || !n || !h) return null
    const fr = Math.sign(n.x - h.x) || 1, sh = dist(k, a)
    return sh > 0 ? ((k.x - f.x) * fr) / sh : null
  },
}
/** Alvo verde calculado do quadro real: deslocamento (px) que leva a articulação errada à posição certa.
 *  Quadril: desce até subir junto com o ombro. Joelho: volta até a vertical do pé. Tronco: volta ao limite de inclinação. */
export function alvoVec(e, F, s, sess, f) {
  const m = e.regra?.m
  if (m === 'quadrilAntes') { const i = quadrilInfo(F, sess); return i && i.ex > 0 ? { x: 0, y: Math.max(0, i.ex) * i.tr } : null }
  if (m === 'joelhoAlemPe') {
    const v = METRICAS.joelhoAlemPe(F, s), k = pt(F, 'knee', s), a = pt(F, 'ankle', s)
    return v != null && k && a ? { x: -f * Math.max(0, v - 0.05) * dist(k, a), y: 0 } : null
  }
  if (m === 'troncoTras' || m === 'troncoTrasTopo') {
    const sh = pt(F, 'shoulder', s), h = pt(F, 'hip', s), lean = METRICAS.troncoTras(F, s)
    if (!sh || !h || lean == null) return null
    const L = Math.hypot(sh.x - h.x, sh.y - h.y), r = (10 * Math.PI) / 180
    return { x: h.x - f * L * Math.sin(r) - sh.x, y: h.y - L * Math.cos(r) - sh.y }
  }
  return null
}
const OPS = { '>': (a, b) => a > b, '<': (a, b) => a < b }

// ---- corretor: um por vídeo. Erro por quadro; veredito ("Certo"/"Corrigido") só quando uma execução inteira termina.
const HOLD = 0.2, MIN_ERRO = 0.5, VEREDITO = 2.2
export class Corretor {
  constructor(ex, { diag = false } = {}) {
    this.ex = ex
    this.def = BANK[ex.id] ?? { erros: [] }
    if (diag) this.def = { ...this.def, erros: this.def.erros.filter((e) => e.diag) }
    this.st = {}
    this.log = []
    this.last = null
    this.hist = []
    this.ep = null
    this.prevBad = null // erros da última execução errada (esperando o "corrigido")
    this.ver = null
    this.out = { ativos: [], verdes: [], ver: null }
    this.janelas = null // [t0, t1] das repetições contadas (vídeo enviado): fora delas não acusa, como a tabela
    this.forcar = null // { idDoErro: [[t0, t1], …] }: erro que a tabela mediu (vídeo enviado) aparece exatamente nesses trechos
  }

  viol(e, F, sess) {
    if (e.vista === 'frontal' && !deFrente(F)) return null
    if (e.fase === 'subida' && !(sess.state === 0 && sess.cur)) return null // fase 0 = subida de uma repetição em curso
    if (e.usa && !sess.cur) return null // checagem da repetição: só com uma repetição em curso (nada antes nem depois da série)
    const s = sess.side === 'both' ? lado(F, 'both') : sess.side
    if (e.regra) {
      const v = METRICAS[e.regra.m]?.(F, s, sess)
      return v == null ? null : OPS[e.regra.op](v, e.regra.v)
    }
    const k = this.ex.checks.find((c) => c.id === e.usa)
    if (!k?.live) return null
    const r0 = sess.ring[0]
    const cur = sess.cur ?? { samples: sess.ring, path: [], ref: { arm: r0 ? jointAngle(r0.F, ['hip', 'shoulder', 'elbow'], s) : null, trunk: r0 ? trunkLean(r0.F, s, true) : null } }
    try { const r = k.live(F, sess.ctx(), cur); return r ? r.ok === false : false } catch { return null }
  }

  /** Início e fim da execução pelo movimento do quadril (sem contar repetições). */
  exec(F) {
    const h = mid(F, 'hip', 'both'), o = mid(F, 'shoulder', 'both')
    if (!h || !o) return
    const t = F.t, tr = Math.hypot(h.x - o.x, h.y - o.y)
    if (!tr) return
    this.hist.push({ t, y: h.y / tr }); while (this.hist[0].t < t - 1) this.hist.shift()
    const ys = this.hist.map((x) => x.y), mov = Math.max(...ys) - Math.min(...ys) > 0.12
    if (mov) {
      this.still = null
      this.ep ??= { t0: t, min: h.y / tr, max: h.y / tr, errs: new Set() }
      this.ep.min = Math.min(this.ep.min, h.y / tr); this.ep.max = Math.max(this.ep.max, h.y / tr)
    } else if (this.ep) {
      this.still ??= t
      if (t - this.still >= 0.7) this.fim(t)
    }
  }

  fim(t) {
    const ep = this.ep; this.ep = null; this.still = null
    if (!ep || ep.max - ep.min < 0.3) return // movimento pequeno demais para ser uma execução
    if (ep.errs.size) { this.prevBad = [...ep.errs]; return }
    this.ver = { tipo: this.prevBad ? 'corrigido' : 'certo', until: t + VEREDITO, segs: this.prevBad }
    this.prevBad = null
  }

  dentro(t) { return !this.janelas || this.janelas.some(([a, b]) => t >= a - 0.3 && t <= b + 0.3) }

  push(F, sess) {
    if (F === this.last || !sess) return this.out
    this.last = F
    const t = F.t
    if (F.lm) this.exec(F)
    const ativos = []
    for (const e of this.def.erros) {
      const st = (this.st[e.id] ??= { on: false, since: null, off: null, at: 0 })
      const fz = this.forcar?.[e.id]
      const v = fz ? fz.some(([a, b]) => t >= a && t <= b + 0.4) : F.lm && this.ep && this.dentro(t) ? this.viol(e, F, sess) : null
      if (v === true) {
        st.off = null; st.since ??= t
        if (!st.on && t - st.since >= HOLD) { st.on = true; st.at = t; this.log.push({ id: e.id, msg: e.msg, t0: st.since, t1: null }); this.ep?.errs.add(e.id) }
        if (st.on) this.ep?.errs.add(e.id)
      } else {
        st.since = null
        if (st.on) { st.off ??= t; if (t - st.off >= HOLD && t - st.at >= MIN_ERRO) { st.on = false; const l = this.log.findLast((x) => x.id === e.id && x.t1 == null); if (l) l.t1 = st.off } }
      }
      if (st.on) ativos.push(e)
    }
    if (this.ver && t > this.ver.until) this.ver = null
    const verdes = this.ver?.segs ? this.def.erros.filter((e) => this.ver.segs.includes(e.id)) : []
    this.out = { ativos, verdes, ver: ativos.length ? null : this.ver, exec: !!this.ep }
    return this.out
  }
}
