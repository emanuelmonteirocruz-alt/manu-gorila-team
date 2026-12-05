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

  async function onSave() {
    if (!student || !parsed) return
    setBusy(true)
    try {
      const r = await saveStudentLoads(student, parsed, target, raw)
      setDone(`Cargas salvas: ${r.updated} ${r.updated === 1 ? 'exercício atualizado' : 'exercícios atualizados'}${r.added ? ` e ${r.added} ${r.added === 1 ? 'novo' : 'novos'}` : ''}. Já entram no histórico e no PDF de progressão de carga.`)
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
            <table className="t">
              <thead><tr><th>Exercício do aluno</th><th>No seu treino</th><th>Séries (reps×kg)</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.ex.name}</td>
                    <td>{r.target ? r.target.display_name : <span className="muted">entra como novo</span>}</td>
                    <td>{r.ex.warmup.length ? <span className="muted">aq {setsTxt(r.ex.warmup)} · </span> : null}{setsTxt(r.ex.sets)}{r.ex.perSide ? ' kg por lado' : r.ex.sets.some((s) => s.kg != null) ? ' kg' : ' reps'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="btn primary big" disabled={!student || busy} onClick={onSave}>{student ? 'Salvar cargas' : 'Escolha o aluno'}</button>
          </>
        )}
      </div>
    </div>
  )
}
