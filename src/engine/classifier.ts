/**
 * Classificação dinâmica: Cache → IA (Edge Function) → heurística offline.
 * Resultado da IA é salvo no cache para reuso instantâneo.
 */
import { db, getKV, nowISO, setKV } from '../data/db'
import { getSupabase } from '../data/sync'
import type { ExerciseProfile } from '../domain/types'
import { SEED_PROFILES, heuristicProfile, isDips, normalizeKey } from './exerciseSeed'

export async function findCached(name: string): Promise<ExerciseProfile | undefined> {
  const k = normalizeKey(name)
  // singular/plural: "paralela" = "paralelas", "abdominais" ≈ "abdominal"
  const variants = [k, k.endsWith('s') ? k.slice(0, -1) : `${k}s`, k.replace(/is\b/g, 'l')]
  for (const v of variants) {
    const hit = (await db.exerciseCache.get(v)) ?? (await db.exerciseCache.where('aliases').equals(v).first())
    if (hit) return hit
  }
  return undefined
}

interface AiResult {
  nome_padronizado: string
  grupo_muscular: string
  sub_regiao?: string
  mecanica: 'multiarticular' | 'monoarticular'
  implemento: 'livre' | 'maquina_cabo'
  aparelho_disputado?: boolean
}

async function classifyWithAI(names: string[], activeGroups: string[], transcript?: string): Promise<Record<string, AiResult>> {
  const sb = await getSupabase()
  if (!sb || !navigator.onLine) return {}
  const known = (await db.exerciseCache.toArray()).slice(0, 300).map((p) => p.name)
  const { data, error } = await sb.functions.invoke('classify-exercise', {
    body: { exercises: names, active_groups: activeGroups, transcript, known_cache: known },
  })
  if (error || !data?.results) return {}
  return data.results as Record<string, AiResult>
}

/**
 * Resolve perfis para uma lista de nomes. Inéditos vão em LOTE para a IA (uma chamada).
 * Retorna mapa nome-original → perfil.
 */
export async function resolveProfiles(names: string[], activeGroups: string[], transcript?: string): Promise<Map<string, ExerciseProfile>> {
  const out = new Map<string, ExerciseProfile>()
  const missing: string[] = []
  for (const n of names) {
    const c = await findCached(n)
    if (c && c.source !== 'heuristic') out.set(n, c)
    else missing.push(n)
  }
  if (!missing.length) return out

  const ai = await classifyWithAI(missing, activeGroups, transcript)
  for (const n of missing) {
    const r = ai[n]
    let p: ExerciseProfile
    if (r) {
      p = {
        key: normalizeKey(r.nome_padronizado || n),
        name: r.nome_padronizado || n,
        aliases: [normalizeKey(n)].filter((a) => a !== normalizeKey(r.nome_padronizado || n)),
        muscle_group: r.grupo_muscular,
        sub_region: r.sub_regiao,
        mechanic: r.mecanica,
        implement: r.implemento,
        disputed: !!r.aparelho_disputado,
        source: 'ai',
      }
      const existing = await db.exerciseCache.get(p.key)
      if (existing) p.aliases = [...new Set([...existing.aliases, ...p.aliases])]
    } else {
      p = (await findCached(n)) ?? heuristicProfile(n, activeGroups)
    }
    await db.exerciseCache.put({ ...p, updated_at: nowISO(), _dirty: 1 })
    out.set(n, p)
  }
  return out
}

/** Correção manual do treinador (vence IA e heurística). */
export async function saveTrainerProfile(p: ExerciseProfile) {
  await db.exerciseCache.put({ ...p, source: 'trainer', updated_at: nowISO(), _dirty: 1 })
}

/**
 * Excluir exercícios do catálogo (trechos de conversa, nomes quebrados). Sai deste aparelho na hora e da nuvem
 * na próxima sincronização; os outros aparelhos apagam ao sincronizar. Os do catálogo base voltam sozinhos.
 */
export async function deleteProfiles(keys: string[]) {
  if (!keys.length) return
  await db.exerciseCache.bulkDelete(keys)
  const links = (await db.links.toArray()).filter((l) => keys.includes(l.exercise_key))
  if (links.length) await db.links.bulkDelete(links.map((l) => l.id))
  const pending = await getKV<string[]>('cache_deleted', [])
  await setKV('cache_deleted', [...new Set([...pending, ...keys])])
}

/**
 * Juntar exercício duplicado ("Paralelas para tríceps" → "Paralelas"): os treinos passam para o exercício
 * certo (nome e classificação), o nome antigo vira apelido dele e o duplicado sai do catálogo.
 */
export async function mergeProfile(from: ExerciseProfile, to: ExerciseProfile): Promise<number> {
  let n = 0
  for (const x of await db.sessions.toArray()) {
    if (x._deleted || !x.exercises.some((e) => e.exercise_key === from.key)) continue
    const exercises = x.exercises.map((e) => (e.exercise_key === from.key ? { ...e, exercise_key: to.key, display_name: to.name } : e))
    await db.sessions.put({ ...x, exercises, updated_at: nowISO(), _dirty: 1 })
    n++
  }
  await db.exerciseCache.put({ ...to, aliases: [...new Set([...to.aliases, from.key, ...from.aliases])].filter((a) => a !== to.key), updated_at: nowISO(), _dirty: 1 })
  await deleteProfiles([from.key])
  return n
}

/** Desfazer exclusão: o exercício volta (e volta para a nuvem na próxima sincronização). */
export async function restoreProfiles(list: ExerciseProfile[]) {
  if (!list.length) return
  await db.exerciseCache.bulkPut(list.map((p) => ({ ...p, updated_at: nowISO(), _dirty: 1 as const })))
  const keys = new Set(list.map((p) => p.key))
  await setKV('cache_deleted', (await getKV<string[]>('cache_deleted', [])).filter((k) => !keys.has(k)))
}

/**
 * Uma paralela só: "Paralelas para peito", "Paralelas assistida", "Paralelas livre", "Paralelas para tríceps"…
 * viram "Paralelas" (treinos e catálogo). Roda uma vez por aparelho; os treinos corrigidos sincronizam.
 */
export async function consolidateDips(): Promise<number> {
  if (await getKV<boolean>('dips_merged_v1', false)) return 0
  const seed = SEED_PROFILES.find((p) => p.key === 'paralelas')!
  const cur = await db.exerciseCache.get('paralelas')
  const target: ExerciseProfile = { ...seed, ...(cur && cur.source !== 'seed' ? { name: cur.name } : {}), aliases: [...new Set([...seed.aliases, ...(cur?.aliases ?? [])])], muscle_group: 'Peito' }
  await db.exerciseCache.put({ ...target, updated_at: nowISO(), _dirty: 1 })
  let n = 0
  for (const c of await db.exerciseCache.toArray()) if (c.key !== 'paralelas' && isDips(c.key)) n += await mergeProfile(c, target)
  // treinos com uma paralela que nem está no catálogo
  for (const x of await db.sessions.toArray()) {
    if (x._deleted || !x.exercises.some((e) => e.exercise_key !== 'paralelas' && isDips(e.exercise_key))) continue
    await db.sessions.put({ ...x, exercises: x.exercises.map((e) => (e.exercise_key !== 'paralelas' && isDips(e.exercise_key) ? { ...e, exercise_key: 'paralelas', display_name: target.name } : e)), updated_at: nowISO(), _dirty: 1 })
    n++
  }
  await setKV('dips_merged_v1', true)
  return n
}
