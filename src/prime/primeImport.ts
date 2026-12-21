/**
 * Importação das cargas registradas pelo aluno no app Prime para os treinos do Manu (gráficos e PDFs).
 *
 * Regras (decididas pelo Emanuel):
 * 1. Semana do ciclo com treino do Manu de mesma letra → só entram as cargas, exercício por exercício
 *    (o treino registrado no Manu manda: nomes, séries e repetições prescritas continuam).
 * 2. Semana sem treino no Manu (fichas quinzenais/mensais repetidas) → cria o treino da semana a partir do
 *    último treino de mesma letra da mesma ficha (mesmas chaves de exercício, para o gráfico ligar as semanas);
 *    ficha nova sem modelo no Manu → monta pelo registro do Prime.
 * 3. Séries feitas a mais no começo (além das prescritas) contam como aquecimento.
 * 4. A nota 1–5 do Prime não vira PSE.
 * 5. Mesma semana + mesma letra feita mais de uma vez: vale o registro mais recente.
 * Idempotente: rodar de novo com os mesmos registros dá o mesmo resultado.
 */
import { cycleStart } from '../domain/cycle'
import type { RepRange, Session, SessionExercise } from '../domain/types'
import { normalizeKey, SEED_PROFILES } from '../engine/exerciseSeed'

// exercícios distintos do catálogo base (chaves soltas criadas ao colar treinos não contam)
const CATALOG = new Set(SEED_PROFILES.map((p) => p.key))

export interface PrimeSet {
  reps: string | null
  load: string | null
}
export interface PrimeExercise {
  name: string
  prescribed?: { sets?: string | null } | null
  sets: PrimeSet[]
}
export interface PrimeLog {
  id: number
  label: string // "A", "B"…
  executed_at: string // ISO com fuso
  plan_id?: string
  exercises: PrimeExercise[]
}

export type ImportOp =
  | { kind: 'fill'; logId: number; session: Session; changed: number }
  | { kind: 'create'; logId: number; session: Session; from: 'modelo' | 'prime'; unresolved: string[] }
  /** a semana já tem no Manu um treino dessa letra com outra ficha: não mistura (o treinador confere) */
  | { kind: 'skip'; logId: number; week: string; label: string; reason: string }

const num = (s: string | null | undefined): number | null => {
  if (s == null) return null
  const v = parseFloat(String(s).replace(',', '.'))
  return Number.isFinite(v) ? v : null
}
/** Carga: 0 no Prime = campo não preenchido. */
const kg = (s: string | null | undefined): number | null => {
  const v = num(s)
  return v != null && v > 0 ? v : null
}

/** Data local (YYYY-MM-DD) do registro, sem converter fuso. */
export const logDate = (l: PrimeLog) => l.executed_at.slice(0, 10)

/** "Treino A" / "A" → "A". */
export const letterOf = (label: string) => {
  const m = label.trim().match(/([A-Z])\s*$/i)
  return (m ? m[1] : label.trim()).toUpperCase()
}

/** Número de séries prescritas: "4x8" → 4, "15/15/12/10/8" → 5, "1x12 + 3x8" → 4. */
export function prescribedCount(p: string | null | undefined): number | null {
  if (!p) return null
  const s = p.trim()
  if (s.includes('+')) {
    const parts = s.split('+').map((t) => prescribedCount(t.trim()))
    return parts.every((n) => n != null) ? parts.reduce((a, n) => a + n!, 0) : null
  }
  const x = s.match(/^(\d+)\s*[x×]/i)
  if (x) return +x[1]
  if (s.includes('/')) return s.split('/').filter((t) => t.trim()).length
  return null
}

/** Total de séries feitas no registro. */
const setCount = (l: PrimeLog) => l.exercises.reduce((a, e) => a + doneSets(e).length, 0)

/** Séries feitas com carga ou reps (descarta linhas vazias). */
const doneSets = (e: PrimeExercise) => e.sets.filter((s) => num(s.reps) != null || num(s.load) != null)

/** Divide as séries feitas em aquecimento (as primeiras, além do prescrito) e válidas. */
export function splitSets(e: PrimeExercise, valid: number): { warm: PrimeSet[]; work: PrimeSet[] } {
  const done = doneSets(e)
  const extra = Math.max(0, done.length - valid)
  return { warm: done.slice(0, extra), work: done.slice(extra) }
}

// palavras que sozinhas não identificam o exercício
const GENERIC = new Set(['rosca', 'remada', 'supino', 'triceps', 'elevacao', 'cadeira', 'agachamento', 'desenvolvimento', 'crucifixo', 'puxada', 'puxador', 'leg', 'banco', 'maquina', 'halteres', 'halter', 'haltere', 'barra', 'polia', 'cabo', 'cross', 'pegada', 'sentado', 'unilateral', 'pela', 'press'])
const words = (n: string) => new Set(normalizeKey(n).split(' ').filter((w) => w.length > 2))
const near = (w: string, B: Set<string>) => B.has(w) || [...B].some((v) => v.slice(0, 5) === w.slice(0, 5) && Math.min(v.length, w.length) >= 5)
/** Semelhança de nomes (0–1) pelas palavras que identificam o exercício. */
export function nameScore(a: string, b: string): number {
  const A = words(a)
  const B = words(b)
  const As = new Set([...A].filter((w) => !GENERIC.has(w)))
  const Bs = new Set([...B].filter((w) => !GENERIC.has(w)))
  if (As.size && Bs.size) {
    let k = 0
    for (const w of As) if (near(w, Bs)) k++
    return k / Math.min(As.size, Bs.size)
  }
  if (!A.size || !B.size) return 0
  let k = 0
  for (const w of A) if (near(w, B)) k++
  return k / Math.max(A.size, B.size)
}

/** chave do Manu para um nome (cache de exercícios); undefined = não reconhecido */
export type Resolver = (name: string) => string | undefined
const none: Resolver = () => undefined

/** Mesmo exercício nos dois apps? (mesma chave pelo cache, ou nome parecido) */
export function sameExercise(p: PrimeExercise, e: SessionExercise, rk: Resolver = none): boolean {
  const a = rk(p.name)
  const b = rk(e.exercise_key) ?? rk(e.display_name)
  if (a && (a === b || a === e.exercise_key)) return true
  if (a && b && CATALOG.has(a) && CATALOG.has(b)) return false // exercícios diferentes do catálogo (voador × voador invertido)
  return nameScore(p.name, e.display_name) >= 0.5
}

/**
 * Liga cada exercício do Prime a um do treino do Manu: pela chave/nome, na ordem. Os que sobram na mesma
 * posição e com séries parecidas também ligam (os apps dão nomes diferentes ao mesmo exercício), mas só
 * conta como mesma ficha se a maioria ligou pelo nome. Devolve o índice no Manu ou -1.
 */
export function alignExercises(prime: PrimeExercise[], manu: SessionExercise[], rk: Resolver = none, byPosition = true): number[] {
  const order = manu.map((_, j) => j).sort((x, y) => manu[x].position - manu[y].position)
  const used = new Set<number>()
  const out = prime.map((p) => {
    const j = order.find((k) => !used.has(k) && sameExercise(p, manu[k], rk))
    if (j == null) return -1
    used.add(j)
    return j
  })
  if (byPosition) out.forEach((j, i) => {
    if (j >= 0) return
    const k = order[i]
    if (k != null && !used.has(k) && Math.abs(doneSets(prime[i]).length - manu[k].valid_sets) <= 1) {
      out[i] = k
      used.add(k)
    }
  })
  return out
}

const sameReps = (r: RepRange): RepRange => ({ ...r })

/** Preenche as cargas de um exercício do Manu com o que o aluno fez no Prime. */
export function fillExercise(e: SessionExercise, p: PrimeExercise): SessionExercise {
  const { warm, work } = splitSets(p, e.valid_sets)
  if (!work.length) return e
  const loads = Array.from({ length: e.valid_sets }, (_, i) => kg(work[i]?.load))
  const kgs = loads.filter((v): v is number => v != null && v > 0)
  return {
    ...e,
    loads,
    load_kg: kgs.length ? Math.max(...kgs) : (e.load_kg ?? null),
    warmup_sets: Math.max(e.warmup_sets, warm.length),
    warmup_detail: warm.length ? warm.map((w) => ({ kg: kg(w.load), reps: { min: num(w.reps) ?? 0, max: num(w.reps) ?? 0 } })) : e.warmup_detail,
    reps: e.reps.map(sameReps),
  }
}

/** Exercício novo a partir do Prime (ficha sem modelo no Manu): séries e reps feitas. */
/** Repetições prescritas série a série: "4x8" → [8,8,8,8]; "15/12/10" → [15,12,10]; "1x12 + 3x8" → [12,8,8,8]. */
export function prescribedReps(s?: string | null): number[] {
  if (!s) return []
  const out: number[] = []
  for (const part of s.split('+')) {
    const t = part.trim().toLowerCase()
    const m = t.match(/^(\d+)\s*x\s*(\d+)/)
    if (m) out.push(...Array(Number(m[1])).fill(Number(m[2])))
    else if (/^\d+(\s*\/\s*\d+)+$/.test(t)) out.push(...t.split('/').map((x) => Number(x.trim())))
  }
  return out
}

export function exerciseFromPrime(p: PrimeExercise, position: number, key: string, id: string): SessionExercise {
  const done = doneSets(p)
  const valid = Math.min(done.length, prescribedCount(p.prescribed?.sets) ?? done.length) || done.length
  const { warm, work } = splitSets(p, valid)
  const loads = work.map((s) => kg(s.load))
  const kgs = loads.filter((v): v is number => v != null && v > 0)
  const pres = prescribedReps(p.prescribed?.sets)
  const junkReps = pres.length > 0 && done.every((s) => (num(s.reps) ?? 0) <= 1) && pres.some((r) => r > 1)
  return {
    id,
    position,
    superset_group: null,
    exercise_key: key,
    display_name: p.name,
    valid_sets: work.length,
    warmup_sets: warm.length,
    heavy_sets: 0,
    reps: work.map((s, i) => {
      // aluno que só preenche a carga deixa "1" em todas as séries: aí valem as reps prescritas
      const r = junkReps ? (pres[warm.length + i] ?? pres[pres.length - 1] ?? 0) : (num(s.reps) ?? 0)
      return { min: r, max: r }
    }),
    load_kg: kgs.length ? Math.max(...kgs) : null,
    loads,
    per_side: false,
    warmup_detail: warm.length ? warm.map((w) => ({ kg: kg(w.load), reps: { min: num(w.reps) ?? 0, max: num(w.reps) ?? 0 } })) : undefined,
    drop_set: false,
  }
}

/** O treino do Manu é da mesma ficha que o registro? (60% dos exercícios feitos ligados pela chave ou nome) */
export function sameFicha(log: PrimeLog, s: Session, rk: Resolver = none): boolean {
  if (!s.exercises.length) return false
  const done = log.exercises.filter((p) => doneSets(p).length)
  if (!done.length) return false
  const al = alignExercises(done, s.exercises, rk)
  const byName = al.filter((j, i) => j >= 0 && sameExercise(done[i], s.exercises[j], rk)).length
  return byName >= Math.ceil(done.length * 0.6)
}

export interface PlanInput {
  studentId: string
  dow: number // dia do ciclo do aluno (0 = domingo)
  sessions: Session[] // treinos do aluno no Manu
  logs: PrimeLog[]
  /** chave do Manu para um nome do Prime (cache de exercícios); undefined = não reconhecido */
  resolveKey: Resolver
  /** id estável (mesma entrada → mesmo id) */
  idFor: (seed: string) => string
  now: string
}

/** Planeja a importação: o que preencher e o que criar. Não grava nada. */
export function planImport(inp: PlanInput): ImportOp[] {
  const ops: ImportOp[] = []
  const live = inp.sessions.filter((s) => !s._deleted)
  // registros com alguma série feita; da mesma semana + letra vale o mais recente (sem letra: cada um conta)
  const byKey = new Map<string, PrimeLog>()
  for (const l of [...inp.logs].filter((l) => l.exercises.some((e) => doneSets(e).length)).sort((a, b) => a.executed_at.localeCompare(b.executed_at))) {
    const wk = cycleStart(logDate(l), inp.dow)
    const k = l.label.trim() ? `${wk}|${letterOf(l.label)}` : `${wk}|~${l.id}`
    const prev = byKey.get(k)
    // salvo mais de uma vez: fica o mais completo (empate: o mais recente)
    if (!prev || setCount(l) >= setCount(prev)) byKey.set(k, l)
  }
  const logs = [...byKey.values()].sort((a, b) => a.executed_at.localeCompare(b.executed_at))
  const created: Session[] = []
  const usedThisRun = new Set<string>() // treino do Manu já ligado a um registro
  for (const log of logs) {
    const wk = cycleStart(logDate(log), inp.dow)
    const letter = log.label.trim() ? letterOf(log.label) : null
    const pool = [...live, ...created]
    const pick = (list: Session[]) => {
      const ok = list.filter((s) => sameFicha(log, s, inp.resolveKey))
      return ok.find((s) => letter && letterOf(s.label) === letter) ?? ok.sort((a, b) => fichaScore(log, b, inp.resolveKey) - fichaScore(log, a, inp.resolveKey))[0]
    }
    const here = pick(pool.filter((s) => s.date === wk && !usedThisRun.has(s.id)))
    if (here) {
      usedThisRun.add(here.id)
      const al = alignExercises(log.exercises, here.exercises, inp.resolveKey)
      const ex = here.exercises.map((e) => ({ ...e }))
      let changed = 0
      al.forEach((j, i) => {
        if (j < 0) return
        const before = JSON.stringify(ex[j].loads ?? null)
        ex[j] = fillExercise(ex[j], log.exercises[i])
        if (JSON.stringify(ex[j].loads ?? null) !== before) changed++
      })
      const session = { ...here, exercises: ex, updated_at: inp.now }
      const ci = created.indexOf(here)
      if (ci >= 0) created[ci] = session
      ops.push({ kind: 'fill', logId: log.id, session, changed })
      continue
    }
    const clash = letter && live.find((s) => s.date === wk && letterOf(s.label) === letter)
    if (clash) {
      ops.push({ kind: 'skip', logId: log.id, week: wk, label: clash.label, reason: 'ficha do Prime diferente da registrada no Manu nesta semana' })
      continue
    }
    // modelo: último treino da mesma ficha antes desta semana (as chaves ligam as semanas no gráfico)
    const model = pick(pool.filter((s) => s.date < wk).sort((a, b) => b.date.localeCompare(a.date)).filter((s, _i, arr) => s.date === arr.find((x) => sameFicha(log, x, inp.resolveKey))?.date))
    const usedLetters = new Set(pool.filter((s) => s.date === wk).map((s) => letterOf(s.label)))
    const free = (c: string | null) => (c && !usedLetters.has(c) ? c : null)
    const newLetter = free(letter) ?? 'ABCDEFGH'.split('').find((c) => !usedLetters.has(c)) ?? 'X'
    // letra do modelo só se estiver livre na semana (senão o id repetiria e um treino apagaria o outro)
    const label = model && free(letterOf(model.label)) ? model.label : `Treino ${newLetter}`
    const sid = inp.idFor(`${inp.studentId}|${wk}|${letterOf(label)}`)
    const unresolved: string[] = []
    const fromPrime = (p: PrimeExercise, position: number) => {
      const key = inp.resolveKey(p.name)
      if (!key) unresolved.push(p.name)
      return exerciseFromPrime(p, position, key ?? normalizeKey(p.name), inp.idFor(`${sid}|${position}`))
    }
    const done = log.exercises.filter((p) => doneSets(p).length)
    const al = model ? alignExercises(done, model.exercises, inp.resolveKey, false) : done.map(() => -1)
    // a ficha da semana é a do Prime (séries e reps feitas); do modelo vêm a chave e o nome do Manu,
    // para o gráfico ligar com as semanas anteriores
    const exercises: SessionExercise[] = done.map((p, i) => {
      const m = al[i] >= 0 ? model!.exercises[al[i]] : undefined
      if (!m) return fromPrime(p, i)
      const e = exerciseFromPrime(p, i, m.exercise_key, inp.idFor(`${sid}|${i}`))
      return { ...e, display_name: m.display_name, per_side: m.per_side, notes: m.notes, superset_group: m.superset_group ?? null }
    })
    const session: Session = {
      id: sid,
      student_id: inp.studentId,
      date: wk,
      label,
      source: 'whatsapp',
      muscle_groups: model?.muscle_groups ?? [],
      raw_text: `Importado do Prime (registro ${log.id}${letter ? '' : ', treino livre'})`,
      planned_microcycle: model?.planned_microcycle ?? null,
      exercises,
      created_at: inp.now,
      updated_at: inp.now,
    }
    created.push(session)
    usedThisRun.add(sid)
    ops.push({ kind: 'create', logId: log.id, session, from: model ? 'modelo' : 'prime', unresolved: [...new Set(unresolved)] })
  }
  return ops
}

/** Quanto o registro se parece com o treino (para escolher entre fichas da mesma semana). */
export function fichaScore(log: PrimeLog, s: Session, rk: Resolver = none): number {
  const al = alignExercises(log.exercises, s.exercises, rk)
  return al.filter((j, i) => j >= 0 && sameExercise(log.exercises[i], s.exercises[j], rk)).length
}

/**
 * Comparação para fichas repetidas (alunos quinzenais/mensais): entre dois treinos de mesma letra, quais
 * exercícios coincidem (mesma chave) e como a carga pico mudou; e quais entraram ou saíram da ficha.
 */
export function compareSameFicha(before: Session, after: Session) {
  const k = (e: SessionExercise) => e.exercise_key
  const prev = new Map(before.exercises.map((e) => [k(e), e]))
  const next = new Map(after.exercises.map((e) => [k(e), e]))
  const common = after.exercises
    .filter((e) => prev.has(k(e)))
    .map((e) => {
      const p = prev.get(k(e))!
      const a = e.load_kg ?? null
      const b = p.load_kg ?? null
      return { key: k(e), name: e.display_name, before: b, after: a, delta: a != null && b != null ? +(a - b).toFixed(2) : null }
    })
  return {
    common,
    added: after.exercises.filter((e) => !prev.has(k(e))).map((e) => e.display_name),
    removed: before.exercises.filter((e) => !next.has(k(e))).map((e) => e.display_name),
    sameFicha: common.length >= Math.ceil(Math.max(before.exercises.length, after.exercises.length) * 0.75),
  }
}
