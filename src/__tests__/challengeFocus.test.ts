import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db, uid } from '../data/db'
import { challengeBase, expandWeek } from '../data/reportData'
import { profileLookup } from '../data/repo'
import { aggregateSessions } from '../engine/metrics'
import { normalizeKey } from '../engine/exerciseSeed'
import type { Session, Student } from '../domain/types'

// aluno inventado: a divisão muda de uma semana para outra (o "A" deixa de ser costas e vira perna)
const st: Student = { trainer_id: 't', sex: 'M', hourly_rate_manual: false, payment_status: 'em_dia', archived: false, created_at: '2026-01-01', updated_at: '', id: 'foco1', full_name: 'Aluno Foco', modality: 'online', weekly_frequency: 5 }
const ex = (name: string, sets: number) => ({ id: uid(), position: 0, exercise_key: normalizeKey(name), display_name: name, valid_sets: sets, warmup_sets: 0, heavy_sets: 0, reps: [{ min: 10, max: 12 }], drop_set: false })
const sess = (date: string, label: string, exs: ReturnType<typeof ex>[]): Session => ({ id: uid(), student_id: st.id, date, label, source: 'whatsapp', muscle_groups: [], exercises: exs, created_at: date + 'T10:00:00Z', updated_at: '' })
const costas = () => [ex('Puxada aberta', 4), ex('Remada baixa', 4), ex('Remada curvada', 4)]
const peito = () => [ex('Supino reto', 4), ex('Crucifixo', 4), ex('Tríceps corda', 3)]
const perna = () => [ex('Agachamento livre', 4), ex('Leg press', 4), ex('Cadeira extensora', 4), ex('Mesa flexora', 4)]

describe('nível de estímulo por treino (consultoria)', () => {
  it('compara pelo foco muscular, não pela letra; a base conta a semana com o treino repetido', async () => {
    await db.students.put(st)
    await db.sessions.bulkPut([sess('2026-11-30', 'Treino A', costas()), sess('2026-11-30', 'Treino B', peito()), sess('2026-11-30', 'Treino C', perna()),
      sess('2026-12-07', 'Treino A', perna()), sess('2026-12-07', 'Treino B', costas())])
    const ch = (await challengeBase(st))!
    expect(ch.byFocus).toHaveLength(3) // costas, peito, perna (a 2ª semana não cria foco novo)
    const lookup = await profileLookup()
    const legs = aggregateSessions([sess('2026-12-07', 'Treino A', perna())], lookup)
    const share = Object.fromEntries(Object.entries(legs.primaryGroups!).map(([k, v]) => [k, v / 16]))
    const match = ch.byFocus.map((f) => Object.keys(share).reduce((s, k) => s + Math.min(share[k], f.share[k] ?? 0), 0))
    expect(match.indexOf(Math.max(...match))).toBe(2) // o "A" novo (perna) casa com o C antigo (perna), não com o A (costas)
    expect(ch.byFocus[2].points).toBe(legs.challengePoints) // mesmo treino = nível 100
    // 1ª semana como foi feita (ABCAB): a base é a média dos 5 treinos, então a 1ª semana dá 100
    const wk = expandWeek((await db.sessions.where('student_id').equals(st.id).toArray()).filter((s) => s.date < '2026-12-07'), 5)
    const a = aggregateSessions(wk, lookup)
    expect(ch.baseSession).toBeCloseTo(a.challengePoints / a.sessions, 5)
  })
})
