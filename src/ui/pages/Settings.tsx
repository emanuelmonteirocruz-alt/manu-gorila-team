import { useLiveQuery } from 'dexie-react-hooks'
import { ClipboardCopy, Link2 as LinkIcon, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { anamneseTemplateText } from '../../data/repo'
import { parseTemplate } from '../../consultoria/anamneseTemplate'
import { db, getKV, setKV } from '../../data/db'
import { saveFile } from '../../artifact/claude'
import { InstallApp } from '../components/InstallApp'
import { Emblem } from '../components/Emblem'
import SETUP_SQL from '../../../supabase/setup_completo.sql?raw'
import { DEFAULT_BRAND, getBrand, imageToLogo, isOfficialLogo, saveBrand } from '../../data/brand'
import { getTheme, PALETTES, paletteOf, setTheme, type Theme } from '../palette'
import { cloudConfig, configProblem, currentTrainer, envConfigured, getSupabase, resetSupabaseClient, requestSync, signOut, syncNow } from '../../data/sync'
import { deleteProfiles, mergeProfile, restoreProfiles, saveTrainerProfile } from '../../engine/classifier'
import { sharesWithSource } from '../../engine/exerciseSeed'
import { looksLikeChatter, tooShort } from '../../domain/exerciseHygiene'
import { ConfirmButton } from '../components/common'
import { MUSCLE_GROUPS, type ExerciseProfile } from '../../domain/types'
import { setTrainerLink } from '../../links/linkResolver'

export default function Settings() {
  const url = useLiveQuery(() => getKV('supabase_url', ''), [])
  const key = useLiveQuery(() => getKV('supabase_key', ''), [])
  const [email, setEmail] = useState('')
  const [pwd, setPwd] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [view, setView] = useState<'todos' | 'revisar' | 'sem_uso'>('todos')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [undo, setUndo] = useState<ExerciseProfile[]>([])
  // trocou de lista ou de filtro: limpa as marcações (não exclui o que não está na tela)
  useEffect(() => { setSel(new Set()) }, [view, filter])
  // excluir na hora (um toque) com Desfazer
  const remove = async (list: ExerciseProfile[]) => { if (!list.length) return; await deleteProfiles(list.map((c) => c.key)); setUndo(list); setSel(new Set()) }
  // quantos treinos usam cada exercício (para não apagar às cegas)
  const used = useLiveQuery(async () => { const m: Record<string, number> = {}; for (const x of await db.sessions.toArray()) if (!x._deleted) for (const k of new Set(x.exercises.map((e) => e.exercise_key))) m[k] = (m[k] ?? 0) + 1; return m }, []) ?? {}
  const cache = useLiveQuery(() => db.exerciseCache.toArray(), []) ?? []
  const links = useLiveQuery(() => db.links.toArray(), []) ?? []

  const [who, setWho] = useState<string | null>(null)
  const [project, setProject] = useState<{ host: string; key: string; problem: string | null } | null>(null)
  useEffect(() => {
    currentTrainer().then(setWho)
    cloudConfig().then(({ url, key }) => setProject(url || key ? { host: url.replace(/^https?:\/\//, ''), key: key ? `${key.slice(0, 16)}…` : '(vazia)', problem: configProblem(url, key) } : null))
  }, [])

  async function login() {
    resetSupabaseClient()
    let sb
    try { sb = await getSupabase() } catch (e) { return setMsg((e as Error).message) }
    if (!sb) return setMsg('Informe a URL e a chave do Supabase.')
    let error: { message: string } | null
    try { ({ error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: pwd.trim() })) }
    catch (e) { return setMsg(`Não consegui falar com o Supabase (${(e as Error).message}). Confira a URL na Vercel e se o projeto não está pausado.`) }
    if (error) {
      const m = error.message
      if (/not confirmed/i.test(m)) return setMsg('E-mail ainda não confirmado. No Supabase: Authentication → Users → abra o usuário → "Confirm user" (ou rode o SQL de correção de login).')
      if (/invalid login|invalid credentials/i.test(m)) return setMsg('E-mail ou senha não conferem no Supabase. Se o usuário foi criado pelo SQL, crie de novo em Authentication → Users → Add user (com "Auto Confirm"), ou rode o SQL de correção de login.')
      if (/failed to fetch|load failed|networkerror/i.test(m)) return setMsg(`Não consegui falar com o Supabase em ${project?.host ?? 'este endereço'}. Confira se o endereço está certo (toque em "Corrigir endereço") e se há internet.`)
      if (/not found|404/i.test(m)) return setMsg('O Supabase respondeu "não encontrado": confira se a URL na Vercel é só https://xxxx.supabase.co e faça o Redeploy.')
      if (/database error/i.test(m)) return setMsg('Usuário criado de forma incompleta no Supabase. Apague-o em Authentication → Users e crie de novo pelo botão Add user (com "Auto Confirm").')
      return setMsg(m)
    }
    setWho(email.trim())
    setPwd('')
    setMsg('Treinador conectado neste aparelho. Sincronizando…')
    const r = await syncNow()
    requestSync()
    setMsg(r.error ?? `Sincronizado: ${r.pushed} enviados, ${r.pulled} recebidos. Este aparelho não vai pedir login de novo.`)
  }

  async function backup() {
    const data = Object.fromEntries(await Promise.all(db.tables.map(async (t) => [t.name, await t.toArray()])))
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
    await saveFile(`em-treino-backup-${new Date().toISOString().slice(0, 10)}.json`, blob)
  }

  const broken = (c: ExerciseProfile) => c.source !== 'seed' && (looksLikeChatter(c.name) || tooShort(c.name))
  const review = cache.filter(broken)
  const unused = cache.filter((c) => c.source !== 'seed' && !used[c.key])
  const base = view === 'revisar' ? review : view === 'sem_uso' ? unused : cache
  const shown = base.filter((c) => !filter || c.name.toLowerCase().includes(filter.toLowerCase())).sort((a, b) => (a.source === 'heuristic' ? -1 : 0) - (b.source === 'heuristic' ? -1 : 0) || a.name.localeCompare(b.name))

  return (
    <>
      <div className="page-head"><div><h1>Configurações</h1><div className="muted">Nuvem, marca e cores</div></div></div>
      <div className="grid cols-2"><BrandSection /><InstallApp /></div>
      <WritingGuide />
      <AnamneseTemplateEditor />
      <div className="grid cols-2" style={{ marginTop: 14 }}>
        <div className="card grid">
          <h2>Supabase (sincronização)</h2>
          {who ? (
            <div className="alert ok">Conectado como <b>{who}</b>. Tudo que você salva aqui vai para a nuvem e aparece no celular, tablet e PC conectados com o mesmo e-mail.</div>
          ) : (
            <div className="muted">Para sincronizar, entre com o e-mail e a senha do treinador <b>uma vez em cada aparelho</b> (celular, tablet, PC). Depois disso o app abre direto no painel, sem pedir login.</div>
          )}
          {project && <div className="muted">Projeto: <b>{project.host || '(sem URL)'}</b> · chave {project.key}</div>}
          {project?.problem && <div className="alert danger">{project.problem}</div>}
          {envConfigured && <FixUrl current={project?.host ?? ''} onSaved={(host) => { setProject((p) => (p ? { ...p, host } : p)); setMsg('Endereço salvo neste aparelho. Agora entre com o e-mail e a senha.') }} />}
          {!envConfigured && (
            <>
              <ol className="muted" style={{ margin: 0, paddingLeft: 18 }}>
                <li>Crie um projeto grátis em supabase.com (região São Paulo).</li>
                <li>Toque em <b>Copiar SQL de instalação</b> e cole no Supabase em <b>SQL Editor → New query → Run</b>.</li>
                <li>Em Authentication → Users, crie seu e-mail e senha (o 1º usuário vira Treinador).</li>
                <li>Em Project Settings → API, copie a URL e a chave para os campos abaixo e entre.</li>
              </ol>
              <label className="f">Project URL<input defaultValue={url} onBlur={(e) => { setKV('supabase_url', e.target.value.trim()); resetSupabaseClient() }} placeholder="https://xxxx.supabase.co" /></label>
              <label className="f">Chave (anon ou publishable)<input defaultValue={key} onBlur={(e) => { setKV('supabase_key', e.target.value.trim()); resetSupabaseClient() }} /></label>
            </>
          )}
          {!who && (
            <div className="grid cols-2">
              <label className="f">E-mail do treinador<input type="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              <label className="f">Senha<input type="password" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={pwd} onChange={(e) => setPwd(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && login()} /></label>
            </div>
          )}
          <div className="row">
            {!who && <button className="btn primary" disabled={!email || !pwd} onClick={login}>Entrar como Treinador</button>}
            {who && <button className="btn primary" onClick={async () => { setMsg('Sincronizando…'); const r = await syncNow(); requestSync(); setMsg(r.error ?? `${r.pushed} enviados · ${r.pulled} recebidos`) }}>Sincronizar agora</button>}
            <button className="btn" onClick={backup}>Backup JSON</button>
            {who && <button className="btn" onClick={async () => { await signOut(); setWho(null); requestSync(); setMsg('Desconectado deste aparelho. Os dados continuam salvos aqui.') }}>Sair deste aparelho</button>}
          </div>
          <div className="row">
            <button className="btn" onClick={async () => {
              try { await navigator.clipboard.writeText(SETUP_SQL); setMsg('SQL copiado. Cole no SQL Editor do Supabase e toque em Run.') }
              catch { await saveFile('em-treino-setup-sql.txt', new Blob([SETUP_SQL], { type: 'text/plain' })) ; setMsg('Cópia bloqueada aqui — o arquivo SQL foi oferecido para salvar.') }
            }}><ClipboardCopy size={16} strokeWidth={1.8} /> Copiar SQL de instalação</button>
          </div>
          {who && <ChangePassword onMsg={setMsg} />}
          {msg && <div className="alert ok">{msg}</div>}
          <div className="muted">Perfil Aluno: modelado no banco e <b>desativado</b> (Fase 2). Sem Supabase o app funciona 100% offline neste dispositivo.</div>
        </div>
        <div className="card grid" style={{ alignContent: 'start' }}>
          <h2>Exercícios ({cache.length})</h2>
          <div className="chips">
            <button type="button" className={`chip sm ${view === 'todos' ? 'on' : ''}`} onClick={() => setView('todos')}>Todos</button>
            <button type="button" className={`chip sm ${view === 'revisar' ? 'on' : ''}`} onClick={() => setView('revisar')}>Parecem quebrados ({review.length})</button>
            <button type="button" className={`chip sm ${view === 'sem_uso' ? 'on' : ''}`} onClick={() => setView('sem_uso')}>Sem uso ({unused.length})</button>
          </div>
          <div className="muted">{view === 'revisar' ? 'Frases e nomes que não parecem exercício (ex.: conversa gravada no áudio).' : view === 'sem_uso' ? 'Criados pelo uso e que não aparecem em nenhum treino.' : 'Toque num exercício para corrigir ou excluir.'}</div>
          {undo.length > 0 && <div className="alert ok row" style={{ justifyContent: 'space-between' }}><span>{undo.length === 1 ? `"${undo[0].name}" excluído` : `${undo.length} exercícios excluídos`}</span><button className="btn sm" onClick={async () => { await restoreProfiles(undo); setUndo([]) }}>Desfazer</button></div>}
          {(() => {
            const can = shown.slice(0, 120).filter((c) => c.source !== 'seed')
            const all = can.length > 0 && can.every((c) => sel.has(c.key))
            return can.length > 0 && (
              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn sm" onClick={() => setSel(all ? new Set() : new Set(can.map((c) => c.key)))}>{all ? 'Desmarcar todos' : `Marcar todos (${can.length})`}</button>
                {sel.size > 0 && <button type="button" className="btn sm danger" onClick={() => void remove(cache.filter((c) => sel.has(c.key)))}><Trash2 size={14} /> Excluir {sel.size}</button>}
              </div>
            )
          })()}
          <input className="f" style={{ minHeight: 40, background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 10, padding: '0 10px' }} placeholder="Filtrar…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div style={{ maxHeight: 520, overflow: 'auto' }}>
            <table className="t cache-t"><tbody>
              {shown.slice(0, 120).map((c) => <CacheRow key={c.key} p={c} all={cache} uses={used[c.key] ?? 0} broken={broken(c)} link={links.find((l) => l.exercise_key === c.key)?.url}
                checked={sel.has(c.key)} onCheck={(v) => setSel((x) => { const n = new Set(x); if (v) n.add(c.key); else n.delete(c.key); return n })} onDelete={() => remove([c])} />)}
            </tbody></table>
          </div>
        </div>
      </div>
    </>
  )
}

// de onde veio a classificação, em palavras simples
const SOURCE_TXT: Record<ExerciseProfile['source'], string> = { seed: 'Padrão', trainer: 'Editado', ai: 'Novo', heuristic: 'Conferir' }
const SOURCE_HINT: Record<ExerciseProfile['source'], string> = { seed: 'Do banco do app (não pode ser excluído)', trainer: 'Você corrigiu', ai: 'Criado pelo uso e classificado automaticamente', heuristic: 'Criado pelo uso sem internet: confira o grupamento' }

function CacheRow({ p, link, uses, broken, all, checked, onCheck, onDelete }: { p: ExerciseProfile; link?: string; uses: number; broken: boolean; all: ExerciseProfile[]; checked: boolean; onCheck: (v: boolean) => void; onDelete: () => void }) {
  const [into, setInto] = useState('')
  const sh = sharesWithSource(p.name, p.muscle_group)
  const sharesTxt = sh.shares.map((x) => `${x.group.replace('Perna - ', '')} ${String(x.share).replace('.', ',')}`).join(' · ')
  const [edit, setEdit] = useState(false)
  const [x, setX] = useState(p)
  const [url, setUrl] = useState(link ?? '')
  if (!edit) {
    return (
      <tr className="click" onClick={() => setEdit(true)}>
        <td onClick={(e) => e.stopPropagation()} style={{ width: 28 }}>{p.source !== 'seed' && <input type="checkbox" aria-label={`Marcar ${p.name}`} checked={checked} onChange={(e) => onCheck(e.target.checked)} />}</td>
        <td><b>{p.name}</b>{p.disputed && <span className="tag warn" style={{ marginLeft: 6 }}>disputado</span>}{broken && <span className="tag pay-late" style={{ marginLeft: 6 }}>revisar</span>}<div className="muted">{sharesTxt} · {uses ? `${uses} ${uses === 1 ? 'treino' : 'treinos'}` : 'sem uso'}</div></td>
        <td className="muted">{p.mechanic === 'multiarticular' ? 'Multi' : 'Mono'} · {p.implement === 'livre' ? 'Livre' : 'Máq/Cabo'}</td>
        <td><span className={`tag ${p.source === 'heuristic' ? 'warn' : ''}`} title={SOURCE_HINT[p.source]}>{SOURCE_TXT[p.source]}</span></td>
        <td className="muted">{link ? <LinkIcon size={15} /> : '[pendente de link]'}</td>
        <td onClick={(e) => e.stopPropagation()} style={{ width: 40 }}>{p.source !== 'seed' && <button type="button" className="btn icon sm trash-btn" aria-label={`Excluir ${p.name}`} title="Excluir" onClick={onDelete}><Trash2 size={15} /></button>}</td>
      </tr>
    )
  }
  return (
    <tr><td colSpan={6}>
      <div className="grid cols-2">
        <label className="f">Nome<input value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} /></label>
        <label className="f">Grupamento<select value={x.muscle_group} onChange={(e) => setX({ ...x, muscle_group: e.target.value })}>{MUSCLE_GROUPS.map((g) => <option key={g}>{g}</option>)}</select></label>
        <label className="f">Mecânica<select value={x.mechanic} onChange={(e) => setX({ ...x, mechanic: e.target.value as ExerciseProfile['mechanic'] })}><option value="multiarticular">Multiarticular</option><option value="monoarticular">Monoarticular</option></select></label>
        <label className="f">Implemento<select value={x.implement} onChange={(e) => setX({ ...x, implement: e.target.value as ExerciseProfile['implement'] })}><option value="livre">Peso livre</option><option value="maquina_cabo">Máquina / Cabo</option></select></label>
        <label className="f">Link verificado (https)<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="[pendente de link]" /></label>
        <label className="row"><input type="checkbox" checked={x.disputed} onChange={(e) => setX({ ...x, disputed: e.target.checked })} /> Aparelho disputado (fila)</label>
      </div>
      <div className="muted" style={{ marginTop: 8 }}><b>Séries por músculo:</b> {sharesTxt}<br />{sh.source}</div>
      {(
        <div className="row" style={{ marginTop: 8, gap: 6 }}>
          <span className="muted">Duplicado? Juntar com</span>
          <select value={into} onChange={(e) => setInto(e.target.value)} aria-label="Juntar com">
            <option value="">escolha o exercício…</option>
            {all.filter((c) => c.key !== p.key).sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
          <ConfirmButton label="Juntar" className="btn" disabled={!into} confirmLabel={`Confirmar: ${uses} ${uses === 1 ? 'treino passa' : 'treinos passam'} para ${all.find((c) => c.key === into)?.name ?? ''}`} onConfirm={async () => { const to = all.find((c) => c.key === into); if (to) await mergeProfile(p, to) }} />
        </div>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn primary" onClick={async () => { await saveTrainerProfile(x); if (url && url !== link) await setTrainerLink(x.name, url); setEdit(false) }}>Salvar</button>
        <button className="btn" onClick={() => setEdit(false)}>Cancelar</button>
        {p.source !== 'seed' && <button className="btn danger" onClick={onDelete}>Excluir</button>}
      </div>
    </td></tr>
  )
}

/** Claro, escuro ou automático (segue o aparelho). Fica só neste aparelho. */
function ThemePick() {
  const [t, setT] = useState<Theme>(getTheme)
  return (
    <div className="row" role="radiogroup" aria-label="Tema">
      <span className="muted">Tema</span>
      {([['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']] as [Theme, string][]).map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={t === v} className={`chip sm ${t === v ? 'on' : ''}`} onClick={() => { setTheme(v); setT(v) }}>{l}</button>
      ))}
    </div>
  )
}

function BrandSection() {
  const brand = useLiveQuery(getBrand, [])
  const [err, setErr] = useState<string | null>(null)
  if (!brand) return null
  return (
    <div className="card grid">
      <h2>Identidade da marca</h2>
      <div className="brand-edit">
        <label className="logo-drop" htmlFor="brand-logo">
          {brand.logo ? <img src={brand.logo} alt="Logo atual" /> : <span style={{ display: 'grid', placeItems: 'center', gap: 4 }}><Emblem size={56} />enviar logo</span>}
        </label>
        <input id="brand-logo" type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            setErr(null)
            await saveBrand({ logo: await imageToLogo(f) })
          } catch (x) {
            setErr((x as Error).message)
          }
        }} />
        <div className="grid" style={{ flex: 1, minWidth: 0 }}>
          <label className="f">Nome de exibição
            <input id="brand-name" defaultValue={brand.name} placeholder="Manu Team" onBlur={(e) => saveBrand({ name: e.target.value.trim() || DEFAULT_BRAND.name })} />
          </label>
          <div className="row">
            {!isOfficialLogo(brand) && <button className="btn" onClick={() => saveBrand({ logo: null })}>Restaurar logo oficial</button>}
          </div>
        </div>
      </div>
      <div className="grid" style={{ gap: 8 }}>
        <b>Cores do app e dos PDFs</b>
        <div className="palette-pick">
          {PALETTES.map((p) => (
            <button key={p.id} type="button" className={`palette-opt ${paletteOf(brand.accent)?.id === p.id ? 'on' : ''}`} onClick={() => saveBrand({ primary: p.primary, accent: p.accent })}>
              <span className="sw">{p.swatches.map((c) => <i key={c} style={{ background: c }} />)}</span>
              <b>{p.name}</b><small>{p.hint}</small>
            </button>
          ))}
        </div>
        <details className="more-opts">
          <summary>Cor personalizada</summary>
          <div className="row">
            <label className="f">Cor principal<input id="brand-primary" type="color" value={brand.primary} onChange={(e) => saveBrand({ primary: e.target.value })} /></label>
            <label className="f">Cor de destaque<input id="brand-accent" type="color" value={brand.accent} onChange={(e) => saveBrand({ accent: e.target.value })} /></label>
          </div>
        </details>
        <ThemePick />
      </div>
      {err && <div className="alert danger">{err}</div>}
      <div className="muted">Toque na logo para trocar (menu, topo dos PDFs e gráficos).</div>
    </div>
  )
}

/** Trocar a senha do treinador (ex.: depois de entrar com uma senha provisória). */
function ChangePassword({ onMsg }: { onMsg: (m: string) => void }) {
  const [open, setOpen] = useState(false)
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  if (!open) return <div className="row"><button className="btn" onClick={() => setOpen(true)}>Trocar senha</button></div>
  return (
    <div className="grid">
      <div className="grid cols-2">
        <label className="f">Nova senha<input type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} /></label>
        <label className="f">Repita a nova senha<input type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} /></label>
      </div>
      <div className="row">
        <button className="btn primary" disabled={p1.length < 6 || p1 !== p2} onClick={async () => {
          const sb = await getSupabase()
          const r = await sb?.auth.updateUser({ password: p1 })
          if (r?.error) return onMsg(r.error.message)
          setOpen(false); setP1(''); setP2('')
          onMsg('Senha trocada. Use a nova senha para entrar nos outros aparelhos.')
        }}>Salvar nova senha</button>
        <button className="btn" onClick={() => setOpen(false)}>Cancelar</button>
        {p1 && p1.length < 6 && <span className="muted">mínimo 6 caracteres</span>}
        {p2 && p1 !== p2 && <span className="muted">as senhas não são iguais</span>}
      </div>
    </div>
  )
}

/** Corrige o endereço do Supabase só neste aparelho (vale mais que o da Vercel). */
function FixUrl({ current, onSaved }: { current: string; onSaved: (host: string) => void }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState('')
  if (!open) return <div className="row"><button className="btn sm" onClick={() => { setV(current ? `https://${current}` : ''); setOpen(true) }}>Corrigir endereço</button></div>
  return (
    <div className="grid">
      <label className="f">Endereço do Supabase (Project URL)<input value={v} onChange={(e) => setV(e.target.value)} placeholder="https://xxxx.supabase.co" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
      <div className="row">
        <button className="btn primary" disabled={!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/i.test(v.trim())} onClick={async () => {
          const url = v.trim().replace(/\/+$/, '')
          await setKV('supabase_url', url)
          resetSupabaseClient()
          setOpen(false)
          onSaved(url.replace(/^https?:\/\//, ''))
        }}>Salvar endereço</button>
        <button className="btn" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </div>
  )
}

/** Padrão de escrita dos treinos (consultoria): como escrever para o app entender o esforço prescrito. */
function WritingGuide() {
  const [open, setOpen] = useState(false)
  const rows: [string, string, string][] = [
    ['Séries e repetições', '4x10 · 3x8-12 · 3x8 a 10 · 15/12/10/8', 'séries e faixa de reps de cada série'],
    ['Até a falha', '3xMáx · 3x máximo · 3x falha', 'séries "Máx" (contam como esforço alto)'],
    ['Bi-set / tri-set', 'Supino + Crucifixo (ou escreva bi-set)', 'exercícios ligados por + = técnica avançada'],
    ['Drop-set', 'drop · drop set · drop na última', 'técnica avançada'],
    ['Rest-pause', 'rest pause · rest-pause', 'técnica avançada'],
    ['Cluster', 'cluster · cluster na última', 'técnica avançada'],
    ['Pirâmide', 'pirâmide 12/10/8/6 (em linha própria)', 'técnica + reps de cada série'],
    ['FST-7 / excêntrica / isometria', 'FST-7 · excêntrica · negativa · isometria', 'técnica avançada'],
    ['Cadência', 'cadência 3-1-1', 'observação (entra na orientação ao aluno)'],
    ['Aquecimento', '2x15 aquecimento + 3x10 · Aquecimento sem carga', 'fica fora das séries válidas'],
    ['Carga', 'carga alta · 8 reps para cargas pesadas', 'intenção registrada'],
  ]
  return (
    <div className="card grid" style={{ marginTop: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Padrão de escrita dos treinos</h2>
        <button className="btn sm" onClick={() => setOpen((v) => !v)}>{open ? 'Esconder' : 'Ver padrão'}</button>
      </div>
      <div className="muted">Escrevendo assim, o app reconhece o esforço que você prescreveu (Nível do desafio) e monta a orientação de esforço para o aluno. Um exercício por bloco, com uma linha em branco entre exercícios.</div>
      {open && (
        <div className="wguide">
          {rows.map(([what, how, means]) => (
            <div key={what} className="m-item">
              <div className="m-top"><span>{what}</span></div>
              <div><code>{how}</code></div>
              <div className="m-sub">{means}</div>
            </div>
          ))}
          <div className="muted">Faixas de reps no Nível do desafio: até 6 = 3 pontos · 7–10 = 2 · 11–15 = 1 · acima de 15 = 0,5 por série; cada série com técnica avançada soma +1.</div>
        </div>
      )}
    </div>
  )
}

/** Modelo da anamnese (consultoria): cole aqui as suas perguntas reais. Formato explicado no próprio campo. */
function AnamneseTemplateEditor() {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const current = useLiveQuery(anamneseTemplateText, []) ?? ''
  const val = text ?? current
  const qs = parseTemplate(val).reduce((a, s) => a + s.questions.length, 0)
  return (
    <div className="card grid" style={{ marginTop: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Modelo da anamnese (consultoria)</h2>
        <button className="btn sm" onClick={() => setOpen((v) => !v)}>{open ? 'Esconder' : 'Editar modelo'}</button>
      </div>
      <div className="muted">As perguntas que aparecem em Alunos → (aluno da consultoria) → Anamnese & montagem. Uma pergunta por linha; "# " abre uma seção; [campo] no fim diz ao app o que a resposta significa (objetivo, enfase, lesoes, dores, restricoes, saude, medicacao, preferencias, nao_gosta, dias, tempo, local, equipamentos, experiencia, dieta, sono, ciclo, rotina, observacoes); opções depois de " | ".</div>
      {open && (<>
        <textarea className="code" style={{ minHeight: 360 }} value={val} onChange={(e) => setText(e.target.value)} />
        <div className="row">
          <button className="btn primary" disabled={text == null} onClick={async () => { await setKV('anamnese_template', text ?? ''); setText(null); setMsg(`Modelo salvo (${qs} perguntas).`) }}>Salvar modelo</button>
          <button className="btn" onClick={async () => { await setKV('anamnese_template', ''); setText(null); setMsg('Voltou ao modelo padrão do app.') }}>Restaurar padrão</button>
          <span className="muted">{qs} perguntas</span>
          {msg && <span className="tag ok">{msg}</span>}
        </div>
        <div className="muted">As respostas já salvas continuam ligadas a cada pergunta pelo texto dela: se mudar muito o texto de uma pergunta, a resposta antiga deixa de aparecer nela.</div>
      </>)}
    </div>
  )
}
