import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { db, uid } from '../data/db'
import { aiToWhatsApp, myExercises, sessionsToText } from '../consultoria/aiWorkout'
import type { Session } from '../domain/types'

const ex = (name: string, key: string, sets: number, extra = {}) => ({ id: uid(), position: 0, exercise_key: key, display_name: name, valid_sets: sets, warmup_sets: 0, heavy_sets: 0, reps: [{ min: 10, max: 12 }], drop_set: false, ...extra })
const sess = (exs: ReturnType<typeof ex>[]): Session => ({ id: uid(), student_id: 'x', date: '2026-12-01', label: 'Treino A', source: 'whatsapp', muscle_groups: [], exercises: exs, created_at: '', updated_at: '' })

describe('gerar treino pela IA', () => {
  it('lista só os exercícios que o treinador usa, um nome por exercício (o mais escrito)', async () => {
    await db.sessions.bulkPut([
      sess([ex('Supino reto', 'supino reto', 4), ex('Puxada aberta', 'puxada aberta', 3)]),
      sess([ex('Supino reto', 'supino reto', 4), ex('supino', 'supino reto', 4)]),
    ])
    expect(await myExercises()).toEqual(['Puxada aberta', 'Supino reto'])
  })
  it('semana de referência e resposta da IA no padrão do WhatsApp (bi-set com +, repetições antes)', () => {
    const s = sess([ex('Rosca direta', 'rosca direta', 3, { superset_group: 1 }), ex('Tríceps corda', 'triceps corda', 3, { superset_group: 1 }), ex('Elevação lateral', 'elevacao lateral', 4, { notes: '1x drop na última' })])
    expect(sessionsToText([s])).toBe('*Treino A*\nRosca direta + Tríceps corda\n3x10-12\n\nElevação lateral\n4x10-12\n1x drop na última')
    expect(aiToWhatsApp({ avisos: [], treinos: [{ titulo: 'Treino A', exercicios: [{ nomes: ['Leg press'], series: 4, reps: '10-12', obs: '' }, { nomes: ['Cadeira extensora'], series: 3, reps: '15/12/10', obs: 'descanso 60s' }] }] }))
      .toBe('*Treino A*\nLeg press\n4x10-12\n\nCadeira extensora\n15/12/10\ndescanso 60s')
  })
  it('a função da Vercel recusa quem não está logado e avisa quando falta a chave', async () => {
    const { default: handler } = await import('../../api/treino.js')
    const res = () => { const r = { code: 0, body: null as unknown, status(c: number) { r.code = c; return r }, json(b: unknown) { r.body = b; return r } }; return r }
    const r1 = res(); await handler({ method: 'POST', headers: {} }, r1)
    expect(r1.code).toBe(401)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })))
    delete process.env.ANTHROPIC_API_KEY
    const r2 = res(); await handler({ method: 'POST', headers: { authorization: 'Bearer abc' }, body: {} }, r2)
    expect(r2.code).toBe(503)
    vi.unstubAllGlobals()
  })
})
