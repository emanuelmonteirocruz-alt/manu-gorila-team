import { AlertCircle, Bell, CircleCheck, Dumbbell, TrendingUp, UserPlus, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { addDays, fmtBR, fmtNum, toISODate } from '../../engine/metrics'
import { db } from '../../data/db'
import { lastLoads } from '../../data/repo'
import { usePrimeIds, useStudents } from '../components/common'
import { changeStatus, dueOverdue } from '../../domain/plan'
import { titleCase } from '../format'
import { MissingStudents, WeeklyFeedback } from '../components/FollowUps'
import { AgendaCard } from '../components/Agenda'
import type { Student } from '../../domain/types'
import { compareSets } from '../../domain/setCompare'
import { recordOf } from '../../domain/insights'
import { setsOf } from '../components/LastLoadHint'

/**
 * Maiores aumentos de carga dos últimos 3 dias (presencial): uma ou outra evolução todo dia no Painel,
 * em vez de tudo junto no fim da semana.
 */
function RecentProgress({ students }: { students: Student[] }) {
  const items = useLiveQuery(async () => {
    const today = toISODate(new Date())
    const from = addDays(today, -2)
    const byId = new Map(students.map((s) => [s.id, s]))
    const recent = (await db.sessions.where('date').between(from, today, true, true).toArray()).filter((x) => !x._deleted && x.source === 'presencial' && byId.has(x.student_id))
    const out: { s: Student; name: string; kg: number; diff: number; date: string }[] = []
    for (const x of recent) {
      const prev = await lastLoads(x.student_id, x)
      for (const e of x.exercises) {
        const peak = Math.max(0, ...Array.from({ length: e.valid_sets }, (_, i) => e.loads?.[i] ?? e.load_kg ?? 0))
        const p = prev[e.exercise_key]?.peak
        if (p && peak > p) out.push({ s: byId.get(x.student_id)!, name: e.display_name, kg: peak, diff: peak - p, date: x.date })
      }
    }
    // um por aluno (o maior), no máximo 4
    const best = new Map<string, (typeof out)[number]>()
    for (const o of out.sort((a, b) => b.diff / b.kg - a.diff / a.kg)) if (!best.has(o.s.id)) best.set(o.s.id, o)
    return [...best.values()].slice(0, 4)
  }, [students.map((s) => s.id).join()]) ?? []
  if (!items.length) return null
  const when = (d: string) => (d === toISODate(new Date()) ? 'hoje' : d === addDays(toISODate(new Date()), -1) ? 'ontem' : fmtBR(d).slice(0, 5))
  const n = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 1)
  return (
    <div className="card">
      <div className="card-head"><h2><TrendingUp size={16} strokeWidth={1.8} /> Evolução recente</h2></div>
      <div className="list-compact">
        {items.map((o) => (
          <Link key={o.s.id} className="li progress-li" to={`/alunos/${o.s.id}?aba=treinos`}>
            <span style={{ minWidth: 0 }}><b>{titleCase(o.s.full_name).split(' ')[0]}</b> <span className="muted">· {o.name}</span></span>
            <span className="progress-val"><b>{n(o.kg)} kg</b> <span className="up-txt">+{n(o.diff)}</span> <span className="muted">{when(o.date)}</span></span>
          </Link>
        ))}
      </div>
    </div>
  )
}

/** Resumo do dia: quem treinou hoje (presencial), quantos recordes e quantos exercícios abaixo da última vez. */
function TodaySummary({ students }: { students: Student[] }) {
  const rows = useLiveQuery(async () => {
    const today = toISODate(new Date())
    const byId = new Map(students.map((s) => [s.id, s]))
    const list = (await db.sessions.where('date').equals(today).toArray())
      .filter((x) => !x._deleted && x.source === 'presencial' && x.exercises.length && byId.has(x.student_id))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
    const out: { id: string; s: Student; label: string; records: number; down: number; up: number }[] = []
    for (const x of list) {
      const prev = await lastLoads(x.student_id, x)
      let records = 0, down = 0, up = 0
      for (const e of x.exercises) {
        const l = prev[e.exercise_key]
        if (!l || !e.valid_sets) continue
        const cur = setsOf(e)
        if (recordOf(cur, l.best)) records++
        const t = compareSets(cur, setsOf(l.exercise)).tone
        if (t === 'down') down++
        else if (t === 'up') up++
      }
      out.push({ id: x.id, s: byId.get(x.student_id)!, label: x.label, records, down, up })
    }
    return out
  }, [students.map((s) => s.id).join()]) ?? []
  if (!rows.length) return null
  const ex = (n: number) => `${n} ${n === 1 ? 'exercício' : 'exercícios'}`
  return (
    <div className="card">
      <div className="card-head"><h2><Dumbbell size={16} strokeWidth={1.8} /> Treinos de hoje</h2></div>
      <div className="list-compact">
        {rows.map((r) => (
          <Link key={r.id} className="li progress-li" to={`/alunos/${r.s.id}?aba=treinos`}>
            <span style={{ minWidth: 0 }}><b>{titleCase(r.s.full_name).split(' ')[0]}</b> <span className="muted">· {r.label}</span></span>
            <span className="progress-val">
              {r.records > 0 && <span className="up-txt">{r.records} {r.records === 1 ? 'recorde' : 'recordes'}</span>}
              {r.up > 0 && <span className="up-txt">{ex(r.up)} acima</span>}
              {r.down > 0 && <span className="down-txt">{ex(r.down)} abaixo</span>}
              {!r.records && !r.up && !r.down && <span className="muted">manteve</span>}
            </span>
          </Link>
        ))}
      </div>
    </div>
  )
}

/**
 * PAINEL (leve, só o que é do dia): saudação, agenda, avisos numa faixa só (atraso, vencimento, troca de treino),
 * check-in de hoje (2 dias antes da troca de cada aluno), alunos sumidos e evolução recente.
 */
export default function Dashboard() {
  const students = useStudents()
  const prime = usePrimeIds()
  const now = new Date()
  const h = now.getHours()
  const hello = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'
  const dateTxt = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
  const day = now.getDate()

  const changes = students.flatMap((s) => { const st = prime.has(s.id) ? null : changeStatus(s); return st ? [{ s, st }] : [] }).sort((a, b) => a.st.days - b.st.days)
  const late = students.filter((s) => s.payment_status === 'atrasado')
  const overdue = students.filter((s) => dueOverdue(s))
  // vence em até 3 dias: pela DATA de vencimento (dia + mês); só sem data cai no dia do mês
  const today = new Date(); const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const daysTo = (iso: string) => Math.round((new Date(iso + 'T12:00:00').getTime() - new Date(todayIso + 'T12:00:00').getTime()) / 86400000)
  const dueSoon = students.filter((s) => s.payment_status !== 'atrasado' && !dueOverdue(s) && (s.due_date ? daysTo(s.due_date) >= 0 && daysTo(s.due_date) <= 3 : !!s.due_day && ((s.due_day - day + 31) % 31) <= 3))
  const names = (list: Student[], tail?: (s: Student) => string) => list.map((s, i) => (
    <span key={s.id}>{i ? ' · ' : ''}<Link to={`/alunos/${s.id}?aba=resumo`}>{titleCase(s.full_name)}</Link>{tail ? ` (${tail(s)})` : ''}</span>
  ))
  const anyAlert = late.length + overdue.length + dueSoon.length + changes.length > 0

  return (
    <>
      <div className="page-head">
        <div><h1>{hello}, Manu</h1><div className="muted date-line">{dateTxt}</div></div>
        <Link className="btn primary" to="/alunos?novo=1"><UserPlus size={16} strokeWidth={1.8} /> Novo aluno</Link>
      </div>

      <div className="dash">
      <AgendaCard />

      {!anyAlert ? <div className="all-clear"><CircleCheck size={16} /> Pagamentos e trocas em dia.</div> : (
      <div className="card grid alerts-card">
        <h2 style={{ margin: 0 }}><Bell size={16} strokeWidth={1.8} /> Avisos</h2>
        {late.length > 0 && <div className="alert-line danger"><AlertCircle size={15} strokeWidth={2} /><span><b>Mensalidade atrasada</b> · {names(late)}</span></div>}
        {overdue.length > 0 && <div className="alert-line warn"><Wallet size={15} strokeWidth={1.8} /><span><b>Vencimento passou</b> (confira se pagou) · {names(overdue, (s) => fmtBR(s.due_date!).slice(0, 5))}</span></div>}
        {dueSoon.length > 0 && <div className="alert-line"><Wallet size={15} strokeWidth={1.8} /><span><b>Vence em até 3 dias</b> · {names(dueSoon, (s) => s.due_date ? fmtBR(s.due_date).slice(0, 5) : `dia ${s.due_day}`)}</span></div>}
        {changes.length > 0 && <div className="alert-line warn"><Bell size={15} strokeWidth={1.8} /><span><b>Troca de treino</b> · {changes.map(({ s, st }, i) => <span key={s.id}>{i ? ' · ' : ''}<Link to={`/alunos/${s.id}?aba=treinos`}>{titleCase(s.full_name)}</Link> ({st.label})</span>)}</span></div>}
      </div>)}

      <WeeklyFeedback students={students.filter((s) => !prime.has(s.id))} />
      <MissingStudents students={students} />
      <TodaySummary students={students} />
      <RecentProgress students={students} />
      </div>
    </>
  )
}
