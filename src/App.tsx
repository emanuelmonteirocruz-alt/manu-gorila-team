import { Fragment, lazy, Suspense, useEffect, useState } from 'react'
import { Dumbbell, FileText, Video, History as HistoryIcon, LayoutDashboard, Settings as SettingsIcon, Smartphone, Users, Wallet, Cloud, CloudOff, Menu, X } from 'lucide-react'
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { installAutoSync, type SyncResult } from './data/sync'
import { storageWarning } from './data/storageGuard'
import { getBrand } from './data/brand'
import { Emblem } from './ui/components/Emblem'
import { db } from './data/db'
import { changeStatus } from './domain/plan'
import { applyTheme, paletteOf } from './ui/palette'
const Dashboard = lazy(() => import('./ui/pages/Dashboard'))
const Students = lazy(() => import('./ui/pages/Students'))
const StudentDetail = lazy(() => import('./ui/pages/StudentDetail'))
const InPerson = lazy(() => import('./ui/pages/InPerson'))
const Reports = lazy(() => import('./ui/pages/Reports'))
const History = lazy(() => import('./ui/pages/History'))
const Consultancy = lazy(() => import('./ui/pages/Consultancy'))
const Settings = lazy(() => import('./ui/pages/Settings'))
const Closing = lazy(() => import('./ui/pages/Closing'))

// main: aparece na barra de baixo do celular; o resto fica em "Mais" (no computador, num grupo menor)
// O treino da consultoria agora é montado fora do app (Claude Code + Prime): sem colar/montar/copiar aqui.
// "Análise de vídeo" é uma página separada (public/analise-tecnica), aberta por link normal.
const NAV = [
  { to: '/', label: 'Painel', icon: LayoutDashboard, main: true },
  { to: '/presencial', label: 'Presencial', icon: Dumbbell, main: true },
  { to: '/consultoria-alunos', label: 'Consultoria', icon: Smartphone, main: true },
  { to: '/alunos', label: 'Alunos', icon: Users, main: true },
  { to: '/historico', label: 'Histórico', icon: HistoryIcon },
  { to: '/relatorios', label: 'Relatórios PDF', icon: FileText },
  { to: '/fechamento', label: 'Fechamento', icon: Wallet },
  { to: '/analise-tecnica/', label: 'Análise de vídeo', icon: Video, page: true },
  { to: '/config', label: 'Config.', icon: SettingsIcon },
]

/** Estado REAL da nuvem (uma linha só; sem internet = "aguardando internet"). */
function CloudStatus({ sync }: { sync: SyncResult | null }) {
  if (!sync) return <span>Nuvem: verificando…</span>
  if (sync.state === 'ok') return <span className="row" style={{ gap: 6 }}><Cloud size={13} /> Sincronizado {new Date(sync.at!).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
  if (sync.state === 'local') return <span className="row" style={{ gap: 6 }}><CloudOff size={13} /> Só neste aparelho</span>
  if (sync.state === 'offline') return <span className="row" style={{ gap: 6 }}><CloudOff size={13} /> Nuvem: aguardando internet</span>
  return <NavLink to="/config" className="cloud-alert"><CloudOff size={13} /> {sync.state === 'login' ? 'Nuvem desconectada: entrar' : sync.error}</NavLink>
}

export default function App() {
  const [sync, setSync] = useState<SyncResult | null>(null)
  const [online, setOnline] = useState(navigator.onLine)
  const [moreOpen, setMoreOpen] = useState(false)
  const [storeWarn] = useState(storageWarning)
  const loc = useLocation()
  const brand = useLiveQuery(getBrand, [])
  // data de troca da consultoria sempre igual ao último treino colado (vale para o Painel, avisos e cartões)
  const sessStamp = useLiveQuery(async () => `${await db.sessions.count()}:${(await db.students.toArray()).map((x) => x.plan_period ?? '').join('')}:${(await db.sessions.orderBy('date').last())?.date ?? ''}`, [])
  useEffect(() => { void import('./data/repo').then((m) => m.syncChangeDates()) }, [sessStamp])
  const changeCount = useLiveQuery(async () => { const prime = await (await import('./data/repo')).primeIds(); return (await db.students.toArray()).filter((s) => !s._deleted && !s.archived && !prime.has(s.id) && changeStatus(s)).length }, []) ?? 0
  // paleta da marca (Petróleo, Grafite ou Azul ardósia; tons claros e escuros no CSS). Cor personalizada: só o destaque.
  useEffect(() => {
    if (!brand) return
    const root = document.documentElement
    const pal = paletteOf(brand.accent)
    if (pal) { root.setAttribute('data-palette', pal.id); root.style.removeProperty('--accent') }
    else { root.removeAttribute('data-palette'); root.style.setProperty('--accent', brand.accent) }
    root.style.setProperty('--brand-primary', brand.primary)
  }, [brand])
  useEffect(() => { applyTheme() }, [])
  useEffect(() => {
    const on = () => setOnline(navigator.onLine)
    window.addEventListener('online', on)
    window.addEventListener('offline', on)
    const off = installAutoSync(setSync)
    return () => {
      off()
      window.removeEventListener('online', on)
      window.removeEventListener('offline', on)
    }
  }, [])
  return (
    <div className="shell">
      <nav className="nav">
        <div className="brand">
          {brand?.logo ? <img src={brand.logo} alt="" /> : <Emblem />}
          <div>{brand?.name || 'Manu Team'}<small>Consultoria & Presencial</small></div>
        </div>
        {NAV.map((n, i) => (<Fragment key={n.to}>{i > 0 && n.main !== NAV[i - 1].main && <div className="nav-sep" aria-hidden />}
          {'page' in n ? <a href={n.to} className={n.main ? 'main' : 'extra'}><n.icon size={18} strokeWidth={1.8} aria-hidden />{n.label}</a> : <NavLink to={n.to} end={n.to === '/'} className={n.main ? 'main' : 'extra'}>
            <n.icon size={18} strokeWidth={1.8} aria-hidden />
            {n.label}
            {n.to === '/consultoria-alunos' && changeCount > 0 && <span className="badge" title="Trocas de treino pendentes">{changeCount}</span>}
          </NavLink>}</Fragment>
        ))}
        <button className={`nav-more ${moreOpen || NAV.some((n) => !n.main && loc.pathname.startsWith(n.to)) ? 'active' : ''}`} onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen}>
          {moreOpen ? <X size={18} strokeWidth={1.8} aria-hidden /> : <Menu size={18} strokeWidth={1.8} aria-hidden />}Mais
        </button>
        <div className="sync">
          {online || sync?.state === 'offline' ? <CloudStatus sync={sync} /> : <span className="row" style={{ gap: 6 }}><CloudOff size={13} /> Sem internet: salvando no aparelho</span>}
        </div>
      </nav>
      {moreOpen && (
        <div className="more-sheet" onClick={() => setMoreOpen(false)}>
          <div className="more-panel" onClick={(e) => e.stopPropagation()}>
            {NAV.filter((n) => !n.main).map((n) => (
              'page' in n ? <a key={n.to} href={n.to}><n.icon size={20} strokeWidth={1.8} aria-hidden />{n.label}</a> : <NavLink key={n.to} to={n.to} onClick={() => setMoreOpen(false)}><n.icon size={20} strokeWidth={1.8} aria-hidden />{n.label}</NavLink>
            ))}
            <div className="more-status"><CloudStatus sync={sync} /></div>
          </div>
        </div>
      )}
      <main>
        {storeWarn && <div className="cloud-banner">{storeWarn}</div>}
        {(sync?.state === 'login' || sync?.state === 'error') && (
          loc.pathname.startsWith('/presencial')
            // no meio do treino o aviso não leva para outra tela (nada se perde; o treino fica salvo no aparelho)
            ? <div className="cloud-banner"><CloudOff size={16} strokeWidth={1.8} /> {sync.state === 'login' ? 'Nuvem desconectada — o treino fica salvo no aparelho.' : 'Nuvem com erro — o treino continua salvo no aparelho e sobe depois.'}</div>
            : <NavLink to="/config" className="cloud-banner"><CloudOff size={16} strokeWidth={1.8} /> {sync.state === 'login' ? 'Nuvem desconectada: toque para entrar (Config.)' : `Nuvem com erro: ${sync.error}`}</NavLink>
        )}
        <Suspense fallback={<div className="muted">Carregando…</div>}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/alunos" element={<Students />} />
          <Route path="/alunos/:id" element={<StudentDetail />} />
          {/* telas retiradas: links antigos caem na Consultoria */}
          <Route path="/consultoria" element={<Navigate to="/consultoria-alunos" replace />} />
          <Route path="/cargas-aluno" element={<Navigate to="/consultoria-alunos" replace />} />
          <Route path="/presencial" element={<InPerson />} />
          <Route path="/consultoria-alunos" element={<Consultancy />} />
          <Route path="/historico" element={<History />} />
          <Route path="/relatorios" element={<Reports />} />
          <Route path="/config" element={<Settings />} />
          <Route path="/fechamento" element={<Closing />} />
        </Routes>
        </Suspense>
      </main>
    </div>
  )
}
