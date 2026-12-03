import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock, Check, Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { db, getKV, setKV } from '../../data/db'
import { DOW_SHORT, endTime } from '../../domain/agenda'
import type { CalEvent } from '../../domain/gcal'
import { addDays, fmtBR, toISODate } from '../../engine/metrics'
import { titleCase } from '../format'
import { useStudents } from './common'

interface AgSlot { itemId: string; studentId: string; date: string; time: string; minutes: number; title: string }

const normTitle = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const readPref = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const writePref = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* sem armazenamento */ } }
const KEY_ALIAS = 'gcal_aliases'
const KEY_URL = 'gcal_ics_url', KEY_CACHE = 'gcal_ics_cache'

/** Eventos do Google Agenda (link iCal secreto) entre duas datas — com cópia guardada para abrir sem internet. */
function useGoogleEvents(from: string, to: string, presencial: { id: string; full_name: string }[], everyone: { id: string; full_name: string }[], aliases: Record<string, string>) {
  const url = useLiveQuery(() => getKV<string>(KEY_URL, ''), []) ?? ''
  const [ics, setIcs] = useState<{ text: string; at: string } | null>(null)
  const [state, setState] = useState<'off' | 'loading' | 'ok' | 'error'>('off')
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!url) { setState('off'); setIcs(null); return }
    let alive = true
    void (async () => {
      const cached = await getKV<{ text: string; at: string } | null>(KEY_CACHE, null)
      if (cached && alive) setIcs(cached)
      setState('loading')
      try {
        const r = await fetch(`/api/ics?url=${encodeURIComponent(url)}`)
        const text = await r.text()
        if (!r.ok) throw new Error(text || `erro ${r.status}`)
        const v = { text, at: new Date().toISOString() }
        await setKV(KEY_CACHE, v)
        if (alive) { setIcs(v); setState('ok'); setErr('') }
      } catch (e) {
        if (alive) { setState('error'); setErr((e as Error).message) }
      }
    })()
    const t = setInterval(() => setTick((x) => x + 1), 10 * 60 * 1000) // atualiza a cada 10 min
    return () => { alive = false; clearInterval(t) }
  }, [url, tick])
  const [events, setEvents] = useState<(CalEvent & { key: string; routine: boolean })[]>([])
  useEffect(() => {
    if (!ics) { setEvents([]); return }
    let alive = true
    void import('../../domain/gcal').then(({ eventsBetween, matchStudent, isRoutine, titleKey }) => {
      try {
        // aluno do presencial primeiro (a agenda é de atendimentos); vínculo salvo vale para qualquer aluno
        const ev = eventsBetween(ics.text, from, to).map((e) => ({
          ...e, key: titleKey(e.title), routine: isRoutine(e.title) || aliases[titleKey(e.title)] === 'none',
          studentId: matchStudent(e.title, presencial, aliases) ?? matchStudent(e.title, everyone, aliases),
        }))
        if (alive) setEvents(ev)
      } catch { if (alive) { setEvents([]); setState('error'); setErr('não consegui ler o calendário') } }
    })
    return () => { alive = false }
  }, [ics, from, to, everyone.map((s) => s.id).join(','), JSON.stringify(aliases)])
  return { url, events, state, err, at: ics?.at, refresh: () => setTick((x) => x + 1) }
}

/** AGENDA (Painel): atendimentos de hoje ou da semana lidos do Google Agenda, com Iniciar treino para o aluno reconhecido. */
export function AgendaCard() {
  const everyone = useStudents() ?? []
  const presencial = everyone.filter((s) => s.modality === 'presencial')
  const aliases = useLiveQuery(() => getKV<Record<string, string>>(KEY_ALIAS, {}), []) ?? {}
  // escolhas da Agenda ficam guardadas no aparelho (Semana + Tudo continuam marcados ao voltar)
  const [showAll, setShowAllS] = useState(() => readPref('mgt_agenda_all') === '1')
  const setShowAll = (f: (v: boolean) => boolean) => setShowAllS((v) => { const n = f(v); writePref('mgt_agenda_all', n ? '1' : '0'); return n })
  const [linkOpen, setLinkOpen] = useState(false)
  const [aliasOpen, setAliasOpen] = useState(false)
  // nome do evento como aparece na agenda (para a lista de vínculos)
  const titleOf = (k: string) => g.events.find((e) => e.key === k)?.title ?? k
  const today = toISODate(new Date())
  const weekEnd = addDays(today, 6)
  const doneToday = useLiveQuery(async () => new Set((await db.sessions.where('date').equals(today).toArray()).filter((s) => !s._deleted).map((s) => s.student_id)), [today]) ?? new Set<string>()
  const [view, setViewS] = useState<'hoje' | 'semana'>(() => (readPref('mgt_agenda_view') === 'semana' ? 'semana' : 'hoje'))
  const setView = (v: 'hoje' | 'semana') => { setViewS(v); writePref('mgt_agenda_view', v) }
  const [gOpen, setGOpen] = useState(false)
  const g = useGoogleEvents(today, weekEnd, presencial, everyone, aliases)
  const nameOf = (id: string) => everyone.find((s) => s.id === id)?.full_name

  /** Aulas de um dia: só o que está no Google Agenda (o app é só leitor). */
  const dayList = (date: string): AgSlot[] => g.events.filter((e) => e.date === date && (showAll || !!e.studentId))
    .map((e) => ({ itemId: e.uid, studentId: e.studentId ?? '', date, time: e.time, minutes: e.minutes, title: e.title }))
  const todaySlots = dayList(today)
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i))
  const [pick, setPick] = useState(today) // dia escolhido na faixa do celular

  const row = (sl: AgSlot) => {
    const done = sl.date === today && !!sl.studentId && doneToday.has(sl.studentId)
    const label = sl.studentId ? titleCase(nameOf(sl.studentId) ?? '') : sl.title ?? ''
    return (
      <div key={sl.itemId + sl.date} className={`agenda-row ${done ? 'done' : ''}`}>
        <span className="agenda-time">{sl.time}<small>{endTime(sl.time, sl.minutes)}</small></span>
        {sl.studentId
          ? <Link to={`/alunos/${sl.studentId}`} className="agenda-name"><b>{label}</b>{normTitle(sl.title) !== normTitle(label) && <small className="muted">{sl.title}</small>}</Link>
          : <span className="agenda-name"><b>{label}</b></span>}
        <span className="row" style={{ gap: 6, flexWrap: 'nowrap', flexShrink: 0 }}>
          {done ? <span className="tag ok"><Check size={13} /> feito</span>
            : sl.date === today && sl.studentId ? <Link className="btn sm primary" to={`/presencial?aluno=${sl.studentId}`}><Play size={14} strokeWidth={1.8} /> Iniciar</Link> : null}
        </span>
      </div>
    )
  }

  return (
    <div className="card grid agenda-card">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0 }}><CalendarClock size={16} strokeWidth={1.8} /> Agenda {view === 'hoje' && <span className="muted" style={{ fontWeight: 500 }}>· {todaySlots.length} {todaySlots.length === 1 ? 'aula hoje' : 'aulas hoje'}</span>}</h2>
        <span className="chips">
          <button className={`chip sm ${view === 'hoje' ? 'on' : ''}`} onClick={() => setView('hoje')}>Hoje</button>
          <button className={`chip sm ${view === 'semana' ? 'on' : ''}`} onClick={() => setView('semana')}>Semana</button>
          {g.url && <button className={`chip sm ${showAll ? 'on' : ''}`} onClick={() => setShowAll((v) => !v)} title="Mostrar também os eventos que não são de aluno">Tudo</button>}
          {!g.url && <button className={`chip sm ${gOpen ? 'on' : ''}`} onClick={() => setGOpen((v) => !v)}>Conectar Google</button>}
        </span>
      </div>
      {gOpen && !g.url && <GoogleConnect url={g.url} state={g.state} err={g.err} at={g.at} unmatched={[]} onRefresh={g.refresh} />}
      {view === 'hoje' ? (
        todaySlots.length ? <div className="agenda-list">{todaySlots.map((s) => row(s))}</div>
          : <div className="empty">{g.url ? 'Nenhum atendimento hoje no Google Agenda.' : 'Conecte o Google Agenda para ver os atendimentos aqui.'}</div>
      ) : (
        <>
          {/* computador / tablet deitado: 7 colunas, como a visão de semana do calendário */}
          <div className="week-cols only-wide">
            {week.map((date) => {
              const sl = dayList(date)
              return (
                <div key={date} className={`week-col ${date === today ? 'today' : ''}`}>
                  <div className="week-col-head"><b>{date === today ? 'Hoje' : DOW_SHORT[new Date(date + 'T12:00:00').getDay()]}</b> <span>{fmtBR(date).slice(0, 5)}</span></div>
                  {sl.length ? sl.map((x) => (
                    <Link key={x.itemId} to={x.studentId ? (x.date === today ? `/presencial?aluno=${x.studentId}` : `/alunos/${x.studentId}`) : '#'} className={`week-item ${x.studentId ? '' : 'other'}`} title={x.title}>
                      <b>{x.time}</b><span>{x.studentId ? titleCase(nameOf(x.studentId) ?? '').split(' ').slice(0, 2).join(' ') : x.title}</span>
                    </Link>
                  )) : <div className="muted" style={{ fontSize: 12 }}>livre</div>}
                </div>
              )
            })}
          </div>
          {/* celular: faixa com os dias; toque no dia para ver os horários */}
          <div className="only-narrow grid" style={{ gap: 8 }}>
            <div className="day-strip">
              {week.map((date) => {
                const n = dayList(date).length
                return (
                  <button key={date} className={`day-pill ${pick === date ? 'on' : ''}`} onClick={() => setPick(date)}>
                    <small>{date === today ? 'hoje' : DOW_SHORT[new Date(date + 'T12:00:00').getDay()]}</small>
                    <b>{date.slice(8, 10)}</b>
                    <span>{n || '·'}</span>
                  </button>
                )
              })}
            </div>
            {dayList(pick).length ? <div className="agenda-list">{dayList(pick).map((x) => row(x))}</div> : <div className="empty">Dia livre.</div>}
          </div>
        </>
      )}
      {g.url && (() => {
        // nomes que não viraram aluno (sem rotina: feedback, vencimento…) — vincular uma vez
        const pend = [...new Map(g.events.filter((e) => !e.studentId && !e.routine).map((e) => [e.key, e.title])).entries()]
        return pend.length > 0 && (
          <div className="agenda-link">
            <button className="btn sm link-btn muted" style={{ fontSize: 12, justifySelf: 'start', padding: 0, minHeight: 0 }} onClick={() => setLinkOpen((v) => !v)}>{linkOpen ? 'fechar' : `${pend.length} sem aluno · vincular`}</button>
            {linkOpen && pend.map(([k, t]) => (
              <label key={k} className="agenda-link-row"><b>{t}</b>
                <select value="" onChange={async (e) => { if (e.target.value) await setKV(KEY_ALIAS, { ...aliases, [k]: e.target.value }) }}>
                  <option value="">Escolha o aluno…</option>
                  <optgroup label="Presencial">{presencial.map((s) => <option key={s.id} value={s.id}>{titleCase(s.full_name)}</option>)}</optgroup>
                  <optgroup label="Consultoria (atendimento presencial)">{everyone.filter((s) => s.modality === 'online').map((s) => <option key={s.id} value={s.id}>{titleCase(s.full_name)}</option>)}</optgroup>
                  <option value="none">Não é aluno (esconder)</option>
                </select>
              </label>
            ))}
          </div>
        )
      })()}
      {aliasOpen && Object.keys(aliases).length > 0 && (
        <div className="agenda-link">
          <b style={{ fontSize: 13 }}>Nomes vinculados</b>
          {Object.entries(aliases).map(([k, v]) => (
            <div key={k} className="agenda-link-row">
              <span><b>{titleOf(k)}</b> → {v === 'none' ? 'não é aluno' : titleCase(nameOf(v) ?? 'aluno removido')}</span>
              <button className="btn sm" onClick={async () => { const n = { ...aliases }; delete n[k]; await setKV(KEY_ALIAS, n) }}>Desfazer</button>
            </div>
          ))}
          <span className="muted" style={{ fontSize: 12 }}>Ao desfazer, o nome volta para "sem aluno · vincular" e você escolhe de novo.</span>
        </div>
      )}
      {g.url && (
        <div className="agenda-foot">
          {g.state === 'error' ? <span className="late-txt">Google: {g.err}</span> : <span>Google Agenda{g.at ? ` · atualizado ${new Date(g.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}{g.state === 'loading' ? ' · atualizando…' : ''}</span>}
          {Object.keys(aliases).length > 0 && <button className="link-btn" onClick={() => setAliasOpen((v) => !v)}>Vínculos ({Object.keys(aliases).length})</button>}
          <button className="link-btn" onClick={g.refresh}>Atualizar</button>
          <button className="link-btn danger-txt" onClick={async () => { if (confirm('Desconectar o Google Agenda deste aparelho?')) { await setKV(KEY_URL, ''); await setKV(KEY_CACHE, null) } }}>Desconectar</button>
        </div>
      )}
    </div>
  )
}

/** Conectar o Google Agenda: colar o "endereço secreto no formato iCal" (uma vez em cada aparelho). */
function GoogleConnect({ url, state, err, at, unmatched, onRefresh }: { url: string; state: string; err: string; at?: string; unmatched: string[]; onRefresh: () => void }) {
  const [v, setV] = useState(url)
  return (
    <div className="agenda-add" style={{ gridTemplateColumns: '1fr', gap: 8 }}>
      {url ? (
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
          <span>{state === 'error' ? <span className="late-txt">Não consegui ler a agenda: {err}</span> : <><b>Google Agenda conectado</b>{at ? <span className="muted"> · atualizado {new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span> : null}</>}</span>
          <span className="row" style={{ gap: 6 }}>
            <button className="btn sm" onClick={onRefresh}>Atualizar</button>
            <button className="btn sm danger" onClick={async () => { await setKV(KEY_URL, ''); await setKV(KEY_CACHE, null); setV('') }}>Desconectar</button>
          </span>
        </div>
      ) : (<>
        <b>Conectar o Google Agenda</b>
        <ol className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
          <li>No computador, abra o Google Agenda → <b>Configurações</b> (engrenagem).</li>
          <li>À esquerda, clique na agenda dos alunos → <b>Integrar agenda</b>.</li>
          <li>Copie o <b>Endereço secreto no formato iCal</b> e cole abaixo.</li>
        </ol>
        <div className="row" style={{ gap: 6 }}>
          <input style={{ flex: 1, minWidth: 0 }} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" value={v} onChange={(e) => setV(e.target.value.trim())} autoCapitalize="none" />
          <button className="btn primary" disabled={!/^(https|webcal):\/\/.+/.test(v)} onClick={async () => { await setKV(KEY_URL, v); await setKV(KEY_CACHE, null) }}>Conectar</button>
        </div>
        <div className="muted" style={{ fontSize: 12 }}>O app só lê a agenda. O link é pessoal: não compartilhe. Cada aparelho conecta uma vez.</div>
      </>)}
      {url && <div className="muted" style={{ fontSize: 12 }}>A agenda mostra só os atendimentos de alunos (reconhecidos pelo nome do evento: primeiro nome, sobrenome ou apelido). Feedback, vencimentos e outros compromissos ficam de fora; toque em "Tudo" para ver todos.{unmatched.length ? '' : ''}</div>}
    </div>
  )
}
