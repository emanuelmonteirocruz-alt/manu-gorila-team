/** Fases de uma repetição para a imagem do relatório: ida, parada e volta, medidas pela altura da carga (ou pelo ângulo, quando a carga não sobe e desce). */
import * as E from './engine.js'

const BARRA = ['terra', 'sumo', 'stiff', 'agachamento', 'supino', 'inclinado', 'remada', 'desenvolvimento', 'pushpress', 'puxada', 'rosca']
const PUNHO = ['terra', 'sumo', 'stiff'] // carga na mão: vale a mão, não o ponto que conta a repetição
const SEM_ALTURA = ['legpress', 'voador', 'remadamaq', 'remadauni', 'extensora', 'flexora', 'tricepspolia'] // a carga não sobe e desce com o ponto medido
const NOME = { Lockout: 'Topo', Press: 'Subida', Lower: 'Descida' }
const CHAO = ['terra', 'sumo']
const ATE = { Topo: 'até o topo', Fundo: 'até o fundo', Peito: 'até o peito', Contração: 'até a contração', Alongado: 'até alongar', Embaixo: 'até embaixo' }
const PAUSA = { Topo: 'Pausa no topo', Fundo: 'Pausa no fundo', Peito: 'Pausa no peito', Contração: 'Pausa na contração', Alongado: 'Pausa no alongado', Embaixo: 'Pausa embaixo' }

export function nomesDasFases(ex) {
  const [ida, fim, volta] = ex.phases.map((p) => NOME[p] ?? p), chao = CHAO.includes(ex.id)
  return {
    ida, fim, volta, ate: ATE[fim] ?? 'média', pausa: PAUSA[fim] ?? 'Pausa', fecha: chao ? 'até o chão' : 'até o início',
    fotos: chao ? ['Saída', 'Meio', fim, volta] : ['Início', ida, fim, volta],
    titulo: BARRA.includes(ex.id) ? 'CAMINHO DA BARRA' : ex.id === 'supinohalter' ? 'CAMINHO DOS HALTERES' : 'CAMINHO DO MOVIMENTO',
  }
}

const mediana = (v) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1] }
/** Tira ponto solto (mediana de 3) e alisa em 0,12 s para cada lado. */
function alisa(p) {
  const m = p.map((x, i) => ({ t: x.t, h: i && i < p.length - 1 ? mediana([p[i - 1].h, x.h, p[i + 1].h]) : x.h }))
  return m.map((x) => { let s = 0, w = 0; for (const y of m) { const d = Math.abs(y.t - x.t) / 0.12; if (d < 1) { s += y.h * (1 - d); w += 1 - d } } return { t: x.t, h: s / w } })
}

/** Curva da carga perto da repetição: { t, h } com h para cima. */
function curva(r, frames, ex, a, b) {
  const F = frames?.length ? frames.filter((f) => f.t >= a && f.t <= b && f.lm && !f.oculto) : r.samples.map((s) => s.F)
  if (!SEM_ALTURA.includes(ex.id)) {
    const cam = (f) => f.cam?.y ?? 0 // câmera na mão: desconta o movimento dela
    const carga = (f) => (f.pesos?.length === 1 ? f.pesos[0] : f.peso) // na diagonal com a anilha de perto cortada, a do outro lado
    const peso = F.filter(carga)
    const parte = PUNHO.includes(ex.id) ? 'wrist' : ex.key.part
    const p = peso.length >= 0.8 * F.length ? peso.map((f) => ({ t: f.t, h: cam(f) - carga(f).y }))
      : F.map((f) => ({ t: f.t, h: cam(f) - (parte === 'nose' ? (f.lm[0] ? f.lm[0].y * f.H : NaN) : E.mid(f, parte, ex.umLado ? r.side ?? 'both' : 'both')?.y ?? NaN) })).filter((x) => Number.isFinite(x.h))
    if (p.length >= 6) return p
  }
  return r.samples.filter((s) => s.a != null).map((s) => ({ t: s.t, h: s.a }))
}

/** { pts: [{t, y}] (y de 0 a 1, para cima), t0, a, b, t1, ida, pausa, volta } ou null. Sem parada de verdade, a = b = ponto extremo. */
export function fasesDaRep(r, frames, ex, limite = {}) {
  const a0 = Math.max(r.t0 - 0.6, limite.a ?? -Infinity), b0 = Math.min(r.t1 + 0.6, limite.b ?? Infinity)
  const p = alisa(curva(r, frames, ex, a0, b0))
  if (p.length < 6) return null
  const perto = p.filter((x) => Math.abs(x.t - r.tx) <= 0.25), ext0 = perto.length ? mediana(perto.map((x) => x.h)) : null
  const rep = p.filter((x) => x.t >= r.t0 && x.t <= r.t1)
  if (ext0 == null || rep.length < 5) return null
  const lo = Math.min(...rep.map((x) => x.h)), hi = Math.max(...rep.map((x) => x.h)), amp = hi - lo
  if (!(amp > 5)) return null // 5 px ou 5°: menos que isso é só tremor
  const sobe = ext0 - lo > hi - ext0 // a ida leva a carga para cima?
  const n = p.map((x) => (sobe ? x.h - lo : hi - x.h) / amp) // 0 = repouso, 1 = extremo
  let m = -1
  p.forEach((x, i) => { if (x.t >= r.t0 && x.t <= r.t1 && (m < 0 || n[i] > n[m])) m = i })
  // cada lado tem o seu repouso: com a câmera na mão, o chão da saída e o da chegada não ficam na mesma altura da imagem
  const lado = (a, b) => { const z = Math.min(...n.slice(a, b + 1)); if (z > 0.6) return; for (let i = a; i <= b; i++) if (i !== m) n[i] = (n[i] - z) / Math.max(0.1, n[m] - z) }
  if (m < 1 || m > n.length - 2) return null
  const pico = n[m]; lado(0, m); lado(m, n.length - 1); n[m] = Math.max(1, pico)
  let i0 = m, i1 = m
  while (i0 > 0 && n[i0] > 0.05) i0--
  while (i1 < p.length - 1 && n[i1] > 0.05) i1++
  if (i0 === m || i1 === m) return null
  // parada: perto do extremo e quase sem andar (menos de 1/4 do caminho por segundo)
  const v = n.map((_, i) => { const x = Math.max(0, i - 1), y = Math.min(n.length - 1, i + 1); return Math.abs(n[y] - n[x]) / Math.max(1e-3, p[y].t - p[x].t) })
  let a = m, b = m
  for (let i = i0; i <= i1; i++) if (n[i] >= 0.88 && v[i] <= 0.25) { a = Math.min(a, i); b = Math.max(b, i) }
  for (let i = a; i <= b; i++) if (n[i] < 0.8) { a = b = m; break }
  if (p[b].t - p[a].t < 0.3) a = b = m
  const t0 = p[i0].t, ta = p[a].t, tb = p[b].t, t1 = p[i1].t
  return { pts: p.filter((x) => x.t >= t0 - 0.25 && x.t <= t1 + 0.25).map((x) => ({ t: x.t, y: (x.h - lo) / amp })), t0, a: ta, b: tb, t1, ida: ta - t0, pausa: tb - ta, volta: t1 - tb, sobe }
}

/** Instantes das quatro fotos: começo, meio da ida, extremo, meio da volta. */
export function instantes(f) {
  const cruza = (de, ate) => f.pts.filter((x) => x.t >= de && x.t <= ate).reduce((m, x) => (!m || Math.abs(x.y - 0.5) < Math.abs(m.y - 0.5) ? x : m), null)?.t ?? (de + ate) / 2
  return [f.t0, cruza(f.t0, f.a), (f.a + f.b) / 2, cruza(f.b, f.t1)]
}

/** Altura da curva no instante t. */
export function alturaEm(pts, t) {
  if (t <= pts[0].t) return pts[0].y
  for (let i = 1; i < pts.length; i++) if (pts[i].t >= t) { const a = pts[i - 1], b = pts[i], k = (t - a.t) / Math.max(1e-6, b.t - a.t); return a.y + (b.y - a.y) * k }
  return pts[pts.length - 1].y
}
