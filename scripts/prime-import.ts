/**
 * Executor da importação Prime → Manu (roda fora do app: `npx tsx scripts/prime-import.ts entrada.json saida-dir`).
 *
 * entrada.json (fica fora do repositório — tem dados de alunos):
 * {
 *   "students": [{ "consultancy": "123", "id": "<uuid do aluno no Manu>", "dow": 1 }],
 *   "logs": { "<consultancy>": [<registro do get_customer_workout_log>...] },
 *   "manu": [{ "sid": "<uuid>", "ss": [<treinos no formato compacto da consulta SQL>] }],
 *   "cache": "chave=apelido=apelido;chave2..."   // exercise_cache do Supabase
 * }
 * Gera relatorio.txt (para conferir) e import.sql (para rodar no Supabase).
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { Session, SessionExercise } from '../src/domain/types'
import { normalizeKey, SEED_PROFILES } from '../src/engine/exerciseSeed'
import { planImport, type PrimeLog } from '../src/prime/primeImport'
import { PRIME_ALIASES } from '../src/prime/primeAliases'

const [, , inFile, outDir] = process.argv
const inp = JSON.parse(readFileSync(inFile, 'utf8'))

// ---------- chaves de exercício ----------
const index = new Map<string, string>()
for (const p of SEED_PROFILES) for (const a of [p.key, ...p.aliases]) index.set(a, p.key)
for (const row of String(inp.cache ?? '').split(';')) {
  const [key, ...al] = row.split('=').filter(Boolean)
  if (key) for (const a of [key, ...al]) if (!index.has(a)) index.set(a, key)
}
const resolveKey = (name: string): string | undefined => {
  const k = normalizeKey(name)
  for (const v of [k, k.endsWith('s') ? k.slice(0, -1) : `${k}s`]) if (index.has(v)) return index.get(v)
  const alias = PRIME_ALIASES[k]
  return alias ? (index.get(alias) ?? alias) : undefined
}

// uuid estável a partir de um texto (mesma entrada → mesmo id; rodar de novo não duplica)
const idFor = (seed: string) => {
  const h = createHash('sha1').update(`prime-import:${seed}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

// ---------- treinos do Manu (formato compacto da consulta) ----------
type Compact = { id: string; date: string; label: string; mg: string[]; pm: Session['planned_microcycle']; ex: Record<string, unknown>[] | null }
const toSession = (sid: string, c: Compact): Session => ({
  id: c.id,
  student_id: sid,
  date: c.date,
  label: c.label,
  source: 'whatsapp',
  muscle_groups: c.mg ?? [],
  planned_microcycle: c.pm,
  created_at: '',
  updated_at: '',
  exercises: (c.ex ?? []).map(
    (e): SessionExercise => ({
      id: e.id as string,
      position: e.p as number,
      superset_group: (e.sg as number) ?? null,
      exercise_key: e.k as string,
      display_name: e.n as string,
      valid_sets: e.v as number,
      warmup_sets: e.w as number,
      heavy_sets: e.h as number,
      reps: e.r as SessionExercise['reps'],
      load_kg: (e.kg as number) ?? null,
      loads: (e.l as SessionExercise['loads']) ?? undefined,
      per_side: !!e.ps,
      warmup_detail: (e.wd as SessionExercise['warmup_detail']) ?? undefined,
      drop_set: !!e.d,
      notes: (e.no as string) ?? undefined,
    }),
  ),
})

const toLog = (d: Record<string, any>): PrimeLog => ({
  id: d.id,
  label: d.workout?.label ?? '',
  executed_at: d.executed_at,
  plan_id: d.workout?.plan_id,
  exercises: (d.exercises ?? []).map((e: any) => ({ name: e.name, prescribed: e.prescribed, sets: e.sets ?? [] })),
})

// ---------- SQL ----------
const q = (v: unknown) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`)
const j = (v: unknown) => (v == null ? 'null' : `${q(JSON.stringify(v))}::jsonb`)
const arr = (v: string[]) => `array[${v.map(q).join(',')}]::text[]`
const exSql = (sid: string, e: SessionExercise) =>
  `(${q(e.id)},${q(sid)},${e.position},${e.superset_group ?? 'null'},${q(e.exercise_key)},${q(e.display_name)},${e.valid_sets},${e.warmup_sets},${e.heavy_sets},${j(e.reps)},${e.load_kg ?? 'null'},${e.drop_set},${q(e.notes ?? null)},${j(e.loads ?? null)},${!!e.per_side},${j(e.warmup_detail ?? null)})`

const now = new Date().toISOString()
const report: string[] = []
const sql: string[] = ['begin;']
for (const st of inp.students as { consultancy: string; id: string; dow: number; name?: string }[]) {
  const manu = (inp.manu ?? []).find((m: { sid: string }) => m.sid === st.id)
  const sessions = ((manu?.ss ?? []) as Compact[]).map((c) => toSession(st.id, c))
  const logs = ((inp.logs?.[st.consultancy] ?? []) as Record<string, unknown>[]).map(toLog)
  const ops = planImport({ studentId: st.id, dow: st.dow, sessions, logs, resolveKey, idFor, now })
  report.push(`\n== ${st.name ?? st.id} (${logs.length} registros no Prime) ==`)
  for (const op of ops) {
    if (op.kind === 'skip') {
      report.push(`  ✗ ${op.week} ${op.label}: ${op.reason} (registro ${op.logId})`)
      continue
    }
    const s = op.session
    const tag = op.kind === 'fill' ? 'cargas no treino do Manu' : op.from === 'modelo' ? 'semana nova, copiada da ficha do Manu' : 'semana nova, montada pelo Prime'
    report.push(`  ${op.kind === 'fill' ? '✓' : '+'} ${s.date} ${s.label} — ${tag} (registro ${op.logId})`)
    for (const e of s.exercises) {
      const loads = (e.loads ?? []).map((v) => (v == null ? '–' : v)).join(' / ')
      const warm = e.warmup_detail?.length ? `  [aq ${e.warmup_detail.map((w) => `${w.reps.min}×${w.kg ?? '–'}`).join(', ')}]` : ''
      report.push(`      ${e.display_name.padEnd(34)} ${e.valid_sets}× ${e.reps.map((r) => r.min).join('/')}  kg: ${loads || '—'}${warm}  ‹${e.exercise_key}›`)
    }
    if (op.kind === 'create' && op.unresolved.length) report.push(`      ⚠ sem chave conhecida: ${op.unresolved.join(', ')}`)
    // grava: cabeçalho (o gatilho atualiza synced_at → os aparelhos puxam) e exercícios
    sql.push(
      `insert into sessions (id, student_id, date, label, source, muscle_groups, raw_text, planned_microcycle, updated_at, created_at, deleted) values (${q(s.id)},${q(s.student_id)},${q(s.date)},${q(s.label)},'whatsapp',${arr(s.muscle_groups)},${q(s.raw_text ?? null)},${s.planned_microcycle ? q(s.planned_microcycle) : 'null'},now(),${op.kind === 'create' ? 'now()' : 'now()'},false)` +
        ` on conflict (id) do update set updated_at = now()${op.kind === 'create' ? ', label = excluded.label, date = excluded.date, deleted = false' : ''};`,
    )
    sql.push(`delete from session_exercises where session_id = ${q(s.id)};`)
    if (s.exercises.length)
      sql.push(`insert into session_exercises (id, session_id, position, superset_group, exercise_key, display_name, valid_sets, warmup_sets, heavy_sets, reps, load_kg, drop_set, notes, loads, per_side, warmup_detail) values\n${s.exercises.map((e) => exSql(s.id, e)).join(',\n')};`)
  }
}
sql.push('commit;')
mkdirSync(outDir, { recursive: true })
writeFileSync(`${outDir}/relatorio.txt`, report.join('\n') + '\n')
writeFileSync(`${outDir}/import.sql`, sql.join('\n') + '\n')
console.log(report.join('\n'))
