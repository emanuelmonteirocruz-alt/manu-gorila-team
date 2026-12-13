import { Bell, Check, ChartLine, ClipboardList, MessageSquare, Search, Sparkles, UserRound, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { changeStatus, PERIOD_LABEL } from '../../domain/plan'
import { fmtBR } from '../../engine/metrics'
import { ChangeBadge, ConfirmButton, PayBadge, usePrimeIds, useStudents } from '../components/common'
import { setPrime } from '../../data/repo'
import { cycleLabel } from '../../domain/cycle'
import { consultState, usePastedWeeks, WeekStrip } from '../components/ConsultancyBar'

/** Aba Consultoria: todos os alunos online, com as semanas enviadas, a próxima a colar e atalhos. */
const PAY: Record<string, string> = { em_dia: 'Em dia', pendente: 'Pendente', atrasado: 'Atrasado' }

export default function Consultancy() {
  const students = useStudents('online')
  const pasted = usePastedWeeks()
  const prime = usePrimeIds()
  const [onlyDue, setOnlyDue] = useState(false)
  const rows = students.map((s) => ({ s, st: prime.has(s.id) ? null : changeStatus(s), c: { ...consultState(s, pasted[s.id]), ...(prime.has(s.id) ? { covered: true, endOfCycle: false } : {}) } }))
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
          {students.some((s) => !prime.has(s.id)) && <ConfirmButton className="btn" label="Treino pelo Prime: dar baixa em todos" confirmLabel={`Toque de novo: ${students.filter((s) => !prime.has(s.id)).length} alunos sem avisos de troca, envio e check-in`} onConfirm={() => setPrime(students.map((s) => s.id), true)} />}
          <Link className="btn" to="/consultoria"><MessageSquare size={15} strokeWidth={1.8} /> Colar WhatsApp</Link>
          <Link className="btn" to="/cargas-aluno"><ClipboardList size={15} strokeWidth={1.8} /> Cargas do aluno</Link>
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
              {prime.has(s.id) ? <button className="tag regenerativa" title="Treino pelo Prime. Toque para voltar a avisar aqui" onClick={() => setPrime([s.id], false)}>Prime</button> : st ? <ChangeBadge student={s} /> : <span className={`tag ${c.covered ? 'regenerativa' : 'warn'}`}>{c.covered ? 'semana enviada' : c.endOfCycle ? `enviar semana de ${fmtBR(c.next).slice(0, 5)}` : 'sem treino desta semana'}</span>}
            </div>
            <div className="consult-blocks">
              <div className="consult-block">
                <small>Treino · {s.plan_period ? PERIOD_LABEL[s.plan_period] : 'plano não definido'}{c.dow != null && c.dow !== 1 ? ` · ${cycleLabel(c.dow).toLowerCase()}` : ''}</small>
                <div>Último: <b>{c.last ? `semana de ${fmtBR(c.last).slice(0, 5)}` : 'nenhum ainda'}</b></div>
                <div>Troca: <b>{s.next_change_date ? fmtBR(s.next_change_date).slice(0, 5) : 'sem data'}</b>{st ? <span className={st.level === 'vencido' ? 'late-txt' : 'muted'}> ({st.label})</span> : null}</div>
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
              <Link className="btn sm" to={`/alunos/${s.id}?aba=resumo#ficha`}><UserRound size={15} strokeWidth={1.8} /> Ficha</Link>
              <button className={`btn sm ${prime.has(s.id) ? 'primary' : ''}`} title={prime.has(s.id) ? 'Treino pelo Prime: toque para voltar a avisar aqui' : 'Treino enviado pelo Prime: tira os avisos deste aluno'} onClick={() => setPrime([s.id], !prime.has(s.id))}><Check size={15} strokeWidth={1.8} /> Prime</button>
            </div>
          </div>
        ))}
        {!shown.length && <div className="card muted">{q.trim() ? 'Nenhum aluno com esse nome.' : onlyDue ? 'Tudo em dia: nenhum treino para enviar.' : 'Nenhum aluno de consultoria ainda.'}</div>}
      </div>
    </>
  )
}
