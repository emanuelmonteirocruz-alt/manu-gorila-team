import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock, Check, Play, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { db, nowISO, save, softDelete, uid } from '../../data/db'
import { DOW_LONG, DOW_SHORT, endTime, slotsFor, weekSlots, type Slot } from '../../domain/agenda'
import type { Student } from '../../domain/types'
import { fmtBR, toISODate } from '../../engine/metrics'
import { titleCase } from '../format'
import { useStudents } from './common'

/** AGENDA (Painel): aulas do presencial de hoje ou da semana, com Iniciar treino, cancelar e agendar avulso. */
export function AgendaCard() {
  const students = useStudents('presencial') ?? []
  const items = useLiveQuery(() => db.schedule.toArray(), []) ?? []
  const today = toISODate(new Date())
  const doneToday = useLiveQuery(async () => new Set((await db.sessions.where('date').equals(today).toArray()).filter((s) => !s._deleted).map((s) => s.student_id)), [today]) ?? new Set<string>()
  const [view, setView] = useState<'hoje' | 'semana'>('hoje')
  const [adding, setAdding] = useState(false)
  const nameOf = (id: string) => students.find((s) => s.id === id)?.full_name
  const todaySlots = slotsFor(items, today).filter((x) => nameOf(x.studentId))
  const hasAny = items.some((x) => !x._deleted && x.kind !== 'cancelado')

  const cancel = (sl: Slot) => sl.kind === 'avulso'
    ? softDelete(db.schedule, sl.itemId)
    : save(db.schedule, { id: uid(), student_id: sl.studentId, kind: 'cancelado', date: sl.date, time: sl.time, minutes: sl.minutes, created_at: nowISO(), updated_at: nowISO() })

  const row = (sl: Slot, showDay = false) => {
    const done = sl.date === today && doneToday.has(sl.studentId)
    return (
      <div key={sl.itemId + sl.date} className={`agenda-row ${done ? 'done' : ''}`}>
        <span className="agenda-time">{sl.time}<small>{endTime(sl.time, sl.minutes)}</small></span>
        <Link to={`/alunos/${sl.studentId}`} className="agenda-name">
          <b>{titleCase(nameOf(sl.studentId) ?? '')}</b>
          <small className="muted">{showDay ? `${fmtBR(sl.date).slice(0, 5)} · ` : ''}{sl.kind === 'avulso' ? 'aula avulsa' : 'horário fixo'}</small>
        </Link>
        <span className="row" style={{ gap: 6, flexWrap: 'nowrap', flexShrink: 0 }}>
          {done ? <span className="tag ok"><Check size={13} /> feito</span>
            : sl.date === today ? <Link className="btn sm primary" to={`/presencial?aluno=${sl.studentId}`}><Play size={14} strokeWidth={1.8} /> Iniciar</Link> : null}
          {!done && <button className="btn icon" title={sl.kind === 'avulso' ? 'Excluir aula' : 'Cancelar neste dia'} aria-label="Cancelar aula" onClick={() => cancel(sl)}><X size={15} /></button>}
        </span>
      </div>
    )
  }

  return (
    <div className="card grid agenda-card" style={{ marginBottom: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0 }}><CalendarClock size={16} strokeWidth={1.8} /> Agenda {view === 'hoje' && <span className="muted" style={{ fontWeight: 500 }}>· {todaySlots.length} {todaySlots.length === 1 ? 'aula hoje' : 'aulas hoje'}</span>}</h2>
        <span className="chips">
          <button className={`chip sm ${view === 'hoje' ? 'on' : ''}`} onClick={() => setView('hoje')}>Hoje</button>
          <button className={`chip sm ${view === 'semana' ? 'on' : ''}`} onClick={() => setView('semana')}>Semana</button>
          <button className="chip sm" onClick={() => setAdding((v) => !v)}><Plus size={14} /> Agendar</button>
        </span>
      </div>
      {adding && <AddSlot students={students} onDone={() => setAdding(false)} />}
      {view === 'hoje' ? (
        todaySlots.length ? <div className="agenda-list">{todaySlots.map((s) => row(s))}</div>
          : <div className="empty">{hasAny ? 'Nenhuma aula hoje.' : 'Cadastre os horários fixos na ficha de cada aluno presencial (Resumo → Horários) ou toque em Agendar.'}</div>
      ) : (
        <div className="grid" style={{ gap: 10 }}>
          {weekSlots(items, today).map((d) => {
            const sl = d.slots.filter((x) => nameOf(x.studentId))
            return (
              <div key={d.date}>
                <div className="agenda-day">{d.date === today ? 'Hoje' : DOW_LONG[new Date(d.date + 'T12:00:00').getDay()]} · {fmtBR(d.date).slice(0, 5)} <span className="muted">({sl.length})</span></div>
                {sl.length ? <div className="agenda-list">{sl.map((s) => row(s))}</div> : <div className="muted" style={{ fontSize: 13 }}>livre</div>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Aula avulsa (reposição, aula extra). */
function AddSlot({ students, onDone }: { students: Student[]; onDone: () => void }) {
  const [sid, setSid] = useState('')
  const [date, setDate] = useState(toISODate(new Date()))
  const [time, setTime] = useState('07:00')
  const [minutes, setMinutes] = useState(60)
  return (
    <div className="agenda-add">
      <label className="f">Aluno<select value={sid} onChange={(e) => setSid(e.target.value)}><option value="">Escolha</option>{students.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></label>
      <label className="f">Dia<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="f">Hora<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      <label className="f">Duração<select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{[30, 45, 60, 75, 90].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
      <button className="btn primary" disabled={!sid || !time} onClick={async () => {
        await save(db.schedule, { id: uid(), student_id: sid, kind: 'avulso', date, time, minutes, created_at: nowISO(), updated_at: nowISO() })
        onDone()
      }}>Salvar aula</button>
    </div>
  )
}

/** HORÁRIOS FIXOS do aluno presencial (ficha): dias da semana e hora; a agenda monta sozinha toda semana. */
export function ScheduleEditor({ student }: { student: Student }) {
  const items = (useLiveQuery(() => db.schedule.where('student_id').equals(student.id).toArray(), [student.id]) ?? []).filter((x) => !x._deleted && x.kind === 'fixo').sort((a, b) => (a.dow ?? 0) - (b.dow ?? 0) || a.time.localeCompare(b.time))
  const [dows, setDows] = useState<number[]>([])
  const [time, setTime] = useState('07:00')
  const [minutes, setMinutes] = useState(60)
  return (
    <div className="card grid">
      <b><CalendarClock size={16} strokeWidth={1.8} style={{ verticalAlign: -3 }} /> Horários fixos</b>
      {items.length ? (
        <div className="chips">
          {items.map((x) => (
            <span key={x.id} className="chip sm on" style={{ gap: 6 }}>{DOW_SHORT[x.dow ?? 0]} {x.time}
              <button className="btn icon" style={{ padding: 0, minHeight: 0, border: 0, background: 'none' }} aria-label="Remover horário" onClick={() => softDelete(db.schedule, x.id)}><Trash2 size={13} /></button>
            </span>
          ))}
        </div>
      ) : <div className="muted">Nenhum horário fixo. Escolha os dias e a hora: as aulas aparecem na Agenda do Painel toda semana.</div>}
      <div className="chips">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} type="button" className={`chip sm ${dows.includes(d) ? 'on' : ''}`} onClick={() => setDows((v) => (v.includes(d) ? v.filter((x) => x !== d) : [...v, d]))}>{DOW_SHORT[d]}</button>)}
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
        <label className="f" style={{ width: 120 }}>Hora<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="f" style={{ width: 120 }}>Duração<select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{[30, 45, 60, 75, 90].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
        <button className="btn primary" disabled={!dows.length || !time} onClick={async () => {
          for (const d of dows) await save(db.schedule, { id: uid(), student_id: student.id, kind: 'fixo', dow: d, time, minutes, created_at: nowISO(), updated_at: nowISO() })
          setDows([])
        }}><Plus size={15} /> Adicionar {dows.length > 1 ? `${dows.length} horários` : 'horário'}</button>
      </div>
      <div className="muted" style={{ fontSize: 12 }}>Para reposição ou aula extra, use "Agendar" na Agenda do Painel. Sem aula num dia? Toque no ✕ do horário na Agenda (cancela só aquele dia).</div>
    </div>
  )
}

