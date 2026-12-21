import { describe, expect, it } from 'vitest'
import type { Session, SessionExercise } from '../domain/types'
import { alignExercises, compareSameFicha, exerciseFromPrime, prescribedReps, letterOf, planImport, prescribedCount, splitSets, type PrimeLog } from '../prime/primeImport'

// dados inventados
const ex = (position: number, name: string, key: string, valid: number, reps = 10): SessionExercise => ({
  id: `e${position}`,
  position,
  exercise_key: key,
  display_name: name,
  valid_sets: valid,
  warmup_sets: 0,
  heavy_sets: 0,
  reps: Array.from({ length: valid }, () => ({ min: reps, max: reps })),
  drop_set: false,
})
const sess = (date: string, label: string, exercises: SessionExercise[]): Session => ({
  id: `${date}-${label}`,
  student_id: 'st',
  date,
  label,
  source: 'whatsapp',
  muscle_groups: ['Costas'],
  raw_text: 'texto do whatsapp',
  exercises,
  created_at: date,
  updated_at: date,
})
const sets = (...p: [number, number][]) => p.map(([r, kg]) => ({ reps: String(r), load: String(kg) }))
const log = (id: number, date: string, label: string, exercises: PrimeLog['exercises']): PrimeLog => ({ id, label, executed_at: `${date}T10:00:00-03:00`, exercises })

const fichaA = [ex(0, 'Pulley frente', 'pulley frente', 3), ex(1, 'Remada baixa', 'remada baixa', 3), ex(2, 'Rosca direta', 'rosca direta', 3)]
const primeA = (kg: number): PrimeLog['exercises'] => [
  { name: 'Puxador pela frente pegada aberta', prescribed: { sets: '3x10' }, sets: sets([15, 30], [10, kg], [10, kg], [10, kg + 5]) },
  { name: 'Remada baixa no cabo', prescribed: { sets: '3x10' }, sets: sets([10, kg], [10, kg], [10, kg]) },
  { name: 'Rosca direta com barra', prescribed: { sets: '3x10' }, sets: sets([10, 20], [10, 20], [8, 22]) },
]
const base = { studentId: 'st', dow: 1, resolveKey: () => undefined, idFor: (s: string) => `id:${s}`, now: '2026-12-20T00:00:00Z' }

describe('importação do Prime', () => {
  it('lê letra e séries prescritas', () => {
    expect(letterOf('Treino C')).toBe('C')
    expect(prescribedCount('4x8')).toBe(4)
    expect(prescribedCount('15/15/12/10/8')).toBe(5)
  })

  it('séries a mais no começo viram aquecimento', () => {
    const { warm, work } = splitSets(primeA(40)[0], 3)
    expect(warm).toHaveLength(1)
    expect(work.map((s) => s.load)).toEqual(['40', '40', '45'])
  })

  it('liga pela ordem quando a quantidade de exercícios é a mesma (nomes diferentes nos dois apps)', () => {
    expect(alignExercises(primeA(40), fichaA)).toEqual([0, 1, 2])
  })

  it('semana com treino no Manu: só entram as cargas, reps prescritas ficam', () => {
    const ops = planImport({ ...base, sessions: [sess('2026-12-07', 'Treino A', fichaA)], logs: [log(1, '2026-12-09', 'A', primeA(40))] })
    expect(ops).toHaveLength(1)
    const op = ops[0]
    expect(op.kind).toBe('fill')
    const pulley = op.session.exercises[0]
    expect(pulley.loads).toEqual([40, 40, 45])
    expect(pulley.load_kg).toBe(45)
    expect(pulley.warmup_sets).toBe(1)
    expect(pulley.reps.every((r) => r.min === 10)).toBe(true)
    expect(pulley.display_name).toBe('Pulley frente')
    expect(op.session.raw_text).toBe('texto do whatsapp')
  })

  it('ficha repetida (quinzenal): cria a semana seguinte com as mesmas chaves', () => {
    const ops = planImport({
      ...base,
      sessions: [sess('2026-12-07', 'Treino A', fichaA)],
      logs: [log(1, '2026-12-09', 'A', primeA(40)), log(2, '2026-12-16', 'A', primeA(45))],
    })
    expect(ops.map((o) => o.kind)).toEqual(['fill', 'create'])
    const nova = ops[1].session
    expect(nova.date).toBe('2026-12-14')
    expect(nova.exercises.map((e) => e.exercise_key)).toEqual(['pulley frente', 'remada baixa', 'rosca direta'])
    expect(nova.exercises[0].load_kg).toBe(50)
    const cmp = compareSameFicha(ops[0].session, nova)
    expect(cmp.sameFicha).toBe(true)
    expect(cmp.common[0].delta).toBe(5)
  })

  it('ficha nova sem modelo no Manu: monta pelo Prime e avisa o que não reconheceu', () => {
    const ops = planImport({ ...base, sessions: [], logs: [log(3, '2026-12-15', 'B', primeA(40))], resolveKey: (n) => (n.startsWith('Rosca') ? 'rosca direta' : undefined) })
    const op = ops[0]
    expect(op.kind).toBe('create')
    if (op.kind !== 'create') return
    expect(op.from).toBe('prime')
    expect(op.session.exercises[2].exercise_key).toBe('rosca direta')
    expect(op.unresolved).toHaveLength(2)
    expect(op.session.exercises[0].valid_sets).toBe(3)
    expect(op.session.exercises[0].warmup_sets).toBe(1)
  })

  it('mesma semana e letra duas vezes: vale o mais recente; rodar de novo dá o mesmo', () => {
    const inp = { ...base, sessions: [sess('2026-12-07', 'Treino A', fichaA)], logs: [log(1, '2026-12-08', 'A', primeA(30)), log(2, '2026-12-11', 'A', primeA(40))] }
    const a = planImport(inp)
    expect(a).toHaveLength(1)
    expect(a[0].session.exercises[0].load_kg).toBe(45)
    expect(JSON.stringify(planImport(inp))).toBe(JSON.stringify(a))
  })

  it('ficha diferente na mesma semana: não mistura', () => {
    const outra = [ex(0, 'Agachamento', 'agachamento', 4), ex(1, 'Extensora', 'extensora', 4), ex(2, 'Flexora', 'flexora', 4)]
    const ops = planImport({ ...base, sessions: [sess('2026-12-07', 'Treino A', outra)], logs: [log(1, '2026-12-09', 'A', primeA(40))] })
    expect(ops.map((o) => o.kind)).toEqual(['skip'])
  })

  it('treino livre (sem letra) e letra diferente entre os apps: liga pela ficha', () => {
    const fichaB = [ex(0, 'Supino máquina', 'supino maquina', 3), ex(1, 'Voador', 'voador', 3), ex(2, 'Tríceps corda', 'triceps corda', 3)]
    const primeB: PrimeLog['exercises'] = [
      { name: 'Supino reto na máquina', sets: sets([10, 50], [10, 50], [10, 0]) },
      { name: 'Voador', sets: sets([12, 40], [12, 40], [12, 40]) },
      { name: 'Tríceps corda', sets: sets([12, 20], [12, 20], [12, 20]) },
    ]
    const ops = planImport({
      ...base,
      sessions: [sess('2026-12-07', 'Treino A', fichaA), sess('2026-12-07', 'Treino B', fichaB)],
      logs: [log(1, '2026-12-08', '', primeB), log(2, '2026-12-09', 'D', primeA(40))],
    })
    expect(ops.map((o) => [o.kind, o.session.label])).toEqual([['fill', 'Treino B'], ['fill', 'Treino A']])
    expect(ops[0].session.exercises[0].loads).toEqual([50, 50, null])
  })

  it('registro vazio no Prime não entra', () => {
    const vazio: PrimeLog['exercises'] = [{ name: 'Voador', sets: [] }]
    expect(planImport({ ...base, sessions: [], logs: [log(9, '2026-12-08', 'A', vazio)] })).toHaveLength(0)
  })

  it('exercícios reconhecidos e diferentes não ligam pelo nome (voador × voador invertido)', () => {
    const rk = (n: string) => ({ voador: 'peck deck', 'voador invertido': 'crucifixo inverso' })[n.toLowerCase()]
    const e = ex(0, 'Voador invertido', 'voador invertido', 3)
    expect(alignExercises([{ name: 'Voador', sets: sets([10, 20], [10, 20], [10, 20]) }], [e], rk, false)).toEqual([-1])
  })

  it('treino salvo duas vezes: fica o registro mais completo', () => {
    const parcial: PrimeLog['exercises'] = [{ name: 'Puxador pela frente pegada aberta', sets: sets([10, 40]) }]
    const ops = planImport({ ...base, sessions: [], logs: [log(1, '2026-12-08', 'A', primeA(40)), log(2, '2026-12-08', 'A', parcial)] })
    expect(ops).toHaveLength(1)
    expect(ops[0].logId).toBe(1)
  })

  it('letra do modelo já usada na semana: o treino novo ganha outra letra (não apaga o outro)', () => {
    const outra: PrimeLog['exercises'] = [{ name: 'Supino reto na máquina', sets: sets([10, 40], [10, 40]) }]
    const ops = planImport({
      ...base,
      sessions: [sess('2026-12-07', 'Treino A', fichaA)],
      logs: [log(1, '2026-12-14', 'A', outra), log(2, '2026-12-16', 'C', primeA(45))],
    })
    expect(ops.map((o) => o.kind)).toEqual(['create', 'create'])
    expect(ops[0].session.label).toBe('Treino A')
    expect(ops[1].session.label).toBe('Treino C')
    expect(ops[1].session.id).not.toBe(ops[0].session.id)
    expect(ops[1].session.exercises[0].exercise_key).toBe('pulley frente')
  })

  it('reps "1" em todas as séries (só preencheu a carga): usa as reps prescritas', () => {
    expect(prescribedReps('1x12 + 3x8')).toEqual([12, 8, 8, 8])
    expect(prescribedReps('15/12/10/8')).toEqual([15, 12, 10, 8])
    const e = exerciseFromPrime({ name: 'Tríceps barra', prescribed: { sets: '15/12/10/8' }, sets: sets([1, 20], [1, 25], [1, 30], [1, 35]) }, 0, 'triceps pulley', 'x')
    expect(e.reps?.map((r) => r.min)).toEqual([15, 12, 10, 8])
    expect(e.load_kg).toBe(35)
  })
})
