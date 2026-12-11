import { useLiveQuery } from 'dexie-react-hooks'
import { Trash2, Zap } from 'lucide-react'
import { useState } from 'react'
import { db, softDelete } from '../../data/db'
import { cardioOf, loadHybrids, saveCardio, studentWeight } from '../../data/repo'
import { DEFAULT_WEIGHT } from '../../engine/cardio'
import { HYBRIDS, HYBRID_KIND, UNIT_LABEL, hybridKcal, hybridMinutes, hybridOf, isHybridKind, type HybridDef } from '../../engine/hybrid'
import { fmtNum } from '../../engine/metrics'
import type { Student } from '../../domain/types'

const num = (v: string) => (v.trim() === '' ? 0 : Number(v.replace(',', '.')) || 0)

/** Híbridos no treino presencial: séries × tempo, distância ou repetições. Contam só nas calorias do treino. */
export function HybridPanel({ student, date, onClose }: { student: Student; date: string; onClose: () => void }) {
  const [pick, setPick] = useState<HybridDef | null>(null)
  const [sets, setSets] = useState('3')
  const [value, setValue] = useState('')
  const weight = useLiveQuery(() => studentWeight(student), [student.id, student.weight_kg]) ?? null
  const w = weight ?? DEFAULT_WEIGHT
  const today = (useLiveQuery(() => cardioOf(student.id, date, date), [student.id, date]) ?? []).filter((c) => isHybridKind(c.kind))
  const n = Math.max(1, Math.min(20, num(sets))), v = num(value)
  const kcal = pick && v > 0 ? hybridKcal(pick, n, v, w) : 0

  async function add() {
    if (!pick || !v) return
    await saveCardio({ student_id: student.id, date, kind: HYBRID_KIND(pick.key), minutes: hybridMinutes(pick, n, v), met: pick.met, kcal, intensity: null, km: null, incline: null, notes: `${n} × ${fmtNum(v, Number.isInteger(v) ? 0 : 1)} ${UNIT_LABEL[pick.unit]}` })
    await loadHybrids(student.id)
    setValue(''); setPick(null)
  }
  async function remove(id: string) { await softDelete(db.cardio, id); await loadHybrids(student.id) }

  return (
    <div className="card grid hybrid-panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b><Zap size={16} strokeWidth={1.8} style={{ verticalAlign: -3 }} /> Híbrido</b>
        <button className="btn sm" onClick={onClose}>Fechar</button>
      </div>
      {today.length > 0 && (
        <div className="cardio-list">
          {today.map((c) => (
            <div key={c.id} className="cardio-row">
              <span><b>{hybridOf(c.kind)?.name ?? 'Híbrido'}</b> · {c.notes}</span>
              <span className="row" style={{ gap: 6 }}><b>{fmtNum(c.kcal ?? 0)} kcal</b>
                <button className="btn icon" aria-label="Excluir híbrido" onClick={() => remove(c.id)}><Trash2 size={15} /></button></span>
            </div>
          ))}
        </div>
      )}
      <div className="chips">
        {HYBRIDS.map((h) => <button key={h.key} type="button" className={`chip sm ${pick?.key === h.key ? 'on' : ''}`} onClick={() => setPick(h)}>{h.name}</button>)}
      </div>
      {pick && (<>
        <div className="cardio-form">
          <label className="f">Séries<input inputMode="numeric" value={sets} onChange={(e) => setSets(e.target.value)} /></label>
          <label className="f">{pick.unit === 'seg' ? 'Tempo por série (seg)' : pick.unit === 'm' ? 'Distância por série (m)' : 'Repetições por série'}<input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={pick.unit === 'seg' ? '40' : pick.unit === 'm' ? '20' : '15'} /></label>
        </div>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span className="muted">{kcal ? <>≈ <b>{kcal} kcal</b> · {fmtNum(pick.met, 1)} MET{pick.estimated ? ' · estimado' : ''}</> : 'Preencha para calcular as calorias.'}</span>
          <button className="btn primary" disabled={!kcal} onClick={add}>Registrar</button>
        </div>
      </>)}
      <div className="muted">Conta só nas calorias do treino (não entra em séries nem tonelagem). Peso usado: {fmtNum(w, Number.isInteger(w) ? 0 : 1)} kg.</div>
    </div>
  )
}
