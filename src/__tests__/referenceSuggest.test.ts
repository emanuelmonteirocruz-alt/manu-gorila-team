import { describe, expect, it } from 'vitest'
import { suggestReference } from '../engine/referenceSuggest'
import type { Session } from '../domain/types'

const ex = (key: string) => ({ id: key, position: 0, exercise_key: key, display_name: key, valid_sets: 3, warmup_sets: 0, heavy_sets: 0, reps: [{ min: 10, max: 10 }], load_kg: 20, per_side: false, drop_set: false })
const s = (label: string, date: string, keys: string[]): Session => ({ id: label + date, student_id: 'x', date, label, source: 'presencial', muscle_groups: [], exercises: keys.map(ex), created_at: date + 'T10:00:00Z', updated_at: '' })
const hist = [
  s('Treino A', '2026-12-08', ['supino', 'crucifixo']),
  s('Treino B', '2026-12-10', ['abdutora', 'agachamento', 'extensora']),
  s('Treino C', '2026-12-12', ['puxada', 'remada']),
]

describe('sugestão de referência no presencial', () => {
  it('começou no A mas lançou abdutora: sugere o B (perna) da semana passada', () => {
    expect(suggestReference(['abdutora'], hist, { label: 'Treino A', date: '2026-12-17' })?.label).toBe('Treino B')
  })
  it('letra certa: não sugere nada', () => {
    expect(suggestReference(['abdutora'], hist, { label: 'Treino B', date: '2026-12-17' })).toBeNull()
  })
  it('sem exercício em comum ou sem exercício: não sugere', () => {
    expect(suggestReference(['rosca'], hist, { label: 'Treino A', date: '2026-12-17' })).toBeNull()
    expect(suggestReference([], hist, { label: 'Treino A', date: '2026-12-17' })).toBeNull()
  })
  it('treino antigo demais fica de fora', () => {
    expect(suggestReference(['abdutora'], hist, { label: 'Treino A', date: '2027-01-20' })).toBeNull()
  })
  it('usa o mais recente de cada letra', () => {
    const h = [...hist, s('Treino B', '2026-12-15', ['supino'])]
    expect(suggestReference(['abdutora'], h, { label: 'Treino A', date: '2026-12-17' })).toBeNull()
  })
})
