/**
 * Gerar treino pela IA: monta o pedido para /api/treino e devolve o texto no padrão do WhatsApp.
 * A IA só pode usar exercícios que o treinador já usa (a lista sai dos treinos gravados).
 */
import { db } from '../data/db'
import type { Session } from '../domain/types'
import { schemeText } from './generator'

export interface AiExercise { nomes: string[]; series: number; reps: string; obs: string }
export interface AiTraining { titulo: string; exercicios: AiExercise[] }
export interface AiResult { treinos: AiTraining[]; avisos: string[] }

/** Exercícios que o treinador usa: um nome por exercício (o jeito que ele mais escreve). */
export async function myExercises(): Promise<string[]> {
  const count = new Map<string, Map<string, number>>()
  await db.sessions.each((s) => {
    if (s._deleted) return
    for (const e of s.exercises ?? []) {
      const name = e.display_name?.trim()
      if (!name || !e.exercise_key) continue
      const m = count.get(e.exercise_key) ?? new Map<string, number>()
      m.set(name, (m.get(name) ?? 0) + 1)
      count.set(e.exercise_key, m)
    }
  })
  return [...count.values()].map((m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]).sort((a, b) => a.localeCompare(b, 'pt-BR'))
}

/** Semana colada em texto, no padrão do WhatsApp (referência de estilo para a IA). */
export function sessionsToText(sessions: Session[]): string {
  return sessions.map((s) => {
    const lines = [`*${s.label}*`]
    const seen = new Set<number>()
    for (const e of s.exercises) {
      if (e.superset_group != null) {
        if (seen.has(e.superset_group)) continue
        seen.add(e.superset_group)
        const pair = s.exercises.filter((x) => x.superset_group === e.superset_group)
        lines.push(pair.map((x) => x.display_name).join(' + '))
      } else lines.push(e.display_name)
      lines.push(schemeText(e.valid_sets, e.reps, e.warmup_sets))
      if (e.notes) lines.push(e.notes)
      lines.push('')
    }
    return lines.join('\n').trim()
  }).join('\n\n')
}

/** Resposta da IA → texto pronto para o WhatsApp. */
export function aiToWhatsApp(r: AiResult): string {
  return r.treinos.map((t) => {
    const lines = [`*${t.titulo.replace(/\*/g, '').trim()}*`]
    for (const e of t.exercicios) {
      lines.push(e.nomes.join(' + '))
      const reps = e.reps.trim() || '10'
      lines.push(reps.includes('/') ? reps : `${e.series}x${reps}`)
      if (e.obs.trim()) lines.push(e.obs.trim())
      lines.push('')
    }
    return lines.join('\n').trim()
  }).join('\n\n')
}

export async function generateWithAi(body: { descricao: string; exercicios: string[]; referencia?: string; dias?: number; nivel?: string; lembretes?: string[] }, token: string | null): Promise<AiResult> {
  const r = await fetch('/api/treino', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error(j?.erro ?? 'Não consegui gerar agora. Confira a internet e tente de novo.')
  return j as AiResult
}
