// Ângulo da câmera (lado, diagonal, frente) e o que muda em cada um. Sem DOM: testável em Node.
// Roda depois da leitura do vídeo, com todos os quadros na mão: a referência é o próprio aluno em pé, mesmo que ele só fique em pé no fim da 1ª repetição.
import { pt, mid, torsoPx, percentile } from './engine.js'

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

/** Marca do peso contínua: onde a anilha não foi achada, vale a mão mais a distância mão–anilha já conhecida. Pouca anilha no vídeo = só a mão. */
export function pesoContinuo(frames) {
  const P = frames.map((F) => F.peso).filter(Boolean), A = P.filter((p) => p.anilha)
  if (!P.length) return
  if (A.length < 0.3 * P.length) { for (const p of P) { p.x = p.mx ?? p.x; p.y = p.my ?? p.y; p.anilha = false } } else {
    let o = null
    const prox = (i) => { for (let j = i; j < P.length; j++) if (P[j].anilha && P[j].mx != null) return { x: P[j].x - P[j].mx, y: P[j].y - P[j].my }; return null }
    P.forEach((p, i) => {
      if (p.anilha) { if (p.mx != null) o = { x: p.x - p.mx, y: p.y - p.my } } else { o ??= prox(i); if (o && p.mx != null) { p.x = p.mx + o.x; p.y = p.my + o.y; p.anilha = true } }
    })
  }
  // média de 3: tira o tremor sem atrasar
  const c = P.map((p) => ({ x: p.x, y: p.y }))
  for (let i = 1; i < P.length - 1; i++) for (const e of ['x', 'y']) P[i][e] = (c[i - 1][e] + c[i][e] + c[i + 1][e]) / 3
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
    nivel: torto ? m((F) => (pt(F, 'wrist', 0)?.y ?? NaN) - (pt(F, 'wrist', 1)?.y ?? NaN)) || 0 : 0,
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

/** Prepara os quadros para o ângulo do vídeo. Devolve { vista, fx }. */
export function preparaVista(frames, id, s) {
  const c = anguloCamera(frames)
  pesoContinuo(frames)
  if (c.vista === 'diagonal') {
    for (const F of frames) F.fx = c.fx
    if (['terra', 'stiff'].includes(id)) barraDiagonal(frames, c.fx, s); else for (const F of frames) delete F.barra
    if (id === 'sumo') preparaFrente(frames, id, c.r, true) // joelho aberto na diagonal engana o ângulo: conta pela altura do ombro
  } else if (c.vista === 'frente') preparaFrente(frames, id, c.r)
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
