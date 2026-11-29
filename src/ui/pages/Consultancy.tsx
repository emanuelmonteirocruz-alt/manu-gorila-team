import { Bell, ChartLine, MessageSquare, Search, Sparkles, Trash2, UserRound, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { changeStatus, PERIOD_LABEL } from '../../domain/plan'
import { addDays, fmtBR, toISODate } from '../../engine/metrics'
import { deleteStudent } from '../../data/repo'
import { db, save } from '../../data/db'
import type { Student } from '../../domain/types'
import { ChangeBadge, ConfirmButton, PayBadge, useStudents } from '../components/common'
import { consultState, usePastedWeeks, WeekStrip } from '../components/ConsultancyBar'

/** Aba Consultoria: todos os alunos online, com as semanas enviadas, a próxima a colar e atalhos. */
const PAY: Record<string, string> = { em_dia: 'Em dia', pendente: 'Pendente', atrasado: 'Atrasado' }

/**
 * A "Próxima troca" da ficha ficou DEPOIS do que o último treino colado indica (ex.: semana de 23/11 colada,
 * plano semanal → troca 29/11, mas a ficha diz 12/12). Devolve a data sugerida, ou null se bate.
 * Só avisa quando a troca sugerida já chegou (hoje ou antes), para não incomodar quem estendeu de propósito antes da hora.
 */
function mismatch(s: Student, c: { last: string | null; next: string; covered: boolean }): string | null {
  if (!c.last || c.covered || !s.next_change_date) return null
  const suggested = addDays(c.next, -1) // domingo antes da semana que falta colar
  return s.next_change_date > suggested && suggested <= toISODate(new Date()) ? suggested : null
}

export default function Consultancy() {
  const students = useStudents('online')
  const pasted = usePastedWeeks()
  const [onlyDue, setOnlyDue] = useState(false)
  // sábado/domingo: falta mandar a semana que começa na segunda (não "sem treino")
  const weekend = [0, 6].includes(new Date().getDay())
  const rows = students.map((s) => ({ s, st: changeStatus(s), c: consultState(s, pasted[s.id]) }))
  // mais urgentes primeiro: troca atrasada/hoje/próxima, depois quem está sem o treino da semana atual
  const rank = (r: (typeof rows)[number]) => r.st?.days ?? (r.c.covered ? 99 : 50)
  const sorted = rows.sort((a, b) => rank(a) - rank(b) || a.s.full_name.localeCompare(b.s.full_name))
  const pending = rows.filter((r) => r.st || !r.c.covered)
  const [q, setQ] = useState('')
  const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const shown = (onlyDue ? pending : sorted).filter((r) => !q.trim() || norm(r.s.full_name).includes(norm(q.trim())))

  return (
    <>
      <div className="page-head">
        <div><h1>Consultoria Online</h1><div className="muted">{students.length} {students.length === 1 ? 'aluno' : 'alunos'} · {pending.length ? `${pending.length} para enviar` : 'todos em dia'}</div></div>
        <div className="row">
          <button className={`chip sm ${onlyDue ? 'on' : ''}`} onClick={() => setOnlyDue((v) => !v)}><Bell size={14} /> Para enviar ({pending.length})</button>
          <Link className="btn" to="/alunos?novo=online">+ Novo aluno</Link>
        </div>
      </div>
      <label className="search-box" style={{ marginBottom: 12 }}>
        <Search size={16} strokeWidth={1.8} />
        <input type="text" placeholder="Buscar aluno" value={q} onChange={(e) => setQ(e.target.value)} autoCapitalize="none" />
        {q && <button type="button" className="btn icon" aria-label="Limpar busca" onClick={() => setQ('')}><X size={15} /></button>}
      </label>
      <div className="consult-grid">
        {shown.map(({ s, st, c }) => (
          <div key={s.id} className={`card grid consult-tile ${st ? `alert-${st.level}` : ''}`}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="row" style={{ gap: 6 }}><Link to={`/alunos/${s.id}`} className="tile-name">{s.full_name}</Link><PayBadge student={s} /></span>
              {st ? <ChangeBadge student={s} /> : <span className={`tag ${c.covered ? 'regenerativa' : 'warn'}`}>{c.covered ? 'semana enviada' : weekend ? `enviar semana de ${fmtBR(c.next).slice(0, 5)}` : 'sem treino desta semana'}</span>}
            </div>
            <div className="consult-blocks">
              <div className="consult-block">
                <small>Treino · {s.plan_period ? PERIOD_LABEL[s.plan_period] : 'plano não definido'}</small>
                <div>Último enviado: <b>{c.last ? `semana de ${fmtBR(c.last).slice(0, 5)}` : 'nenhum ainda'}</b></div>
                <div>Próximo: <b>{s.next_change_date ? `até ${fmtBR(s.next_change_date).slice(0, 5)}` : 'sem data'}</b>{st ? <span className={st.level === 'vencido' ? 'late-txt' : 'muted'}> ({st.label})</span> : null}</div>
                {mismatch(s, c) && (
                  <div className="mismatch">data da ficha não bate com o último treino colado ·{' '}
                    <button className="link-btn" onClick={() => save(db.students, { ...s, next_change_date: mismatch(s, c)! })}>usar {fmtBR(mismatch(s, c)!).slice(0, 5)}</button>
                  </div>
                )}
              </div>
              <div className="consult-block">
                <small>Pagamento</small>
                <div>Vence: <b>{s.due_date ? fmtBR(s.due_date).slice(0, 5) : s.due_day ? `dia ${s.due_day}` : '—'}</b></div>
                <div className={s.payment_status === 'atrasado' ? 'late-txt' : s.payment_status === 'pendente' ? 'warn-txt' : 'ok-txt'}><b>{PAY[s.payment_status]}</b></div>
              </div>
            </div>
            <WeekStrip pasted={pasted[s.id]} next={c.next} span={c.span} />
            <Link className="btn primary big wide" to={`/consultoria?aluno=${s.id}&semana=${c.next}`}>
              <MessageSquare size={18} strokeWidth={1.8} /> Colar semana de {fmtBR(c.next).slice(0, 5)}
            </Link>
            <div className="tile-actions">
              <Link className="btn sm" to={`/relatorios?aluno=${s.id}&tpl=W`} title="Semana anterior × semana nova"><ChartLine size={15} strokeWidth={1.8} /> Comparar</Link>
              <Link className="btn sm" to={`/alunos/${s.id}?aba=copiloto`}><Sparkles size={15} strokeWidth={1.8} /> Próximo ciclo</Link>
              <Link className="btn sm" to={`/alunos/${s.id}`}><UserRound size={15} strokeWidth={1.8} /> Ficha</Link>
              <ConfirmButton label={<Trash2 size={16} strokeWidth={1.8} />} confirmLabel="Excluir este aluno?" className="btn danger trash-btn" onConfirm={() => deleteStudent(s.id)} />
            </div>
          </div>
        ))}
        {!shown.length && <div className="card muted">{q.trim() ? 'Nenhum aluno com esse nome.' : onlyDue ? 'Tudo em dia: nenhum treino para enviar.' : 'Nenhum aluno de consultoria ainda.'}</div>}
      </div>
    </>
  )
}
