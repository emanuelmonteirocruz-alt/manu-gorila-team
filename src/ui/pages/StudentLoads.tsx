import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../data/db'
import { candidateSessions, matchExercises, saveStudentLoads } from '../../data/studentLoads'
import { parseStudentLoads, type StudentSet } from '../../parser/studentLoads'
import { fmtBR } from '../../engine/metrics'
import type { Session } from '../../domain/types'
import { StudentSelect } from '../components/common'

const PLACEHOLDER = `Cole aqui a mensagem que o aluno mandou pelo app (botão "Enviar ao treinador"):

*Cargas · Treino C · 05/12/2026*
Cadeira extensora: 15×40 · 15×40 · 10×60 · 10×60 · 10×60 kg
Leg press 45°: 12×40 · 12×50 kg por lado
PSE do treino: 8`

const setsTxt = (sets: StudentSet[]) => sets.map((s) => (s.kg != null ? `${s.reps ?? 'máx'}×${String(s.kg).replace('.', ',')}` : `${s.reps ?? 'máx'}`)).join(' · ')

/** Cargas que o aluno da consultoria registrou no app dele → treino do aluno aqui. */
export default function StudentLoads() {
  const [studentId, setStudentId] = useState('')
  const [raw, setRaw] = useState('')
  const [targetId, setTargetId] = useState<string>('')
  const [done, setDone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const student = useLiveQuery(async () => (studentId ? db.students.get(studentId) : undefined), [studentId])
  const parsed = useMemo(() => (raw.trim() ? parseStudentLoads(raw) : null), [raw])
  const cands = useLiveQuery(async () => (student && parsed ? candidateSessions(student, parsed) : []), [student, parsed]) ?? []
  useEffect(() => setTargetId(cands[0]?.id ?? 'novo'), [cands.map((c) => c.id).join()])
  const target: Session | null = cands.find((c) => c.id === targetId) ?? null
  const rows = parsed ? matchExercises(target, parsed) : []
  // ligação de cada exercício da mensagem a um exercício do treino ('' = ignorar); começa pela automática
  const [links, setLinks] = useState<string[]>([])
  const autoKey = rows.map((r) => r.target?.id ?? '').join()
  useEffect(() => setLinks(rows.map((r) => r.target?.id ?? '')), [autoKey, targetId])
  const linkOf = (i: number) => links[i] ?? rows[i]?.target?.id ?? ''

  async function onSave() {
    if (!student || !parsed) return
    setBusy(true)
    try {
      const r = await saveStudentLoads(student, parsed, target, raw, target ? rows.map((_, i) => linkOf(i) || null) : undefined)
      setDone(`Cargas salvas em ${r.updated} ${r.updated === 1 ? 'exercício' : 'exercícios'}${r.ignored ? ` (${r.ignored} ${r.ignored === 1 ? 'ignorado' : 'ignorados'})` : ''}. Séries e repetições do treino não mudaram. Já entram no histórico e no PDF de progressão de carga.`)
      setRaw('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="page-head">
        <div><h1>Cargas do aluno</h1><div className="muted">O aluno da consultoria registra o treino no app dele e toca em "Enviar ao treinador". Cole a mensagem aqui: as cargas entram no treino dele.</div></div>
      </div>
      <div className="card grid">
        <StudentSelect value={studentId} onChange={(id) => { setStudentId(id); setDone(null) }} modality="online" />
        <label className="f">
          Mensagem do aluno
          <textarea rows={9} value={raw} placeholder={PLACEHOLDER} onChange={(e) => { setRaw(e.target.value); setDone(null) }} />
        </label>
        {done && <div className="alert ok">{done}</div>}
        {raw.trim() && !parsed && <div className="alert warn">Não encontrei cargas nesse texto. Ele precisa ter linhas como "Supino reto: 10×40 · 10×40 kg".</div>}
        {parsed && (
          <>
            <div className="row"><span className="tag ok">{parsed.label}</span><span className="tag">{fmtBR(parsed.date)}</span>{parsed.pse != null && <span className="tag">PSE {parsed.pse}</span>}</div>
            {student && (
              <label className="f">
                Gravar no treino
                <select value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                  {cands.map((c) => <option key={c.id} value={c.id}>{c.label} · {fmtBR(c.date)}</option>)}
                  <option value="novo">Criar treino novo em {fmtBR(parsed.date)}</option>
                </select>
              </label>
            )}
            {target
              ? <div className="muted">As cargas entram no treino registrado, série por série, na ordem. Séries, repetições e exercícios do treino não mudam.</div>
              : <div className="alert warn">O aluno não tem esse treino registrado: será criado um treino novo com o que ele mandou.</div>}
            <table className="t">
              <thead><tr><th>Exercício do aluno</th><th>No treino registrado</th><th>Cargas (reps×kg)</th></tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const id = linkOf(i)
                  const e = target?.exercises.find((x) => x.id === id)
                  const taken = new Set(rows.map((_, j) => (j !== i ? linkOf(j) : '')).filter(Boolean))
                  return (
                    <tr key={i}>
                      <td>{r.ex.name}</td>
                      <td>
                        {target ? (
                          <select value={id} onChange={(ev) => setLinks(rows.map((_, j) => (j === i ? ev.target.value : linkOf(j))))}>
                            <option value="">Ignorar (não está no treino)</option>
                            {target.exercises.map((x) => <option key={x.id} value={x.id} disabled={taken.has(x.id)}>{x.display_name} · {x.valid_sets} séries</option>)}
                          </select>
                        ) : <span className="muted">entra no treino novo</span>}
                        {e && e.valid_sets !== r.ex.sets.length && <div><span className="tag warn">treino: {e.valid_sets} séries · aluno: {r.ex.sets.length}</span></div>}
                        {target && !id && <div><span className="tag warn">não encontrado: escolha ou ignore</span></div>}
                      </td>
                      <td>{r.ex.warmup.length ? <span className="muted">aq {setsTxt(r.ex.warmup)} · </span> : null}{setsTxt(r.ex.sets)}{r.ex.perSide ? ' kg por lado' : r.ex.sets.some((s) => s.kg != null) ? ' kg' : ' reps'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <button className="btn primary big" disabled={!student || busy} onClick={onSave}>{student ? 'Salvar cargas' : 'Escolha o aluno'}</button>
          </>
        )}
      </div>
    </div>
  )
}
