// Banco de exercícios orientado a dados + motor único de correção (por quadro, sem depender da contagem de repetições).
// Para cadastrar um exercício novo: adicionar uma entrada em BANK (nome, aliases, equipamento, câmera, erros). Nada de código novo.
// Erro = { id, usa | regra, seg, alvo, msg }
//   usa:  id de uma checagem do exercício em engine.js que tem sinal ao vivo (regra de detecção já validada).
//   regra: { m: métrica, op: '>' | '<', v: limite } sobre METRICAS (abaixo).
//   fase: 'subida' = só acusa na subida de uma repetição em curso (a tabela mede essa checagem só aí).
//   diag: true = vale com a câmera na diagonal (só altura na tela); sem isso, na diagonal o erro não é acusado.
//   seg:  segmentos do corpo que ficam vermelhos (só isso é desenhado; `alvo` não aparece na tela). msg: até 6 palavras.
// Ponto oculto ou sem confiança = métrica nula = nunca vira erro.
import { pt, mid, trunkLean, jointAngle, dist, isLateral, IDX } from './engine.js'

const TR = [['shoulder', 'hip']], PERNA = [['hip', 'knee'], ['knee', 'ankle']], BRACO = [['shoulder', 'elbow'], ['elbow', 'wrist']]
const E_ = (id, o) => ({ id, ...o })

const BARRA = [['wrist', 'ankle']] // traço da canela até a barra
export const BANK = {
  agachamento: { nome: 'Agachamento', alias: ['agacho', 'squat', 'agachamento livre'], equip: 'Barra', cam: 'De lado',
    erros: [E_('trunk', { diag: true, usa: 'trunk', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Peito pro alto' }),
      E_('knees', { vista: 'frontal', fr: true, usa: 'knees', seg: PERNA, msg: 'Joelhos abertos, na linha dos pés' }),
      E_('centro', { vista: 'frontal', fr: true, usa: 'centro', seg: [['shoulder', 'hip'], ['hip', 'knee']], msg: 'Quadril no meio dos pés' })] },
  hack: { nome: 'Agachamento no Hack / Smith', alias: ['hack', 'smith', 'agachamento smith'], equip: 'Máquina', cam: 'De lado',
    erros: [E_('trunk', { usa: 'trunk', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Peito pro alto' })] },
  hackinv: { nome: 'Hack invertido', alias: ['hack invertido', 'hack inverso', 'hack de frente'], equip: 'Máquina', cam: 'De lado',
    erros: [E_('quadril', { n: 2, usa: 'quadril', seg: TR, msg: 'Suba peito e quadril juntos' })] },
  afundo: { nome: 'Afundo', alias: ['afundo', 'afundo parado', 'passada parada', 'split squat'], equip: 'Halteres ou anilha', cam: 'De lado',
    erros: [
      E_('trunk', { usa: 'trunk', seg: TR, msg: 'Peito pra cima' }),
      E_('depth', { usa: 'depth', seg: [['hip', 'knee']], msg: 'Desça mais' }),
      E_('heel', { usa: 'heel', seg: [['ankle', 'heel'], ['heel', 'foot']], msg: 'Calcanhar no chão' }),
    ] },
  bulgaro: { nome: 'Búlgaro', alias: ['búlgaro', 'bulgaro'], equip: 'Halteres ou barra', cam: 'De lado',
    erros: [
      E_('trunk', { usa: 'trunk', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Peito pro alto' }),
    ] },
  terra: { nome: 'Levantamento terra', alias: ['terra', 'deadlift', 'terra convencional'], equip: 'Barra', cam: 'De lado',
    erros: [
      E_('together', { diag: true, regra: { m: 'quadrilAntes', op: '>', v: 0.15 }, seg: [['hip', 'knee'], ['shoulder', 'hip']], alvo: { p: 'hip', d: 'baixo' }, msg: 'Glúteo para baixo, peito pro alto' }),
      E_('close', { diag: true, regra: { m: 'barraLonge', op: '>', v: 0.32 }, seg: BARRA, alvo: { p: 'wrist', d: 'tras' }, msg: 'Barra rente à canela' }),
      E_('arch', { regra: { m: 'troncoTrasTopo', op: '>', v: 15 }, seg: TR, alvo: { p: 'shoulder', d: 'frente' }, msg: 'Fique reto, sem inclinar para trás' }),
      E_('knees', { vista: 'frontal', fr: true, usa: 'knees', seg: PERNA, msg: 'Joelhos abertos, na linha dos pés' }),
      E_('centro', { vista: 'frontal', fr: true, usa: 'centro', seg: [['shoulder', 'hip'], ['hip', 'knee']], msg: 'Quadril no meio dos pés' }),
    ] },
  sumo: { nome: 'Terra sumô', alias: ['sumô', 'sumo', 'terra sumo', 'deadlift sumo'], equip: 'Barra', cam: 'De lado ou de frente',
    erros: [
      E_('hipfirst', { diag: true, regra: { m: 'quadrilAntes', op: '>', v: 0.1 }, seg: [['hip', 'knee'], ['shoulder', 'hip']], alvo: { p: 'hip', d: 'baixo' }, msg: 'Glúteo para baixo, peito pro alto' }),
      E_('gluteo', { regra: { m: 'troncoFundo', op: '>', v: 60 }, seg: TR, msg: 'Peito mais alto na saída' }),
      E_('close', { regra: { m: 'barraLonge', op: '>', v: 0.32 }, seg: BARRA, alvo: { p: 'wrist', d: 'tras' }, msg: 'Barra rente à canela' }),
      E_('arch', { regra: { m: 'troncoTrasTopo', op: '>', v: 15 }, seg: TR, msg: 'Fique reto, sem inclinar para trás' }),
      E_('knees', { vista: 'frontal', usa: 'knees', seg: PERNA, alvo: { p: 'knee', d: 'fora' }, msg: 'Joelhos abertos, na linha dos pés' }),
      E_('shift', { vista: 'frontal', usa: 'shift', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Suba com o tronco no centro' }),
      E_('sym', { vista: 'frontal', usa: 'sym', seg: PERNA, alvo: { p: 'knee', d: 'fora' }, msg: 'Suba os dois lados igual' }),
    ] },
  stiff: { nome: 'Stiff / romeno', alias: ['stiff', 'romeno', 'rdl'], equip: 'Barra ou halteres', cam: 'De lado',
    erros: [
      E_('kneefix', { regra: { m: 'joelho', op: '<', v: 125 }, seg: PERNA, alvo: { p: 'knee', d: 'tras' }, msg: 'Menos joelho, quadril para trás' }),
      E_('close', { diag: true, regra: { m: 'barraLonge', op: '>', v: 0.2 }, seg: BARRA, alvo: { p: 'wrist', d: 'tras' }, msg: 'Barra rente à perna' }),
      E_('arch', { regra: { m: 'troncoTrasTopo', op: '>', v: 15 }, seg: TR, alvo: { p: 'shoulder', d: 'frente' }, msg: 'Fique reto, sem inclinar para trás' }),
      E_('centro', { vista: 'frontal', fr: true, usa: 'centro', seg: [['shoulder', 'hip'], ['hip', 'knee']], msg: 'Quadril no meio dos pés' }),
    ] },
  supino: { vistaOk: 'lateral', conf: .8, nome: 'Supino', alias: ['supino reto', 'bench press'], equip: 'Barra e banco', cam: 'De lado', erros: [] },
  inclinado: { vistaOk: 'lateral', conf: .8, nome: 'Supino inclinado', alias: ['inclinado', 'supino inclinado'], equip: 'Barra ou halteres e banco', cam: 'De lado', erros: [] },
  supinohalter: { vistaOk: 'frontal', conf: .8, nome: 'Supino com halteres (de frente)', alias: ['supino halteres', 'supino com halter'], equip: 'Halteres e banco', cam: 'De frente',
    erros: [E_('sym', { usa: 'sym', seg: BRACO, alvo: { p: 'wrist', d: 'cima' }, msg: 'Suba os dois braços igual' }),
      E_('antebraco', { um: true, usa: 'antebraco', seg: [['elbow', 'wrist']], msg: 'Punho em cima do cotovelo' })] },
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
  remada: { vistaOk: 'lateral', conf: .8, nome: 'Remada curvada', alias: ['remada curvada', 'remada com barra', 'bent over row'], equip: 'Barra', cam: 'De lado',
    erros: [
      E_('hinge', { diag: true, usa: 'hinge', seg: TR, alvo: { p: 'shoulder', d: 'baixo' }, msg: 'Tronco inclinado, sem subir' }),
      E_('sway', { diag: true, usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'baixo' }, msg: 'Tronco firme, sem impulso' }),
    ] },
  remadamaq: { vistaOk: 'lateral', conf: .8, nome: 'Remada sentada (máquina / baixa)', alias: ['remada sentada', 'remada baixa', 'remada máquina', 'seated row'], equip: 'Máquina ou polia baixa', cam: 'De lado',
    erros: [E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Tronco parado, puxe com as costas' })] },
  remadauni: { conf: .8, nome: 'Remada unilateral (cabo)', alias: ['remada unilateral', 'remada serrote', 'one arm row'], equip: 'Polia ou halter', cam: 'De lado ou na diagonal',
    erros: [E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Tronco parado, puxe com as costas' })] },
  rosca: { nome: 'Rosca direta', alias: ['rosca', 'rosca direta', 'biceps curl'], equip: 'Barra ou halteres', cam: 'De lado',
    erros: [
      E_('arm', { usa: 'arm', seg: [['shoulder', 'elbow']], alvo: { p: 'elbow', d: 'tras' }, msg: 'Cotovelo colado ao corpo' }),
      E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Tronco parado, sem impulso' }),
    ] },
  tricepspolia: { nome: 'Tríceps na polia', alias: ['tríceps polia', 'triceps polia', 'tríceps corda', 'pushdown'], equip: 'Polia', cam: 'De lado',
    erros: [E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Tronco parado, sem impulso' })] },
  elevacao: { vistaOk: 'frontal', nome: 'Elevação lateral', alias: ['elevação lateral', 'lateral raise'], equip: 'Halteres', cam: 'De frente',
    erros: [
      E_('cap', { n: 2, usa: 'cap', seg: [['shoulder', 'elbow']], alvo: { p: 'elbow', d: 'baixo' }, msg: 'Pare na altura do ombro' }),
      E_('sym', { usa: 'sym', seg: BRACO, alvo: { p: 'wrist', d: 'cima' }, msg: 'Suba os dois braços igual' }),
    ] },
  elevacaouni: { vistaOk: 'frontal', nome: 'Elevação lateral unilateral (cross)', alias: ['elevação lateral unilateral', 'cross unilateral', 'elevação lateral no cross', 'elevação lateral na polia', 'cable lateral raise'], equip: 'Polia', cam: 'De frente',
    erros: [ // n: quadros com o erro para confirmar (o topo dura pouco: menos de 0,5 s), com pelo menos 0,1 s
      E_('alavanca', { n: 3, usa: 'alavanca', seg: BRACO, msg: 'Braço longo, cotovelo firme' }),
      E_('cap', { n: 2, usa: 'cap', seg: [['shoulder', 'elbow']], msg: 'Pare na altura do ombro' }),
      E_('mao', { n: 2, usa: 'mao', seg: [['elbow', 'wrist']], msg: 'Mão na linha do cotovelo' }),
      E_('sway', { usa: 'sway', seg: TR, msg: 'Tronco parado, sem impulso' }),
    ] },
  frontal: { vistaOk: 'lateral', nome: 'Elevação frontal', alias: ['elevação frontal', 'front raise'], equip: 'Halteres', cam: 'De lado',
    erros: [E_('sway', { usa: 'sway', seg: TR, alvo: { p: 'shoulder', d: 'cima' }, msg: 'Tronco parado, sem impulso' })] },
  voador: { vistaOk: 'frontal', nome: 'Voador / crucifixo', alias: ['voador', 'crucifixo', 'peck deck', 'fly'], equip: 'Máquina ou halteres', cam: 'De frente',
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
  // (a referência só desce até o fundo real: se acompanhasse cada quadro que sobe menos de 3%, a subida lenta nunca seria vista)
  if (!m.b || h.y >= m.b.h.y || h.y - m.topo > 0.12 * m.b.tr) { m.b = { h, o, tr: agora }; m.topo = h.y }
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
/** Compensação de câmera em diagonal: medidas na horizontal encolhem por cos(θ). θ vem da largura dos ombros (0 = de lado). Limitado a ~50°. */
function fatorDiagonal(F) {
  const r = razaoOmbro(F)
  if (r == null) return 1
  const th = Math.asin(Math.min(0.77, r / 0.9)) // ~50° no máximo
  return 1 / Math.cos(th)
}
export const METRICAS = {
  /** Barra à frente da canela, em comprimentos de canela (perna.js). */
  barraLonge: (F) => F.barra?.d ?? null,
  quadrilAntes,
  troncoFundo: (F, s) => troncoFundo(F, lado(F, s)),
  troncoTras: (F, s) => {
    const mag = trunkLean(F, s, false)
    if (mag == null || mag > 55) return null // tronco muito inclinado (saída/descida): o lado da cabeça é incerto, não avalia "para trás"
    const v = trunkLean(F, s, true)
    if (v == null) return null
    const k = fatorDiagonal(F) // diagonal: a inclinação aparece menor do que é
    return -((Math.atan(Math.tan((v * Math.PI) / 180) * k) * 180) / Math.PI)
  },
  // só em pé (quadril estendido), como a checagem "Sem jogar o tronco para trás" da tabela, que mede no topo
  troncoTrasTopo: (F, s) => { const q = jointAngle(F, ['shoulder', 'hip', 'knee'], s); return q == null || q < 150 ? null : METRICAS.troncoTras(F, s) },
  joelho: (F, s) => jointAngle(F, ['hip', 'knee', 'ankle'], s),
  joelhoAlemPe: (F, s) => {
    const k = pt(F, 'knee', s), a = pt(F, 'ankle', s), f = pt(F, 'foot', s), n = pt(F, 'nose', 0), h = pt(F, 'hip', s)
    if (!k || !a || !f || !n || !h) return null
    const fr = Math.sign(n.x - h.x) || 1, sh = dist(k, a)
    return sh > 0 ? (((k.x - f.x) * fr) / sh) * fatorDiagonal(F) : null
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
const N_JANELA = 6, M_ERRO = 4, MIN_ERRO = 0.5, VEREDITO = 2.2, AVISO_S = 1, MSG_S = 2.8
/** Largura dos ombros em relação ao tronco: ~0 = de lado, >0.7 = de frente. */
function razaoOmbro(F) {
  const a = F.lm?.[11], c = F.lm?.[12], d = F.lm?.[23], e = F.lm?.[24]
  if (!a || !c || !d || !e) return null
  const tr = Math.hypot(((a.x + c.x) - (d.x + e.x)) / 2 * F.W, ((a.y + c.y) - (d.y + e.y)) / 2 * F.H)
  return tr > 0 ? (Math.abs(a.x - c.x) * F.W) / tr : null
}
export class Corretor {
  /** ignorar: erros que o treinador descartou na revisão ({id, t0, t1}). diag: vídeo na diagonal (só vale o que é marcado diag). */
  constructor(ex, opts = {}) {
    const { diag = false, frente = false, braco = null, ajuda = false, ignorar = [] } = Array.isArray(opts) ? { ignorar: opts } : opts
    this.ex = ex
    this.ignorar = ignorar
    this.avisoDesde = null
    this.def = BANK[ex.id] ?? { erros: [] }
    this.diag = diag // diagonal: medida menos fiel, então exige mais para acusar
    this.frente = frente // de frente: só os erros desse ângulo
    this.braco = braco // um braço só: os erros desse caso, e só eles
    this.def = { ...this.def, erros: this.def.erros.filter((e) => (braco != null ? e.um : e.um ? false : frente ? e.vista === 'frontal' : !e.fr)) }
    if (ajuda) this.def = { ...this.def, erros: [] }
    if (diag) this.def = { ...this.def, erros: this.def.erros.filter((e) => e.diag) }
    this.st = {}
    this.log = []
    this.last = null
    this.hist = []
    this.ep = null
    this.eps = [] // execuções detectadas pelo movimento: {t0, t1}
    this.prevBad = null // erros da última execução errada (esperando o "corrigido")
    this.ver = null
    this.out = { ativos: [], cores: {}, verdes: [], ver: null }
    this.janelas = null // [t0, t1] das repetições contadas (vídeo enviado): fora delas não acusa, como a tabela
    this.erradas = null // repetições reprovadas (vídeo enviado): nelas não aparece "Certo" nem verde fora do trecho do erro
    this.forcar = null // { idDoErro: [[t0, t1], …] }: erro que a tabela mediu (vídeo enviado) aparece exatamente nesses trechos
  }

  /** Pontos do segmento com confiança baixa (ou ocultos): não se avalia, nunca vira erro. */
  confiavel(e, F, s) {
    const min = this.def.conf ?? 0.6
    for (const par of e.seg) for (const p of par) {
      // vale o lado mais nítido: o lado de trás costuma ter confiança menor sem ser ponto ruim
      const v = Math.max(...(IDX[p] ?? []).map((i) => F.lm?.[i]?.visibility ?? 0), 0)
      if (v < min) return false
    }
    return true
  }

  viol(e, F, sess) {
    this.forte = false; this.perto = false // dentro do limite, mas perto dele: amarelo
    if (e.vista === 'frontal' && !this.frente && !deFrente(F)) return null
    if (e.fase === 'subida' && !(sess.state === 0 && sess.cur)) return null // fase 0 = subida de uma repetição em curso
    if (e.usa && !sess.cur) return null // checagem da repetição: só com uma repetição em curso (nada antes nem depois da série)
    const s = sess.side === 'both' ? lado(F, 'both') : sess.side
    if (!this.confiavel(e, F, s)) return null
    if (e.regra) {
      const v = METRICAS[e.regra.m]?.(F, s, sess)
      if (v == null) return null
      const lim = e.regra.v * (!this.diag ? 1 : e.regra.m === 'quadrilAntes' ? 1.6 : e.regra.m === 'barraLonge' ? 1.15 : 1)
      this.perto = e.regra.op === '>' ? v > 0.75 * lim : v < 1.06 * lim
      return OPS[e.regra.op](v, lim)
    }
    const k = this.ex.checks.find((c) => c.id === e.usa)
    if (!k?.live) return null
    const r0 = sess.ring[0]
    const cur = sess.cur ?? { samples: sess.ring, path: [], ref: { arm: r0 ? jointAngle(r0.F, ['hip', 'shoulder', 'elbow'], s) : null, trunk: r0 ? trunkLean(r0.F, s, true) : null } }
    try { const r = k.live(F, sess.ctx(), cur); this.perto = !!r?.quase; this.forte = !!r?.forte; return r ? r.ok === false : false } catch { return null }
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
      this.ep ??= { t0: t, min: h.y / tr, max: h.y / tr, errs: new Set(), meas: new Set() }
      this.ep.min = Math.min(this.ep.min, h.y / tr); this.ep.max = Math.max(this.ep.max, h.y / tr)
    } else if (this.ep) {
      this.still ??= t
      if (t - this.still >= 0.7) this.fim(t)
    }
  }

  fim(t) {
    const ep = this.ep, fimT = this.still ?? t; this.ep = null; this.still = null
    if (!ep || ep.max - ep.min < 0.3) return // movimento pequeno demais para ser uma execução
    this.eps.push({ t0: ep.t0, t1: fimT })
    if (this.erradas?.some(([a, b]) => a < t && b > ep.t0)) { this.prevBad = null; return }
    if (ep.errs.size) { this.prevBad = [...ep.errs]; return }
    // "Certo" só quando o app mediu de fato e a tabela também aprova; sem medição ou sem regra, não diz nada
    const reps = this.sessRef?.reps ?? [], ult = reps.at(-1)
    if (!this.def.erros.length || !ep.meas.size || (ult?.lineFails?.length ?? 0) > 0) { this.prevBad = null; return }
    this.ver = { tipo: this.prevBad ? 'corrigido' : 'certo', until: t + VEREDITO, segs: this.prevBad }
    this.prevBad = null
  }

  /** Fecha a execução em aberto (fim do vídeo). */
  fechar(t) { if (this.ep) this.fim(t) }

  /** Trecho em que o aluno realmente executa: da 1ª repetição (com 3 s de preparação) ao fim da última. Antes e depois (andar, pegar e soltar a barra) não é correção. */
  trecho(reps = []) {
    const r = reps.filter((x) => Number.isFinite(x.t0) && Number.isFinite(x.t1))
    if (r.length) return { a: Math.max(0, r[0].t0 - 3), b: r[r.length - 1].t1 + 0.2 }
    if (!this.eps.length) return null
    return { a: Math.max(0, this.eps[0].t0 - 3), b: this.eps[this.eps.length - 1].t1 + 0.2 }
  }

  dentro(t) { return !this.janelas || this.janelas.some(([a, b]) => t >= a - 0.3 && t <= b + 0.3) }

  push(F, sess) {
    if (F === this.last || !sess) return this.out
    this.last = F; this.sessRef = sess
    const t = F.t
    if (F.lm) this.exec(F)
    const ativos = [], cores = {} // cor de cada segmento medido agora: 0 verde, 1 amarelo, 2 vermelho
    // vista errada (ex.: supino filmado de frente): em vez de corrigir, pede para filmar de outro jeito
    const rz = F.lm ? razaoOmbro(F) : null
    const vo = this.def.vistaOk
    const errada = !this.frente && this.braco == null && rz != null && ((vo === 'lateral' && rz > 0.8) || (vo === 'frontal' && rz < 0.25))
    if (errada) this.avisoDesde ??= t; else this.avisoDesde = null
    const aviso = errada && t - this.avisoDesde >= AVISO_S ? (vo === 'lateral' ? 'Filme de lado' : 'Filme de frente') : null
    for (const e of this.def.erros) {
      const st = (this.st[e.id] ??= { on: false, win: [], at: 0 })
      const fz = this.forcar?.[e.id]
      let v = fz ? fz.some(([a, b]) => t >= a && t <= b + 0.4) : F.lm && !aviso && (this.ep || sess.cur) && this.dentro(t) ? this.viol(e, F, sess) : null
      const semVerde = this.erradas?.some(([a, b]) => t >= a && t <= b + 0.6)
      const perto = !fz && v === false && this.perto
      if (v && this.ignorar.some((x) => x.id === e.id && t >= x.t0 - 0.3 && t <= (x.t1 ?? x.t0 + 1) + 0.3)) v = false
      if (v != null) this.ep?.meas.add(e.id)
      if (v != null) { st.win.push({ t, v, p: v || perto }); if (st.win.length > N_JANELA) st.win.shift() } // ponto oculto não entra na janela
      if (v) st.ruim = t
      const lento = e.n && v && this.forte && t - (this.tAnt ?? t) >= 0.09 // celular lento: o topo cabe em um quadro só
      const n = st.win.filter((x) => x.v).length
      if (!st.on && n >= (this.diag ? M_ERRO + 1 : e.n ?? M_ERRO) && (!e.n || t - st.win.find((x) => x.v).t >= 0.1) && st.win.length >= (this.diag ? N_JANELA : 0) || (!st.on && lento) || (!st.on && fz && v)) { // trecho já medido na tabela: vermelho desde o primeiro quadro
        if (!st.win.some((x) => x.v)) st.win.push({ t, v: true, p: true })
        // 4 dos últimos 6 quadros com o erro: confirma
        st.on = true; st.at = t; this.msgHold = { e, ate: t + MSG_S }
        this.log.push({ id: e.id, msg: e.msg, t0: st.win.find((x) => x.v).t, t1: null })
      } else if (st.on && n <= 1 && t - st.at >= MIN_ERRO) {
        st.on = false
        const l = this.log.findLast((x) => x.id === e.id && x.t1 == null); if (l) l.t1 = t
      }
      if (st.on && e.n && !fz && !v && t - st.at >= 0.4 && t - (st.ruim ?? 0) >= 0.3) { // passou do topo: o vermelho sai junto
        st.on = false; st.win = []
        const l = this.log.findLast((x) => x.id === e.id && x.t1 == null); if (l) l.t1 = t
      }
      // sem medida neste quadro o segmento fica branco: a cor só aparece quando há o que dizer
      if (st.on || (v != null && (this.ep || sess.cur) && this.dentro(t) && st.win.length >= 3)) {
        const c = st.on ? 2 : st.win.filter((x) => x.p).length >= M_ERRO ? 1 : 0
        if (c || !semVerde) for (const [a, b] of e.seg) cores[`${a}-${b}`] = Math.max(cores[`${a}-${b}`] ?? 0, c)
      }
      if (st.on) { ativos.push(e); this.ep?.errs.add(e.id); if (this.msgHold?.e === e) this.msgHold.ate = Math.max(this.msgHold.ate, t + 0.3) }
    }
    this.tAnt = t
    if (this.ver && (t > this.ver.until || this.erradas?.some(([a, b]) => t >= a && t <= b + 1))) this.ver = null
    const verdes = this.ver?.segs ? this.def.erros.filter((e) => this.ver.segs.includes(e.id)) : []
    const msg = ativos[0] ?? (this.msgHold && t < this.msgHold.ate ? this.msgHold.e : null) // a frase fica lida na tela mesmo que o erro seja rápido
    if (msg && !ativos.includes(msg)) for (const [a, b] of msg.seg) if (cores[`${a}-${b}`] === 0) delete cores[`${a}-${b}`] // frase de erro na tela: a mesma parte não fica verde
    this.out = { ativos, cores, verdes, msg, ver: msg || aviso ? null : this.ver, exec: !!this.ep || (this.braco != null && !!sess.cur), aviso }
    return this.out
  }
}
