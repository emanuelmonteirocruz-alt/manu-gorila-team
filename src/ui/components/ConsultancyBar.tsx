import { useLiveQuery } from 'dexie-react-hooks'
import { Bell, Check, ChevronRight, MessageSquare } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePrimeIds } from './common'
import { db } from '../../data/db'
import { saveStudent, setManualChange, setStudentCycle } from '../../data/repo'
import { PERIOD_LABEL, PERIOD_WEEKS, changeStatus, currentPasteWeek, nextWeekToPaste, recentWeeks, suggestNextChange, type PlanPeriod } from '../../domain/plan'
import { cycleLabel, cycleStart, resolveCycleDow, rememberCycleDow } from '../../domain/cycle'
import type { Student } from '../../domain/types'
import { fmtBR, toISODate, weekStart } from '../../engine/metrics'

/** Treinos colados de cada aluno da consultoria: semanas (inícios do ciclo) e o dia do ciclo (null = sem ciclo ainda). */
export interface Pasted { weeks: Set<string>; dow: number | null }
export function usePastedWeeks(): Record<string, Pasted> {
  return useLiveQuery(async () => {
    const byStudent: Record<string, string[]> = {}
    for (const s of await db.sessions.toArray()) {
      if (s._deleted || s.source !== 'whatsapp') continue
      ;(byStudent[s.student_id] ??= []).push(s.date)
    }
    const keys: Record<string, { key: string; updated_at: string }[]> = {}
    for (const f of await db.followups.toArray()) if (!f._deleted && f.key.startsWith('ciclo:')) (keys[f.student_id] ??= []).push(f)
    const m: Record<string, Pasted> = {}
    for (const id of new Set([...Object.keys(byStudent), ...Object.keys(keys)])) {
      const dow = resolveCycleDow(byStudent[id] ?? [], keys[id] ?? [])
      rememberCycleDow(id, dow)
      m[id] = { dow, weeks: new Set((byStudent[id] ?? []).map((d) => weekStart(d, dow ?? 1))) }
    }
    return m
  }, []) ?? {}
}

/** Situação do aluno de consultoria: próxima semana a colar e se o ciclo atual já está coberto. */
export function consultState(student: Student, pasted: Pasted | undefined, today = toISODate(new Date())) {
  const weeks = [...(pasted?.weeks ?? [])].sort()
  const last = weeks[weeks.length - 1] ?? null
  const dow = pasted?.dow ?? null
  const next = nextWeekToPaste(student.plan_period, last, today, dow)
  const span = PERIOD_WEEKS[student.plan_period ?? 'semanal']
  // nos 2 últimos dias do ciclo já conta o ciclo seguinte (o treino mandado no fim do ciclo é o do próximo)
  const cur = currentPasteWeek(today, dow ?? 1)
  const covered = !!last && cur >= last && cur < nextWeekToPaste(student.plan_period, last, last, dow)
  // fim do ciclo: hora de mandar o treino do ciclo seguinte
  const endOfCycle = dow != null && cur !== weekStart(today, dow)
  return { last, next, covered, span, weeks, dow, endOfCycle }
}

/** Linha de semanas: ✓ = treino colado, • = semana sem treino; a última é a próxima a colar. */
export function WeekStrip({ pasted, next, span }: { pasted: Pasted | undefined; next: string; span: number }) {
  const list = recentWeeks(next, 4, new Date(next + 'T12:00:00').getDay())
  // semanas cobertas por um treino quinzenal/mensal também contam como enviadas
  const done = (w: string) => [...(pasted?.weeks ?? [])].some((p) => w >= p && w < addWeeks(p, span))
  return (
    <div className="week-strip" aria-label="Semanas enviadas">
      {list.map((w) => {
        const isNext = w === next
        const ok = !isNext && done(w)
        return (
          <span key={w} className={`wk ${ok ? 'ok' : ''} ${isNext ? 'next' : ''}`} title={isNext ? 'Próxima semana a colar' : ok ? 'Treino enviado' : 'Sem treino colado'}>
            {ok ? <Check size={12} strokeWidth={2.4} /> : isNext ? <ChevronRight size={12} strokeWidth={2.4} /> : null}
            {fmtBR(w).slice(0, 5)}
          </span>
        )
      })}
    </div>
  )
}
const addWeeks = (wk: string, n: number) => {
  const d = new Date(wk + 'T12:00:00')
  d.setDate(d.getDate() + 7 * n)
  return toISODate(d)
}

/**
 * Barra de contexto da consultoria: periodicidade (troca rápida), semanas enviadas, próxima troca
 * e o atalho principal "Colar semana de dd/mm" (abre o colar já com o aluno e a semana).
 */
export function ConsultancyBar({ student, showPaste = true, hideName = false, bare = false }: { student: Student; showPaste?: boolean; hideName?: boolean; bare?: boolean }) {
  const st = usePrimeIds().has(student.id) ? null : changeStatus(student)
  const pastedAll = usePastedWeeks()
  const pasted = pastedAll[student.id]
  const { next, span } = consultState(student, pasted)
  const upd = (patch: Partial<Student>) => saveStudent({ ...student, ...patch })
  return (
    <div className={bare ? 'grid' : `card grid consult-bar ${st ? `alert-${st.level}` : ''}`}>
      {!hideName && <div className="grid" style={{ gap: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div style={{ minWidth: 0 }}>
            <b style={{ fontSize: 17 }}>{student.full_name}</b>
            <div className="muted">Consultoria Online{student.phone ? ` · ${student.phone}` : ''}</div>
          </div>
          {st && <span className={`tag ${st.level === 'proximo' ? 'warn' : 'danger'}`}><Bell size={12} /> {st.label}</span>}
        </div>
        <div className="chips">
          {(Object.keys(PERIOD_LABEL) as PlanPeriod[]).map((p) => (
            <button key={p} type="button" className={`chip sm ${student.plan_period === p ? 'on' : ''}`}
              onClick={() => upd({ plan_period: p, next_change_date: student.next_change_date ?? suggestNextChange(p) })}>{PERIOD_LABEL[p]}</button>
          ))}
        </div>
      </div>}

      <WeekStrip pasted={pasted} next={next} span={span} />

      {showPaste && (
        <Link className="btn primary big wide" to={`/consultoria?aluno=${student.id}&semana=${next}`}>
          <MessageSquare size={18} strokeWidth={1.8} /> Colar semana de {fmtBR(next).slice(0, 5)}
        </Link>
      )}

      <div className="consult-facts">
        <label className="f"><span>Ciclo</span>
          <select id="consult-cycle" value={pasted?.dow ?? ''} onChange={(e) => e.target.value !== '' && setStudentCycle(student.id, cycleStart(toISODate(new Date()), Number(e.target.value)))}>
            {pasted?.dow == null && <option value="">Começa no 1º treino colado</option>}
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{cycleLabel(d)}</option>)}
          </select>
        </label>
        <label className="f"><span>Próxima troca de treino</span>
          <input id="consult-change" type="date" value={student.next_change_date ?? ''} onChange={(e) => setManualChange(student, e.target.value || null)} />
        </label>
      </div>
      {!student.plan_period && <div className="alert warn">Defina a periodicidade (Mensal, Quinzenal ou Semanal) para o app calcular a próxima semana e avisar a troca de treino.</div>}
    </div>
  )
}
