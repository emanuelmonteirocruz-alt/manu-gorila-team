// Ângulo da câmera (lado, diagonal, frente) e o que muda em cada um. Sem DOM: testável em Node.
// Roda depois da leitura do vídeo, com todos os quadros na mão: a referência é o próprio aluno em pé, mesmo que ele só fique em pé no fim da 1ª repetição.
import { pt, mid, torsoPx, percentile, desnivel } from './engine.js'
import { achaAnilha, limpa, preenche } from './anilhaVideo.js'
import { barraDeFrente, poeCamera, prumo, suaviza } from './estavel.js'

/** Exercícios lidos nos três ângulos. */
export const TRES = ['agachamento', 'terra', 'stiff', 'remada', 'sumo']
const med = (v) => percentile(v, 0.5)

/** Largura dos ombros em troncos, só com o aluno mais ereto (curvado, o tronco encurta na imagem e engana). fx: quanto a horizontal encolheu. */
export function anguloCamera(frames) {
  const v = []
  for (const F of frames) {
    const a = F.lm?.[11], b = F.lm?.[12], T = F.lm ? torsoPx(F, 'both') : null
    if (a && b && T) v.push({ T, s: Math.abs(a.x - b.x) * F.W })
  }
  if (v.length < 3) return { vista: 'lado', r: 0, fx: 1 }
  const T = percentile(v.map((x) => x.T), 0.9), r = med(v.filter((x) => x.T >= 0.85 * T).map((x) => x.s / T))
  const vista = r < 0.26 ? 'lado' : r < 0.6 ? 'diagonal' : 'frente'
  return { vista, r, fx: vista === 'diagonal' ? 1 / Math.cos(Math.asin(Math.min(0.77, r / 0.9))) : 1 }
}

/** Frente da perna (coxa ou canela) na altura y. grosso: do osso até a pele, em canelas. */
function frentePerna(F, s, y, can, fx) {
  const q = pt(F, 'hip', s), j = pt(F, 'knee', s), a = pt(F, 'ankle', s), c = F.lm[29 + s], f = F.lm[31 + s]
  if (!q || !j || !a || !c || !f) return null
  const dir = Math.sign(f.x - c.x) || 1, [t, b] = y < j.y ? [q, j] : [j, a], u = Math.max(0, Math.min(1, (y - t.y) / (b.y - t.y || 1)))
  return { x: t.x + (b.x - t.x) * u + (dir * (0.16 + (y < j.y ? 0.12 * (1 - u) : 0)) * can) / fx, dir }
}
/** Diagonal: a anilha fica para fora do corpo e aparece deslocada da perna. Em pé a barra encosta na coxa: esse deslocamento vira o zero. */
export function barraDiagonal(frames, fx, s) {
  const can = med(frames.map((F) => { const j = F.lm && pt(F, 'knee', s), a = F.lm && pt(F, 'ankle', s); return j && a ? Math.hypot((a.x - j.x) * fx, a.y - j.y) : NaN }))
  const L = [], em = []
  let i0 = -1
  frames.forEach((F, i) => {
    delete F.barra
    const o = F.lm && pt(F, 'shoulder', s), q = F.lm && pt(F, 'hip', s), j = F.lm && pt(F, 'knee', s), B = F.peso
    if (!o || !q || !j || !B || !can) return
    const p = frentePerna(F, s, B.my ?? B.y, can, fx)
    if (!p) return
    const incl = (Math.abs(o.x - q.x) * fx) / Math.max(1, q.y - o.y)
    if ((B.my ?? B.y) > j.y && incl > 0.5) i0 = i0 < 0 ? i : i0
    // em pé com a barra na mão: só depois de já ter ido buscar a barra embaixo
    if (i0 >= 0 && incl < 0.25 && (B.my ?? B.y) < j.y) em.push(B.x - p.x)
    L.push({ F, B, p, incl })
  })
  if (em.length < 5) return false
  const zero = med(em)
  for (const { F, B, p, incl } of L) F.barra = { x: B.x, y: B.y, frente: p.x + zero, anilha: B.anilha, d: incl > 0.5 ? ((B.x - p.x - zero) * p.dir * fx) / can : null }
  return true
}

/** De frente: conta pela altura (ombro, quadril ou mão), porque os ângulos do corpo apontam para a câmera. */
export function preparaFrente(frames, id, r, soConta = false) {
  const alt = (F) => { const h = F.lm && mid(F, 'hip', 'both'), a = F.lm && mid(F, 'ankle', 'both'); return h && a ? a.y - h.y : NaN }
  const top = percentile(frames.map(alt), 0.95), em = frames.filter((F) => alt(F) >= 0.93 * top && torsoPx(F, 'both'))
  const eT = percentile(em.map((F) => torsoPx(F, 'both')), 0.9), ere = em.filter((F) => torsoPx(F, 'both') >= 0.85 * eT)
  const ref = ere.length >= 3 ? ere : frames.filter((F) => F.lm)
  const m = (fn) => { const v = ref.map(fn).filter(Number.isFinite); return v.length ? med(v) : NaN }
  const y = (F, p) => mid(F, p, 'both')?.y ?? NaN
  const coxa = m((F) => y(F, 'knee') - y(F, 'hip')) * 0.99, chao = m((F) => y(F, 'ankle')), alto = chao - m((F) => y(F, 'shoulder'))
  const braco = percentile(frames.filter((F) => F.lm).map((F) => y(F, 'wrist') - y(F, 'shoulder')), 0.95)
  const torto = r < 0.75 // câmera ainda um pouco de lado: a barra reta já aparece inclinada
  const zero = {
    tronco: eT || m((F) => torsoPx(F, 'both')),
    nivel: torto ? m((F) => desnivel(F) ?? NaN) || 0 : 0,
    centro: torto ? m((F) => mid(F, 'hip', 'both')?.x - mid(F, 'ankle', 'both')?.x) || 0 : 0,
  }
  for (const F of frames) {
    delete F.barra
    if (!soConta) F.zero = zero
    F.sigF = null
    if (!F.lm) continue
    let v = NaN
    if (id === 'agachamento') { F.coxa = coxa; const k = y(F, 'knee') - y(F, 'hip'); v = 180 - (Math.acos(Math.max(-1, Math.min(1, k / coxa))) * 180) / Math.PI } else if (id === 'remada') v = 75 + (105 * (y(F, 'wrist') - y(F, 'shoulder'))) / braco
    else v = 180 - (1 - (chao - y(F, 'shoulder')) / alto) * (id === 'sumo' ? 180 : 225)
    F.sigF = Number.isFinite(v) ? v : null
  }
}

/** Prepara os quadros para o ângulo do vídeo. cz: imagens em cinza w×h (null = sem). Devolve { vista, fx, anilha }. */
export function preparaVista(frames, id, s, cz = null, w = 0, h = 0, reps = []) {
  const c = anguloCamera(frames)
  if (c.vista === 'frente') {
    for (const l of [0, 1]) semSaltos(frames, l)
    suaviza(frames)
    const cam = cz ? poeCamera(frames, cz, w, h) : null
    c.anilhas = !!cam && !cam.anda && id !== 'agachamento' && barraDeFrente(frames, cz, w, h) // câmera na mão: continua pela mão
    for (const F of frames) { const p = F.lm && (F.barraF ? [F.barraF.a, F.barraF.b] : [0, 1].map((l) => pt(F, id === 'agachamento' ? 'shoulder' : 'wrist', l))); if (F.peso && p?.[0] && p[1]) F.peso = { ...F.peso, x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 } }
    preparaFrente(frames, id, c.r)
    prumo(frames, s, true)
    return c
  }
  semSaltos(frames, s)
  if (['terra', 'sumo'].includes(id)) firmaQuadril(frames, s)
  suaviza(frames)
  if (cz) {
    const cam = poeCamera(frames, cz, w, h)
    c.anilha = achaAnilha(cz, w, h, frames, id === 'remada' ? 'wrist' : 'shoulder', cam, reps)
    marcaPeso(frames, c.anilha, w, h, id, s)
  }
  if (c.vista === 'diagonal') {
    for (const F of frames) F.fx = c.fx
    if (['terra', 'stiff'].includes(id)) barraDiagonal(frames, c.fx, s); else for (const F of frames) delete F.barra
    if (id === 'sumo') preparaFrente(frames, id, c.r, true) // joelho aberto na diagonal engana o ângulo: conta pela altura do ombro
  }
  prumo(frames, s)
  return c
}

/** doVideo: ids que o vídeo também acusa (vêm primeiro). Dicas só para o treinador (relatório; nunca no vídeo nem na imagem do aluno). No máximo 3, a mais importante primeiro. */
export function dicas(reps, ex, descartado = () => false, doVideo = []) {
  const out = [], n1 = (v) => v.toFixed(1).replace('.', ','), quais = (l) => (l.length === reps.length && l.length > 1 ? 'em todas as repetições' : `${l.length > 1 ? 'nas' : 'na'} ${l.map((n) => `${n}ª`).join(', ').replace(/, ([^,]*)$/, ' e $1')}`)
  const fal = ex.checks.map((k) => ({ k, l: reps.filter((r) => { const c = r.checks.find((x) => x.id === k.id); return c?.measured && !c.ok }) }))
    .filter((x) => x.l.length && x.k.id !== 'ecc' && (x.k.pat || x.k.id === 'close') && !descartado(x.k.id)).sort((a, b) => doVideo.includes(b.k.id) - doVideo.includes(a.k.id) || b.l.length * b.k.weight - a.l.length * a.k.weight)
  for (const { k, l } of fal.slice(0, 2)) out.push(`${k.label} fora ${quais(l.map((r) => r.n))}. ${k.fix}.`)
  if (reps.length >= 3) {
    const a = reps[0], z = reps[reps.length - 1], desc = (r) => (ex.conDir > 0 ? r.ecc : r.conT), sub = (r) => (ex.conDir > 0 ? r.conT : r.ecc)
    if (desc(a) - desc(z) >= 0.4 && desc(z) < 0.75 * desc(a)) out.push(`Descida acelerou: ${n1(desc(a))} s na 1ª, ${n1(desc(z))} s na ${z.n}ª.`)
    if (sub(z) - sub(a) >= 0.4 && sub(z) > 1.3 * sub(a)) out.push(`Subida ficou mais lenta: ${n1(sub(a))} s na 1ª, ${n1(sub(z))} s na ${z.n}ª.`)
    if (ex.romDeg !== false && a.complete && a.rom > 0 && z.rom < 0.88 * a.rom) out.push(`Amplitude caiu ${Math.round((1 - z.rom / a.rom) * 100)}% da 1ª para a ${z.n}ª.`)
  }
  return out.slice(0, 3)
}

/** O tronco e a coxa não encolhem: quando o modelo põe o quadril no meio do caminho (braço, roupa clara, anilha na frente), o quadril volta
 *  para onde os dois comprimentos se encontram, do lado de trás do corpo. Sem isso o quadril subindo antes some justo na saída do chão. */
export function firmaQuadril(frames, s) {
  const P = (F, i) => ({ x: F.lm[i + s].x * F.W, y: F.lm[i + s].y * F.H }), V = (F, i) => F.lm[i + s].visibility ?? 0, D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  const bons = frames.filter((F) => F.lm && Math.min(V(F, 11), V(F, 23), V(F, 25)) >= 0.7)
  if (bons.length < 10) return null
  const T = percentile(bons.map((F) => D(P(F, 11), P(F, 23))), 0.8) * 0.95, C = percentile(bons.map((F) => D(P(F, 23), P(F, 25))), 0.8)
  const dir = Math.sign(percentile(bons.map((F) => P(F, 31).x - P(F, 29).x), 0.5)) || 1 // para onde o pé aponta
  let n = 0
  for (const F of frames) {
    if (!F.lm) continue
    const o = P(F, 11), q = P(F, 23), j = P(F, 25), t = D(o, q)
    if (t >= 0.95 * T && t <= 1.18 * T) continue
    const d = D(o, j)
    let x, y
    if (d >= T + C || d < 1) { x = o.x + ((j.x - o.x) * T) / (T + C); y = o.y + ((j.y - o.y) * T) / (T + C) } else {
      const a = (T * T - C * C + d * d) / (2 * d), h = Math.sqrt(Math.max(0, T * T - a * a)), ux = (j.x - o.x) / d, uy = (j.y - o.y) / d
      const c = [1, -1].map((k) => ({ x: o.x + a * ux - k * h * uy, y: o.y + a * uy + k * h * ux }))
      const b = c[0].x * dir < c[1].x * dir ? c[0] : c[1]; x = b.x; y = b.y
    }
    const lm = (F.lm = F.lm.slice()), k = Math.max(0, Math.min(1, (0.95 - t / T) / 0.2)) || (t > T ? 1 : 0), dx = (x / F.W - lm[23 + s].x) * k, dy = (y / F.H - lm[23 + s].y) * k // pouco curto: corrige em parte
    for (const i of [23, 24]) lm[i] = { ...lm[i], x: lm[i].x + dx, y: lm[i].y + dy }
    n++
  }
  return { T, C, dir, n }
}

/** Quadros que cabem em s segundos para cada lado: o celular rápido lê 30 por segundo e o lento 10, e a limpeza tem que ser a mesma. */
const janela = (frames, s) => { const d = med(frames.slice(1).map((F, i) => F.t - frames[i].t)); return Math.max(3, Math.round(s / Math.max(0.02, d || 0.1))) }
const med3 = (v) => v.map((_, i) => med(v.slice(Math.max(0, i - 1), i + 2)))
/** Limite do tronco deitando na saída do chão, em graus a mais que na posição de saída do próprio aluno. */
export const DEITA = 6
/** Terra e sumô: na saída do chão, o quadril sobe antes do peito = o tronco deita. Compara a inclinação do tronco enquanto a barra vai do chão até o meio
 *  do caminho com a inclinação na posição de saída (a melhor da série: quem já sai com o quadril alto também é pego).
 *  Devolve uma medida por subida: { t0, t1, v (graus a mais), hr, sr (quanto quadril e ombro subiram, em troncos) }. */
export function saidaDoChao(frames, s) {
  const bons = frames.filter((F) => F.lm)
  if (bons.length < 15) return []
  const g = (i, e) => frames.map((F) => (F.lm ? F.lm[i + s][e] * (e === 'x' ? F.W * (F.fx ?? 1) : F.H) : NaN)), ox0 = g(11, 'x'), oy0 = g(11, 'y'), qx0 = g(23, 'x'), qy0 = g(23, 'y')
  const T = percentile(ox0.map((x, i) => Math.hypot(x - qx0[i], oy0[i] - qy0[i])), 0.6)
  const jk = janela(frames, 0.27), cl = (v) => med3(preenche(limpa(v, 0.12 * T, jk))), ox = cl(ox0), oy = cl(oy0), qx = cl(qx0), qy = cl(qy0)
  const cy = frames.map((F) => F.cam?.y ?? 0), by = (frames.some((F) => F.peso) ? med3(preenche(frames.map((F) => F.peso?.y ?? NaN))) : cl(g(15, 'y'))).map((y, i) => y - cy[i])
  const chao = percentile(by, 0.92), curso = chao - percentile(by, 0.05), n = frames.length
  if (!(curso > 0.5 * T)) return []
  const u = by.map((y) => (chao - y) / curso), incl = ox.map((x, i) => (Math.atan2(Math.abs(x - qx[i]), qy[i] - oy[i]) * 180) / Math.PI)
  const sub = []
  for (let i = 0; i < n;) {
    if (u[i] >= 0.1) { i++; continue }
    let j = i; while (j < n && u[j] < 0.1) j++
    let k = j; while (k < n && u[k] < 0.8 && u[k] >= 0.05) k++
    if (k < n && u[k] >= 0.8) { let a = j; while (a > i && frames[a - 1].t > frames[j].t - 1.8) a--; sub.push({ a, j, k }) }
    i = Math.max(j, k)
  }
  const set = percentile(sub.flatMap(({ a, j }) => incl.slice(a, j)), 0.25)
  return sub.map(({ a, j, k }) => {
    let b = j; while (b > a && frames[b - 1].t > frames[j].t - 0.25) b--
    const W = []; for (let i = b; i <= k && u[i] < 0.5; i++) W.push(i)
    const v = percentile(W.map((i) => incl[i]), 0.75) - set, p = W.reduce((m, i) => (incl[i] > incl[m] ? i : m), W[0])
    const q0 = percentile(qy.slice(a, j), 0.8), o0 = percentile(oy.slice(a, j), 0.8)
    return { t0: frames[b].t, tj: frames[j].t, t1: Math.max(frames[k].t, frames[b].t + 0.7), v, hr: Math.max(0, (q0 - qy[p]) / T), sr: Math.max(0, (o0 - oy[p]) / T) }
  })
}
/** Põe a medida da saída nas repetições (tabela, revisão e vídeo saem daqui). */
export function aplicaSaida(reps, frames, id, s) {
  // câmera na mão: só o trecho das repetições (antes, o aluno se ajeita e a câmera procura o quadro)
  const uso = frames.some((F) => F.cam) && reps.length ? frames.filter((F) => F.t >= reps[0].t0 - 2.5 && F.t <= reps[reps.length - 1].t1 + 0.3) : frames
  const alvo = id === 'sumo' ? 'hipfirst' : 'together', L = saidaDoChao(uso, s)
  for (const r of reps) {
    const m = L.find((x) => x.tj >= r.t0 - 1.5 && x.tj <= r.tx), c = r.checks.find((x) => x.id === alvo)
    if (!m || !c) continue
    Object.assign(c, { measured: true, diagOff: false, v: m.v, ok: m.v <= DEITA, txt: `${m.v > 0 ? '+' : ''}${Math.round(m.v)}°`, win: [m.t0, m.t1], hr: m.hr, sr: m.sr })
    r.lineChecks = r.checks.filter((x) => x.pat && x.measured); r.lineFails = r.lineChecks.filter((x) => !x.ok)
  }
  return L
}

/** Marca do peso no vídeo: a anilha achada no vídeo inteiro; sem anilha, a mão (sem os saltos do modelo). */
export function marcaPeso(frames, A, w, h, id, s) {
  const mao = (e) => { const D = e === 'x' ? 'W' : 'H'; return frames.map((F) => { if (!F.lm) return NaN; const v = id === 'agachamento' ? [11] : [17, 19]; return Math.min(...v.map((i) => F.lm[i + s].visibility ?? 0)) >= 0.5 ? (v.reduce((t, i) => t + F.lm[i + s][e], 0) / v.length) * F[D] : NaN }) }
  const T = percentile(frames.map((F) => (F.lm ? torsoPx(F, 'both') ?? NaN : NaN)), 0.8), mx0 = mao('x'), my0 = mao('y')
  const jk = janela(frames, 0.36), lx = limpa(mx0, 0.3 * T, jk), ly = limpa(my0, 0.4 * T, jk), ok = lx.filter((v, i) => Number.isFinite(v) && Number.isFinite(ly[i])).length
  const mx = med3(preenche(lx)), my = med3(preenche(ly)), temMao = ok >= 0.3 * frames.length
  frames.forEach((F, i) => {
    delete F.peso
    const m = temMao ? { mx: mx[i], my: my[i] } : { mx: null, my: null }
    if (A && !A.pos[i]) return
    if (A) F.peso = { x: (A.pos[i].x * F.W) / w, y: (A.pos[i].y * F.H) / h, anilha: true, ...m }
    else if (temMao) F.peso = { x: mx[i], y: my[i], anilha: false, ...m }
  })
}

/** Pontos do lado da câmera sem os saltos de poucos quadros; buraco curto (até 6 quadros sem corpo) é preenchido. */
export function semSaltos(frames, s) {
  const T = percentile(frames.map((F) => (F.lm ? torsoPx(F, 'both') ?? NaN : NaN)), 0.8)
  if (!(T > 0)) return
  const n = frames.length, falta = frames.map((F) => !F.lm)
  for (let i = 0; i < n; i++) {
    if (!falta[i]) continue
    let j = i; while (j < n && falta[j]) j++
    if (i > 0 && j < n && frames[j].t - frames[i - 1].t <= 0.7) for (let k = i; k < j; k++) frames[k].lm = frames[i - 1].lm.map((p) => ({ ...p }))
    i = j
  }
  for (const b of [7, 11, 13, 15, 23, 25, 27, 29, 31]) for (const [e, D] of [['x', 'W'], ['y', 'H']]) {
    const v = frames.map((F, i) => (F.lm && !falta[i] ? F.lm[b + s][e] * F[D] : NaN)), c = preenche(limpa(v, 0.2 * T, janela(frames, 0.36)))
    frames.forEach((F, i) => { if (F.lm && Math.abs(v[i] - c[i]) !== 0) { if (e === 'x') F.lm = F.lm.slice(); F.lm[b + s] = { ...F.lm[b + s], [e]: c[i] / F[D] } } })
  }
}

/** Perna e tronco da câmera (0 esquerdo, 1 direito): o lado que o modelo viu melhor no vídeo inteiro. */
export function ladoVisto(frames, padrao = 0) {
  const v = [0, 1].map((s) => frames.reduce((t, F) => t + (F.lm ? [11, 13, 15, 23, 25, 27].reduce((a, i) => a + (F.lm[i + s].visibility ?? 0), 0) : 0), 0))
  if (Math.abs(v[0] - v[1]) >= 0.02 * (v[0] + v[1])) return v[1] > v[0] ? 1 : 0
  // os dois lados à vista (diagonal): vale o que está mais perto da câmera
  const z = [0, 1].map((s) => med(frames.filter((F) => F.lm).map((F) => (F.lm[11 + s].z ?? 0) + (F.lm[23 + s].z ?? 0))))
  return Math.abs(z[0] - z[1]) > 0.02 ? (z[0] < z[1] ? 0 : 1) : padrao
}
