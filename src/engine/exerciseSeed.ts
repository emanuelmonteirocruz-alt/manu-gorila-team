/**
 * Banco de exercícios offline: vocabulário recorrente do treinador (SEED) + biblioteca ampla
 * (exerciseLibrary). O que ainda faltar é classificado pela IA / heurística e salvo no cache.
 */
import type { ExerciseProfile } from '../domain/types'
import { LIBRARY } from './exerciseLibrary'

export function normalizeKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(com|de|da|do|no|na|o|a)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

type Seed = [name: string, group: string, sub: string, mech: 'multi' | 'mono', impl: 'livre' | 'maq', aliases?: string[], disputed?: boolean]

const SEED: Seed[] = [
  ['Leg45', 'Perna - Quadríceps', 'quadríceps', 'multi', 'maq', ['leg 45', 'leg press 45', 'leg press', 'legpress']],
  ['Hack', 'Perna - Quadríceps', 'quadríceps', 'multi', 'maq', ['hack squat', 'hack machine']],
  ['Agachamento livre', 'Perna - Quadríceps', 'quadríceps', 'multi', 'livre', ['agachamento', 'agachamento barra', 'back squat']],
  ['Agachamento búlgaro', 'Perna - Quadríceps', 'quadríceps', 'multi', 'livre', ['bulgaro', 'búlgaro', 'bulgaro com carga', 'búlgaro com carga', 'bulgaro halteres']],
  ['Smith agachamento', 'Perna - Quadríceps', 'quadríceps', 'multi', 'maq', ['agachamento smith', 'smith']],
  ['Afundo', 'Perna - Quadríceps', 'quadríceps', 'multi', 'livre', ['passada', 'avanço', 'lunge']],
  ['Extensora', 'Perna - Quadríceps', 'quadríceps', 'mono', 'maq', ['cadeira extensora', 'banco extensor', 'cadeira extensor']],
  ['Flexora deitada', 'Perna - Posterior', 'posterior', 'mono', 'maq', ['mesa flexora', 'flexora', 'mesa flexor', 'flexor deitado']],
  ['Flexora sentada', 'Perna - Posterior', 'posterior', 'mono', 'maq', ['cadeira flexora']],
  ['Stiff', 'Perna - Posterior', 'posterior', 'multi', 'livre', ['stiff barra', 'stiff halteres', 'rdl', 'terra romeno']],
  ['Levantamento terra', 'Perna - Posterior', 'posterior', 'multi', 'livre', ['terra', 'deadlift']],
  ['Elevação pélvica', 'Glúteo', 'glúteo', 'multi', 'livre', ['hip thrust', 'elevacao pelvica']],
  ['Abdutora', 'Glúteo', 'glúteo médio', 'mono', 'maq', ['cadeira abdutora']],
  ['Glúteo cabo', 'Glúteo', 'glúteo', 'mono', 'maq', ['coice cabo', 'kickback cabo', 'gluteo polia']],
  ['Panturrilha em pé', 'Panturrilha', 'gastrocnêmio', 'mono', 'maq', ['panturrilha', 'gemeos']],
  ['Supino reto', 'Peito', 'peitoral', 'multi', 'livre', ['supino', 'supino barra']],
  ['Supino halteres', 'Peito', 'peitoral', 'multi', 'livre', ['supino reto halteres']],
  ['Supino inclinado halteres', 'Peito', 'peitoral superior', 'multi', 'livre', ['supino inclinado']],
  ['Crucifixo', 'Peito', 'peitoral', 'mono', 'livre', ['crucifixo halteres']],
  ['Peck deck', 'Peito', 'peitoral', 'mono', 'maq', ['voador', 'fly maquina']],
  ['Cross over', 'Peito', 'peitoral', 'mono', 'maq', ['crossover', 'cross'], true],
  ['Pulley frente', 'Costas', 'dorsal', 'multi', 'maq', ['puxada frente', 'pulley', 'puxada alta']],
  ['Remada baixa', 'Costas', 'dorsal', 'multi', 'maq', ['remada sentada', 'remada triangulo']],
  ['Remada curvada', 'Costas', 'dorsal', 'multi', 'livre', ['remada barra']],
  ['Remada unilateral', 'Costas', 'dorsal', 'multi', 'livre', ['serrote', 'remada halter']],
  ['Pullover polia', 'Costas', 'dorsal', 'mono', 'maq', ['pulldown', 'pullover']],
  ['Barra fixa', 'Costas', 'dorsal', 'multi', 'livre', ['barra', 'pull up']],
  ['Desenvolvimento', 'Ombro', 'deltoide anterior', 'multi', 'livre', ['desenvolvimento halteres', 'desenvolvimento com halteres']],
  ['Desenvolvimento máquina', 'Ombro', 'deltoide anterior', 'multi', 'maq', []],
  ['Elevação lateral', 'Ombro', 'deltoide lateral', 'mono', 'livre', ['elevacao lateral', 'lateral halteres']],
  ['Elevação lateral cabo', 'Ombro', 'deltoide lateral', 'mono', 'maq', ['lateral polia', 'lateral cabo']],
  ['Crucifixo inverso', 'Ombro', 'deltoide posterior', 'mono', 'maq', ['peck deck inverso', 'voador inverso', 'voador invertido', 'peck deck invertido']],
  ['Rosca direta', 'Bíceps', 'bíceps', 'mono', 'livre', ['rosca barra', 'rosca']],
  ['Rosca alternada', 'Bíceps', 'bíceps', 'mono', 'livre', []],
  ['Rosca martelo', 'Bíceps', 'braquial', 'mono', 'livre', ['martelo']],
  ['Rosca Scott', 'Bíceps', 'bíceps', 'mono', 'maq', ['scott']],
  ['Tríceps corda', 'Tríceps', 'tríceps', 'mono', 'maq', ['triceps corda', 'corda']],
  ['Tríceps pulley', 'Tríceps', 'tríceps', 'mono', 'maq', ['triceps barra', 'triceps polia']],
  ['Tríceps francês', 'Tríceps', 'tríceps cabeça longa', 'mono', 'livre', ['frances', 'triceps testa', 'testa']],
  // uma paralela só (livre, assistida, para peito, para tríceps): conta peito e tríceps inteiros (decisão do Emanuel)
  ['Paralelas', 'Peito', 'peitoral inferior', 'multi', 'livre', ['paralela', 'mergulho', 'dips', 'mergulho paralela', 'paralelas para peito', 'paralela para peito', 'paralelas para triceps', 'paralela para triceps', 'paralelas livre', 'paralela livre', 'paralelas assistida', 'paralela assistida', 'paralela graviton', 'mergulho assistido', 'mergulho peito', 'dips peito', 'paralela inclinada']],
  ['Abdominal', 'Abdômen', 'reto abdominal', 'mono', 'livre', ['abdominal supra', 'crunch']],
  ['Prancha', 'Abdômen', 'core', 'mono', 'livre', []],
]

const toProfile = ([name, group, sub, mech, impl, aliases = [], disputed = false]: Seed): ExerciseProfile => ({
  key: normalizeKey(name),
  name,
  aliases: aliases.map(normalizeKey),
  muscle_group: group,
  sub_region: sub,
  mechanic: mech === 'multi' ? 'multiarticular' : 'monoarticular',
  implement: impl === 'livre' ? 'livre' : 'maquina_cabo',
  disputed,
  source: 'seed',
})

/** Semente + biblioteca, sem chaves repetidas (a semente do treinador vence). */
export const SEED_PROFILES: ExerciseProfile[] = (() => {
  const seen = new Set<string>()
  const out: ExerciseProfile[] = []
  for (const s of [...SEED, ...LIBRARY.map((l): Seed => [l[0], l[1], l[2], l[3], l[4], l[5] ?? []])]) {
    const p = toProfile(s)
    if (seen.has(p.key)) continue
    seen.add(p.key)
    // apelido igual à chave de outro exercício confundiria a busca: fica só no dono da chave
    out.push(p)
  }
  const keys = new Set(out.map((p) => p.key))
  for (const p of out) p.aliases = [...new Set(p.aliases)].filter((a) => a !== p.key && !keys.has(a))
  return out
})()

/** Versão do banco: quando muda, aparelhos já instalados recebem os exercícios novos. */
export const SEED_VERSION = 8

/** Heurística offline usada só quando IA indisponível (marcada como 'heuristic' para revisão). */
export function heuristicProfile(name: string, activeGroups: string[]): ExerciseProfile {
  const k = normalizeKey(name)
  const machine = /maquina|polia|cabo|cross|pulley|smith|cadeira|mesa|leg|hack|peck|voador|articulad|graviton|pendul|aparelho/.test(k)
  const multi = /supino|agach|leg|hack|remada|puxada|pulley|desenvolv|terra|stiff|afundo|passada|barra fixa|paralela|mergulho|flexao bra|elevacao pelvica|hip|thrust|step|subida|burpee|thruster|clean|snatch|swing|press\b|push|pull up|chin/.test(k)
  // o MOVIMENTO decide o músculo (primeiro que bater); "cross/polia/cabo" só indica o equipamento
  const guess: [RegExp, string][] = [
    [/(voador|peck|crucifixo|fly|cross)\w* (invertid|invers)|face pull|posterior de ombro/, 'Ombro'],
    [/rosca|biceps|martelo|antebraco|punho/, 'Bíceps'],
    [/triceps|frances|testa|corda|coice tri|kickback/, 'Tríceps'],
    [/remada|puxada|pulley|pulldown|dorsal|costas|barra fixa|pull up|chin|lombar|hiperext|superman|serrote/, 'Costas'],
    [/desenvolv|\blateral|frontal|ombro|deltoide|militar|arnold|encolh|trapezio|rotacao/, 'Ombro'],
    [/flexora|flexor|stiff|terra|posterior|nordic|good morning|isquio/, 'Perna - Posterior'],
    [/\badut|\baduc/, 'Adutores'],
    [/gluteo|pelvica|thrust|abdut|coice|ponte|quatro apoios|swing/, 'Glúteo'],
    [/panturr|gemeo|soleo|tibial/, 'Panturrilha'],
    [/agach|squat|leg|hack|extensora|extensor|afundo|passada|avanco|lunge|bulgaro|quadri|step|subida|sissy|pistol|salto/, 'Perna - Quadríceps'],
    [/supino|crucifixo|peck|voador|peito|peitoral|fly|flexao bra|push up|apoio|cross/, 'Peito'],
    [/paralela|mergulho/, 'Tríceps'],
    [/abdom|prancha|crunch|infra|obliq|core|canivete|remador|russian|twist|escalador/, 'Abdômen'],
  ]
  const hit = guess.find(([re]) => re.test(k))
  const group = hit?.[1] ?? activeGroups[0] ?? 'Indefinido'
  return {
    key: k,
    name: name.trim().replace(/^\p{L}/u, (c) => c.toUpperCase()),
    aliases: [],
    muscle_group: group,
    sub_region: undefined,
    mechanic: multi ? 'multiarticular' : 'monoarticular',
    implement: machine ? 'maquina_cabo' : 'livre',
    disputed: /cross/.test(k),
    source: 'heuristic',
  }
}

/**
 * SÉRIES FRACIONADAS (decisão do Emanuel, opção A): músculo principal = 1 série; cada sinergista = 0,5.
 * Base: Pelland et al. 2024 (meta-regressão de dose-resposta): contar a série indireta como 0,5 explicou
 * melhor a hipertrofia do que 0 ou 1. Sinergista = músculo que faz a mesma ação articular no movimento.
 * Exceções vêm de estudos de hipertrofia (não de EMG: amplitude de EMG não prevê crescimento — Vigotsky 2018/2022).
 * Isolados (extensora, flexora, rosca, tríceps, elevação lateral, crucifixo, panturrilha, abdômen) contam só o principal.
 */
const Q = 'Perna - Quadríceps', P = 'Perna - Posterior', G = 'Glúteo', AD = 'Adutores'
const PELLAND = 'Pelland et al. 2024: sinergista = 0,5 série'
interface ShareRule { re: RegExp; primaries: string[]; synergists: string[]; full?: string[]; except?: RegExp; source: string }
/** Paralela que não é paralela: no banco, elevação de joelhos/abdominal na paralela. */
export const DIPS_NOT = /banco|bench|joelho|infra|capitao|elevacao|abdom/
export const isDips = (key: string) => /(paralela|mergulho|dips)/.test(key) && !DIPS_NOT.test(key)
const RULES: ShareRule[] = [
  // agachar / empurrar com a perna: glúteo e adutores cresceram, posterior não (Kubo 2019; Maeo 2023 no leg press)
  { re: /(sumo|afastad|pes abertos|base larga|leg|hack|agach|squat|belt|pendul)/, primaries: [Q, G], synergists: [Q, G, AD], except: /bulgaro|afundo|passada|avanco|lunge|step|subida|pistol|extens|abdu|adut|sissy/, source: `${PELLAND} · Kubo 2019, Maeo 2023: glúteo e adutores crescem; posterior de coxa não` },
  // búlgaro (decisão do Emanuel): quadríceps e glúteo inteiros, adutores 0,5
  { re: /bulgaro/, primaries: [Q, G], synergists: [Q, G, AD], full: [Q, G], source: 'Decisão do Emanuel: quadríceps 1 · glúteo 1 · adutores 0,5' },
  // afundo, passada, avanço, subida (decisão do Emanuel): quadríceps 1, glúteo 0,5, adutores 0,5
  { re: /(afundo|passada|avanco|lunge|step|subida|pistol)/, primaries: [Q, G], synergists: [Q, G, AD], source: `${PELLAND} · decisão do Emanuel: glúteo 0,5 · adutores 0,5` },
  // levantamento terra (convencional, sumô, trap bar, halteres): extensão de quadril e de joelho + eretores da coluna
  // (revisão sistemática de EMG: eretores e quadríceps mais ativos que glúteo e posterior — Martín-Fuentes 2020)
  { re: /(terra|trap bar|deadlift)/, primaries: [P, G, 'Costas'], synergists: [P, G, Q, 'Costas'], except: /romeno|stiff|rdl|flexor|flexora/, source: `${PELLAND} · glúteo, quadríceps e lombar (eretores) 0,5 — Martín-Fuentes 2020` },
  // dobradiça de quadril com joelho quase estendido (stiff, RDL, good morning): glúteo
  { re: /(stiff|good morning|rdl|romeno)/, primaries: [P, G], synergists: [P, G], except: /flexor|flexora/, source: `${PELLAND} · extensão de quadril (glúteo e posterior)` },
  // empurrar horizontal (supino, flexões, supino fechado/diamante): os três trabalham; o principal é o do cadastro
  { re: /(supino|flexao|push up|\bapoio\b|chest press|press peito)/, primaries: ['Peito', 'Tríceps'], synergists: ['Peito', 'Tríceps', 'Ombro'], except: /nordica|punho|flexora/, source: `${PELLAND} · peito, tríceps e ombro anterior` },
  // paralelas: EXCEÇÃO decidida pelo Emanuel — peito e tríceps contam inteiros (os dois são motores principais
  // na paralela: EMG da paralela até a fadiga, 2022); ombro anterior = 0,5. No banco: só tríceps
  { re: /(paralela|mergulho|dips)/, primaries: ['Peito', 'Tríceps'], synergists: ['Peito', 'Tríceps', 'Ombro'], full: ['Peito', 'Tríceps'], except: DIPS_NOT, source: 'Exceção (decisão do Emanuel): peito e tríceps inteiros · ombro anterior 0,5 (Pelland 2024)' },
  // empurrar vertical: tríceps
  { re: /(desenvolv|militar|arnold|landmine|press ombro)/, primaries: ['Ombro'], synergists: ['Tríceps'], source: `${PELLAND} · extensão do cotovelo` },
  // remada (puxar na horizontal): bíceps e deltoide posterior (decisão do Emanuel)
  { re: /(remada|serrote)/, primaries: ['Costas'], synergists: ['Bíceps', 'Ombro'], except: /tricep|biceps|rosca|remada alta/, source: `${PELLAND} · bíceps e deltoide posterior` },
  // puxada / barra fixa (puxar na vertical): bíceps (flexão do cotovelo)
  { re: /(puxada|pulley|barra fixa|pull up|chin)/, primaries: ['Costas'], synergists: ['Bíceps'], except: /tricep|biceps|rosca|bracos estendidos|pulldown|pullover/, source: `${PELLAND} · flexão do cotovelo` },
  // pullover com halter: peito e grande dorsal (decisão do Emanuel)
  { re: /pullover/, primaries: ['Peito'], synergists: ['Costas'], source: `${PELLAND} · grande dorsal (extensão do ombro)` },
]

const ruleFor = (k: string, primary: string) => RULES.find((r) => r.primaries.includes(primary) && r.re.test(k) && !r.except?.test(k))

/** Músculos que contam a série inteira (paralelas: peito e tríceps). */
export function dualPrimary(name: string, primary: string): string[] {
  const r = ruleFor(normalizeKey(name), primary)
  return r?.full ? [...new Set([primary, ...r.full])] : [primary]
}

/** Distribuição de uma série entre músculos: principal = 1, sinergistas = 0,5 (sem repetir o principal). */
export function muscleShares(name: string, primary: string): { group: string; share: number }[] {
  const r = ruleFor(normalizeKey(name), primary)
  return [{ group: primary, share: 1 }, ...(r?.synergists ?? []).filter((g) => g !== primary).map((g) => ({ group: g, share: r?.full?.includes(g) ? 1 : 0.5 }))]
}

/** Para a tela de exercícios: os músculos com o peso e a fonte da regra. */
export function sharesWithSource(name: string, primary: string): { shares: { group: string; share: number }[]; source: string } {
  const r = ruleFor(normalizeKey(name), primary)
  return { shares: muscleShares(name, primary), source: r?.source ?? 'Isolado: conta só o músculo principal' }
}
