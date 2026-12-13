/**
 * Repositório de alto nível — junta banco local + motor de cálculo.
 */
import { db, getKV, LOCAL_TRAINER_ID, nowISO, save, softDelete, stableId, uid } from './db'
import { nextMonthSameDay, paidUpdate } from '../domain/plan'
import { PAYMENTS_START, paymentKey, type Payment } from '../domain/payments'
import type { Anamnese, CardioEntry, NutritionEntry, ExerciseProfile, Session, SessionExercise, SleepQuality, Student, WeekContext } from '../domain/types'
import { bestOf, type Best } from '../domain/insights'
import { isHybridKind } from '../engine/hybrid'
import { aggregateSessions, setDayHybrid, setSessionDuration, setStudentWeight, weightOf, addDays, toISODate, computeHourlyRate, weekStart, weekVerdict } from '../engine/metrics'
import { resolveProfiles } from '../engine/classifier'
import type { ParsedExerciseLine } from '../engine/prescription'
import type { ParsedWeek } from '../parser/whatsapp'
import type { KeyLift, WeekPoint } from '../pdf/templates'
import { normalizeKey } from '../engine/exerciseSeed'
import { titleCase, topSetText } from '../ui/format'
import { rememberCycleDow, resolveCycleDow } from '../domain/cycle'

export function newStudent(partial: Partial<Student> = {}): Student {
  return {
    id: uid(), trainer_id: LOCAL_TRAINER_ID, full_name: '', sex: 'F', modality: 'online', hourly_rate_manual: false,
    payment_status: 'em_dia', archived: false, created_at: nowISO(), updated_at: nowISO(), ...partial,
  }
}

export async function saveStudent(s: Student) {
  const hr = s.modality === 'online' ? null : s.hourly_rate_manual ? s.hourly_rate : computeHourlyRate(s.plan_value, s.weekly_frequency)
  const due_day = s.due_date ? Number(s.due_date.slice(8, 10)) : s.due_day
  return save(db.students, { ...s, full_name: titleCase(s.full_name), hourly_rate: hr ?? null, due_day })
}

/** Exclui um treino (e a PSE dele). Vai para a nuvem como exclusão e some de todos os aparelhos e relatórios. */
export async function deleteSession(sessionId: string) {
  for (const r of await db.ratings.where('session_id').equals(sessionId).toArray()) await softDelete(db.ratings, r.id)
  await softDelete(db.sessions, sessionId)
  try { localStorage.removeItem(`mgt_inperson_drafts_${sessionId}`) } catch { /* sem armazenamento */ }
}

/** Exclui o aluno e todo o histórico dele (sessões, avaliações, check-ins, contexto semanal). */
export async function deleteStudent(studentId: string) {
  const sessions = await db.sessions.where('student_id').equals(studentId).toArray()
  const sessionIds = sessions.map((x) => x.id)
  await db.transaction('rw', [db.students, db.sessions, db.ratings, db.checkins, db.weekContexts, db.anamneses, db.cardio, db.nutrition], async () => {
    for (const r of await db.ratings.where('session_id').anyOf(sessionIds).toArray()) await softDelete(db.ratings, r.id)
    for (const x of sessions) await softDelete(db.sessions, x.id)
    for (const c of await db.checkins.where('student_id').equals(studentId).toArray()) await softDelete(db.checkins, c.id)
    for (const w of await db.weekContexts.where('student_id').equals(studentId).toArray()) await softDelete(db.weekContexts, w.id)
    for (const an of await db.anamneses.where('student_id').equals(studentId).toArray()) await softDelete(db.anamneses, an.id)
    for (const c of await db.cardio.where('student_id').equals(studentId).toArray()) await softDelete(db.cardio, c.id)
    for (const nu of await db.nutrition.where('student_id').equals(studentId).toArray()) await softDelete(db.nutrition, nu.id)
    await softDelete(db.students, studentId)
  })
}

export async function profileLookup(): Promise<(key: string) => ExerciseProfile | undefined> {
  await loadWeights()
  const all = await db.exerciseCache.toArray()
  const byKey = new Map(all.map((p) => [p.key, p]))
  const byAlias = new Map(all.flatMap((p) => p.aliases.map((a) => [a, p] as const)))
  return (k: string) => byKey.get(k) ?? byKey.get(normalizeKey(k)) ?? byAlias.get(normalizeKey(k))
}

/** "Pagou": registra o pagamento (data e valor, para o Fechamento) e joga o vencimento para o mês seguinte. */
export async function registerPayment(s: Student, today = toISODate(new Date())): Promise<Student> {
  const due = s.due_date ?? today
  const id = await stableId(`${s.id}:pago:${due}`)
  await save(db.followups, { id, student_id: s.id, key: paymentKey(due, today, s.plan_value ?? 0), created_at: nowISO(), updated_at: nowISO(), _deleted: 0 })
  const upd = { ...s, ...paidUpdate(s, today) }
  await saveStudent(upd)
  return upd
}

/**
 * Fechamento: marcar que o aluno pagou numa data e valor. Se o vencimento é até o fim daquele mês (ou está
 * pendente/atrasado), dá baixa como o "Pagou" (vencimento vai para o mês seguinte); se o vencimento já está
 * mais à frente, só registra o pagamento (corrige quem pagou antes de existir o registro).
 */
export async function markPaidOn(s: Student, paidOn: string, value: number): Promise<void> {
  const monthEnd = `${paidOn.slice(0, 7)}-31`
  const advance = !s.due_date || s.due_date <= monthEnd || s.payment_status !== 'em_dia'
  const due = advance ? s.due_date ?? paidOn : paidOn
  const id = await stableId(`${s.id}:pago:${due}`)
  await save(db.followups, { id, student_id: s.id, key: paymentKey(due, paidOn, value), created_at: nowISO(), updated_at: nowISO(), _deleted: 0 })
  if (advance) await saveStudent({ ...s, ...paidUpdate(s, paidOn) })
}

/** Ficha ("Último pagamento"): só registra o pagamento no Fechamento, sem mexer no vencimento (a ficha já mexeu). */
export async function recordPayment(s: Student, paidOn: string, value: number): Promise<void> {
  if (paidOn < PAYMENTS_START || !value) return
  const id = await stableId(`${s.id}:pago:${paidOn}`)
  await save(db.followups, { id, student_id: s.id, key: paymentKey(paidOn, paidOn, value), created_at: nowISO(), updated_at: nowISO(), _deleted: 0 })
}

/** Desfaz um pagamento registrado; se ele tinha empurrado o vencimento, o vencimento volta. */
export async function undoPayment(s: Student, p: Payment, today = toISODate(new Date())): Promise<void> {
  await softDelete(db.followups, p.id)
  if (s.due_date && s.due_date === nextMonthSameDay(p.due)) await saveStudent({ ...s, due_date: p.due, payment_status: p.due < today ? 'atrasado' : 'pendente' })
}

/**
 * Juntar cadastros: o aluno da consultoria que também tinha um cadastro no Presencial. Os treinos, o sono do
 * dia e os cardios passam para o aluno da consultoria (aparecem em "Atendimentos presenciais") e o cadastro
 * duplicado fica inativo (fora das listas e do Fechamento; pode ser excluído depois).
 */
export async function mergeIntoStudent(from: Student, to: Student): Promise<number> {
  const sessions = (await db.sessions.where('student_id').equals(from.id).toArray()).filter((x) => !x._deleted)
  for (const x of sessions) await save(db.sessions, { ...x, student_id: to.id, source: 'presencial' as const })
  for (const c of (await db.checkins.where('student_id').equals(from.id).toArray()).filter((x) => !x._deleted)) await save(db.checkins, { ...c, student_id: to.id })
  for (const c of (await db.cardio.where('student_id').equals(from.id).toArray()).filter((x) => !x._deleted)) await save(db.cardio, { ...c, student_id: to.id })
  await saveStudent({ ...from, archived: true })
  return sessions.length
}

/**
 * Dia da semana em que começa o ciclo do aluno da consultoria (0 domingo … 6 sábado): o da ficha ou o do
 * 1º treino colado. null = ainda sem treino colado. Presencial: sempre segunda.
 */
export async function studentCycle(student: Pick<Student, 'id' | 'modality'>): Promise<number | null> {
  if (student.modality !== 'online') return 1
  const pasted = (await db.sessions.where('student_id').equals(student.id).toArray()).filter((x) => !x._deleted && x.source === 'whatsapp').map((x) => x.date)
  const keys = (await db.followups.where('student_id').equals(student.id).toArray()).filter((f) => !f._deleted && f.key.startsWith('ciclo:'))
  const dow = resolveCycleDow(pasted, keys)
  rememberCycleDow(student.id, dow)
  return dow
}

/** Ciclo do aluno para agrupar semanas (sem ciclo ainda: segunda). */
export async function cycleDow(student: Pick<Student, 'id' | 'modality'>): Promise<number> {
  return (await studentCycle(student)) ?? 1
}

/** Muda o dia do ciclo na ficha (a data escolhida passa a ser um início de ciclo). Os treinos já colados ficam nas datas deles. */
export async function setStudentCycle(studentId: string, date: string) {
  for (const f of await db.followups.where('student_id').equals(studentId).toArray()) if (!f._deleted && f.key.startsWith('ciclo:') && f.key !== `ciclo:${date}`) await softDelete(db.followups, f.id)
  const key = `ciclo:${date}`
  const id = await stableId(`${studentId}:${key}`)
  const has = await db.followups.get(id)
  await save(db.followups, { id, student_id: studentId, key, created_at: has?.created_at ?? nowISO(), updated_at: nowISO(), _deleted: 0 })
  rememberCycleDow(studentId, new Date(date + 'T12:00:00').getDay())
}

/** Semanas (inícios do ciclo) marcadas como "não executou": ficam fora de comparações, volume e PDFs. */
export async function skippedWeeks(studentId: string): Promise<Set<string>> {
  const rows = await db.followups.where('student_id').equals(studentId).toArray()
  return new Set(rows.filter((f) => !f._deleted && f.key.startsWith('skip:')).map((f) => f.key.slice(5)))
}

/** Marca/desmarca "não executou" na semana (sincroniza entre aparelhos). */
export async function setWeekSkipped(studentId: string, week: string, on: boolean) {
  const key = `skip:${week}`
  const id = await stableId(`${studentId}:${key}`)
  const has = await db.followups.get(id)
  if (on) return save(db.followups, { id, student_id: studentId, key, created_at: has?.created_at ?? nowISO(), updated_at: nowISO(), _deleted: 0 })
  if (has && !has._deleted) await softDelete(db.followups, id)
}

/**
 * Sessões ativas do aluno, respeitando "Novo Aluno (Zerar Base)".
 * Semanas marcadas "não executou" ficam de fora (menos com `withSkipped`, para a lista de treinos).
 */
export async function studentSessions(student: Student, from?: string, to?: string, opts: { withSkipped?: boolean; inPerson?: 'only' | 'include' } = {}): Promise<Session[]> {
  let list = await db.sessions.where('student_id').equals(student.id).toArray()
  list = list.filter((s) => !s._deleted)
  // aluno da consultoria com atendimento presencial avulso: esses treinos ficam fora das semanas da consultoria
  // (relatórios, comparações, ciclo) e aparecem só em "Atendimentos presenciais"
  if (opts.inPerson === 'only') list = list.filter((s) => s.source === 'presencial')
  else if (student.modality === 'online' && opts.inPerson !== 'include') list = list.filter((s) => s.source !== 'presencial')
  const dow = await cycleDow(student)
  if (!opts.withSkipped) {
    const skip = await skippedWeeks(student.id)
    if (skip.size) list = list.filter((s) => !skip.has(weekStart(s.date, dow)))
  }
  if (student.timeline_reset_at) list = list.filter((s) => s.created_at >= student.timeline_reset_at!)
  if (from) list = list.filter((s) => s.date >= from)
  if (to) list = list.filter((s) => s.date <= to)
  setStudentWeight(student.id, student.weight_kg ?? (await studentWeight(student)))
  await loadHybrids(student.id)
  // duração real dos treinos presenciais (início → PSE salva) para as calorias
  const pres = list.filter((s) => s.source === 'presencial')
  if (pres.length) {
    const rs = await db.ratings.where('session_id').anyOf(pres.map((s) => s.id)).toArray()
    for (const s of pres) {
      const r = rs.filter((x) => x.session_id === s.id && !x._deleted && x.reported_by === 'trainer').sort((a, b) => a.created_at.localeCompare(b.created_at))[0]
      setSessionDuration(s.id, r ? (new Date(r.created_at).getTime() - new Date(s.created_at).getTime()) / 60000 : null)
    }
  }
  return list.sort((a, b) => (a.date + a.label).localeCompare(b.date + b.label))
}

export async function getWeekContext(studentId: string, week: string): Promise<WeekContext | undefined> {
  return db.weekContexts.where('[student_id+week_start]').equals([studentId, week]).first()
}

export async function upsertWeekContext(studentId: string, week: string, patch: Partial<WeekContext>) {
  const cur = await getWeekContext(studentId, week)
  const base: WeekContext = cur ?? { id: uid(), student_id: studentId, week_start: week, menstrual: false, diet: 'manutencao', updated_at: nowISO() }
  // herda fase da dieta da semana anterior quando a semana é nova
  if (!cur && !patch.diet) {
    const prev = await getWeekContext(studentId, addDays(week, -7))
    if (prev) base.diet = prev.diet
  }
  return save(db.weekContexts, { ...base, ...patch })
}

export async function weekPoints(student: Student, weeks: string[], executedTotal?: number | null): Promise<WeekPoint[]> {
  const lookup = await profileLookup()
  const ratings = await db.ratings.toArray()
  const checkins = await db.checkins.where('student_id').equals(student.id).toArray()
  const out: WeekPoint[] = []
  const { consultDays, expandWeek, adjustToExecuted } = await import('./reportData')
  const days = await consultDays(student) // consultoria: ABCDA conta o A duas vezes
  const perWeek = new Map<string, Session[]>()
  for (const w of weeks) perWeek.set(w, expandWeek(await studentSessions(student, w, addDays(w, 6)), days))
  // treinos executados no mês (informado pelo treinador): ajusta o total, semana a semana
  if (executedTotal != null) {
    const all = adjustToExecuted([...perWeek.values()].flat(), executedTotal)
    const ids = new Set(all.map((x) => x.id))
    const extra = all.filter((x) => x.id.includes('#exec'))
    for (const w of weeks) perWeek.set(w, perWeek.get(w)!.filter((x) => ids.has(x.id)))
    const dow = await cycleDow(student)
    for (const x of extra) { const w = weekStart(x.date, dow); perWeek.set(w, [...(perWeek.get(w) ?? []), x]) }
  }
  // a fase de cada semana é sempre contra a semana imediatamente anterior a ela no calendário
  // (assim 23/11 tem a mesma fase em qualquer comparação ou PDF)
  // (se ela não foi colada, a última semana com treino nas 4 anteriores)
  const prevOf = async (w: string) => {
    for (let k = 1; k <= 4; k++) {
      const pw = addDays(w, -7 * k)
      const ss = perWeek.get(pw) ?? expandWeek(await studentSessions(student, pw, addDays(pw, 6)), days)
      if (ss.length) return aggregateSessions(ss, lookup, ratings)
    }
    return null
  }
  for (const w of weeks) {
    const sessions = perWeek.get(w) ?? []
    const agg = aggregateSessions(sessions, lookup, ratings)
    const ctx = await getWeekContext(student.id, w)
    const verdict = weekVerdict(agg, await prevOf(w), student.sex === 'F' ? ctx : ctx && { ...ctx, menstrual: false })
    const sleep = { bem: 0, mal: 0, irregular: 0 }
    for (const c of checkins) if (!c._deleted && c.date >= w && c.date <= addDays(w, 6)) sleep[c.sleep]++
    out.push({ week: w, firstDate: sessions[0]?.date, agg, verdict, ctx, sleep })
  }
  return out
}

export function lastNWeeks(n: number, ref: Date | string = new Date(), dow = 1): string[] {
  // data local (toISOString usa UTC e podia pular de semana perto da meia-noite)
  const cur = weekStart(typeof ref === 'string' ? ref : toISODate(ref), dow)
  return Array.from({ length: n }, (_, i) => addDays(cur, -7 * (n - 1 - i)))
}

export function weeksBetween(from: string, to: string, dow = 1): string[] {
  const out: string[] = []
  for (let w = weekStart(from, dow); w <= to; w = addDays(w, 7)) out.push(w)
  return out
}

/** Converte linhas parseadas em SessionExercise (bi-set => um registro por exercício com o mesmo grupo). */
export async function linesToExercises(lines: ParsedExerciseLine[], activeGroups: string[], transcript?: string): Promise<SessionExercise[]> {
  const names = [...new Set(lines.flatMap((l) => l.names))]
  const profiles = await resolveProfiles(names, activeGroups, transcript)
  const out: SessionExercise[] = []
  let ss = 0
  lines.forEach((l) => {
    const group = l.names.length > 1 ? ++ss : null
    for (const n of l.names) {
      const p = profiles.get(n)!
      out.push({
        id: uid(), position: out.length, superset_group: group, exercise_key: p.key, display_name: n,
        valid_sets: l.validSets, warmup_sets: l.warmupSets, heavy_sets: l.heavySets, reps: l.reps,
        load_kg: l.loadKg, drop_set: l.dropSet, notes: l.notes || undefined,
      })
    }
  })
  return out
}

/** Treinos colados do WhatsApp já salvos nessas semanas (serão substituídos ao salvar de novo). */
export async function whatsappInWeeks(student: Student, weeks: string[]): Promise<Session[]> {
  const out: Session[] = []
  for (const wk of weeks) out.push(...(await studentSessions(student, wk, addDays(wk, 6), { withSkipped: true })).filter((s) => s.source === 'whatsapp'))
  return out
}

export async function importWhatsApp(student: Student, weeks: ParsedWeek[], replace = false): Promise<number> {
  let n = 0
  // 1º treino colado do aluno: o dia dele vira o início do ciclo (fica gravado; corrigir ou apagar semanas não muda a contagem)
  if (student.modality === 'online' && weeks.length && (await studentCycle(student)) == null) await setStudentCycle(student.id, [...weeks].sort((a, b) => a.week.localeCompare(b.week))[0].week)
  if (replace) for (const old of await whatsappInWeeks(student, weeks.map((w) => w.week))) await softDelete(db.sessions, old.id)
  for (const w of weeks) {
    for (const t of w.trainings) {
      const exercises = await linesToExercises(t.exercises, [])
      await save(db.sessions, {
        id: uid(), student_id: student.id, date: t.date, label: t.label, source: 'whatsapp', muscle_groups: [],
        raw_text: t.rawText, exercises, created_at: nowISO(), updated_at: nowISO(),
      })
      n++
    }
  }
  return n
}

export async function resetTimeline(student: Student) {
  return save(db.students, { ...student, timeline_reset_at: nowISO() })
}

export async function getCheckin(studentId: string, date: string) {
  return db.checkins.where('[student_id+date]').equals([studentId, date]).filter((c) => c.reported_by === 'trainer' && !c._deleted).first()
}

export async function clearCheckin(studentId: string, date: string) {
  const c = await getCheckin(studentId, date)
  if (c) await softDelete(db.checkins, c.id)
}

export async function saveCheckin(studentId: string, date: string, sleep: SleepQuality) {
  const existing = await db.checkins.where('[student_id+date]').equals([studentId, date]).filter((c) => c.reported_by === 'trainer').first()
  return save(db.checkins, { id: existing?.id ?? uid(), student_id: studentId, date, sleep, reported_by: 'trainer', updated_at: nowISO(), _deleted: 0 })
}

export async function saveRating(sessionId: string, pse: number) {
  const existing = await db.ratings.where('session_id').equals(sessionId).filter((r) => r.reported_by === 'trainer').first()
  return save(db.ratings, { id: existing?.id ?? uid(), session_id: sessionId, pse, reported_by: 'trainer', created_at: existing?.created_at ?? nowISO(), updated_at: nowISO() })
}

/** Exercícios-chave do mês: os com carga registrada em mais sessões. */
export async function keyLifts(student: Student, from: string, to: string): Promise<KeyLift[]> {
  const sessions = await studentSessions(student, from, to)
  const map = new Map<string, KeyLift>()
  for (const s of sessions) {
    for (const ex of s.exercises) {
      if (!ex.load_kg) continue
      const k = ex.exercise_key
      const l = map.get(k) ?? { name: ex.display_name, points: [], perSide: !!ex.per_side }
      const sameDay = l.points.find((p) => p.date === s.date)
      if (sameDay) sameDay.kg = Math.max(sameDay.kg, ex.load_kg)
      else l.points.push({ date: s.date, kg: ex.load_kg })
      map.set(k, l)
    }
  }
  return [...map.values()].filter((l) => l.points.length >= 1).sort((a, b) => b.points.length - a.points.length)
}

/**
 * Melhor carga anterior de cada exercício do aluno (antes da data / sessão informada).
 * Usado para marcar RECORDE PESSOAL no relatório do treino do dia.
 */
export async function previousBests(studentId: string, session: Session): Promise<Record<string, number>> {
  const all = await db.sessions.where('student_id').equals(studentId).toArray()
  const best: Record<string, number> = {}
  for (const s of all) {
    if (s._deleted || s.id === session.id) continue
    if (s.date > session.date || (s.date === session.date && s.created_at >= session.created_at)) continue
    for (const e of s.exercises) {
      const peak = Math.max(e.load_kg ?? 0, ...(e.loads ?? []).map((k) => k ?? 0))
      if (peak > (best[e.exercise_key] ?? 0)) best[e.exercise_key] = peak
    }
  }
  return best
}

/** Primeiro treino registrado do aluno (nenhum treino antes deste)? */
export async function isFirstSession(studentId: string, session: Session): Promise<boolean> {
  const all = await db.sessions.where('student_id').equals(studentId).toArray()
  return !all.some((s) => !s._deleted && s.id !== session.id && (s.date < session.date || (s.date === session.date && s.created_at < session.created_at)))
}

/**
 * Copia uma semana (texto no padrão do WhatsApp) para outro aluno da consultoria, na semana indicada
 * (substitui o que estiver colado nela) e agenda a próxima troca pelo plano dele — igual a "Colar semana".
 */
export async function copyWeekTo(target: Student, text: string, week: string): Promise<number> {
  const { parsePlainTrainings, regroupByDate } = await import('../parser/whatsapp')
  const { nextChangeAfter } = await import('../domain/plan')
  const trainings = parsePlainTrainings(text, week).map((t) => ({ ...t, date: week, week }))
  if (!trainings.length) return 0
  const n = await importWhatsApp(target, regroupByDate(trainings, (await studentCycle(target)) ?? new Date(week + 'T12:00:00').getDay()), true)
  const fresh = await db.students.get(target.id)
  if (fresh?.plan_period) {
    const { listWeeks } = await import('./reportData')
    const latest = (await listWeeks(fresh))[0]?.wk ?? week
    await save(db.students, { ...fresh, next_change_date: nextChangeAfter(fresh.plan_period, latest, await cycleDow(fresh)) })
  }
  return n
}

/** Última vez que o aluno fez cada exercício (com carga), antes deste treino — para não regredir sem querer. */
export interface LastLoad {
  date: string
  label: string
  display_name: string
  peak: number // maior carga de trabalho
  perSide: boolean
  sets: { kg: number | null; reps: string }[]
  exercise: SessionExercise
  /** melhor série de sempre antes deste treino (para o recorde) */
  best: Best | null
  /** melhor série de cada treino desse exercício, em ordem (para "parado há X semanas") */
  history: { date: string; best: Best | null }[]
}
export async function lastLoads(studentId: string, session: Pick<Session, 'id' | 'date' | 'created_at'>, onlySource?: Session['source']): Promise<Record<string, LastLoad>> {
  const all = (await db.sessions.where('student_id').equals(studentId).toArray())
    .filter((s) => !s._deleted && s.id !== session.id && (!onlySource || s.source === onlySource) && (s.date < session.date || (s.date === session.date && s.created_at < session.created_at)))
    .sort((a, b) => (a.date === b.date ? a.created_at.localeCompare(b.created_at) : a.date.localeCompare(b.date)))
  const out: Record<string, LastLoad> = {}
  for (const s of all) for (const e of s.exercises) {
    const loads = Array.from({ length: e.valid_sets }, (_, i) => e.loads?.[i] ?? e.load_kg ?? null)
    const peak = Math.max(0, ...loads.map((k) => k ?? 0))
    if (!peak) continue
    const rep = (i: number) => { const r = e.reps[i] ?? e.reps[e.reps.length - 1]; return !r ? '' : r.failure ? 'Máx' : r.min === r.max ? `${r.min}` : `${r.min}-${r.max}` }
    const b = bestOf(loads.map((kg, i) => { const r = e.reps[i] ?? e.reps[e.reps.length - 1]; return { kg, reps: r && !r.failure ? r.min : null } }))
    const prev = out[e.exercise_key]
    const best = !prev?.best ? b : !b ? prev.best : b.kg > prev.best.kg || (b.kg === prev.best.kg && (b.reps ?? 0) > (prev.best.reps ?? 0)) ? b : prev.best
    out[e.exercise_key] = { date: s.date, label: s.label, display_name: e.display_name, peak, perSide: !!e.per_side, sets: loads.map((kg, i) => ({ kg, reps: rep(i) })), exercise: e, best, history: [...(prev?.history ?? []), { date: s.date, best: b }] }
  }
  return out
}

/** Extras do PDF "Treino do Dia" presencial: fase da semana, nível de estímulo e carga da última vez por exercício. */
export async function treinoDoDiaExtras(student: Student, session: Session): Promise<{ phase: Session['planned_microcycle']; challenge?: { baseSession: number; baseWeek: string; byLabel: Record<string, number> }; last: Record<string, number>; cardio: CardioSummary; prevSame?: { sets: number; label: string } | null; lastTop?: Record<string, string>; monthSessions: number; weekDone?: { date: string; label: string }[] }> {
  const cardio = await cardioSummary(student.id, session.date, session.date)
  // quantos treinos no mês até este (este incluído): "8º treino em dezembro"
  // atendimento presencial de aluno da consultoria: conta e compara só com os outros atendimentos presenciais dele
  const avulso = student.modality === 'online' && session.source === 'presencial'
  const sameKind = () => studentSessions(student, undefined, undefined, avulso ? { inPerson: 'only' } : {})
  const monthSessions = (await sameKind()).filter((x) => x.date.slice(0, 7) === session.date.slice(0, 7) && (x.date < session.date || (x.date === session.date && x.created_at <= session.created_at) || x.id === session.id)).length || 1
  if (student.modality === 'online' && !avulso) return { phase: null, last: {}, cardio, monthSessions }
  if (avulso) {
    const ll = await lastLoads(student.id, session, 'presencial')
    const prev = (await sameKind()).filter((x) => x.label === session.label && x.id !== session.id && (x.date < session.date || (x.date === session.date && x.created_at < session.created_at))).pop()
    return {
      phase: null, cardio, monthSessions,
      last: Object.fromEntries(Object.entries(ll).map(([k, v]) => [k, v.peak])),
      prevSame: prev ? { sets: prev.exercises.reduce((a, e) => a + e.valid_sets, 0), label: session.label } : null,
      lastTop: Object.fromEntries(Object.entries(ll).map(([k, v]) => [k, topSetText(v.exercise.loads ?? v.sets.map((x) => x.kg), v.exercise.reps, v.perSide)])),
    }
  }
  const ctx = await getWeekContext(student.id, weekStart(session.date))
  const { challengeBase } = await import('./reportData')
  const ll = await lastLoads(student.id, session)
  return {
    phase: ctx?.final_microcycle ?? session.planned_microcycle ?? ctx?.planned_microcycle ?? null,
    challenge: await challengeBase(student),
    last: Object.fromEntries(Object.entries(ll).map(([k, v]) => [k, v.peak])),
    cardio,
    // última vez deste MESMO treino (Treino A × Treino A anterior) e a maior série de cada exercício
    prevSame: await (async () => {
      const prev = (await studentSessions(student)).filter((x) => x.label === session.label && x.id !== session.id && (x.date < session.date || (x.date === session.date && x.created_at < session.created_at))).pop()
      return prev ? { sets: prev.exercises.reduce((a, e) => a + e.valid_sets, 0), label: session.label } : null
    })(),
    lastTop: Object.fromEntries(Object.entries(ll).map(([k, v]) => [k, topSetText(v.exercise.loads ?? v.sets.map((x) => x.kg), v.exercise.reps, v.perSide)])),
    monthSessions,
    // quadro da semana: treinos da semana do calendário (segunda) até este
    weekDone: (await studentSessions(student)).filter((x) => x.exercises.length && x.date >= weekStart(session.date) && (x.date < session.date || x.id === session.id || (x.date === session.date && x.created_at <= session.created_at))).map((x) => ({ date: x.date, label: x.label })),
  }
}

// ---------------- Anamnese da consultoria (acréscimo) ----------------
/** Modelo da anamnese em uso: o editado em Config. (neste aparelho) ou o padrão do app. */
export async function anamneseTemplateText(): Promise<string> {
  const { ANAMNESE_TEMPLATE } = await import('../consultoria/anamneseTemplate')
  return (await getKV<string>('anamnese_template', '')) || ANAMNESE_TEMPLATE
}

export async function getAnamnese(studentId: string): Promise<Anamnese | undefined> {
  return db.anamneses.where('student_id').equals(studentId).filter((a) => !a._deleted).first()
}

export async function saveAnamnese(studentId: string, answers: Record<string, string>, raw_text?: string | null): Promise<Anamnese> {
  const cur = await db.anamneses.where('student_id').equals(studentId).first()
  return save(db.anamneses, { id: cur?.id ?? uid(), student_id: studentId, answers, raw_text: raw_text ?? cur?.raw_text ?? null, created_at: cur?.created_at ?? nowISO(), updated_at: nowISO(), _deleted: 0 })
}

// ---------------- Cardio (acréscimo) ----------------
/** Peso para o gasto calórico: o da ficha; sem ele, o da anamnese ("Peso atual"); sem nada, null. */
/** Peso de todos os alunos (ficha, nutricionista ou anamnese) para tonelagem do peso do corpo e kcal em qualquer tela ou PDF. */
/** Híbridos do aluno por dia → calorias do treino daquele dia. */
export async function loadHybrids(studentId: string) {
  const byDay = new Map<string, { kcal: number; minutes: number }>()
  for (const c of (await db.cardio.where('student_id').equals(studentId).toArray()).filter((x) => !x._deleted && isHybridKind(x.kind))) {
    const v = byDay.get(c.date) ?? { kcal: 0, minutes: 0 }
    v.kcal += c.kcal ?? 0; v.minutes += c.minutes
    byDay.set(c.date, v)
  }
  const dates = new Set((await db.cardio.where('student_id').equals(studentId).toArray()).map((c) => c.date))
  for (const d of dates) setDayHybrid(studentId, d, byDay.get(d) ?? null)
}
const weightTried = new Set<string>()
async function loadWeights() {
  const all = (await db.students.toArray()).filter((s) => !s._deleted && weightOf(s.id) == null && !weightTried.has(s.id))
  for (const s of all) { weightTried.add(s.id); setStudentWeight(s.id, await studentWeight(s)); await loadHybrids(s.id) }
}

/** Treinos do ciclo atual da consultoria (um por rótulo), para usar num atendimento presencial. */
export async function consultCurrentWeek(student: Student): Promise<Session[]> {
  if (student.modality !== 'online') return []
  const all = (await studentSessions(student)).filter((x) => x.source !== 'presencial' && x.exercises.length)
  if (!all.length) return []
  const dow = await cycleDow(student)
  const wk = weekStart(all[all.length - 1].date, dow)
  const seen = new Set<string>()
  return all.filter((x) => weekStart(x.date, dow) === wk).filter((x) => (seen.has(x.label) ? false : (seen.add(x.label), true)))
}

export async function studentWeight(student: Student): Promise<number | null> {
  if (student.weight_kg) return student.weight_kg
  const nu = (await latestNutrition(student.id))?.weight_kg
  if (nu) return nu
  const an = await getAnamnese(student.id)
  if (an) {
    const { parseTemplate } = await import('../consultoria/anamneseTemplate')
    const qs = parseTemplate(await anamneseTemplateText()).flatMap((s) => s.questions)
    const q = qs.find((x) => x.field === 'peso')
    const m = q ? (an.answers[q.id] ?? '').replace(',', '.').match(/(\d{2,3}(?:\.\d)?)/) : null
    if (m) return Number(m[1])
  }
  return null
}

export async function cardioOf(studentId: string, from?: string, to?: string): Promise<CardioEntry[]> {
  const all = await db.cardio.where('student_id').equals(studentId).toArray()
  return all.filter((c) => !c._deleted && (!from || c.date >= from) && (!to || c.date <= to)).sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at))
}

export interface CardioSummary { kcal: number; minutes: number; sessions: number; days: number }
/** Só cardio (os híbridos ficam de fora: eles somam nas calorias do treino). */
export async function cardioSummary(studentId: string, from: string, to: string): Promise<CardioSummary> {
  const list = (await cardioOf(studentId, from, to)).filter((c) => !isHybridKind(c.kind))
  return {
    kcal: Math.round(list.reduce((a, c) => a + (c.kcal ?? 0), 0)),
    minutes: Math.round(list.reduce((a, c) => a + c.minutes, 0)),
    sessions: list.length,
    days: new Set(list.map((c) => c.date)).size,
  }
}

export async function saveCardio(entry: Omit<CardioEntry, 'id' | 'created_at' | 'updated_at'> & { id?: string }): Promise<CardioEntry> {
  return save(db.cardio, { ...entry, id: entry.id ?? uid(), created_at: nowISO(), updated_at: nowISO() } as CardioEntry)
}

// ---------------- Avaliação do nutricionista (acréscimo) ----------------
export async function nutritionOf(studentId: string): Promise<NutritionEntry[]> {
  return (await db.nutrition.where('student_id').equals(studentId).toArray()).filter((x) => !x._deleted).sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
}
export async function latestNutrition(studentId: string): Promise<NutritionEntry | undefined> {
  return (await nutritionOf(studentId))[0]
}
/** Salva a avaliação (o arquivo fica no aparelho e sobe para a nuvem na sincronização) e usa o peso no aluno. */
export async function saveNutrition(entry: Omit<NutritionEntry, 'id' | 'created_at' | 'updated_at'>, file?: File | Blob | null, fileName?: string): Promise<NutritionEntry> {
  const id = uid()
  if (file) await db.files.put({ id, blob: file, name: fileName ?? (file as File).name ?? 'avaliacao', mime: file.type || 'application/octet-stream', uploaded: 0 })
  const saved = await save(db.nutrition, { ...entry, id, file_name: fileName ?? (file as File | undefined)?.name ?? null, mime: file?.type ?? null, created_at: nowISO(), updated_at: nowISO() } as NutritionEntry)
  if (entry.weight_kg) {
    const st = await db.students.get(entry.student_id)
    if (st) await save(db.students, { ...st, weight_kg: entry.weight_kg })
  }
  return saved
}

/** Alunos da consultoria que recebem o treino pelo Prime Coaching: sem avisos de troca, "para enviar" nem check-in aqui. */
export const PRIME_KEY = 'prime:on'
export async function primeIds(): Promise<Set<string>> {
  return new Set((await db.followups.toArray()).filter((f) => !f._deleted && f.key === PRIME_KEY).map((f) => f.student_id))
}
export async function setPrime(studentIds: string[], on: boolean) {
  for (const id of studentIds) {
    const has = await db.followups.where('[student_id+key]').equals([id, PRIME_KEY]).first()
    if (on && (!has || has._deleted)) await save(db.followups, { id: has?.id ?? uid(), student_id: id, key: PRIME_KEY, created_at: nowISO(), updated_at: nowISO(), _deleted: 0 })
    else if (!on && has && !has._deleted) await softDelete(db.followups, has.id)
  }
}

/**
 * Data de troca da consultoria = fim do período do ÚLTIMO treino colado (semanal: domingo da semana colada;
 * quinzenal/mensal: o fim das 2/4 semanas). Mantém a ficha igual ao "Colar semana de dd/mm" do cartão:
 * se a semana seguinte ainda não foi colada, a troca é no domingo antes dela. Para estender um treino,
 * cole (ou repita) a semana seguinte.
 */
export async function syncChangeDates(): Promise<number> {
  const { nextChangeAfter } = await import('../domain/plan')
  const sessions = (await db.sessions.toArray()).filter((s) => !s._deleted && s.source === 'whatsapp')
  const fups = (await db.followups.toArray()).filter((f) => !f._deleted)
  // ciclo de cada aluno: o da ficha ou o dia do 1º treino colado (alunos antigos: segunda)
  const dows: Record<string, number> = {}
  for (const id of new Set(sessions.map((s) => s.student_id))) {
    const d = resolveCycleDow(sessions.filter((s) => s.student_id === id).map((s) => s.date), fups.filter((f) => f.student_id === id && f.key.startsWith('ciclo:')))
    dows[id] = d ?? 1
    rememberCycleDow(id, d)
  }
  const last: Record<string, string> = {}
  for (const s of sessions) {
    const wk = weekStart(s.date, dows[s.student_id])
    if (wk > (last[s.student_id] ?? '')) last[s.student_id] = wk
  }
  // troca ajustada à mão (ex.: estender) vale até colar um treino novo
  const manual = new Set(fups.filter((f) => f.key.startsWith('troca:')).map((f) => `${f.student_id}|${f.key.slice(6)}`))
  let n = 0
  for (const st of await db.students.toArray()) {
    if (st._deleted || st.modality !== 'online' || !st.plan_period || !last[st.id]) continue
    if (manual.has(`${st.id}|${last[st.id]}`)) continue
    if (st.timeline_reset_at && last[st.id] < st.timeline_reset_at.slice(0, 10)) continue
    const due = nextChangeAfter(st.plan_period, last[st.id], dows[st.id])
    if (st.next_change_date !== due) { await save(db.students, { ...st, next_change_date: due }); n++ }
  }
  return n
}

/**
 * Troca de treino ajustada à mão (estender/corrigir). Ao ESTENDER além do período do último treino colado,
 * o treino se repete nas semanas cobertas (ex.: semana de 23/11 + troca em 05/12 → repete na semana de 30/11),
 * para o volume e os PDFs contarem o que o aluno faz. A data fica marcada para a atualização automática não desfazer
 * até o próximo treino colado.
 */
export async function setManualChange(student: Student, date: string | null) {
  const mine = () => db.sessions.where('student_id').equals(student.id).toArray()
  const dow = await cycleDow(student)
  const lastOf = (list: Session[]) => list.filter((x) => !x._deleted && x.source === 'whatsapp').reduce((m, x) => (weekStart(x.date, dow) > m ? weekStart(x.date, dow) : m), '')
  let lastWk = lastOf(await mine())
  if (date && lastWk && student.plan_period) {
    const span = { semanal: 1, quinzenal: 2, mensal: 4 }[student.plan_period] ?? 1
    const src = (await mine()).filter((x) => !x._deleted && x.source === 'whatsapp' && weekStart(x.date, dow) === lastWk)
    for (let wk = addDays(lastWk, 7 * span); wk <= date; wk = addDays(wk, 7 * span)) {
      const shift = Math.round((new Date(wk + 'T12:00:00').getTime() - new Date(lastWk + 'T12:00:00').getTime()) / 86400000)
      for (const x of src) {
        const now = nowISO()
        await save(db.sessions, { ...x, id: uid(), date: addDays(x.date, shift), created_at: now, updated_at: now, _deleted: 0, exercises: x.exercises.map((e) => ({ ...e, id: uid() })) })
      }
    }
    lastWk = lastOf(await mine())
  }
  await saveStudent({ ...student, next_change_date: date })
  if (!lastWk) return
  const key = `troca:${lastWk}`
  const has = await db.followups.where('[student_id+key]').equals([student.id, key]).first()
  if (!has || has._deleted) await save(db.followups, { id: has?.id ?? uid(), student_id: student.id, key, created_at: nowISO(), updated_at: nowISO(), _deleted: 0 })
}
