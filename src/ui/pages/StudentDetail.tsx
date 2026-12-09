import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, Dumbbell, History as HistoryIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { db, save } from '../../data/db'
import { consultCurrentWeek, mergeIntoStudent, resetTimeline } from '../../data/repo'
import { fmtBR } from '../../engine/metrics'
import type { Student } from '../../domain/types'
import NextCycle from '../components/NextCycle'
import { CardioPanel } from '../components/CardioPanel'
import { NutritionPanel } from '../components/NutritionPanel'
import { ChangeBadge, ConfirmButton, PayBadge, StudentForm } from '../components/common'
import { ConsultancyBar } from '../components/ConsultancyBar'
import { StudentFeedback } from '../components/FollowUps'
import { WeeklyTable } from '../components/WeeklyTable'
import { SessionList } from '../components/SessionList'
import { FocusCheck } from '../components/FocusCheck'
import { AnamnesePanel } from '../components/AnamnesePanel'
import TrainerNotes from '../components/TrainerNotes'
import { ConsultSummary, PasteWeekButton, PresencialSummary, ReportsMenu, WeeksPanel } from '../components/StudentTabs'

type Tab = 'resumo' | 'treinos' | 'montar' | 'evolucao' | 'aluno'

/** Abas antigas (links já salvos) → abas novas. */
function tabFrom(aba: string | null, treino: string | null): Tab {
  if (treino) return 'treinos'
  switch (aba) {
    case 'copiloto': case 'montar': return 'montar'
    case 'anamnese': case 'ficha': case 'aluno': return 'aluno'
    case 'historico': case 'treinos': return 'treinos'
    case 'evolucao': return 'evolucao'
    default: return 'resumo'
  }
}

export default function StudentDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const student = useLiveQuery(() => db.students.get(id!), [id])
  const [params, setParams] = useSearchParams()
  const [tab0, setTab] = useState<Tab>(tabFrom(params.get('aba'), params.get('treino')))
  const [build, setBuild] = useState<'ia' | 'colar'>('ia') // Montar: gerar automático ou colar do WhatsApp
  const [openSession, setOpenSession] = useState<string | null>(params.get('treino'))
  if (!student) return <div className="muted">Carregando…</div>
  const online = student.modality === 'online'
  // a ficha (antiga aba Aluno) agora fica no Resumo, na consultoria e no presencial
  const tab: Tab = tab0 === 'aluno' ? 'resumo' : tab0
  // a aba fica no endereço: ao voltar de um relatório, a página reabre na mesma aba
  const go = (t: Tab) => { setTab(t); setParams((p) => { const n = new URLSearchParams(p); n.set('aba', t); n.delete('treino'); return n }, { replace: true }); window.scrollTo({ top: 0 }) }
  const tabs: [Tab, string][] = online
    ? [['resumo', 'Resumo'], ['treinos', 'Treinos'], ['montar', 'Montar'], ['evolucao', 'Evolução']]
    : [['resumo', 'Resumo'], ['treinos', 'Treinos'], ['evolucao', 'Evolução']]
  // ficha recolhida (o Resumo mostra a situação primeiro); abre sozinha pelo link "Ficha" (#ficha)
  const fichaOpen = !online || window.location.hash === '#ficha'
  const ficha = (
    <details className="card fold" id="ficha" open={fichaOpen}>
      <summary><b>Ficha do aluno</b><span className="muted">plano, pagamento{online ? ', nível e ênfase' : ''}</span></summary>
      <StudentForm key={student.id + student.modality + String(student.archived)} initial={student} onDeleted={() => nav('/alunos')} />
    </details>
  )
  // inativar e zerar base num cartão só (excluir fica na ficha)
  const moreCard = (
    <details className="card fold">
      <summary><b>Mais opções</b><span className="muted">inativar · zerar base{online ? '' : ' · juntar'}</span></summary>
      <div className="grid" style={{ gap: 10 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="muted">{student.archived ? 'Inativo: fora das listas, do fechamento e dos avisos.' : 'Parou? Inative: o histórico fica guardado.'}</span>
          {student.archived
            ? <button className="btn primary" onClick={() => save(db.students, { ...student, archived: false })}>Reativar aluno</button>
            : <ConfirmButton label="Inativar aluno" confirmLabel="Confirmar: inativar (o histórico fica guardado)" onConfirm={() => save(db.students, { ...student, archived: true })} />}
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="muted">Voltou depois de muito tempo? Os treinos antigos saem dos gráficos (não são apagados).</span>
          <ConfirmButton label="Novo Aluno (Zerar Base)" confirmLabel="Confirmar: zerar linha do tempo" onConfirm={() => resetTimeline(student)} />
        </div>
        {!online && <MergeRow student={student} onDone={(id) => nav(`/alunos/${id}?aba=treinos`)} />}
      </div>
    </details>
  )
  return (
    <>
      <div className="page-head">
        <div>
          <h1><button className="btn icon back-btn" aria-label="Voltar" title="Voltar" onClick={() => (window.history.length > 1 ? nav(-1) : nav('/alunos'))}><ChevronLeft size={20} /></button>{student.full_name} <ChangeBadge student={student} /> <PayBadge student={student} /></h1>
          <div className="muted">{online ? `Consultoria Online${student.plan_period ? ` · ${student.plan_period}` : ''}` : `Personal Presencial · ${student.sex === 'F' ? 'Feminino' : 'Masculino'} · Mensal`}</div>
        </div>
      </div>
      {student.archived && <div className="alert warn" style={{ marginBottom: 10 }}><span><b>Aluno inativo.</b> O histórico está guardado. <button className="btn sm link-btn" onClick={() => save(db.students, { ...student, archived: false })}>Reativar</button></span></div>}
      <div className="tabs-bar" role="tablist">
        {tabs.map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} className={`tab-btn ${tab === t ? 'on' : ''}`} onClick={() => go(t)}>{l}</button>)}
      </div>

      {tab === 'resumo' && (
        <div className="grid">
          {online
            ? <>
                <div className="card grid situation-card">
                  <ConsultSummary student={student} bare />
                  <ConsultancyBar student={student} showPaste={false} hideName bare />
                </div>
                <StudentFeedback student={student} />
                <div id="anamnese-panel"><AnamnesePanel student={student} onGoCycle={() => go('montar')} /></div>
                <NutritionPanel student={student} />
                {ficha}
                {moreCard}
              </>
            : <>
                {ficha}
                <TrainerNotes student={student} />
                <NutritionPanel student={student} />
                {moreCard}
              </>}
        </div>
      )}

      {tab === 'treinos' && (online
        ? <div className="grid"><WeeksPanel student={student} /><InPersonCard student={student} openSession={openSession} /></div>
        : <div className="grid">
            <PresencialSummary student={student} goTreinos={(sid) => setOpenSession(sid ?? null)} />
            <CardioPanel student={student} />
            <SessionList key={openSession ?? ''} student={student} initialOpen={openSession} />
          </div>)}

      {tab === 'montar' && online && (
        <div className="grid">
          <div className="chips build-choice">
            <button type="button" className={`chip ${build === 'ia' ? 'on' : ''}`} onClick={() => setBuild('ia')}>Gerar automático</button>
            <button type="button" className={`chip ${build === 'colar' ? 'on' : ''}`} onClick={() => setBuild('colar')}>Colar do WhatsApp</button>
          </div>
          {build === 'colar' ? (
            <div className="card grid">
              <b>Colar o treino que você montou no WhatsApp</b>
              <div className="muted">Cole o texto (Treino A, Treino B…). O app lê, confere com a anamnese e salva como a próxima semana.</div>
              <div className="row stack-sm"><PasteWeekButton student={student} /></div>
            </div>
          ) : (<>
            <NextCycle student={student} onOpenAnamnese={() => go('resumo')} />
          </>)}
        </div>
      )}

      {tab === 'evolucao' && (
        <div className="grid">
          <ReportsMenu student={student} />
          <FocusCheck student={student} />
          <WeeklyTable student={student} />
          <div><Link className="btn" to={`/historico?aluno=${student.id}`}><HistoryIcon size={16} strokeWidth={1.8} /> Histórico completo</Link></div>
        </div>
      )}

    </>
  )
}

/** Consultoria: atendimentos presenciais avulsos (sem segundo cadastro; fora das semanas e do Fechamento). */
function InPersonCard({ student, openSession }: { student: Student; openSession: string | null }) {
  const n = useLiveQuery(async () => (await db.sessions.where('student_id').equals(student.id).toArray()).filter((x) => !x._deleted && x.source === 'presencial').length, [student.id]) ?? 0
  const week = useLiveQuery(() => consultCurrentWeek(student), [student.id]) ?? []
  const [pick, setPick] = useState<null | 'menu' | 'consult'>(null)
  return (
    <div className="card grid">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Atendimentos presenciais</h2>
        <button className={`btn sm ${pick ? 'primary' : ''}`} onClick={() => setPick(pick ? null : 'menu')}><Dumbbell size={15} strokeWidth={1.8} /> Iniciar atendimento</button>
      </div>
      {pick === 'menu' && (
        <div className="big-tiles">
          <Link className="tile" to={`/presencial?aluno=${student.id}&livre=1`}>Treino presencial<small>montar na hora (A, B, C…)</small></Link>
          <button className="tile" disabled={!week.length} onClick={() => setPick('consult')}>Treino da consultoria<small>{week.length ? `${week.length} treinos da semana de ${fmtBR(week[0].date).slice(0, 5)}` : 'nenhum treino colado'}</small></button>
        </div>
      )}
      {pick === 'consult' && (
        <div className="big-tiles">
          {week.map((c) => (
            <Link key={c.id} className="tile" to={`/presencial?aluno=${student.id}&consulta=${c.id}`}>{c.label}<small>{c.exercises.length} exercícios</small><small>{c.muscle_groups.map((g) => g.replace('Perna - ', '')).join(', ')}</small></Link>
          ))}
        </div>
      )}
      {n > 0 ? <SessionList key={openSession ?? ''} student={student} initialOpen={openSession} inPerson="only" bare limit={10} /> : <div className="muted">Nenhum ainda.</div>}
    </div>
  )
}

/** Presencial duplicado de um aluno da consultoria: passa os treinos para o cadastro da consultoria e inativa este. */
function MergeRow({ student, onDone }: { student: Student; onDone: (id: string) => void }) {
  const consult = useLiveQuery(async () => (await db.students.toArray()).filter((s) => !s._deleted && !s.archived && s.modality === 'online').sort((a, b) => a.full_name.localeCompare(b.full_name)), []) ?? []
  const [to, setTo] = useState('')
  const target = consult.find((s) => s.id === to)
  return (
    <div className="row" style={{ justifyContent: 'space-between' }}>
      <span className="muted">É aluno da consultoria? Junte: os treinos vão para o perfil da consultoria e este cadastro fica inativo.</span>
      <span className="row" style={{ gap: 6 }}>
        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Aluno da consultoria">
          <option value="">Escolher aluno…</option>
          {consult.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
        </select>
        <ConfirmButton label="Juntar" className="btn" confirmLabel={`Confirmar: juntar com ${target?.full_name.split(' ')[0] ?? ''}`} disabled={!target} onConfirm={async () => { if (target) { await mergeIntoStudent(student, target); onDone(target.id) } }} />
      </span>
    </div>
  )
}
