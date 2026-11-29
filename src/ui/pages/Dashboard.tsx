import { useLiveQuery } from 'dexie-react-hooks'
import { AlertCircle, Bell, CircleCheck, Dumbbell, MessageSquare, UserPlus, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getKV } from '../../data/db'
import { fmtBR } from '../../engine/metrics'
import { useStudents } from '../components/common'
import { changeStatus, dueOverdue } from '../../domain/plan'
import { titleCase } from '../format'
import { MissingStudents, WeeklyFeedback } from '../components/FollowUps'
import { AgendaCard } from '../components/Agenda'
import type { Student } from '../../domain/types'

/**
 * PAINEL (limpo): saudação, agenda do dia, avisos numa faixa só (atraso, vencimento, troca de treino),
 * alunos sumidos e check-in da semana. O resto fica no perfil de cada aluno.
 */
export default function Dashboard() {
  const students = useStudents()
  const trainer = useLiveQuery(() => getKV('trainer_name', 'Emanuel Monteiro'), []) ?? 'Emanuel Monteiro'
  const now = new Date()
  const h = now.getHours()
  const hello = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'
  const dateTxt = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
  const day = now.getDate()

  const changes = students.flatMap((s) => { const st = changeStatus(s); return st ? [{ s, st }] : [] }).sort((a, b) => a.st.days - b.st.days)
  const late = students.filter((s) => s.payment_status === 'atrasado')
  const overdue = students.filter((s) => dueOverdue(s))
  const dueSoon = students.filter((s) => s.payment_status !== 'atrasado' && !dueOverdue(s) && s.due_day && ((s.due_day - day + 31) % 31) <= 3)
  const names = (list: Student[], tail?: (s: Student) => string) => list.map((s, i) => (
    <span key={s.id}>{i ? ' · ' : ''}<Link to={`/alunos/${s.id}?aba=resumo`}>{titleCase(s.full_name)}</Link>{tail ? ` (${tail(s)})` : ''}</span>
  ))
  const anyAlert = late.length + overdue.length + dueSoon.length + changes.length > 0

  return (
    <>
      <div className="page-head">
        <div><h1>{hello}, {trainer.split(' ')[0]}!</h1><div className="muted" style={{ textTransform: 'capitalize' }}>{dateTxt}</div></div>
        <div className="row">
          <Link className="btn primary" to="/presencial"><Dumbbell size={16} strokeWidth={1.8} /> Iniciar treino presencial</Link>
          <Link className="btn" to="/consultoria"><MessageSquare size={16} strokeWidth={1.8} /> Colar treinos do WhatsApp</Link>
          <Link className="btn" to="/alunos?novo=1"><UserPlus size={16} strokeWidth={1.8} /> Novo aluno</Link>
        </div>
      </div>

      <AgendaCard />

      <div className="card grid alerts-card" style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0 }}><Bell size={16} strokeWidth={1.8} /> Avisos</h2>
        {!anyAlert && <div className="empty"><CircleCheck size={15} /> Nada pendente: pagamentos e trocas em dia.</div>}
        {late.length > 0 && <div className="alert-line danger"><AlertCircle size={15} strokeWidth={2} /><span><b>Mensalidade atrasada</b> · {names(late)}</span></div>}
        {overdue.length > 0 && <div className="alert-line warn"><Wallet size={15} strokeWidth={1.8} /><span><b>Vencimento passou</b> (confira se pagou) · {names(overdue, (s) => fmtBR(s.due_date!).slice(0, 5))}</span></div>}
        {dueSoon.length > 0 && <div className="alert-line"><Wallet size={15} strokeWidth={1.8} /><span><b>Vence em até 3 dias</b> · {names(dueSoon, (s) => s.due_date ? fmtBR(s.due_date).slice(0, 5) : `dia ${s.due_day}`)}</span></div>}
        {changes.length > 0 && <div className="alert-line warn"><Bell size={15} strokeWidth={1.8} /><span><b>Troca de treino</b> · {changes.map(({ s, st }, i) => <span key={s.id}>{i ? ' · ' : ''}<Link to={`/consultoria?aluno=${s.id}`}>{titleCase(s.full_name)}</Link> ({st.label})</span>)}</span></div>}
      </div>

      <MissingStudents students={students} />
      <WeeklyFeedback students={students} />
    </>
  )
}
