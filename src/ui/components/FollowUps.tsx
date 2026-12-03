import { useLiveQuery } from 'dexie-react-hooks'
import { waLink, waProblem } from '../../domain/whatsapp'
import { Check, MessageCircle, UserX } from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { db, nowISO, save, stableId } from '../../data/db'
import { PERIOD_WEEKS } from '../../domain/plan'
import type { Student } from '../../domain/types'
import { addDays, fmtBR, toISODate, weekStart } from '../../engine/metrics'
import { titleCase } from '../format'
import { usePastedWeeks } from './ConsultancyBar'

const first = (s: Student) => titleCase(s.full_name).split(' ')[0]
const daysBetween = (a: string, b: string) => Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / 86400000)

/**
 * Marcações de check-in feitas antes do formato atual ("aluno:data da troca" ou "aluno:semana", todas da
 * semana de 23/11/2026) viram "enviado na semana de 23/11" — assim ninguém que já recebeu volta para a lista.
 */
export function migrateFeedbackKeys(list: string[]): string[] {
  const out = new Set<string>()
  for (const k of list) {
    if (/:(f|q):\d{4}-\d{2}-\d{2}$/.test(k)) { out.add(k); continue }
    const id = k.split(':')[0]
    if (!id) continue
    out.add(`${id}:f:2026-11-23`); out.add(`${id}:q:2026-11-23`)
  }
  return [...out]
}

/** Marcações antigas guardadas só no aparelho (localStorage) → registros na nuvem (uma vez por aparelho). */
let importing: Promise<void> | null = null
function importLocalMarks() { return (importing ??= doImport()) }
async function doImport() {
  try {
    if (localStorage.getItem('mgt_followups_imported') === '1') return
    const fb = migrateFeedbackKeys(JSON.parse(localStorage.getItem('mgt_followup_feedback') ?? '[]') as string[])
    const ms = (JSON.parse(localStorage.getItem('mgt_followup_missing') ?? '[]') as string[]).map((k) => { const [id, ...r] = k.split(':'); return `${id}:missing:${r.join(':')}` })
    for (const k of [...fb, ...ms]) await markDone(k)
    localStorage.setItem('mgt_followups_imported', '1')
  } catch { /* sem armazenamento: segue só com a nuvem */ }
}


/** Grava "feito" (chave "aluno:tipo:data") como registro que sincroniza entre aparelhos. */
async function markDone(k: string) {
  const i = k.indexOf(':')
  const student_id = k.slice(0, i), key = k.slice(i + 1)
  if (!student_id || !key) return
  // id fixo por aluno + chave: dois aparelhos (ou dois cliques) gravam o MESMO registro, sem duplicar
  const id = await stableId(`${student_id}:${key}`)
  const has = await db.followups.get(id)
  if (has && !has._deleted) return
  await save(db.followups, { id, student_id, key, created_at: has?.created_at ?? nowISO(), updated_at: nowISO(), _deleted: 0 })
}

/** "Feito" de check-ins e alunos sumidos: vem da nuvem (mesmo controle no tablet, celular e PC). */
function useDone(_prefix?: string) {
  useEffect(() => { void importLocalMarks() }, [])
  const done = useLiveQuery(async () => (await db.followups.toArray()).filter((f) => !f._deleted).map((f) => `${f.student_id}:${f.key}`), []) ?? []
  const mark = (k: string) => { void markDone(k) }
  return { done, mark }
}

/**
 * ALUNOS SUMIDOS (envio manual até o disparo automático do WhatsApp):
 * presencial sem treino há 7 dias ou mais; consultoria sem treino novo salvo há mais de um período + 1 semana.
 */
export function MissingStudents({ students }: { students: Student[] }) {
  const today = toISODate(new Date())
  const last = useLiveQuery(async () => {
    const m: Record<string, string> = {}
    for (const s of await db.sessions.toArray()) if (!s._deleted && s.date > (m[s.student_id] ?? '')) m[s.student_id] = s.date
    return m
  }, []) ?? {}
  const { done, mark } = useDone('mgt_followup_missing')
  const list = students.flatMap((s) => {
    const l = last[s.id]
    if (!l) return []
    const days = daysBetween(l, today)
    const limit = s.modality === 'presencial' ? 7 : (PERIOD_WEEKS[s.plan_period ?? 'semanal'] ?? 1) * 7 + 7
    const key = `${s.id}:missing:${l}` // novo treino → volta a valer
    return days >= limit && !done.includes(key) ? [{ s, l, days, key }] : []
  }).sort((a, b) => b.days - a.days)
  if (!list.length) return null
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-head"><h2><UserX size={16} strokeWidth={1.8} /> Alunos sumidos</h2><span className="tag warn">{list.length}</span></div>
      <div className="list-compact">
        {list.map(({ s, l, days, key }) => {
          const msg = s.modality === 'presencial'
            ? `Oi, ${first(s)}! Tudo bem? Faz ${days} dias que você não aparece no treino. Aconteceu alguma coisa? Me fala qual dia fica bom para voltarmos.`
            : `Oi, ${first(s)}! Tudo bem? Como estão os treinos? Me conta como foi sua semana para eu montar o próximo treino.`
          return (
            <div key={s.id} className="li">
              <div style={{ minWidth: 0 }}>
                <Link to={`/alunos/${s.id}`}><b>{titleCase(s.full_name)}</b></Link>
                <div className="muted">{s.modality === 'presencial' ? 'Presencial' : 'Consultoria'} · último treino {fmtBR(l).slice(0, 5)} ({days} dias)</div>
              </div>
              <span className="row" style={{ gap: 6, flexWrap: 'nowrap', flexShrink: 0 }}>
                <a className="btn sm primary" href={waLink(s.phone, msg)} target="_blank" rel="noreferrer"><MessageCircle size={15} strokeWidth={1.8} /> Chamar</a>
                <button className="btn sm" aria-label="Marcar como feito" onClick={() => mark(key)}><Check size={15} /></button>
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Palavras do check-in conforme o plano do aluno (semanal, quinzenal, mensal). */
const PERIOD_WORDS = {
  semanal: { title: 'da semana', when: 'nesta semana', next: 'na próxima semana' },
  quinzenal: { title: 'da quinzena', when: 'nessas duas semanas', next: 'no próximo treino' },
  mensal: { title: 'do mês', when: 'neste mês', next: 'no próximo treino' },
} as const
const wordsOf = (s: Student) => PERIOD_WORDS[s.plan_period ?? 'semanal'] ?? PERIOD_WORDS.semanal

export function feedbackMsg(s: Student): string {
  const w = wordsOf(s)
  return `Oi, ${first(s)}! Tudo certo? Hora do check-in ${w.title}:\n1) Quantos treinos você conseguiu fazer ${w.when}?\n2) De 0 a 10, quão puxados foram?\n3) Sentiu alguma dor ou dificuldade em algum exercício?\n4) Fez cardio? Quantas vezes e quantos minutos?\n5) Tem algo que você quer que eu ajuste ${w.next}?`
}

/** PRIMEIRO check-in do aluno novo: fase de ajuste, perguntas para calibrar carga, execução e rotina. */
export function firstCheckinMsg(s: Student): string {
  return `Oi, ${first(s)}! Hora do seu primeiro check-in. Suas respostas vão servir para eu ajustar o treino:\n1) Quantos treinos você conseguiu fazer?\n2) De 0 a 10, quão puxados foram?\n3) Em qual exercício a carga ficou leve demais? E pesada demais?\n4) Ficou com dúvida na execução de algum exercício?\n5) Sentiu dor ou desconforto em algum exercício? Onde?\n6) Quanto tempo durou cada treino? Coube na sua rotina?\n7) Teve algum exercício que você não conseguiu fazer (aparelho ocupado, falta de equipamento)?\n8) Fez cardio? Quantas vezes e quantos minutos?`
}

/** Aluno novo (cadastrado há até 60 dias) que ainda não recebeu nenhum check-in marcado como enviado. */
export function isFirstCheckin(s: Student, done: string[], wk: string): boolean {
  const own = cycleKey(s, wk)
  const anySent = done.some((k) => k !== own && (k.startsWith(`${s.id}:f:`) || k.startsWith(`${s.id}:q:`)))
  const recent = !!s.created_at && s.created_at.slice(0, 10) >= addDays(wk, -60)
  return recent && !anySent
}

/** Check-in rápido (meio do ciclo de quinzenais e mensais): só acompanhar a semana. */
export function quickMsg(s: Student): string {
  return `Oi, ${first(s)}! Tudo certo? Passando para saber da sua semana:\n1) Quantos treinos você conseguiu fazer?\n2) Algum exercício incomodou ou ficou difícil?\n3) Fez cardio? Quantas vezes e quantos minutos?`
}

/** Ciclo e último treino colado do aluno (para saber qual check-in vale hoje). */
export interface CheckinCtx { dow: number; last: string | null }

// um check-in por ciclo-semana (aluno com troca atrasada continua recebendo a cada 7 dias)
const cycleKey = (s: Student, wk: string) => `${s.id}:f:${wk}`

/**
 * Qual check-in vale hoje para o aluno, e se ele aparece no Painel:
 * - COMPLETO: a partir de 2 dias antes da troca de treino (ciclo de segunda: sexta); semanal sempre é o completo.
 * - RÁPIDO (quinzenal e mensal, meio do ciclo): 7 dias depois da entrega do treino, até começar a janela do completo.
 * A chave é a do ciclo-semana atual do aluno ("f:" ou "q:" + início da semana do ciclo).
 */
export function checkinOf(s: Student, today: string, done: string[] | undefined, ctx: CheckinCtx = { dow: 1, last: null }): { full: boolean; key: string; text: string; label: string; first?: boolean; due: boolean } {
  const wk = weekStart(today, ctx.dow)
  const period = s.plan_period ?? 'semanal'
  const troca = s.next_change_date ?? null
  const fullFrom = troca ? addDays(troca, -2) : addDays(wk, 4)
  const fullDue = today >= fullFrom
  const quickDue = period !== 'semanal' && !fullDue && !!ctx.last && today >= addDays(ctx.last, 7)
  // semanal: sempre o completo; quinzenal/mensal: rápido até a janela do completo
  const full = period === 'semanal' || fullDue || !troca
  const due = fullDue || quickDue
  // 1º check-in do aluno novo: perguntas de ajuste (vale uma vez; depois volta ao normal)
  if (done && isFirstCheckin(s, done, wk)) return { full: true, key: cycleKey(s, wk), text: firstCheckinMsg(s), label: 'primeiro check-in (ajuste)', first: true, due }
  return full
    ? { full, key: cycleKey(s, wk), text: feedbackMsg(s), label: `check-in completo ${wordsOf(s).title}`, due }
    : { full, key: `${s.id}:q:${wk}`, text: quickMsg(s), label: 'check-in rápido', due }
}

/** Ciclo e último treino colado de cada aluno da consultoria. */
function useCheckinCtx(): Record<string, CheckinCtx> {
  const pasted = usePastedWeeks()
  const out: Record<string, CheckinCtx> = {}
  for (const [id, p] of Object.entries(pasted)) out[id] = { dow: p.dow ?? 1, last: [...p.weeks].sort().pop() ?? null }
  return out
}

/**
 * CHECK-IN (consultoria) no Painel: só quem está na hora — completo a partir de 2 dias antes da troca de
 * cada aluno, rápido 7 dias depois da entrega (quinzenal/mensal). Agrupado por plano, troca atrasada no topo.
 */
export function WeeklyFeedback({ students }: { students: Student[] }) {
  const today = toISODate(new Date())
  const { done, mark } = useDone('mgt_followup_feedback')
  const ctx = useCheckinCtx()
  const online = students.filter((s) => s.modality === 'online')
  const now = online.map((s) => ({ s, c: checkinOf(s, today, done, ctx[s.id]) })).filter((x) => x.c.due)
  const list = now.filter((x) => !done.includes(x.c.key)).map((x) => x.s)
  const sentList = now.filter((x) => done.includes(x.c.key)).map((x) => x.s)
  if (!now.length) return null
  const row = (s: Student, sent: boolean) => {
    const c = checkinOf(s, today, done, ctx[s.id])
    return (
      <div key={s.id} className="li" style={sent ? { opacity: 0.6 } : undefined}>
        <Link to={`/alunos/${s.id}`} style={{ minWidth: 0 }}><b>{titleCase(s.full_name)}</b>
          <div className="muted">{c.label}{s.next_change_date ? ` · troca ${fmtBR(s.next_change_date).slice(0, 5)}` : ''}</div>
          {late(s) > 0 && <div className="late-line">troca atrasada {late(s)} {late(s) === 1 ? 'dia' : 'dias'}</div>}
          <PhoneWarn phone={s.phone} />
        </Link>
        <span className="row" style={{ gap: 6, flexWrap: 'nowrap', flexShrink: 0 }}>
          <a className={`btn sm ${sent ? '' : 'primary'}`} href={waLink(s.phone, c.text)} target="_blank" rel="noreferrer" onClick={() => mark(c.key)}><MessageCircle size={15} strokeWidth={1.8} /> {sent ? 'Reenviar' : 'Enviar'}</a>
        </span>
      </div>
    )
  }
  return (
    <div className="card checkin-card">
      <div className="card-head"><h2><MessageCircle size={16} strokeWidth={1.8} /> Check-in de hoje</h2><span className="muted">{sentList.length} de {now.length} enviados</span></div>
      {!list.length && <div className="empty"><Check size={15} /> Check-ins de hoje enviados.</div>}
      {GROUPS.map(([p, title]) => {
        const g = list.filter((s) => (s.plan_period ?? 'semanal') === p).sort((a, b) => late(b) - late(a))
        return g.length ? (
          <div key={p} className="group">
            <div className="group-title">{title} ({g.length})</div>
            <div className="list-compact">{g.map((s) => row(s, false))}</div>
          </div>
        ) : null
      })}
      {sentList.length > 0 && (
        <details className="sent-list">
          <summary className="muted">Já enviados ({sentList.length}): reenviar se não abriu a conversa</summary>
          <div className="list-compact">{sentList.map((s) => row(s, true))}</div>
        </details>
      )}
    </div>
  )
}

const GROUPS = [['semanal', 'Semanais'], ['quinzenal', 'Quinzenais'], ['mensal', 'Mensais']] as const
/** Dias de atraso da troca de treino (0 = em dia). */
const late = (s: Student) => (s.next_change_date ? Math.max(0, daysBetween(s.next_change_date, toISODate(new Date()))) : 0)

/** Aviso quando o telefone da ficha não forma um número de WhatsApp (o WhatsApp abriria "Enviar para…"). */
export function PhoneWarn({ phone }: { phone?: string | null }) {
  if (!phone?.trim()) return <div style={{ fontSize: 12, color: "var(--danger)", fontWeight: 600 }}>sem telefone na ficha: o WhatsApp vai pedir a conversa</div>
  const p = waProblem(phone)
  return p ? <div style={{ fontSize: 12, color: "var(--danger)", fontWeight: 600 }}>número "{phone}" incompleto: coloque o DDD na ficha</div> : null
}

/** CHECK-IN no perfil do aluno (consultoria): mandar a qualquer dia; marca como enviado no ciclo (o Painel também vê). */
export function StudentFeedback({ student }: { student: Student }) {
  const { done, mark } = useDone('mgt_followup_feedback')
  const c = checkinOf(student, toISODate(new Date()), done, useCheckinCtx()[student.id])
  const key = c.key
  const sent = done.includes(key)
  const w = wordsOf(student)
  return (
    <div className="card grid">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span><MessageCircle size={16} strokeWidth={1.8} style={{ verticalAlign: -3 }} /> <b>{c.first ? 'Primeiro check-in (ajuste)' : c.full ? `Check-in completo ${w.title}` : 'Check-in rápido da semana'}</b> {sent ? <span className="tag ok">{c.full ? 'enviado neste ciclo' : 'enviado nesta semana'}</span> : <span className="muted">ainda não enviado{student.next_change_date ? ` · troca ${fmtBR(student.next_change_date).slice(0, 5)}` : ''}</span>}</span>
        <a className={`btn sm ${sent ? '' : 'primary'}`} href={waLink(student.phone, c.text)} target="_blank" rel="noreferrer" onClick={() => mark(key)}><MessageCircle size={15} strokeWidth={1.8} /> {sent ? 'Enviar de novo' : 'Enviar check-in'}</a>
      </div>
      <PhoneWarn phone={student.phone} />
      <div className="muted">{c.first ? 'Aluno novo: carga leve ou pesada demais, dúvidas de execução, dor, duração do treino, exercício que não deu para fazer e cardio.' : c.full ? `Treinos feitos, esforço de 0 a 10, dor ou dificuldade, cardio e o que ajustar ${w.next}.` : `Meio do ciclo: treinos feitos, se algo incomodou e cardio. O completo vai 2 dias antes da troca${student.next_change_date ? ` (${fmtBR(addDays(student.next_change_date, -2)).slice(0, 5)})` : ''}.`}</div>
    </div>
  )
}
