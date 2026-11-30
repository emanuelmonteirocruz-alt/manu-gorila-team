import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../data/db'
import { closingRow, parsePayments, type ClosingRow, type PayState } from '../../domain/payments'
import { fmtBR, toISODate } from '../../engine/metrics'
import { titleCase } from '../format'

const brl = (v: number) => `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
const TAG: Record<PayState, string> = { pago: 'regenerativa', pago_antes: 'regenerativa', em_dia: 'regenerativa', aberto: 'warn', atrasado: 'pay-late' }
const label = (r: ClosingRow) =>
  r.state === 'pago' ? `Pago ${fmtBR(r.paidOn!).slice(0, 5)}`
  : r.state === 'pago_antes' ? `Pago antes (${fmtBR(r.paidOn!).slice(0, 5)})`
  : r.state === 'em_dia' ? 'Em dia'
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
      {show === k && (
        <div className="cardio-list">
          {[...g.list].sort((a, b) => a.student.full_name.localeCompare(b.student.full_name)).map((r) => (
            <Link key={r.student.id} to={`/alunos/${r.student.id}?aba=aluno`} className="cardio-row">
              <span>{titleCase(r.student.full_name)}</span>
              <span className="row" style={{ gap: 6 }}><b>{r.student.plan_value ? brl(r.student.plan_value) : '—'}</b><span className={`tag ${TAG[r.state]}`}>{label(r)}</span></span>
            </Link>
          ))}
        </div>
      )}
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
        <div className="muted">Recebido = pagamentos com baixa no botão "Pagou" neste mês (pelo dia em que pagou). A receber = vencimentos até o fim do mês ainda sem baixa, pendentes e atrasados. Quem pagou adiantado no mês anterior não entra de novo. Alunos sem nenhum registro de pagamento seguem o status da ficha. Inativos não entram.</div>
      </div>
    </>
  )
}
