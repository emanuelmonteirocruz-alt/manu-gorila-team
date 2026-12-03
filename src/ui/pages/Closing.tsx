import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../data/db'
import { closingRow, parsePayments, type ClosingRow, type PayState } from '../../domain/payments'
import { markPaidOn, undoPayment } from '../../data/repo'
import { ConfirmButton } from '../components/common'
import type { Student } from '../../domain/types'
import { fmtBR, toISODate } from '../../engine/metrics'
import { titleCase } from '../format'

const brl = (v: number) => `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
const TAG: Record<PayState, string> = { pago: 'regenerativa', pago_antes: 'regenerativa', sem_baixa: 'warn', aberto: 'warn', atrasado: 'pay-late' }
const label = (r: ClosingRow) =>
  r.state === 'pago' ? `Pago ${fmtBR(r.paidOn!).slice(0, 5)}`
  : r.state === 'pago_antes' ? `Pago antes (${fmtBR(r.paidOn!).slice(0, 5)})`
  : r.state === 'sem_baixa' ? 'Sem baixa'
  : r.state === 'atrasado' ? 'Atrasado'
  : r.student.due_date ? `Vence ${fmtBR(r.student.due_date).slice(0, 5)}` : 'Pendente'

/**
 * FECHAMENTO (caixa do mês): soma o valor mensal dos alunos ATIVOS (inativos ficam de fora),
 * separado em consultoria, presencial e geral, e quanto está em dia × a receber pelo status de pagamento.
 */
export default function Closing() {
  const students = useLiveQuery(async () => (await db.students.toArray()).filter((s) => !s._deleted && !s.archived), []) ?? []
  const payments = useLiveQuery(async () => parsePayments(await db.followups.toArray()), []) ?? []
  const [show, setShow] = useState<'online' | 'presencial' | null>(null)
  const today = toISODate(new Date()), monthKey = today.slice(0, 7)
  const group = (m: 'online' | 'presencial') => {
    const list = students.filter((s) => s.modality === m).map((s) => closingRow(s, payments, monthKey, today))
    const ok = list.reduce((a, r) => a + r.received, 0)
    const open = list.reduce((a, r) => a + r.open, 0)
    return { list, total: ok + open, ok, open, semValor: list.filter((r) => !r.student.plan_value).length }
  }
  const on = group('online'), pr = group('presencial')
  const total = on.total + pr.total, ok = on.ok + pr.ok
  const month = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })

  const Box = ({ title, g, k }: { title: string; g: ReturnType<typeof group>; k: 'online' | 'presencial' }) => (
    <div className="card grid close-card">
      <div className="row" style={{ justifyContent: 'space-between' }}><b>{title}</b><span className="muted">{g.list.length} {g.list.length === 1 ? 'aluno ativo' : 'alunos ativos'}</span></div>
      <div className="close-total">{brl(g.total)}</div>
      <div className="close-split"><span className="ok">Recebido {brl(g.ok)}</span><span className="open">A receber {brl(g.open)}</span></div>
      {g.semValor > 0 && <div className="muted">{g.semValor} sem valor cadastrado na ficha</div>}
      <button className="btn sm" onClick={() => setShow(show === k ? null : k)}>{show === k ? 'Esconder alunos' : 'Ver alunos'}</button>
      {show === k && <StudentList list={g.list} />}
    </div>
  )

  return (
    <>
      <div className="page-head">
        <div><h1>Fechamento</h1><div className="muted">Valores mensais dos alunos ativos · {month}</div></div>
      </div>
      <div className="grid">
        <div className="card grid close-card close-main">
          <b>Faturamento geral</b>
          <div className="close-total">{brl(total)}</div>
          <div className="close-split"><span className="ok">Recebido {brl(ok)}</span><span className="open">A receber {brl(total - ok)}</span></div>
          <div className="muted">Consultoria {brl(on.total)} · Presencial {brl(pr.total)}</div>
        </div>
        <div className="grid cols-2">
          <Box title="Consultoria" g={on} k="online" />
          <Box title="Presencial" g={pr} k="presencial" />
        </div>
        <div className="muted">Recebido = pagamentos registrados neste mês (pelo dia em que pagou). Para corrigir: Pagou ou Desfazer em "Ver alunos". Inativos não entram.</div>
      </div>
    </>
  )
}

/** Lista do Fechamento: quem pagou neste mês × quem falta, com marcar e desfazer. */
function StudentList({ list }: { list: ClosingRow[] }) {
  const sorted = [...list].sort((a, b) => a.student.full_name.localeCompare(b.student.full_name))
  const paid = sorted.filter((r) => r.state === 'pago'), before = sorted.filter((r) => r.state === 'pago_antes')
  const missing = sorted.filter((r) => r.state !== 'pago' && r.state !== 'pago_antes')
  return (
    <div className="grid" style={{ gap: 10 }}>
      <div className="cardio-list"><div className="group-title">Pagaram ({paid.length})</div>{paid.length ? paid.map((r) => <Row key={r.student.id} r={r} />) : <div className="muted">Ninguém com pagamento registrado neste mês.</div>}</div>
      {missing.length > 0 && <div className="cardio-list"><div className="group-title">Falta pagar ({missing.length})</div>{missing.map((r) => <Row key={r.student.id} r={r} />)}</div>}
      {before.length > 0 && <div className="cardio-list"><div className="group-title">Pagaram no mês anterior ({before.length})</div>{before.map((r) => <Row key={r.student.id} r={r} />)}</div>}
    </div>
  )
}

function Row({ r }: { r: ClosingRow }) {
  const [open, setOpen] = useState(false)
  const s = r.student
  const value = r.state === 'pago' ? r.received : s.plan_value ?? 0
  return (
    <div className="cardio-row close-row">
      <Link to={`/alunos/${s.id}?aba=aluno`}>{titleCase(s.full_name)}</Link>
      <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
        <b>{value ? brl(value) : '—'}</b><span className={`tag ${TAG[r.state]}`}>{label(r)}</span>
        {r.state === 'pago'
          ? <ConfirmButton label="Desfazer" confirmLabel="Desfazer?" className="btn sm" onConfirm={async () => { for (const p of r.payments) await undoPayment(s, p) }} />
          : r.state !== 'pago_antes' && <button className="btn sm" onClick={() => setOpen(!open)}>{open ? 'Fechar' : 'Pagou'}</button>}
      </span>
      {open && <PayForm s={s} onDone={() => setOpen(false)} />}
    </div>
  )
}

function PayForm({ s, onDone }: { s: Student; onDone: () => void }) {
  const [date, setDate] = useState(toISODate(new Date()))
  const [val, setVal] = useState(String(s.plan_value ?? '').replace('.', ','))
  return (
    <div className="row pay-form">
      <label>Dia <input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label>Valor <input inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} style={{ width: 90 }} /></label>
      <button className="btn primary sm" disabled={!date} onClick={async () => { await markPaidOn(s, date, Number(val.replace(',', '.')) || 0); onDone() }}>Confirmar</button>
    </div>
  )
}
