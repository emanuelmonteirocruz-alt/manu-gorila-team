import { useLiveQuery } from 'dexie-react-hooks'
import { waLink, waNumber } from '../../domain/whatsapp'
import { ChevronDown, ChevronRight, FileText, Pencil, Trash2, Image as ImageIcon, Smartphone, Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { jsPDF } from 'jspdf'
import { db } from '../../data/db'
import { getBrand } from '../../data/brand'
import { deleteSession, lastLoads, previousBests, isFirstSession, treinoDoDiaExtras, profileLookup, studentSessions } from '../../data/repo'
import { ConfirmButton } from './common'
import { challengeBase } from '../../data/reportData'
import { drawPreview } from '../../pdf/charts'
import { imageOf, shareImage, sharePdf, templateD } from '../../pdf/templates'
import { makeStory, saveStory, shareStory, storyMoment } from '../../pdf/story'
import type { Session, Student } from '../../domain/types'
import { fmtBR } from '../../engine/metrics'
import { SOURCE_LABEL } from '../format'
import { ExerciseLine } from '../pages/History'
import { SessionEditor } from './SessionEditor'
import { CardioPanel } from './CardioPanel'
import { LastLoadHint, setsOf } from './LastLoadHint'
import { cardioSummary } from '../../data/repo'

const WEEKDAY = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

/**
 * Treinos do aluno, mais recente primeiro. Tocar abre o treino (exercícios e séries)
 * com o PDF pronto para enviar pelo WhatsApp ou baixar — a qualquer momento depois da aula.
 */
export function SessionList({ student, limit = 30, initialOpen = null, from, to, bare, withSkipped, inPerson }: { student: Student; limit?: number; initialOpen?: string | null; from?: string; to?: string; bare?: boolean; withSkipped?: boolean; inPerson?: 'only' }) {
  const [open, setOpen] = useState<string | null>(initialOpen)
  const [all, setAll] = useState(false)
  const data = useLiveQuery(async () => {
    const list = (await studentSessions(student, from, to, { withSkipped, inPerson })).reverse()
    const ratings = (await db.ratings.toArray()).filter((r) => !r._deleted)
    const pseOf = (id: string) => {
      const rs = ratings.filter((r) => r.session_id === id)
      return (rs.find((r) => r.reported_by === 'student') ?? rs[0])?.pse ?? null
    }
    return list.map((s) => ({ s, pse: pseOf(s.id) }))
  }, [student.id, from, to, withSkipped, inPerson]) ?? []
  const shown = all ? data : data.slice(0, limit)
  return (
    <div className={bare ? 'grid' : 'card grid'}>
      {!bare && (
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Treinos feitos</h2>
          <span className="muted">{data.length} {data.length === 1 ? 'treino' : 'treinos'}</span>
        </div>
      )}
      {!data.length && !bare && <div className="muted">Nenhum treino ainda. Os treinos encerrados no Presencial aparecem aqui.</div>}
      <div className="session-list">
        {shown.map(({ s, pse }) => {
          const valid = s.exercises.reduce((a, e) => a + e.valid_sets, 0)
          const heavy = s.exercises.reduce((a, e) => a + e.heavy_sets, 0)
          const isOpen = open === s.id
          const day = WEEKDAY[new Date(s.date + 'T12:00:00').getDay()]
          return (
            <div key={s.id} className={`session-item ${isOpen ? 'open' : ''}`}>
              <button className="session-head" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}>
                {isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                <span className="session-title">
                  <b>{s.label}</b> <span className="muted">· {day} {fmtBR(s.date).slice(0, 5)}</span>
                  <small>{s.exercises.length} exercícios · {valid} séries{heavy ? ` · ${heavy} pesadas` : ''}{pse != null ? ` · PSE ${pse}` : ''}</small>
                </span>
                {/* origem só quando mistura (consultoria é sempre WhatsApp) */}
                {!(student.modality === 'online' && s.source === 'whatsapp') && <span className={`tag src-${s.source}`}>{SOURCE_LABEL[s.source] ?? s.source}</span>}
              </button>
              {isOpen && <SessionDetail student={student} session={s} pse={pse} />}
            </div>
          )
        })}
      </div>
      {data.length > limit && !all && <button className="btn" onClick={() => setAll(true)}>Ver todos os {data.length} treinos</button>}
    </div>
  )
}

function SessionDetail({ student, session, pse }: { student: Student; session: Session; pse: number | null }) {
  const [pdf, setPdf] = useState<{ doc: jsPDF; make: () => jsPDF; name: string; story: Promise<Blob>; moment: string | null } | null>(null)
  const [preview, setPreview] = useState(false)
  const [editing, setEditing] = useState(false)
  // cardio do dia do treino: o PDF é refeito quando um cardio é registrado ou apagado
  const cardioKey = useLiveQuery(async () => { const c = await cardioSummary(student.id, session.date, session.date); return `${c.sessions}-${c.kcal}` }, [student.id, session.date]) ?? ''
  const canvas = useRef<HTMLCanvasElement | null>(null)
  // progressão série a série de cada exercício contra a vez anterior (verde/vermelho)
  const lastMap = useLiveQuery(() => lastLoads(student.id, session), [student.id, session.id, session.updated_at]) ?? {}
  // o PDF fica pronto ao abrir o treino: o botão de enviar abre o WhatsApp na hora (sem espera)
  useEffect(() => {
    let alive = true
    ;(async () => {
      const lookup = await profileLookup()
      // atendimento presencial de aluno da consultoria: PDF no formato do presencial
      const online = student.modality === 'online' && session.source !== 'presencial'
      const brand = await getBrand()
      const o = { studentName: student.full_name, showName: true, showEmphasis: false, brand, modality: online ? 'online' as const : 'presencial' as const, challenge: online ? await challengeBase(student) : undefined }
      const bests = await previousBests(student.id, session)
      const ex = await treinoDoDiaExtras(student, session)
      const o2 = online ? { ...o, cardio: ex.cardio, monthSessions: ex.monthSessions } : { ...o, monthSessions: ex.monthSessions, weekDone: ex.weekDone, phase: ex.phase, challenge: ex.challenge, cardio: ex.cardio, prevSame: ex.prevSame, lastTop: ex.lastTop }
      const make = () => templateD(session, lookup, pse, o2, bests, ex.last)
      if (alive) { void imageOf(make); setPdf({ doc: make(), make, name: `treino-${student.full_name.split(' ')[0].toLowerCase()}-${session.date}.pdf`, story: makeStory(session, lookup, pse, student.full_name, brand), moment: storyMoment(session, bests, await isFirstSession(student.id, session)) }) }
    })()
    return () => { alive = false }
  }, [student, session, pse, cardioKey])
  useEffect(() => {
    if (preview && pdf && canvas.current) drawPreview(canvas.current, pdf.make)
  }, [preview, pdf])
  const phone = waNumber(student.phone)
  const wa = phone ? waLink(phone) : ''
  return (
    <div className="session-body grid">
      <div className="row stack-sm">
        <button className="btn primary" disabled={!pdf} onClick={() => pdf && shareImage(pdf.make, pdf.name)}><ImageIcon size={16} strokeWidth={1.8} /> Enviar imagem</button>
        <button className="btn sm" disabled={!pdf} onClick={() => pdf && sharePdf(pdf.doc, pdf.name)}><FileText size={14} strokeWidth={1.8} /> PDF</button>
        <button className={pdf?.moment ? 'btn ok' : 'btn sm'} disabled={!pdf} onClick={() => pdf && shareStory(pdf.story, pdf.name)}><Smartphone size={14} strokeWidth={1.8} /> Story Insta{pdf?.moment ? ` · ${pdf.moment}` : ''}</button>
        <button className="btn sm" disabled={!pdf} onClick={() => pdf && saveStory(pdf.story, pdf.name)} aria-label="Salvar story"><Download size={14} strokeWidth={1.8} /> Salvar</button>
        <button className="btn" disabled={!pdf} onClick={() => setPreview((v) => !v)}><FileText size={16} strokeWidth={1.8} /> {preview ? 'Esconder gráfico' : 'Ver gráfico'}</button>
        {wa && <a className="btn" href={wa} target="_blank" rel="noreferrer">Abrir conversa</a>}
      </div>
      {preview && <canvas ref={canvas} className="pdf-preview" aria-label="Gráfico do treino" />}
      {session.muscle_groups.length > 0 && <div className="muted">{session.muscle_groups.map((g) => g.replace('Perna - ', '')).join(', ')}</div>}
      <CardioPanel student={student} date={session.date} compact />
      {editing ? <SessionEditor session={session} pse={pse} onClose={() => setEditing(false)} /> : (<>
        {session.exercises.map((e) => <div key={e.id} className="grid" style={{ gap: 4 }}><ExerciseLine e={e} studentId={student.id} />{lastMap[e.exercise_key] && e.valid_sets > 0 && <LastLoadHint last={lastMap[e.exercise_key]} sets={setsOf(e)} date={session.date} />}</div>)}
        {!session.exercises.length && <div className="muted">Treino sem exercícios registrados.</div>}
      </>)}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        {!editing ? <button className="btn" onClick={() => setEditing(true)}><Pencil size={16} strokeWidth={1.8} /> Editar treino</button> : <span />}
        <ConfirmButton label={<><Trash2 size={16} strokeWidth={1.8} /> Excluir treino</>} confirmLabel="Toque de novo para excluir este treino" onConfirm={() => deleteSession(session.id)} />
      </div>
    </div>
  )
}
