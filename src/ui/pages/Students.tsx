import { useState } from 'react'
import { Bell, Check, FileText, Search, UserPlus, X } from 'lucide-react'
import { saveFile } from '../../artifact/claude'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { canMarkPaid, changeStatus, dueOverdue, PERIOD_LABEL } from '../../domain/plan'
import type { Student } from '../../domain/types'
import { computeHourlyRate, fmtBR } from '../../engine/metrics'
import { newStudent, registerPayment } from '../../data/repo'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, save } from '../../data/db'
import { titleCase } from '../format'
import { ChangeBadge, StudentForm, useStudents } from '../components/common'

/** "Pagou" aparece a partir de 7 dias antes do vencimento (ou se pendente/atrasado) — quem já pagou o mês não tem o botão. */
const showPaid = (s: Student) => canMarkPaid(s)

/** "Pagou" discreto, ao lado do status de pagamento: dá baixa e joga o vencimento para o mês seguinte. */
function PaidChip({ s }: { s: Student }) {
  return <button type="button" className="paid-chip" title="Pagou: vencimento vai para o mês seguinte e o status fica Em dia" onClick={(e) => { e.preventDefault(); e.stopPropagation(); void registerPayment(s) }}><Check size={12} /> pagou</button>
}

export default function Students() {
  const students = useStudents()
  const [params0] = useSearchParams()
  const [creating, setCreating] = useState(!!params0.get('novo'))
  const [params, setParams] = useSearchParams()
  // o filtro fica no endereço: ao voltar do perfil do aluno, a lista reabre com o mesmo filtro
  const [filter, setFilterS] = useState<'todos' | 'online' | 'presencial' | 'vencer'>((params.get('filtro') as 'vencer') ?? 'todos')
  const setFilter = (f: 'todos' | 'online' | 'presencial' | 'vencer') => { setFilterS(f); setParams((p) => { const n = new URLSearchParams(p); if (f === 'todos') n.delete('filtro'); else n.set('filtro', f); n.delete('novo'); return n }, { replace: true }) }
  const inactive = useLiveQuery(async () => (await db.students.toArray()).filter((s) => !s._deleted && s.archived).sort((a, b) => a.full_name.localeCompare(b.full_name)), []) ?? []
  const due = students.filter((s) => changeStatus(s))
  const [q, setQ] = useState('')
  const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const qn = norm(q.trim()), qd = q.replace(/\D/g, '')
  const shown = students.filter((s) => (filter === 'todos' || (filter === 'vencer' ? changeStatus(s) : s.modality === filter))
    && (!qn || norm(s.full_name).includes(qn) || (qd.length >= 3 && (s.phone ?? '').replace(/\D/g, '').includes(qd))))
  const nav = useNavigate()
  const [showInactive, setShowInactive] = useState(false)
  return (
    <>
      <div className="page-head">
        <div><h1>Alunos</h1><div className="muted">{students.length} ativos</div></div>
        <button className={`btn ${creating ? '' : 'primary'}`} onClick={() => setCreating((c) => !c)}>{creating ? 'Fechar' : <><UserPlus size={16} strokeWidth={1.8} /> Novo aluno</>}</button>
      </div>
      {creating && <div className="card" style={{ marginBottom: 14 }}><StudentForm initial={newStudent(params0.get('novo') === 'online' ? { modality: 'online' } : params0.get('novo') === 'presencial' ? { modality: 'presencial' } : {})} withAnamnese onSaved={(s, anam, pasteWeek) => nav(pasteWeek ? `/consultoria?aluno=${s.id}&semana=${pasteWeek}` : `/alunos/${s.id}${anam ? '?aba=anamnese' : ''}`)} /></div>}
      <label className="search-box" style={{ marginBottom: 10 }}>
        <Search size={16} strokeWidth={1.8} />
        <input type="text" placeholder="Buscar aluno pelo nome ou telefone" value={q} onChange={(e) => setQ(e.target.value)} autoCapitalize="none" />
        {q && <button type="button" className="btn icon" aria-label="Limpar busca" onClick={() => setQ('')}><X size={15} /></button>}
      </label>
      <div className="chips" style={{ marginBottom: 12 }}>
        {([['todos', 'Todos'], ['online', 'Consultoria'], ['presencial', 'Presencial']] as const).map(([k, l]) => (
          <button key={k} className={`chip sm ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{l}</button>
        ))}
        <button className={`chip sm ${filter === 'vencer' ? 'on' : ''}`} onClick={() => setFilter('vencer')}><Bell size={14} /> Troca de treino ({due.length})</button>
        {filter === 'online' && <button className="chip sm" onClick={async () => {
          const { contactListPdf } = await import('../../pdf/contactList')
          await saveFile('alunos-consultoria.pdf', await contactListPdf(students.filter((s) => s.modality === 'online'), 'Alunos da consultoria'))
        }}><FileText size={14} /> PDF nome e telefone</button>}
        {inactive.length > 0 && <button className={`chip sm ${showInactive ? 'on' : ''}`} onClick={() => setShowInactive((v) => !v)}>Inativos ({inactive.length})</button>}
      </div>
      {showInactive && (
        <div className="card grid" style={{ marginBottom: 12 }}>
          <b>Alunos inativos</b>
          <div className="muted">Histórico guardado; fora das listas, do fechamento e dos avisos.</div>
          <div className="cardio-list">
            {inactive.map((s) => (
              <div key={s.id} className="cardio-row">
                <Link to={`/alunos/${s.id}`}>{titleCase(s.full_name)} <span className="muted">· {s.modality === 'online' ? 'Consultoria' : 'Presencial'}</span></Link>
                <button className="btn sm" onClick={() => save(db.students, { ...s, archived: false })}>Reativar</button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="m-list only-mobile">
        {shown.map((s) => (
          <Link key={s.id} className={`m-item ${s.payment_status === 'atrasado' ? 'is-late' : ''}`} to={`/alunos/${s.id}`}>
            <div className="m-top"><span>{s.full_name} <ChangeBadge student={s} /></span><span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>{showPaid(s) && <PaidChip s={s} />}<span className={`tag ${s.payment_status === 'em_dia' ? 'regenerativa' : s.payment_status === 'atrasado' ? 'pay-late' : 'warn'}`}>{s.payment_status === 'atrasado' ? 'Atrasado' : s.payment_status.replace('_', ' ')}</span></span></div>
            <div className="m-sub">
              <span>{s.modality === 'online' ? 'Consultoria' : 'Presencial'}{s.modality === 'online' ? (s.plan_period ? ` · ${PERIOD_LABEL[s.plan_period]}` : '') : s.weekly_frequency ? ` · ${s.weekly_frequency}x/sem` : ''}</span>
              {(s.due_date || s.due_day) && <span>Venc. {s.due_date ? fmtBR(s.due_date) : `dia ${s.due_day}`}</span>}
              {s.modality === 'online' && s.next_change_date && <span>Troca {fmtBR(s.next_change_date)}</span>}
              {s.plan_value ? <span>R$ {s.plan_value.toFixed(2).replace('.', ',')}</span> : null}
            </div>
          </Link>
        ))}
        {!shown.length && <div className="muted">Nenhum aluno neste filtro.</div>}
      </div>
      <div className="card scroll-x only-desktop">
        <table className="t">
          <thead><tr><th>Nome</th><th>Modalidade</th><th>Plano</th><th>Venc.</th><th>Troca de treino</th><th>Valor</th><th>Hora/aula</th><th>Pagamento</th></tr></thead>
          <tbody>
            {shown.map((s) => (
              <tr key={s.id} className="click" onClick={() => nav(`/alunos/${s.id}`)}>
                <td><b>{s.full_name}</b> <ChangeBadge student={s} /></td>
                <td>{s.modality === 'online' ? 'Consultoria' : 'Presencial'}</td>
                <td>{s.modality === 'online' ? (s.plan_period ? PERIOD_LABEL[s.plan_period] : '—') : s.weekly_frequency ? `${s.weekly_frequency}x/semana` : '—'}</td>
                <td>{s.due_date ? <span className={dueOverdue(s) ? 'late-txt' : ''}>{fmtBR(s.due_date)}{dueOverdue(s) ? ' · venceu' : ''}</span> : s.due_day ? `dia ${s.due_day}` : '—'}</td>
                <td>{s.modality === 'online' ? (s.next_change_date ? fmtBR(s.next_change_date) : '—') : ''}</td>
                <td>{s.plan_value ? `R$ ${s.plan_value.toFixed(2).replace(".", ",")}` : '—'}</td>
                <td>{s.modality === 'presencial' ? (() => { const hr = s.hourly_rate_manual ? s.hourly_rate : computeHourlyRate(s.plan_value, s.weekly_frequency); return hr ? `R$ ${hr.toFixed(2).replace('.', ',')}` : '—' })() : ''}</td>
                <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: 'nowrap' }}><span className={`tag ${s.payment_status === 'em_dia' ? 'regenerativa' : s.payment_status === 'atrasado' ? 'pay-late' : 'warn'}`}>{s.payment_status === 'atrasado' ? 'Atrasado' : s.payment_status.replace('_', ' ')}</span>{showPaid(s) && <PaidChip s={s} />}</td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={8} className="muted">Nenhum aluno neste filtro.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
