import * as E from './engine.js'
import { Corretor, deFrente, vistaCamera, BANK } from './bank.js'
import { Perna, COM_BARRA, COM_PESO } from './perna.js'
import { giroDoTronco, preparaBraco, bracoQueTrabalha, bracoQueSobe, firmaPernas, sinalAltura } from './deitado.js'
import { recorte, anilhaPresa } from './anilhaVideo.js'
import { nomesDasFases, fasesDaRep, instantes, alturaEm } from './fases.js'
import { TRES, anguloCamera, preparaVista, aplicaSaida, ladoVisto, dicas, semSaltos } from './vista.js'
import { sincroniza } from './nuvem.js'

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0'
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'
const HKEY = 'manuLiveHistory.v1'
const BR = '#0f6e7a', OK = '#34c759', BAD = '#ff1f1f', YEL = '#ffd60a', TEAL = '#4fd1c5', AMBER = '#ffb340'

const $ = (id) => document.getElementById(id)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const n1 = (v, d = 1) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d).replace('.', ','))
const num = (id) => { const v = parseFloat($(id).value.replace(',', '.')); return Number.isFinite(v) && v > 0 ? v : null }
const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600) }

/** Exercício medido de perfil (sem a opção "de frente/de costas"): de trás ou na diagonal os ângulos não valem. */
const pedeLado = (ex) => !ex.umLado && ex.view === 'lateral' && !/frente|costas/i.test(BANK[ex.id]?.cam ?? 'De lado')

// ───────────────────────── modelo
let PoseLandmarker_ = null
let lmk = null, lmkP = null, lmkDel = 'GPU', lmkFs = null, lmkOpt = null
function loadModel() {
  lmkP ??= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import(`${MP}/vision_bundle.mjs`)
    const fs = await FilesetResolver.forVisionTasks(`${MP}/wasm`)
    lmkFs = fs
    const opt = lmkOpt = (delegate) => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numPoses: 3, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 })
    if (location.search.includes('cpu')) { lmk = await PoseLandmarker.createFromOptions(fs, opt('CPU')); lmkDel = 'CPU' }
    else try { lmk = await PoseLandmarker.createFromOptions(fs, opt('GPU')); lmkDel = 'GPU' } catch { lmk = await PoseLandmarker.createFromOptions(fs, opt('CPU')); lmkDel = 'CPU' }
    PoseLandmarker_ = PoseLandmarker
    $('mstat').textContent = 'Modelo pronto'
    return lmk
  })().catch((e) => {
    lmkP = null
    $('mstat').textContent = 'Falha ao carregar o modelo (toque para tentar de novo)'
    $('mstat').onclick = () => { $('mstat').textContent = 'Carregando modelo…'; loadModel() }
    throw e
  })
  return lmkP
}

const perna = new Perna()
let cinzaCv = null
/** Imagem pequena em cinza (lado maior 320) para seguir a anilha: custa poucos ms por quadro. */
function cinza(v, W, H, fx = 1) {
  const k = 320 / Math.max(W, H), w = Math.round(W * k * fx), h = Math.round(H * k)
  cinzaCv ??= document.createElement('canvas')
  if (cinzaCv.width !== w || cinzaCv.height !== h) { cinzaCv.width = w; cinzaCv.height = h }
  const c = cinzaCv.getContext('2d', { willReadFrequently: true })
  c.drawImage(v, 0, 0, w, h)
  const d = c.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h)
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8
  return { g, w, h }
}
/** Segue o peso (centro da anilha ou mão) e, no stiff e nas terras, firma o pé e mede a distância da barra até a canela. */
function segueBarra(F, v) {
  if (!COM_PESO.includes(S.ex?.id) || !F.lm) return F
  if (perna.vista === 'lado' && deFrente(F)) { if (S.source === 'file') try { F.cz = cinza(v, F.W, F.H) } catch {} return F } // a imagem fica guardada para achar as anilhas depois
  try { const { g, w, h } = perna.vista === 'frente' && S.source !== 'file' ? {} : cinza(v, F.W, F.H), s = sessSide(); return perna.push(F, g, w, h, s === 'both' ? ladoEstavel(F) : s === 1 ? 1 : 0, S.ex.id, S.source === 'file') } catch { return F }
}

// ───────────────────────── vídeos salvos no aparelho (IndexedDB; o histórico fica no localStorage)
const VMAX = 15
const idb = () => new Promise((res, rej) => {
  if (!window.indexedDB) return rej(new Error('sem IndexedDB'))
  const q = indexedDB.open('manuLiveVideos', 1)
  q.onupgradeneeded = () => q.result.createObjectStore('v')
  q.onsuccess = () => res(q.result)
  q.onerror = () => rej(q.error)
})
const tx = async (mode, fn) => { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('v', mode); const r = fn(t.objectStore('v')); t.oncomplete = () => { db.close(); res(r?.result) }; t.onerror = t.onabort = () => { db.close(); rej(t.error) } }) }
const vPut = (id, blob) => tx('readwrite', (s) => s.put(blob, id))
const vGet = (id) => tx('readonly', (s) => s.get(id))
const vDel = (id) => tx('readwrite', (s) => s.delete(id))
const vClear = () => tx('readwrite', (s) => s.clear())
async function vPrune() {
  // guarda só os VMAX mais recentes (os ids são datas); o histórico perde o botão "Rever" dos apagados
  const keys = (await tx('readonly', (s) => s.getAllKeys())).sort()
  const drop = keys.slice(0, Math.max(0, keys.length - VMAX))
  for (const k of drop) await vDel(k)
  if (drop.length) { const h = history().map((x) => (drop.includes(x.id) ? { ...x, hasVideo: false } : x)); saveHistory(h) }
}

// ───────────────────────── estado
const S = {
  ex: E.EXERCISES[0], mode: 'idle', source: null, stream: null, facing: 'environment',
  sess: null, sideSc: [0, 0], okSince: null, calib: [], lastTs: 0, lastVT: -1, raf: 0,
  expanded: false, showPath: false, frames: [], rec: null, chunks: [], recBlob: null, recNote: '', recType: '', entry: null, keyCv: null, lastKeyAt: 0,
}

// ───────────────────────── setup
function fillExercises() {
  const groups = [...new Set(E.EXERCISES.map((e) => e.group))]
  $('ex').innerHTML = groups.map((g) => `<optgroup label="${esc(g)}">${E.EXERCISES.filter((e) => e.group === g).map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</optgroup>`).join('')
  $('ex').insertAdjacentHTML('afterbegin', '<option value="auto">Escolha o exercício</option>')
  $('ex').value = 'auto'; S.autoEx = true
  $('ex').onchange = () => { S.autoEx = $('ex').value === 'auto'; if (!S.autoEx) S.ex = E.getExercise($('ex').value); showTip(); if (!S.autoEx && S.arquivo) openFile(S.arquivo) }
  showTip()
}
function showTip() {
  if (S.autoEx && S.arquivo) { $('exTip').innerHTML = '<b>Vídeo carregado.</b> Escolha o exercício para começar a análise.'; return }
  if (S.autoEx) { $('exTip').innerHTML = 'Escolha o exercício na lista e envie o vídeo (corpo inteiro, 1 aluno em destaque).'; return }
  const t = S.ex.tip
  $('exTip').innerHTML = `<b>${S.ex.view === 'lateral' ? 'Vista lateral' : 'Vista frontal'}</b> · ${esc(t.angle)} · distância ${esc(t.dist)} · ${esc(t.height)}.${S.ex.note ? `<br><small>${esc(S.ex.note)}</small>` : ''}`
}

function history() { try { return JSON.parse(localStorage.getItem(HKEY) || '[]') } catch { return [] } }
function saveHistory(list) { try { localStorage.setItem(HKEY, JSON.stringify(list.slice(-200))); return true } catch { return false } }
// "Apagar histórico" vale só para este aparelho: os apagados não voltam da nuvem
const OKEY = 'manuLiveHidden.v1'
function ocultos() { try { return JSON.parse(localStorage.getItem(OKEY) || '[]') } catch { return [] } }
let naNuvem = false
async function sincronizaHistorico() { naNuvem = await sincroniza(history, saveHistory, ocultos); if (naNuvem) renderHistory() }
addEventListener('online', sincronizaHistorico)
document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizaHistorico() })
function renderHistory() {
  const h = history().slice().reverse().slice(0, 12)
  $('hist').innerHTML = h.length
    ? h.map((x) => `<div><span>${esc(new Date(x.date).toLocaleDateString('pt-BR'))} · ${esc(x.student || 'sem nome')} · ${esc(x.exerciseName)}${x.load ? ` · ${esc(n1(x.load))} kg` : ''}</span><b>${x.avgScore != null ? `${x.avgScore}% no padrão` : '—'}</b>${x.hasVideo ? `<button data-rever="${esc(x.id)}">Rever vídeo</button>` : ''}</div>`).join('') + '<button id="clearHist" style="margin-top:8px">Apagar histórico</button>'
    : '<p class="note">Nenhuma análise salva ainda.</p>'
  if (naNuvem) $('hist').insertAdjacentHTML('beforeend', '<p class="note">Histórico sincronizado</p>')
  $('hist').querySelectorAll('[data-rever]').forEach((b) => (b.onclick = () => reviewSaved(h.find((x) => x.id === b.dataset.rever))))
  const c = $('clearHist')
  if (c) c.onclick = () => openSheet(`<p>Apagar todas as análises e vídeos salvos neste aparelho?</p><div class="actions"><button id="yes" class="danger">Apagar</button><button id="no">Cancelar</button></div>`, (el) => {
    el.querySelector('#yes').onclick = () => { try { localStorage.setItem(OKEY, JSON.stringify([...ocultos(), ...history().map((x) => x.id)].slice(-1000))); localStorage.removeItem(HKEY) } catch {} vClear().catch(() => {}); closeSheet(); renderHistory() }
    el.querySelector('#no').onclick = closeSheet
  })
}

function show(id) { if ($('lp')) $('lp').hidden = true; for (const s of ['setup', 'stage', 'report']) $(s).hidden = s !== id; window.scrollTo(0, 0) }

// ───────────────────────── câmera e vídeo
function camHelp(e) {
  const box = $('camHelp')
  let html
  if (!window.isSecureContext) html = '<b>A câmera só abre em endereço seguro (https).</b>Abra o app pelo link https. Enquanto isso, use "Enviar vídeo".'
  else if (!navigator.mediaDevices?.getUserMedia) html = '<b>Este navegador não dá acesso à câmera.</b>Abra no Chrome (Android) ou Safari (iPhone), ou use "Enviar vídeo".'
  else if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') html = `<b>Permissão da câmera negada.</b>
    <b style="display:inline">Android (Chrome):</b> toque no ícone ao lado do endereço → Permissões → Câmera → Permitir, e recarregue.<br>
    <b style="display:inline">iPhone (Safari):</b> toque em "aA" na barra de endereço → Ajustes do Site → Câmera → Permitir. Ou Ajustes do iPhone → Safari → Câmera → Permitir.<br>
    Se abriu o link dentro do WhatsApp/Instagram, abra no navegador. Alternativa: "Enviar vídeo".`
  else if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') html = '<b>Nenhuma câmera encontrada.</b>Use "Enviar vídeo".'
  else if (e?.name === 'NotReadableError') html = '<b>A câmera está em uso por outro app.</b>Feche o outro app e tente de novo.'
  else html = `<b>Não foi possível abrir a câmera.</b>${esc(e?.message || '')} Use "Enviar vídeo".`
  box.innerHTML = html
  box.hidden = false
}

async function startCamera() {
  stopStream(); S.alvo = null; S.revisao = null; S.trecho = null; S.prevLm = null; S.rot = 0; S.rotTried = 0; perna.zera()
  const v = $('vid')
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: S.facing }, width: { ideal: 1280 }, height: { ideal: 720 } } })
  S.stream = stream
  v.srcObject = stream
  v.removeAttribute('src')
  await v.play().catch(() => {})
}
function stopStream() { S.stream?.getTracks().forEach((t) => t.stop()); S.stream = null }

async function openCamera() {
  if (S.autoEx) { toast('Escolha o exercício na lista.'); return }
  S.arquivo = null
  $('camHelp').hidden = true
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return camHelp()
  try {
    await startCamera()
  } catch (e) { return camHelp(e) }
  S.source = 'camera'
  S.auto = false
  keepAwake(true)
  enterFraming()
}

// ───────────────────────── upload de vídeo: análise automática (quadro a quadro, sem reproduzir em tempo real)
const seek = (v, t) => new Promise((res) => {
  if (Math.abs(v.currentTime - t) < 1e-3 && v.readyState >= 2) return res()
  let done = false
  // espera o quadro novo ser apresentado (evita ler o quadro anterior logo após o seek)
  const f = () => { if (done) return; done = true; v.removeEventListener('seeked', f); requestAnimationFrame(() => res()) }
  v.addEventListener('seeked', f)
  v.currentTime = t
  setTimeout(f, 2000)
})
const idle = () => new Promise((r) => setTimeout(r, 0))

function detectAt(v, W, H, t) {
  const ts = S.tsBase + t * 1000
  S.lastTs = Math.max(S.lastTs, ts)
  let res = null
  if (S.inclina) return { t, ...detectInclinado(v, W, H, S.inclina), W, H, cz: cinza(v, W, H) }
  const perto = detectPerto(v, W, H)
  if (perto) return segueBarra({ t, ...perto, W, H }, v)
  try { res = detectRot(v, ts) } catch {}
  const P = escolhePessoa(res, W, H)
  if (P.lm) S.caixa = caixaDe(P.lm, W, H)
  return segueBarra({ t, ...P, W, H }, v)
}
/** Quadrado em volta do aluno, com folga para o movimento até o próximo quadro. */
function caixaDe(lm, W, H) {
  const v = lm.filter((p) => (p.visibility ?? 0) >= 0.4), xs = v.map((p) => p.x * W), ys = v.map((p) => p.y * H)
  if (v.length < 8) return S.caixa ?? null
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  S.alturaMax = Math.max(S.alturaMax ?? 0, y1 - y0)
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, l: Math.max((y1 - y0) * 1.35, (x1 - x0) * 1.35, S.alturaMax * 0.95), T: E.dist({ x: (lm[11].x + lm[12].x) / 2 * W, y: (lm[11].y + lm[12].y) / 2 * H }, { x: (lm[23].x + lm[24].x) / 2 * W, y: (lm[23].y + lm[24].y) / 2 * H }), qx: (lm[23].x + lm[24].x) / 2 * W, qy: (lm[23].y + lm[24].y) / 2 * H }
}
let lmkTorto = null // aceita leitura menos certa (rosto e um braço tapados); quem filtra é a conferência do tronco
/** Lê o recorte girado `g` graus em volta de (cx, cy), lado l, e devolve os pontos no lugar da imagem original. */
function detectGirado(v, W, H, { cx, cy, l }, g) {
  const n = 448, th = (g * Math.PI) / 180, co = Math.cos(th), se = Math.sin(th)
  pertoCv ??= Object.assign(document.createElement('canvas'), { width: n, height: n })
  const c = pertoCv.getContext('2d')
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#000'; c.fillRect(0, 0, n, n)
  c.translate(n / 2, n / 2); c.rotate(th); c.scale(n / l, n / l); c.drawImage(v, -cx, -cy, W, H); c.setTransform(1, 0, 0, 1, 0, 0)
  let r = null
  try { r = lmkTorto.detect(pertoCv) } catch {}
  const L = r?.landmarks?.[0]
  return L ? L.map((p) => { const x = (p.x - 0.5) * l, y = (p.y - 0.5) * l; return { ...p, x: (cx + x * co + y * se) / W, y: (cy - x * se + y * co) / H } }) : null
}
const troncoDe = (lm, W, H) => { const o = { x: (lm[11].x + lm[12].x) / 2 * W, y: (lm[11].y + lm[12].y) / 2 * H }, q = { x: (lm[23].x + lm[24].x) / 2 * W, y: (lm[23].y + lm[24].y) / 2 * H }; return { o, q, T: E.dist(o, q), ang: (Math.atan2(o.x - q.x, q.y - o.y) * 180) / Math.PI, v: Math.min(...[11, 12, 23, 24].map((i) => lm[i].visibility ?? 0)) } }
/** Supino com halteres: descobre se o corpo aparece inclinado na imagem (câmera torta, do lado dos pés). null = de frente de verdade. */
async function achaInclinacao(v, W, H, T0, dur, oks) {
  if (S.ex.id !== 'supinohalter' || S.rot || !lmkImg) return null
  try { lmkTorto ??= await PoseLandmarker_.createFromOptions(lmkFs, { ...lmkOpt(lmkDel), runningMode: 'IMAGE', numPoses: 1, minPoseDetectionConfidence: 0.1, minPosePresenceConfidence: 0.1 }) } catch { return null }
  const O = oks.filter((F) => F.lm).map((F) => troncoDe(F.lm, W, H)), m = (a) => E.percentile(a, 0.5)
  if (!O.length) return null
  let caixa = { cx: m(O.map((o) => (o.o.x + o.q.x) / 2)), cy: m(O.map((o) => (o.o.y + o.q.y) / 2)), l: 3.4 * m(O.map((o) => o.T)) }
  caixa.l = Math.max(0.5 * W, Math.min(1.1 * W, caixa.l))
  let giro = null
  for (let volta = 0; volta < 2; volta++) {
    const L = []
    for (const f of [0.12, 0.25, 0.38, 0.5, 0.62, 0.75]) {
      await seek(v, T0 + (dur - T0) * f)
      for (const g of volta ? [giro, giro - 15, giro + 15] : [0, -30, 30, -60, 60]) { const lm = detectGirado(v, W, H, caixa, g); if (lm) L.push(troncoDe(lm, W, H)) }
    }
    const g = giroDoTronco(L)
    if (g == null) return null
    giro = g
    const B = L.filter((x) => x.v >= 0.6 && Math.abs(x.ang + g) <= 20)
    caixa = { cx: m(B.map((x) => x.o.x + 0.15 * (x.q.x - x.o.x))), cy: m(B.map((x) => x.o.y + 0.15 * (x.q.y - x.o.y))), l: Math.max(0.5 * W, Math.min(1.1 * W, 3.4 * m(B.map((x) => x.T)))) }
  }
  return Math.abs(giro) >= 25 ? { giro, caixa, o: { x: caixa.cx, y: caixa.cy }, T: caixa.l / 3.4 } : null
}
function detectInclinado(v, W, H, I) {
  for (const g of [I.giro, I.giro + 15, I.giro - 15]) {
    const lm = detectGirado(v, W, H, I.caixa, g)
    if (!lm) continue
    const t = troncoDe(lm, W, H)
    if (Math.abs(t.ang + I.giro) > 35 || E.dist(t.o, I.o) > 0.8 * I.T) continue // leitura perdida: tenta outro giro
    I.caixa.cx = 0.95 * I.caixa.cx + 0.05 * (t.o.x + 0.15 * (t.q.x - t.o.x)); I.caixa.cy = 0.95 * I.caixa.cy + 0.05 * (t.o.y + 0.15 * (t.q.y - t.o.y)); I.o = { x: I.caixa.cx, y: I.caixa.cy }
    return { lm, wl: null }
  }
  return { lm: null, wl: null }
}
/** Agachamento com alguém ajudando colado atrás: o modelo mistura as duas pessoas. Procura um momento em que elas aparecem separadas;
 *  o aluno é quem está com as mãos na barra (na altura do ombro). Daí em diante o lado de quem ajuda fica tapado. null = ninguém ajudando. */
async function achaAjudante(v, W, H, T0, dur) {
  if (S.ex.id !== 'agachamento' || S.rot || !lmkImg) return null
  let L3 = null
  try { L3 = await PoseLandmarker_.createFromOptions(lmkFs, { ...lmkOpt(lmkDel), runningMode: 'IMAGE', numPoses: 3, minPoseDetectionConfidence: 0.2, minPosePresenceConfidence: 0.2 }) } catch { return null }
  const c = document.createElement('canvas'); c.width = W; c.height = H
  let acha = null, perto = 0
  // quem ajuda costuma chegar no começo: olha de perto; depois, mais espaçado. Para assim que tem certeza
  const ts = []
  for (let t = T0 + 0.3; t < Math.min(dur, T0 + 5); t += 0.3) ts.push(t)
  for (let i = 1; i < 8; i++) ts.push(T0 + 5 + ((dur - T0 - 5) * i) / 8)
  for (const t of ts.filter((t) => t < dur)) {
    if (acha && perto >= 2) break
    await seek(v, t); c.getContext('2d').drawImage(v, 0, 0, W, H)
    let r = null
    try { r = L3.detect(c) } catch {}
    const G = (r?.landmarks ?? []).map((lm) => ({ lm, ...troncoDe(lm, W, H), barra: [0, 1].some((s) => (lm[15 + s].visibility ?? 0) > 0.3 && Math.abs(lm[15 + s].y - lm[11 + s].y) * H < 0.45 * troncoDe(lm, W, H).T && lm[13 + s].y > lm[11 + s].y) }))
    const g = Math.max(0, ...G.map((p) => p.T)), P = G.filter((p) => p.T > 0.5 * g)
    for (const a of P) for (const b of P) {
      if (a === b || !a.barra) continue
      const d = Math.abs(a.q.x - b.q.x) / g
      if (d < 0.4 || d > 3) continue
      perto++
      if (!b.barra && d > 0.7 && !acha) acha = { t, lm: a.lm, T: a.T, lado: Math.sign(b.q.x - a.q.x) }
    }
  }
  L3.close?.()
  if (!acha || perto < 2) return null
  await seek(v, acha.t)
  const lm = acha.lm, s = (lm[12].x - lm[11].x) * -acha.lado > 0 ? 1 : 0, o = troncoDe(lm, W, H).o // lado longe de quem ajuda
  const m0 = { x: (lm[11 + s].x + lm[15 + s].x) / 2 * W, y: (lm[11 + s].y + lm[15 + s].y) / 2 * H }, q = cinza(v, W, H), cz = { ...q, g: q.g.slice() }
  let Lt = lmkImg // leitura menos exigente: quem confere é segueAluno
  try { Lt = lmkTorto ??= await PoseLandmarker_.createFromOptions(lmkFs, { ...lmkOpt(lmkDel), runningMode: 'IMAGE', numPoses: 1, minPoseDetectionConfidence: 0.1, minPosePresenceConfidence: 0.1 }) } catch {}
  return { S: Math.max(...canelas(lm, W, H)), L: Lt, lado: acha.lado, T: acha.T, t: acha.t, lm, m0, cz, q0: null, novo: true, x: 0, dx: lm[11 + s].x * W - m0.x, dy: lm[11 + s].y * H - m0.y, ox: o.x - m0.x, oy: o.y - m0.y }
}
/** Acompanha pela imagem o ombro e a mão na barra do aluno (parados um em relação ao outro no agachamento) e põe a borda logo atrás dele. */
function andaAluno(A, v, W, H) {
  const { g, w, h } = cinza(v, W, H), k = w / W, L = Math.round(0.3 * A.T * k), p = L > 14 ? 2 : 1
  if (!A.q0) { // primeiro quadro: o molde sai do momento em que os dois apareciam separados
    A.q0 = recorte(A.cz.g, w, h, Math.round(A.m0.x * k), Math.round(A.m0.y * k), L, p); A.q = A.q0; A.m = { ...A.m0 }; A.vx = A.vy = 0
  }
  if (!A.q0) return
  const G = Math.round((A.novo ? 0.8 : 0.22) * A.T * k), X0 = Math.round(A.m.x * k), Y0 = Math.round(A.m.y * k)
  let b = -1, bx = X0, by = Y0
  const nota = (x, y) => { const z = recorte(g, w, h, x, y, L, p); if (!z) return -1; let u = 0, o = 0; for (let i = 0; i < z.length; i++) { u += z[i] * A.q[i]; o += z[i] * A.q0[i] } return 0.7 * u + 0.3 * o }
  for (let y = Y0 - G; y <= Y0 + G; y += 2) for (let x = X0 - G; x <= X0 + G; x += 2) { const n = nota(x, y); if (n > b) { b = n; bx = x; by = y } }
  const cx = bx, cy = by
  for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) { const n = nota(x, y); if (n > b) { b = n; bx = x; by = y } }
  A.n = b
  if (b < 0.45) return // tapado neste quadro: fica onde estava
  A.novo = false; A.m = { x: bx / k, y: by / k }
  if (b > 0.6) { const z = recorte(g, w, h, bx, by, L, p); if (z) { let n = 0; const q = A.q.map((u, i) => { const m = 0.9 * u + 0.1 * z[i]; n += m * m; return m }); n = Math.sqrt(n) || 1; A.q = q.map((u) => u / n) } }
}
const canelas = (lm, W, H) => [0, 1].map((s) => Math.hypot((lm[25 + s].x - lm[27 + s].x) * W, (lm[25 + s].y - lm[27 + s].y) * H))
/** Lê só o aluno: o lado de quem ajuda fica fora do recorte. Tenta a borda em três distâncias das costas e fica com a leitura que confere:
 *  ombros onde a imagem mostra, tronco e canela do tamanho dele. Nenhuma confere = quadro sem leitura (os vizinhos completam). */
function detectAluno(v, W, H, A) {
  andaAluno(A, v, W, H)
  const l = 4.2 * A.T, n = 448, k = n / l, y = A.m.y + A.oy + 0.9 * A.T - l / 2
  pertoCv ??= Object.assign(document.createElement('canvas'), { width: n, height: n })
  const c = pertoCv.getContext('2d')
  for (const f of [0.4, 0.55, 0.25, 0.7]) {
    const borda = A.m.x + A.dx + A.lado * f * A.T, fim = Math.max(0, Math.min(W, borda - A.lado * 2.6 * A.T)), x0 = Math.max(0, Math.min(borda, fim)), x1 = Math.min(W, Math.max(borda, fim)), x = (x0 + x1) / 2 - l / 2
    const b = Math.max(0, y), e = Math.min(H, y + l)
    c.fillStyle = '#000'; c.fillRect(0, 0, n, n)
    c.drawImage(v, x0, b, x1 - x0, e - b, (x0 - x) * k, (b - y) * k, (x1 - x0) * k, (e - b) * k)
    let q = null
    try { q = A.L.detect(pertoCv) } catch {}
    const L = q?.landmarks?.[0]
    if (!L) continue
    const lm = L.map((p) => ({ ...p, x: (x + p.x * l) / W, y: (y + p.y * l) / H })), t = troncoDe(lm, W, H), K = canelas(lm, W, H), s = Math.max(...K)
    if (t.T < 0.55 * A.T || t.T > 1.5 * A.T || Math.hypot(t.o.x - A.m.x - A.ox, t.o.y - A.m.y - A.oy) > 0.45 * A.T || s < 0.75 * A.S || s > 1.35 * A.S || Math.min(...K) < 0.7 * A.S) continue
    // o ponto seguido escorregou ao longo do braço (pele parecida consigo mesma): a leitura do ombro, em média, traz de volta
    const ex = t.o.x - A.m.x - A.ox, ey = t.o.y - A.m.y - A.oy
    A.ex = 0.85 * (A.ex ?? ex) + 0.15 * ex; A.ey = 0.85 * (A.ey ?? ey) + 0.15 * ey
    if (Math.abs(A.ey) > 0.13 * A.T) { A.m = { x: A.m.x, y: A.m.y + A.ey }; A.ey = 0; A.q = A.q0 }
    return { ...mesmoLado(lm, q.worldLandmarks?.[0] ?? null, W, H), pega: { x: A.m.x + A.dx, y: A.m.y + A.dy, n: A.n } }
  }
  return { lm: null, wl: null, pega: { x: A.m.x + A.dx, y: A.m.y + A.dy, n: A.n } }
}
let pertoCv = null
/** Vídeo enviado (agachamento, terras, stiff, remada): lê só o recorte em volta do aluno, um quadro de cada vez. Com o corpo maior na imagem o modelo não perde
 *  ombro e quadril na saída do chão. Sem aluno no recorte (ou outra pessoa), volta a procurar no quadro inteiro. */
function detectPerto(v, W, H) {
  const C = S.caixa
  if (S.ajuda) return detectAluno(v, W, H, S.ajuda)
  if (S.source !== 'file' || S.rot || !C || !lmkImg || !(TRES.includes(S.ex.id) || S.ex.perto)) return null
  const l = Math.min(C.l, Math.max(W, H)), x = Math.max(-l * 0.1, Math.min(W - l * 0.9, C.cx - l / 2)), y = Math.max(-l * 0.1, Math.min(H - l * 0.9, C.cy - l / 2)), n = 448
  pertoCv ??= Object.assign(document.createElement('canvas'), { width: n, height: n })
  const c = pertoCv.getContext('2d')
  c.fillStyle = '#000'; c.fillRect(0, 0, n, n)
  // só a parte dentro do quadro (fora dele fica preto)
  const a = Math.max(0, x), b = Math.max(0, y), e = Math.min(W, x + l), f = Math.min(H, y + l), k = n / l
  c.drawImage(v, a, b, e - a, f - b, (a - x) * k, (b - y) * k, (e - a) * k, (f - b) * k)
  let r = null
  try { r = lmkImg.detect(pertoCv) } catch { return null }
  const L = r?.landmarks?.[0]
  if (!L) { S.caixa = null; return null }
  const lm = L.map((p) => ({ ...p, x: (x + p.x * l) / W, y: (y + p.y * l) / H }))
  const N = caixaDe(lm, W, H)
  if (!N || Math.hypot(N.qx - C.qx, N.qy - C.qy) > 0.9 * Math.max(C.T, N.T)) { S.caixa = null; return null }
  S.caixa = N; S.alvo = { cx: N.cx, cy: N.cy, size: N.l }
  return mesmoLado(lm, r.worldLandmarks?.[0] ?? null, W, H)
}
// ───────────────────────── pessoa deitada (supino): gira a imagem para o modelo ver o corpo em pé
// O modelo de pose foi treinado com gente em pé: deitado de lado na tela ele troca braços e perde articulações.
let rotCv = null
function rotSource(v, rot) {
  const W = v.videoWidth, H = v.videoHeight
  rotCv ??= document.createElement('canvas')
  if (rotCv.width !== H || rotCv.height !== W) { rotCv.width = H; rotCv.height = W }
  const c = rotCv.getContext('2d')
  c.setTransform(1, 0, 0, 1, 0, 0)
  if (rot === 90) { c.translate(H, 0); c.rotate(Math.PI / 2) } else { c.translate(0, W); c.rotate(-Math.PI / 2) }
  c.drawImage(v, 0, 0, W, H)
  return rotCv
}
/** Desfaz a rotação: pontos de volta para o quadro original (2D e 3D). */
function unrotate(res, rot) {
  if (!res || !rot) return res
  const m2 = rot === 90 ? (p) => ({ ...p, x: p.y, y: 1 - p.x }) : (p) => ({ ...p, x: 1 - p.y, y: p.x })
  const m3 = rot === 90 ? (p) => ({ ...p, x: p.y, y: -p.x }) : (p) => ({ ...p, x: -p.y, y: p.x })
  return { landmarks: (res.landmarks ?? []).map((L) => L.map(m2)), worldLandmarks: (res.worldLandmarks ?? []).map((L) => L.map(m3)) }
}
function detectRot(v, ts) {
  if (!S.rot) return lmk.detectForVideo(v, ts)
  return unrotate(lmk.detectForVideo(rotSource(v, S.rot), ts), S.rot)
}
let lmkImg = null
/** Testa o quadro em pé, girado 90° e 270° (modo imagem, sem mexer no rastreamento) e fica com o giro que enxerga melhor o corpo. */
async function escolheGiro(frames) {
  try {
    lmkImg ??= await PoseLandmarker_.createFromOptions(lmkFs, { ...lmkOpt(lmkDel), runningMode: 'IMAGE', numPoses: 1 })
  } catch { return 0 }
  // direção do tronco (quadril → ombro) em cada giro; de pé = aponta para cima. Tronco deitado na tela → gira até ficar de pé.
  const KEY = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26]
  const acc = { 0: { x: 0, y: 0, vis: 0, n: 0 }, 90: { x: 0, y: 0, vis: 0, n: 0 }, 270: { x: 0, y: 0, vis: 0, n: 0 } }
  for (const src of frames) {
    for (const rot of [0, 90, 270]) {
      let r = null
      try { r = lmkImg.detect(rot ? rotSource(src, rot) : src) } catch {}
      const L = r?.landmarks?.[0]
      if (!L) continue
      const a = acc[rot]
      a.x += (L[11].x + L[12].x - L[23].x - L[24].x) / 2; a.y += (L[11].y + L[12].y - L[23].y - L[24].y) / 2
      a.vis += KEY.reduce((t, k) => t + (L[k]?.visibility ?? 0), 0) / KEY.length; a.n++
    }
  }
  if (!acc[0].n && !acc[90].n && !acc[270].n) return null // ninguém no quadro: não decide
  const up = (rot) => { const a = acc[rot]; return a.n ? -a.y / (Math.hypot(a.x, a.y) || 1) : -2 } // 1 = tronco de pé
  // em pé (ou quase) no quadro original: não gira
  if (acc[0].n && up(0) > 0.55) return 0
  const best = [90, 270].reduce((a, b) => (up(b) > up(a) || (up(b) === up(a) && acc[b].vis > acc[a].vis) ? b : a))
  return up(best) > 0.55 && up(best) > up(0) + 0.3 ? best : 0
}
/** Até 3 pessoas por quadro: segue sempre o aluno (a mais perto da última posição dele; no começo, a maior e mais central).
 *  Quem passa atrás não rouba o esqueleto. */
function escolhePessoa(res, W, H) {
  const L = res?.landmarks ?? [], WL = res?.worldLandmarks ?? []
  if (!L.length) return { lm: null, wl: null }
  const info = L.map((lm, i) => {
    const vis = lm.filter((p) => (p.visibility ?? 0) >= 0.5)
    const xs = vis.map((p) => p.x * W), ys = vis.map((p) => p.y * H)
    const ctr = [11, 12, 23, 24].map((j) => lm[j]).filter(Boolean)
    const cx = ctr.reduce((a, p) => a + p.x * W, 0) / (ctr.length || 1), cy = ctr.reduce((a, p) => a + p.y * H, 0) / (ctr.length || 1)
    const size = xs.length ? Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) : 0
    return { i, cx, cy, size }
  })
  let pick
  if (S.alvo) {
    pick = info.reduce((a, b) => (Math.hypot(b.cx - S.alvo.cx, b.cy - S.alvo.cy) < Math.hypot(a.cx - S.alvo.cx, a.cy - S.alvo.cy) ? b : a))
    // longe demais da última posição do aluno = outra pessoa (o aluno saiu do quadro neste instante)
    if (Math.hypot(pick.cx - S.alvo.cx, pick.cy - S.alvo.cy) > 0.8 * Math.max(S.alvo.size, 1)) {
      if (++S.alvoMiss > 45) S.alvo = null // sumiu por ~1,5 s: escolhe de novo
      return { lm: null, wl: null }
    }
    S.alvoMiss = 0
  } else pick = info.reduce((a, b) => (b.size - Math.abs(b.cx - W / 2) * 0.5 > a.size - Math.abs(a.cx - W / 2) * 0.5 ? b : a))
  S.alvo = S.alvo ? { cx: 0.7 * S.alvo.cx + 0.3 * pick.cx, cy: 0.7 * S.alvo.cy + 0.3 * pick.cy, size: 0.9 * S.alvo.size + 0.1 * pick.size } : { cx: pick.cx, cy: pick.cy, size: pick.size }
  return mesmoLado(L[pick.i], WL[pick.i] ?? null, W, H)
}
// pares esquerda/direita do modelo (33 pontos)
const PARES = [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]]
/** De perfil o modelo às vezes troca o braço de perto pelo de longe (e a perna) de um quadro para o outro:
 *  mantém cada membro onde ele estava no quadro anterior, trocando esquerda e direita quando isso encaixa muito melhor. */
function mesmoLado(lm, wl, W, H) {
  const prev = S.prevLm
  if (lm && prev) {
    const d = (a, b) => (a && b ? Math.hypot((a.x - b.x) * W, (a.y - b.y) * H) : 0)
    let same = 0, swap = 0
    for (const [i, j] of [[13, 14], [15, 16], [25, 26], [27, 28]]) { same += d(lm[i], prev[i]) + d(lm[j], prev[j]); swap += d(lm[i], prev[j]) + d(lm[j], prev[i]) }
    const sw = d(lm[11], lm[12]) + d(lm[23], lm[24]) || 1
    if (swap < 0.5 * same && same - swap > 0.3 * sw) {
      const sl = lm.slice(), sw3 = wl ? wl.slice() : null
      for (const [i, j] of PARES) { sl[i] = lm[j]; sl[j] = lm[i]; if (sw3) { sw3[i] = wl[j]; sw3[j] = wl[i] } }
      lm = sl; wl = sw3
    }
  }
  if (lm) S.prevLm = lm
  return { lm, wl }
}

async function refazImg() { if (!lmkImg) return; try { const n = await PoseLandmarker_.createFromOptions(lmkFs, { ...lmkOpt(lmkDel), runningMode: 'IMAGE', numPoses: 1 }); lmkImg.close?.(); lmkImg = n } catch {} }
const bench = { ms: 0, n: 0, tried: false, gpuAvg: 0 }
/** Mede o tempo por quadro; se o GPU estiver lento (comum em aparelhos sem GPU útil), testa o CPU e fica com o mais rápido. Mesmo modelo, mesma qualidade. */
async function tuneDelegate() {
  if (bench.n < 10 || (bench.tried && !bench.after)) return false
  const avg = bench.ms / bench.n
  if (bench.after) {
    bench.after = false
    if (lmkDel === 'CPU' && avg >= bench.gpuAvg) {
      try { const back = await PoseLandmarker_.createFromOptions(lmkFs, lmkOpt('GPU')); lmk.close?.(); lmk = back; lmkDel = 'GPU'; await refazImg(); return true } catch { return false }
    }
    return false
  }
  if (lmkDel === 'GPU' && avg > 110 && PoseLandmarker_) {
    bench.tried = true; bench.gpuAvg = avg
    try { const next = await PoseLandmarker_.createFromOptions(lmkFs, lmkOpt('CPU')); lmk.close?.(); lmk = next; lmkDel = 'CPU'; await refazImg(); bench.ms = 0; bench.n = 0; bench.after = true; return true } catch { return false }
  }
  bench.tried = true
  return false
}

function uploadStage(msg, pct) {
  $('fInd').className = 'ind bad'
  $('fInd').textContent = msg
  $('pbar').hidden = pct == null
  $('pbar').firstElementChild.style.width = `${Math.round((pct ?? 0) * 100)}%`
}

/** Imagem para o aluno: um quadro por erro mantido na revisão (segmento vermelho + frase), sem números. */
async function imagemAluno(sum) {
  const v = $('vid'), W = v.videoWidth, H = v.videoHeight
  if (!W || !S.frames?.length) return toast('Vídeo não disponível. Analise o vídeo de novo.')
  const def = BANK[S.ex.id]?.erros ?? []
  // um erro por tipo (o primeiro mantido), no máximo 3
  const vistos = new Set(), itens = []
  for (const l of S.revisao.filter((x) => x.keep)) { if (!vistos.has(l.id) && itens.length < 3) { vistos.add(l.id); itens.push(l) } }
  if (!itens.length) return toast('Nenhum erro mantido na revisão.')
  toast('Gerando a imagem…')
  const shots = []
  for (const l of itens) {
    const e = def.find((x) => x.id === l.id); if (!e) continue
    const alvoT = (l.t0 + (l.t1 ?? l.t0 + 1)) / 2
    const F = S.frames.filter((f) => f.lm).sort((p, q) => Math.abs(p.t - alvoT) - Math.abs(q.t - alvoT))[0]
    if (!F) continue
    await seek(v, F.t)
    const c = document.createElement('canvas'); c.width = W; c.height = H
    const g = c.getContext('2d'); g.drawImage(v, 0, 0, W, H)
    skeleton(g, F, new Set(e.seg.map(([p, q]) => `${p}-${q}`)))
    shots.push({ c, msg: e.msg.replace(/\.$/, ''), t: l.t0 })
  }
  if (!shots.length) return toast('Não consegui montar os quadros.')
  const PW = 1080, pad = 40, gap = 24, n = shots.length
  const cw = Math.floor((PW - pad * 2 - gap * (n - 1)) / n), ch = Math.round(cw * H / W)
  const top = 190, cap = 120
  const page = document.createElement('canvas'); page.width = PW; page.height = top + ch + cap + 90
  const p = page.getContext('2d')
  p.fillStyle = '#fff'; p.fillRect(0, 0, PW, page.height)
  p.fillStyle = BR; p.fillRect(0, 0, PW, 150)
  p.fillStyle = '#fff'; p.font = '700 44px system-ui,sans-serif'; p.fillText(S.ex.name, pad, 70)
  p.font = '500 28px system-ui,sans-serif'
  p.fillText([sum.student, new Date(sum.date).toLocaleDateString('pt-BR')].filter(Boolean).join(' · '), pad, 116)
  shots.forEach((s, i) => {
    const x = pad + i * (cw + gap)
    p.drawImage(s.c, x, top, cw, ch)
    p.strokeStyle = BAD; p.lineWidth = 5; p.strokeRect(x, top, cw, ch)
    p.fillStyle = BAD; p.fillRect(x, top + ch, cw, cap)
    let px = 36
    do { p.font = `800 ${px}px system-ui,sans-serif` } while (p.measureText('× ' + s.msg).width > cw - 24 && --px > 16)
    p.fillStyle = '#fff'; p.textAlign = 'center'; p.fillText('× ' + s.msg, x + cw / 2, top + ch + cap / 2 + px * 0.35); p.textAlign = 'left'
  })
  p.fillStyle = '#5b666b'; p.font = '500 24px system-ui,sans-serif'; p.fillText('Em vermelho: onde o movimento saiu do padrão.', pad, page.height - 30)
  const blob = await new Promise((r) => page.toBlob(r, 'image/png'))
  const name = `tecnica-${sum.id ?? 'aluno'}.png`, url = URL.createObjectURL(blob)
  openSheet(`<h3 style="margin:4px 0 8px">Imagem para o aluno</h3><img src="${url}" alt="Imagem de correção"><div class="actions" style="margin-top:8px"><button id="imS" class="primary">Compartilhar</button><button id="imD">Baixar</button></div>`, (r) => {
    r.querySelector('#imS').onclick = () => shareVideo(blob, name)
    r.querySelector('#imD').onclick = () => download(blob, name)
  })
}

/** Mostra o trecho do erro no vídeo original para o treinador decidir se mantém ou descarta. */
function verErro(i) {
  const l = S.revisao[i], v = $('vid')
  openSheet(`<h3 style="margin:4px 0 8px">${esc(l.msg.replace(/\.$/, ''))} · ${mmss(l.t0)}</h3>
    <video id="vrV" src="${v._url}" controls playsinline muted style="width:100%;max-height:60vh;border-radius:10px;background:#000"></video>
    <div class="actions" style="margin-top:8px"><button id="vrK" class="primary">É erro (manter)</button><button id="vrD">Não é erro (descartar)</button></div>`, (r) => {
    const tv = r.querySelector('#vrV')
    const ir = () => { tv.currentTime = Math.max(0, l.t0 - 1); tv.play().catch(() => {}) }
    tv.onloadedmetadata = ir
    tv.ontimeupdate = () => { if (tv.currentTime > l.t1 + 0.8) { tv.pause(); tv.currentTime = Math.max(0, l.t0 - 1) } }
    const fim = (keep) => { l.keep = keep; tv.pause(); closeSheet(); renderReport(); show('report') }
    r.querySelector('#vrK').onclick = () => fim(true)
    r.querySelector('#vrD').onclick = () => fim(false)
  })
}

/** Corte do vídeo enviado: o aluno liga a câmera, anda até o exercício e se prepara. Só o trecho marcado é analisado. */
function askTrim(v) {
  const dur = v.duration
  S.trim = { a: 0, b: dur }
  const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
  return new Promise((resolve) => {
    openSheet(`<h3 style="margin:4px 0 8px">Cortar o vídeo</h3>
      <video id="trV" src="${v._url}" controls playsinline muted style="width:100%;max-height:52vh;border-radius:10px;background:#000"></video>
      <p class="note" id="trT" style="text-align:center;margin:8px 0"></p>
      <p class="note" style="text-align:center;margin:0 0 8px">Para a análise ficar certa: corpo inteiro no quadro, roupa justa e câmera parada.</p>
      <div class="actions"><button id="trA">Começar aqui</button><button id="trB">Terminar aqui</button></div>
      <div class="actions" style="margin-top:8px"><button id="trGo" class="primary">Analisar este trecho</button><button id="trAll">Vídeo todo</button><button id="trX">Cancelar</button></div>`, (r) => {
      const tv = r.querySelector('#trV'), lab = r.querySelector('#trT')
      const show_ = () => { lab.innerHTML = `Trecho: <b>${fmt(S.trim.a)}</b> até <b>${fmt(S.trim.b)}</b> · ${(S.trim.b - S.trim.a).toFixed(1)} s` }
      show_()
      r.querySelector('#trA').onclick = () => { const t = tv.currentTime; if (t >= S.trim.b - 1) return toast('O começo precisa ser antes do fim.'); S.trim.a = t; show_() }
      r.querySelector('#trB').onclick = () => { const t = tv.currentTime; if (t <= S.trim.a + 1) return toast('O fim precisa ser depois do começo.'); S.trim.b = Math.min(t, dur); show_() }
      S.trimCancel = () => resolve(false)
      const fim = (ok) => { S.trimCancel = null; tv.pause(); closeSheet(); resolve(ok) }
      r.querySelector('#trGo').onclick = () => fim(true)
      r.querySelector('#trAll').onclick = () => { S.trim = { a: 0, b: dur }; fim(true) }
      r.querySelector('#trX').onclick = () => fim(false)
    })
  })
}

/** Vídeo enviado sem exercício escolhido: o vídeo fica guardado e o app só pede o exercício. */
function pedeExercicio(f) {
  S.arquivo = f; showTip()
  const url = URL.createObjectURL(f)
  openSheet(`<h3 style="margin:4px 0 8px">Qual é o exercício?</h3>
    <video src="${url}" controls playsinline muted style="width:100%;max-height:44vh;border-radius:10px;background:#000"></video>
    <select id="peEx" aria-label="Exercício" style="margin-top:10px">${$('ex').innerHTML}</select>
    <div class="actions"><button id="peX">Descartar vídeo</button></div>`, (r) => {
    const sel = r.querySelector('#peEx')
    sel.value = 'auto'
    sel.onchange = () => { if (sel.value === 'auto') return; const id = sel.value; URL.revokeObjectURL(url); closeSheet(); $('ex').value = id; $('ex').onchange() }
    r.querySelector('#peX').onclick = () => { URL.revokeObjectURL(url); S.arquivo = null; closeSheet(); showTip() }
  })
}
async function openFile(f) {
  if (!f) return
  if (S.autoEx) return pedeExercicio(f)
  S.arquivo = null
  stopStream(); stopRecording()
  cancelAnimationFrame(S.raf)
  const v = $('vid')
  v.srcObject = null
  if (v._url) URL.revokeObjectURL(v._url)
  v._url = URL.createObjectURL(f)
  v.src = v._url
  v.loop = false
  S.source = 'file'; S.auto = 'lendo'; S.abort = false; S.mode = 'scan'; S.alvo = null; S.prevLm = null; perna.zera()
  S.revisao = null; S.trecho = null; S.ladoCam = null; S.inclina = null; S.umBraco = null; S.ajuda = null; S.caixa = null; S.alturaMax = 0
  S.sess = null; S.recBlob = null; S.rec = null; S.recNote = 'Vídeo enviado: use "Gerar vídeo anotado" para criar o vídeo com a análise.'
  S.tsBase = S.lastTs + 1000
  $('fTitle').textContent = `${S.ex.name} — analisando o vídeo`
  $('fTips').innerHTML = '<li>Não feche nem troque de aba até terminar.</li>'
  $('start').hidden = true; $('flip').hidden = true; $('stop').hidden = true; $('snap').hidden = true
  $('framing').hidden = false
  $('stageNote').textContent = ''
  show('stage')
  uploadStage('Abrindo o vídeo…', 0)
  try {
    await new Promise((res, rej) => {
      v.onloadedmetadata = res
      v.onerror = () => rej(new Error('formato'))
      setTimeout(() => rej(new Error('formato')), 15000)
    })
    if (!Number.isFinite(v.duration) || v.duration <= 0) throw new Error('duracao')
    if (!(await askTrim(v))) { back(); return }
    uploadStage('Carregando o modelo de pose…', 0)
    await loadModel()
    await analyzeUpload(v)
  } catch (e) {
    if (S.abort) return
    S.auto = false; S.mode = 'idle'
    const msg = e?.message === 'formato' || e?.message === 'duracao'
      ? '<b>Este navegador não abriu esse vídeo.</b>Vídeos do iPhone em HEVC/.mov podem falhar fora do Safari. Abra o app no Safari (iPhone) ou no Chrome (Android), ou peça o vídeo em MP4/H.264.'
      : `<b>Não foi possível analisar o vídeo.</b>${esc(e?.message || '')}`
    renderHistory(); show('setup')
    $('camHelp').innerHTML = msg; $('camHelp').hidden = false
  }
}

/** Erros apontados na análise: o treinador confere e descarta o que não é erro antes de gerar o vídeo. */
function guardarRevisao() {
  S.cor?.fechar(S.frames.at(-1)?.t ?? 0)
  const reps = S.sess?.reps ?? [], ex = S.ex
  S.trecho = S.cor?.trecho(reps) ?? null // onde o aluno de fato executa (vídeo anotado cobre só isso)
  const fz = trechosDaTabela(reps), msgOf = (id) => BANK[ex.id]?.erros.find((e) => e.id === id)?.msg ?? id
  const lista = [
    ...(S.cor?.log ?? []).filter((l) => !fz[l.id] && reps.some((r) => l.t0 >= r.t0 - 0.3 && l.t0 <= r.t1 + 0.3)),
    ...Object.entries(fz).flatMap(([id, ws]) => ws.map(([a, b]) => ({ id, msg: msgOf(id), t0: a, t1: b }))),
  ].sort((p, q) => p.t0 - q.t0)
  S.revisao = lista.map((l) => ({ id: l.id, msg: l.msg, t0: l.t0, t1: l.t1 ?? l.t0 + 1, keep: true }))
}
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

/** Ponto azul na mão do braço que trabalha. */
function pesoNaMao(F, s) { if (F.lm) F.peso = { x: (F.lm[17 + s].x + F.lm[19 + s].x) / 2 * F.W, y: (F.lm[17 + s].y + F.lm[19 + s].y) / 2 * F.H, anilha: false } }
/** Escolheu "Elevação lateral" e fez com um braço só, segurando a torre: passa para a unilateral. */
function viraUnilateral() { S.ex = E.getExercise('elevacaouni'); $('ex').value = S.ex.id; showTip() }
/** Ao vivo: descobre pelo movimento qual braço sobe (últimos 4 s) e recomeça a conta nele. Depois da 1ª repetição não muda mais. */
function acertaBraco(F) {
  if (S.source !== 'file' && S.ex.pernaFrente && S.sess.count === 0) { // afundo ao vivo: mede a perna que está na frente
    S.vivo.push(F); while (S.vivo[0].t < F.t - 4) S.vivo.shift()
    const s = E.pernaDaFrente(S.vivo)
    if (s != null && s !== S.sess.side) {
      S.sess = new E.Session(S.ex, { side: s, heightCm: num('height') }); S.cor = new Corretor(S.ex); S.sideUsed = s
      for (const G of S.calib) S.sess.calibrate(G)
      for (const G of S.vivo) if (G !== F) { S.sess.push(G); S.cor.push(G, S.sess) }
    }
    return
  }
  const uni = S.ex.id === 'elevacaouni'
  if (S.source === 'file' || (!uni && S.ex.id !== 'elevacao')) return
  if (S.sess.count === 0) {
    S.vivo.push(F); while (S.vivo[0].t < F.t - 4) S.vivo.shift()
    const s = bracoQueSobe(S.vivo, !uni)
    if (s != null && (!uni || s !== S.sess.side)) {
      if (!uni) viraUnilateral()
      S.sess = new E.Session(S.ex, { side: s, heightCm: num('height') }); S.cor = new Corretor(S.ex); S.sideUsed = s; S.rastro = []
      for (const G of S.calib) S.sess.calibrate(G)
      for (const G of S.vivo) if (G !== F) { S.sess.push(G); S.cor.push(G, S.sess) }
    }
  }
  if (S.ex.umLado) pesoNaMao(F, S.sess.side)
}

/** Com o vídeo inteiro lido, acerta o ângulo da câmera e refaz a contagem e a correção para ele (sem rodar o modelo de novo). */
async function ajustaVista(v, oks, side) {
  if (S.ex.id === 'elevacao' && bracoQueSobe(S.frames, true) != null) viraUnilateral()
  const ex = S.ex
  if (S.inclina) {
    uploadStage('Seguindo o halter…', 0.97); await idle()
    const cz = S.frames.map((F) => F.cz ?? null), g0 = cz.find(Boolean)
    for (const F of S.frames) delete F.cz
    const b = preparaBraco(S.frames, g0 ? cz.map((q) => q?.g ?? null) : null, g0?.w, g0?.h)
    if (!b) return
    S.umBraco = S.ladoCam = b.s
    S.sess = new E.Session(ex, { heightCm: num('height'), braco: b.s }); S.cor = new Corretor(ex, { braco: b.s })
    await refazSessao(v, [])
    return
  }
  if (ex.umLado) {
    S.sideUsed = S.ladoCam = (ex.id === 'elevacaouni' ? bracoQueSobe(S.frames) : null) ?? bracoQueTrabalha(S.frames)
    const s = S.ladoCam
    for (const F of S.frames) pesoNaMao(F, s)
    S.sess = new E.Session(ex, { side: s, heightCm: num('height') }); S.cor = new Corretor(ex, {})
    await refazSessao(v, oks)
    return
  }
  if (ex.perto && S.cor) { // afundo e hack invertido: tira os saltos da leitura e conta de novo; no afundo, na perna da frente
    const s = (ex.pernaFrente ? E.pernaDaFrente(S.frames) : null) ?? side
    semSaltos(S.frames, s)
    S.sideUsed = s
    S.sess = new E.Session(ex, { side: s, heightCm: num('height') }); S.cor = new Corretor(ex, {})
    await refazSessao(v, oks)
    return
  }
  if (!TRES.includes(ex.id)) return
  if (S.ajuda) firmaPernas(S.frames, S.ajuda.T)
  const lado = ladoVisto(S.frames, side)
  S.ladoCam = lado
  uploadStage('Procurando a anilha…', 0.97); await idle()
  const cz = S.frames.map((F) => F.cz ?? null), g0 = cz.find(Boolean)
  const c = preparaVista(S.frames, ex.id, lado, g0 ? cz.map((q) => q?.g ?? null) : null, g0?.w, g0?.h, S.sess.reps)
  for (const F of S.frames) delete F.cz
  if (S.ajuda) { // com ajudante: o peso é a anilha, presa ao aluno (sem anilha, o ombro onde a barra apoia); quadril tapado, então só extensão e tempos
    const P = S.frames.map((F) => F.pega), m = (i, e) => { const v = P.slice(Math.max(0, i - 2), i + 3).filter(Boolean).map((p) => p[e]); return v.reduce((a, b) => a + b, 0) / (v.length || 1) }
    const L = P.map((q, i) => q && { x: m(i, 'x'), y: m(i, 'y') }), kx = g0 ? g0.w / S.frames[0].W : 1, ky = g0 ? g0.h / S.frames[0].H : 1
    const D = g0 && anilhaPresa(cz.map((q) => q?.g ?? null), g0.w, g0.h, L.map((q) => q && { x: q.x * kx, y: q.y * ky }), S.ajuda.T * ky)
    S.frames.forEach((F, i) => { delete F.barra; const q = D ? D[i] && { x: D[i].x / kx, y: D[i].y / ky } : L[i]; if (q) F.peso = { ...q, anilha: !!D }; else delete F.peso })
    sinalAltura(S.frames)
    S.vista = 'lado'; S.diag = S.frente = false
    S.sess = new E.Session(ex, { side, heightCm: num('height'), ajuda: true }); S.cor = new Corretor(ex, { ajuda: true })
    await refazSessao(v, oks)
    return
  }
  S.vista = c.vista; S.diag = c.vista === 'diagonal'; S.frente = c.vista === 'frente'
  if (c.vista === 'lado') { S.sess.flush(); if (['terra', 'sumo'].includes(ex.id)) aplicaSaida(S.sess.reps, S.frames, ex.id, lado); return }
  S.sess = new E.Session(ex, { side, heightCm: num('height'), diag: S.diag, frente: S.frente }); S.cor = new Corretor(ex, { diag: S.diag, frente: S.frente })
  await refazSessao(v, oks)
  if (S.diag && ['terra', 'sumo'].includes(ex.id)) aplicaSaida(S.sess.reps, S.frames, ex.id, lado)
}
/** Conta e corrige de novo com os quadros já preparados, e tira a foto de cada repetição. */
async function refazSessao(v, oks) {
  for (const F of oks) S.sess.calibrate(F)
  for (const F of S.frames) { S.sess.push(F); S.cor.push(F, S.sess) }
  S.sess.flush()
  // foto de cada repetição no ponto extremo
  for (const r of S.sess.reps) {
    const F = S.frames.reduce((a, b) => (Math.abs(b.t - r.tx) < Math.abs(a.t - r.tx) ? b : a))
    await seek(v, F.t)
    const k = Math.min(1, 1280 / Math.max(F.W, F.H)), cv = document.createElement('canvas'); cv.width = Math.round(F.W * k); cv.height = Math.round(F.H * k)
    cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height)
    r.key = { canvas: cv, F, scale: k }
  }
}

async function analyzeUpload(v) {
  keepAwake(true)
  const ex = S.ex, W = v.videoWidth, H = v.videoHeight, T0 = S.trim?.a ?? 0, dur = S.trim?.b ?? v.duration
  const cv = $('cv'), ctx = cv.getContext('2d')
  cv.width = W; cv.height = H
  // 0) pessoa deitada na tela (supino de lado): escolhe o giro que o modelo enxerga melhor
  S.rot = 0
  {
    const probe = []
    for (const f of [0.15, 0.35, 0.55]) {
      await seek(v, T0 + (Math.min(dur, T0 + 20) - T0) * f)
      const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(v, 0, 0, W, H)
      probe.push(c)
    }
    const fake = (c) => Object.assign(c, { videoWidth: W, videoHeight: H })
    S.rot = (await escolheGiro(probe.map(fake))) ?? 0
  }
  S.ajuda = await achaAjudante(v, W, H, T0, dur)
  const volta = () => { if (S.ajuda) { S.caixa = caixaDe(S.ajuda.lm, W, H); Object.assign(S.ajuda, { q0: null, novo: true, ex: null, ey: null }); S.prevLm = null } }
  volta()
  // 1) procura o corpo inteiro nos primeiros 20 s (passo de 0,1 s: o rastreador perde a pessoa em saltos maiores): define o lado e calibra
  const scanEnd = Math.min(dur, T0 + 20)
  const sc = [0, 0], oks = [], miss = {}
  let side = 0
  for (let t = T0, i = 0; t <= scanEnd && oks.length < 12; t += 0.1, i++) {
    if (S.abort) return
    await seek(v, Math.min(t, dur))
    const F = detectAt(v, W, H, v.currentTime)
    ctx.drawImage(v, 0, 0, W, H)
    if (F.lm) {
      const s = E.sideScore(F, ex.required); sc[0] += s[0]; sc[1] += s[1]
      side = sc[1] > sc[0] ? 1 : 0
      const m = E.framingOk(F, ex, side)
      if (!m.length) oks.push(F); else for (const p of new Set(m)) miss[p] = (miss[p] || 0) + 1
      skeleton(ctx, F, new Set())
    } else miss.pessoa = (miss.pessoa || 0) + 1
    uploadStage('Procurando o corpo inteiro no vídeo…', ((t - T0) / Math.max(scanEnd - T0, 1)) * 0.1)
    if (i % 3 === 0) await idle()
  }
  if (oks.length < 3) {
    const worst = Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p]) => (p === 'pessoa' ? 'nenhuma pessoa detectada' : partName(p))).join(', ')
    throw new Error(`Não achei o corpo inteiro nos primeiros 20 s (${worst || 'sem detalhes'}). Grave de novo seguindo a dica: ${ex.tip.angle}, a ${ex.tip.dist}, ${ex.tip.height}.`)
  }
  // 2) análise completa
  // câmera fora do perfil: na diagonal só as medidas que valem nesse ângulo; de frente/de costas (ou sem medida que valha) só repetições e tempos
  S.inclina = await achaInclinacao(v, W, H, T0, dur, oks)
  const tres = TRES.includes(ex.id), cam0 = tres ? anguloCamera(oks) : null
  if (tres) perna.zera(cam0.vista)
  const vista = !tres && pedeLado(ex) ? vistaCamera(oks) : 'lado'
  S.vista = vista === 'diagonal' && !ex.checks.some((k) => k.diag) ? 'frente' : vista
  S.obliquo = S.vista === 'frente'; S.diag = S.vista === 'diagonal'; S.frente = false
  S.sess = new E.Session(ex, { side, heightCm: num('height'), diag: S.diag }); S.cor = S.obliquo ? null : new Corretor(ex, { diag: S.diag })
  for (const F of oks) S.sess.calibrate(F)
  S.tsBase = S.lastTs + 1000
  S.mode = 'running'; S.keyCv = null
  $('framing').hidden = false
  volta()
  S.frames = []; S.calibFrames = oks; S.sideUsed = side
  if ('requestVideoFrameCallback' in v) {
    // reproduz e analisa cada quadro que o aparelho consegue processar; o vídeo desacelera sozinho se o aparelho for lento
    await seek(v, T0)
    v.muted = true; v.playbackRate = 1
    await new Promise((resolve) => {
      let avg = 120, n = 0, ended = false
      const done = () => { if (!ended) { ended = true; v.pause(); resolve() } }
      v.onended = done
      const onFrame = (_now, meta) => {
        if (S.abort || ended) return done()
        const t0 = performance.now()
        const F = detectAt(v, W, H, meta.mediaTime)
        const tDet = performance.now() - t0
        S.frames.push(F)
        const ev = S.sess.push(F); S.cor?.push(F, S.sess)
        if (ev.includes('extreme')) captureKey(v, F)
        if (n++ % 3 === 0) { try { ctx.drawImage(v, 0, 0, W, H); if (F.lm) skeleton(ctx, F, new Set()) } catch {} }
        avg = 0.7 * avg + 0.3 * (performance.now() - t0)
        if (!bench.tried || bench.after) {
          bench.ms += tDet; bench.n++
          if (bench.n >= 10) { v.pause(); tuneDelegate().then((sw) => { if (sw) { bench.ms = 0; bench.n = 0 } avg = 100; v.play().catch(done); v.requestVideoFrameCallback(onFrame) }); return }
        }
        // aparelho lento: desacelera o vídeo para analisar ~15 quadros por segundo de vídeo (menos quadros = repetições perdidas e resultado que muda a cada análise)
        try { v.playbackRate = Math.max(0.2, Math.min(1, 66 / avg)) } catch {}
        uploadStage(`Analisando… ${S.sess.count} rep(s) até agora`, 0.1 + 0.9 * Math.min(1, (meta.mediaTime - T0) / Math.max(dur - T0, 0.1)))
        if (meta.mediaTime >= dur - 0.05) return done()
        v.requestVideoFrameCallback(onFrame)
      }
      v.requestVideoFrameCallback(onFrame)
      v.play().catch(done)
    })
    if (S.abort) return
    S.auto = false
    await ajustaVista(v, oks, side)
    S.sess.flush() // fecha a última repetição antes de montar a revisão
    guardarRevisao()
    await finish()
    return
  }
  const step = Math.max(1 / 10, (dur - T0) / 900)
  for (let t = T0, i = 0; t <= dur && !S.abort; t += step, i++) {
    await seek(v, Math.min(t, dur))
    const F = detectAt(v, W, H, v.currentTime)
    S.frames.push(F)
    const ev = S.sess.push(F); S.cor?.push(F, S.sess)
 captureKey(v, F)
    if (i % 5 === 0) { ctx.drawImage(v, 0, 0, W, H); if (F.lm) skeleton(ctx, F, new Set()) }
    uploadStage(`Analisando… ${S.sess.count} rep(s) até agora`, 0.1 + 0.9 * Math.min(1, (t - T0) / Math.max(dur - T0, 0.1)))
    if (i % 4 === 0) await idle()
  }
  if (S.abort) return
  S.auto = false
  await ajustaVista(v, oks, side)
  S.sess.flush() // fecha a última repetição antes de montar a revisão
  guardarRevisao()
  await finish()
}

function enterFraming() {
  S.auto = false
  $('start').hidden = false; $('pbar').hidden = true
  S.mode = 'framing'
  S.okSince = null
  S.sideSc = [0, 0]
  S.calib = []
  S.sess = null
  S.recBlob = null
  S.recNote = ''
  const t = S.ex.tip
  $('fTitle').textContent = `${S.ex.name} — enquadramento`
  $('fTips').innerHTML = [
    `Ângulo: <b>${esc(t.angle)}</b>`,
    `Distância: <b>${esc(t.dist)}</b>`,
    `Altura da câmera: <b>${esc(t.height)}</b>`,
    'Corpo inteiro no quadro, sem cortar pés, mãos e barra; luz de frente para o aluno.',
    S.source === 'file' ? 'Vídeo enviado: avance até um quadro com o corpo inteiro visível.' : '',
  ].filter(Boolean).map((x) => `<li>${x}</li>`).join('')
  $('framing').hidden = false
  $('start').disabled = true
  $('flip').hidden = S.source !== 'camera'
  $('stop').hidden = true
  $('snap').hidden = true
  $('stageNote').textContent = ''
  show('stage')
  loadModel().catch(() => {})
  cancelAnimationFrame(S.raf)
  S.raf = requestAnimationFrame(loop)
}

// ───────────────────────── loop principal
function loop() {
  if (S.auto) return
  S.raf = requestAnimationFrame(loop)
  const v = $('vid')
  if (v.readyState < 2 || !v.videoWidth) return
  const W = v.videoWidth, H = v.videoHeight
  const cv = $('cv')
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
  const ctx = cv.getContext('2d')
  cv.onclick = () => { S.expanded = !S.expanded }
  ctx.drawImage(v, 0, 0, W, H)
  if (!lmk) { hudText(ctx, W, H, 'Carregando o modelo de pose…'); return }
  if (S.mode === 'framing' && S.source !== 'file' && v.videoWidth && performance.now() - (S.rotTried || 0) > 2000) {
    // câmera ao vivo: testa uma vez se a pessoa está deitada na tela (supino de lado) e gira a imagem para o modelo
    S.rotTried = performance.now() // repete a cada 2 s enquanto enquadra (a pessoa pode deitar depois)
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0)
    escolheGiro([Object.assign(c, { videoWidth: c.width, videoHeight: c.height })]).then((r) => { if (r != null && r !== S.rot) { S.rot = r; S.prevLm = null; S.alvo = null; perna.zera() } })
  }
  let ts = performance.now()
  if (ts <= S.lastTs) ts = S.lastTs + 1
  S.lastTs = ts
  let res
  try { res = detectRot(v, ts) } catch { return }
  const t = S.source === 'file' ? v.currentTime : ts / 1000
  const F = segueBarra({ t, ...escolhePessoa(res, W, H), W, H }, v)

  if (S.mode === 'framing') framing(F, ts / 1000)
  else if (S.mode === 'countdown') {
    S.calib.push(F); if (S.calib.length > 90) S.calib.shift()
    if (F.lm) { const sc = E.sideScore(F, S.ex.required); S.sideSc = [S.sideSc[0] * 0.9 + sc[0], S.sideSc[1] * 0.9 + sc[1]] }
    const left = Math.ceil((S.countEnd - performance.now()) / 1000)
    if (left <= 0) beginRun()
    else if (left !== S.lastBeep) { S.lastBeep = left; beep(left <= 2 ? 880 : 660, 90) }
  } else if (S.mode === 'running') {
    if (S.source === 'camera' && (performance.now() - S.runT0) / 1000 >= MAX_S) { toast('Limite de 1 minuto: série encerrada.'); finish() }
    if (S.source !== 'file' || t !== S.lastVT) {
      S.lastVT = t
      acertaBraco(F)
      const ev = S.sess.push(F)
      if (ev.includes('extreme')) captureKey(v, F)
      if (ev.includes('rep')) onRep()
    }
  }
  const q = S.mode === 'running' && S.source === 'camera' ? guardaQuadro(F) : null
  draw(ctx, F)
  if (q) { const o = S.cor?.out; q.cores = { ...o?.cores }; q.bad = new Set((o?.ativos ?? []).flatMap((e) => e.seg.map(([a, b]) => `${a}-${b}`))) }
  if (performance.now() - (S.lpT || 0) > 250) { S.lpT = performance.now(); updatePanel(F) }
  if (S.mode === 'countdown') countdownOverlay(ctx, W, H)
}

function countdownOverlay(ctx, W, H) {
  const u = U(W, H), left = Math.max(1, Math.ceil((S.countEnd - performance.now()) / 1000))
  ctx.fillStyle = 'rgba(8,12,14,.45)'; ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = `800 ${150 * u}px system-ui,sans-serif`; ctx.fillText(String(left), W / 2, H / 2 + 50 * u)
  ctx.font = `600 ${18 * u}px system-ui,sans-serif`; ctx.fillText('Entre na posição inicial', W / 2, H / 2 + 110 * u)
  ctx.textAlign = 'left'
}

function framing(F, now) {
  const ex = S.ex
  const ind = $('fInd')
  if (!F.lm) { ind.className = 'ind bad'; ind.textContent = S.facing === 'user' ? 'Toque em Iniciar e se posicione' : 'Nenhuma pessoa detectada'; S.okSince = null; lockStart(true); return }
  const sc = E.sideScore(F, ex.required)
  S.sideSc = [S.sideSc[0] * 0.9 + sc[0], S.sideSc[1] * 0.9 + sc[1]]
  const side = S.sideSc[1] > S.sideSc[0] ? 1 : 0
  S.calib.push(F); if (S.calib.length > 90) S.calib.shift()
  const miss = E.framingOk(F, ex, side)
  // dica de ângulo: largura dos ombros em relação ao tronco
  let hint = ''
  const l = E.pt(F, 'shoulder', 0), r = E.pt(F, 'shoulder', 1), tl = E.torsoPx(F, 'both')
  if (l && r && tl) {
    const w = E.dist(l, r) / tl
    if (ex.view === 'lateral' && w > 0.6) hint = ' · parece de frente: posicione a câmera de lado'
    if (ex.view === 'frontal' && w < 0.3) hint = ' · parece de lado: posicione a câmera de frente'
  }
  if (miss.length) {
    S.okSince = null
    ind.className = 'ind bad'
    ind.textContent = `Fora do quadro ou escondido: ${[...new Set(miss)].map(partName).join(', ')}${hint}`
    lockStart(true)
    return
  }
  S.okSince ??= now
  const ready = now - S.okSince >= 1
  ind.className = ready ? 'ind ok' : 'ind bad'
  ind.textContent = ready ? `Corpo inteiro visível${ex.view === 'lateral' ? ` · lado ${side ? 'direito' : 'esquerdo'}` : ''}${hint}` : 'Corpo visível… segure a posição'
  lockStart(!ready)
}
/** Câmera frontal: o Iniciar fica liberado sem o corpo no quadro (tempo para se afastar e se posicionar). */
function lockStart(lock) {
  const solo = S.facing === 'user'
  $('start').disabled = lock && !solo
  $('start').textContent = solo ? `Iniciar (${COUNT_SOLO} s para me posicionar)` : 'Iniciar'
}
const partName = (p) => ({ shoulder: 'ombro', elbow: 'cotovelo', wrist: 'punho', hip: 'quadril', knee: 'joelho', ankle: 'tornozelo', heel: 'calcanhar', foot: 'pé', nose: 'rosto', ear: 'orelha' }[p] || p)

// ───────────────────────── tela ligada, bip e contagem regressiva
let audioCtx = null
function beep(freq = 880, ms = 120) {
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)()
    const o = audioCtx.createOscillator(), g = audioCtx.createGain()
    o.frequency.value = freq; g.gain.value = 0.15
    o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + ms / 1000)
  } catch {}
}
let wake = null
async function keepAwake(on) {
  try {
    if (on) { if (navigator.wakeLock && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null }) } }
    else { await wake?.release(); wake = null }
  } catch { wake = null }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.source === 'camera' && ['framing', 'countdown', 'running'].includes(S.mode)) keepAwake(true) })

const COUNT_S = 3, COUNT_SOLO = 10, MAX_S = 60
function start() {
  $('framing').hidden = true
  $('stop').hidden = true; $('snap').hidden = true
  S.mode = 'countdown'
  S.countEnd = performance.now() + (S.facing === 'user' ? COUNT_SOLO : COUNT_S) * 1000
  S.lastBeep = null
  keepAwake(true)
  beep(660, 80) // libera o áudio no toque do usuário
  $('stageNote').textContent = 'Posicione o celular e entre na posição inicial.'
}

function beginRun() {
  let side = S.sideSc[1] > S.sideSc[0] ? 1 : 0
  if (S.ex.id === 'elevacaouni') { // palpite até o movimento mostrar: trabalha o braço que está mais baixo
    const h = [0, 1].map((s) => E.percentile(S.calib.map((F) => (F.lm ? E.alturaBraco(F, s) ?? NaN : NaN)), 0.5))
    if (Math.abs(h[0] - h[1]) > 25) side = h[1] < h[0] ? 1 : 0
  }
  S.vivo = []; S.fila = []; S.obliquo = false; S.diag = false; S.frente = false; S.vista = 'lado'; S.rastro = []; perna.zera()
  S.sess = new E.Session(S.ex, { side, heightCm: num('height') }); S.cor = new Corretor(S.ex)
  for (const F of S.calib) S.sess.calibrate(F)
  S.mode = 'running'
  S.lastVT = -1
  S.keyCv = null
  S.flash = null; S.live = null; S.plumbBuf = []
  $('stop').hidden = false
  $('snap').hidden = false
  startRecording()
  S.runT0 = performance.now()
  beep(1320, 220)
  const webm = S.rec && !/mp4/.test(S.recType || '')
  const warn = webm ? ' Este navegador grava em WebM: no WhatsApp do iPhone pode não abrir. Se acontecer, grave pelo Safari ou use a gravação de tela.' : ''
  $('stageNote').textContent = (S.recNote || 'Gravando o vídeo anotado. Máximo de 1 minuto.') + warn
}

function captureKey(v, F) {
  const cur = S.sess.cur
  if (!cur) return
  const now = performance.now()
  if (S.source !== 'file' && cur.key && now - S.lastKeyAt < 100) { cur.keyPending = F; return }
  S.lastKeyAt = now
  const scale = Math.min(1, 1280 / Math.max(F.W, F.H))
  const c = cur.key?.canvas ?? document.createElement('canvas')
  c.width = Math.round(F.W * scale); c.height = Math.round(F.H * scale)
  c.getContext('2d').drawImage(S.source === 'camera' ? $('cv') : v, 0, 0, c.width, c.height) // ao vivo: o quadro que foi lido (a câmera já andou), ainda sem desenho
  cur.key = { canvas: c, F, scale }
}

/** Foto guardada como arquivo (JPEG): o Android apaga da memória os quadros soltos quando o app sai da tela, e a foto do relatório saía vazia. */
const paraArquivo = (c) => new Promise((r) => { try { c.toBlob(r, 'image/jpeg', 0.9) } catch { r(null) } })
function guardaFoto(key) { if (key?.canvas && !key.salva) key.salva = paraArquivo(key.canvas).then((b) => { key.blob = b }) }
async function abreFoto(key) {
  await key.salva
  if (!key.blob) return key.canvas
  try { const im = await createImageBitmap(key.blob), c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); im.close?.(); return c } catch { return key.canvas }
}
/** Gravação ao vivo: guarda 5 quadros por segundo dos últimos 8 s, com as cores da tela, para as 4 fotos das fases. */
const FILA = 40
function guardaQuadro(F) { // antes do desenho; devolve o quadro para receber as cores depois dele
  const L = (S.fila ??= [])
  if (!F.lm || (L.length && F.t - L[L.length - 1].F.t < 0.19)) return null
  const q = L.length >= FILA ? L.shift() : { canvas: document.createElement('canvas') }, k = Math.min(1, 960 / Math.max(F.W, F.H))
  q.canvas.width = Math.round(F.W * k); q.canvas.height = Math.round(F.H * k)
  q.canvas.getContext('2d').drawImage($('cv'), 0, 0, q.canvas.width, q.canvas.height)
  q.F = F; q.cores = {}; q.bad = new Set()
  L.push(q)
  return q
}
/** Fecha as fotos da repetição: a do ponto extremo e as quatro das fases. */
function guardaFotosDaRep(r) {
  guardaFoto(r.key)
  if (S.source !== 'camera' || r.fotos || !S.fila?.length) return
  const f = fasesDaRep(r, null, S.sess.ex)
  if (!f) return
  const L = instantes(f).map((t) => S.fila.reduce((a, b) => (Math.abs(b.F.t - t) < Math.abs(a.F.t - t) ? b : a)))
  if (instantes(f).some((t, i) => Math.abs(L[i].F.t - t) > 0.35)) return
  r.fotos = L.map((q) => { const x = { canvas: q.canvas, F: q.F, cores: q.cores, bad: q.bad, scale: q.canvas.width / q.F.W }; guardaFoto(x); x.salva = x.salva.then(() => { x.canvas = null }); return x })
  r.key ??= r.fotos[2]
}

function onRep() {
  const r = S.sess.reps.at(-1)
  guardaFotosDaRep(r)
  const out = (r.metrics || []).filter((m) => !m.inside).sort((x, y) => Math.abs(y.d) - Math.abs(x.d))
  const lf = (r.lineFails || [])[0]
  const kind = lf ? 'line' : out.length ? 'vary' : 'in'
  const text = lf ? curto(lf, S.ex)
    : kind === 'vary' ? `Rep ${r.n} · ATENÇÃO: ${E.varyText(out[0])}`
      : `Rep ${r.n} · CERTA`
  S.flash = { n: r.n, kind, text }
  if (navigator.vibrate) try { navigator.vibrate(40) } catch {}
}

// ───────────────────────── desenho
const U = (W, H) => Math.max(W, H) / 640

const BRANCO = 'rgba(255,255,255,.9)', COR = [OK, YEL, BAD], AZUL = '#38c6ff'
/** Lado do corpo mais visível (para vídeos de lado). */
const nearSide = (F, side) => {
  if (side !== 'both') return side
  const vis = (s) => ['hip', 'knee', 'ankle', 'shoulder'].reduce((t, p) => t + (F.lm?.[E.IDX[p][s]]?.visibility ?? 0), 0)
  return vis(1) > vis(0) ? 1 : 0
}
const sessSide = () => S.sess?.side ?? (S.sideSc[1] > S.sideSc[0] ? 1 : 0)
/** Para onde o aluno olha: +1 direita, -1 esquerda. */
const facingOf = (F, s) => { const n = F.lm?.[0], h = F.lm?.[E.IDX.hip[s]]; return n && h ? Math.sign((n.x - h.x) * F.W) || 1 : 1 }

/** Esqueleto limpo: só o lado da câmera (ou os dois, de frente), linha fina e quatro pontos numerados (quadril, joelho, tronco, cabeça). */
/** Lado desenhado: só troca quando o outro fica claramente mais visível (evita a linha pular de perna). */
function ladoEstavel(F) {
  const vis = (s) => ['shoulder', 'hip', 'knee', 'ankle'].reduce((a, p) => a + (F.lm?.[E.IDX[p][s]]?.visibility ?? 0), 0)
  const dono = S.sess ?? S
  dono.ladoDes ??= vis(1) > vis(0) ? 1 : 0
  if (vis(1 - dono.ladoDes) - vis(dono.ladoDes) > 0.6) dono.ladoDes = 1 - dono.ladoDes
  return dono.ladoDes
}
/** bad: segmentos com erro (vermelho). cores: segmentos medidos agora (0 verde, 1 amarelo, 2 vermelho); o resto fica branco. */
function skeleton(ctx, F, bad, k = 1, cores = {}) {
  if (!F.lm) return
  const u = U(F.W, F.H) * k
  const ex = S.ex
  const sd0 = sessSide()
  const both = S.umBraco != null || (ex.umLado && ex.view === 'frontal') ? false : S.frente || (!(S.source === 'file' && S.vista && TRES.includes(ex.id)) && (sd0 === 'both' || ex.view === 'frontal') && deFrente(F))
  const sd = S.source === 'file' && S.ladoCam != null ? S.ladoCam : sd0 === 'both' ? ladoEstavel(F) : sd0
  const sides = both ? [0, 1] : [sd]
  const arm = ['elbow', 'wrist'].some((p) => ex.joint.includes(p)) || ex.key.part === 'wrist'
  const P = (part, s) => { const p = F.lm[E.IDX[part][s]]; return p && (p.visibility ?? 0) >= 0.3 ? { x: p.x * F.W * k, y: p.y * F.H * k } : null }
  const segs = [['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'heel'], ['heel', 'foot'], ['ankle', 'foot'], ['ear', 'shoulder']]
  if (arm) segs.push(['shoulder', 'elbow'], ['elbow', 'wrist'])
  if (S.umBraco != null) segs.splice(0, segs.length - 2) // só o braço que aparece
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  const dots = []
  for (const s of sides) for (const [a, b] of segs) {
    const A = P(a, s), B = P(b, s)
    if (!A || !B) continue
    const isBad = bad.has(`${a}-${b}`) || bad.has(`${b}-${a}`), c = isBad ? 2 : cores[`${a}-${b}`] ?? cores[`${b}-${a}`]
    ctx.strokeStyle = c == null ? BRANCO : COR[c]; ctx.lineWidth = (c == null ? 3 : [4.5, 6.5, 10][c]) * u
    ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke()
    dots.push(A, B)
  }
  if (both) for (const part of ['shoulder', 'hip']) {
    const A = P(part, 0), B = P(part, 1)
    if (A && B) { ctx.strokeStyle = BRANCO; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke() }
  }
  // barra longe: traço vermelho da frente da canela até o centro da barra
  if (F.barra && bad.has('wrist-ankle')) {
    const y = F.barra.y * k
    ctx.strokeStyle = BAD; ctx.lineWidth = 10 * u; ctx.beginPath(); ctx.moveTo(F.barra.frente * k, y); ctx.lineTo(F.barra.x * k, y); ctx.stroke()
  }
  // de frente: a barra é a linha entre as mãos
  if (S.frente && ex.id !== 'agachamento') {
    const A = P('wrist', 0), B = P('wrist', 1), c = bad.has('wrist-wrist') ? 2 : cores['wrist-wrist']
    if (A && B) { ctx.strokeStyle = c == null ? AZUL : COR[c]; ctx.lineWidth = (c === 2 ? 10 : 5) * u; ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke() }
  }
  for (const p of dots) {
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * u
    ctx.beginPath(); ctx.arc(p.x, p.y, 5 * u, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  }
  if (F.pesos) for (const l of [0, 1]) peso(ctx, F, k, u, null, (x) => x.pesos?.[l]) // de frente: as duas anilhas
  else peso(ctx, F, k, u, bad.has('wrist-ankle') ? 2 : cores['wrist-ankle'])
}
/** Centro da anilha (ou da mão) com o rastro dos últimos segundos. */
function peso(ctx, F, k, u, c, de = (x) => x.peso) {
  if (!de(F) || S.auto === 'lendo') return // durante a leitura a anilha ainda não foi achada: não marca nada
  const L = (S.source === 'file' ? S.frames ?? [] : S.rastro ?? []).filter((x) => de(x) && !x.oculto && x.t <= F.t && x.t > F.t - 2.5)
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  const em = (q) => ({ x: (de(q).x + (F.cam ? F.cam.x - (q.cam?.x ?? 0) : 0)) * k, y: (de(q).y + (F.cam ? F.cam.y - (q.cam?.y ?? 0) : 0)) * k }) // câmera na mão: o rastro fica preso ao lugar, não à imagem
  for (let i = 1; i < L.length; i++) {
    if (L[i].t - L[i - 1].t > 0.4) continue
    ctx.globalAlpha = 0.15 + 0.85 * (1 - (F.t - L[i].t) / 2.5); ctx.strokeStyle = AZUL; ctx.lineWidth = 4 * u
    ctx.beginPath(); const p = em(L[i - 1]), q = em(L[i]); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke()
  }
  ctx.globalAlpha = 1
  const x = de(F).x * k, y = de(F).y * k, z = L[L.length - 1]
  if (z && F.t - z.t <= 0.6) { ctx.strokeStyle = AZUL; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.moveTo(em(z).x, em(z).y); ctx.lineTo(x, y); ctx.stroke() }
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 * u; ctx.fillStyle = c ? COR[c] : AZUL
  ctx.beginPath(); ctx.arc(x, y, 9 * u, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
}

function dotted(ctx, path, color, u, k = 1) {
  if (!path || path.length < 2) return
  ctx.save()
  ctx.setLineDash([2 * u, 6 * u]); ctx.lineCap = 'round'
  ctx.strokeStyle = color; ctx.lineWidth = 3 * u
  ctx.beginPath(); path.forEach((p, i) => (i ? ctx.lineTo(p.x * k, p.y * k) : ctx.moveTo(p.x * k, p.y * k))); ctx.stroke()
  ctx.restore()
}
function marker(ctx, p, n, u, k = 1) {
  if (!p) return
  const r = 11 * u
  ctx.fillStyle = YEL; ctx.strokeStyle = '#000'; ctx.lineWidth = 2 * u
  ctx.beginPath(); ctx.arc(p.x * k, p.y * k, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#000'; ctx.font = `700 ${13 * u}px system-ui,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(String(n), p.x * k, p.y * k + 0.5)
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'
}
function tag(ctx, txt, x, y, u, color = '#fff', bg = 'rgba(0,0,0,.65)', size = 14) {
  ctx.font = `700 ${size * u}px system-ui,sans-serif`
  const w = ctx.measureText(txt).width, p = 5 * u
  ctx.fillStyle = bg; roundRect(ctx, x - p, y - size * u - p * 0.4, w + 2 * p, size * u + p * 1.6, 6 * u); ctx.fill()
  ctx.fillStyle = color; ctx.fillText(txt, x, y)
}
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath() }
function hudText(ctx, W, H, txt) { tag(ctx, txt, 16 * U(W, H), 40 * U(W, H), U(W, H)) }

const TRONCO = [['shoulder', 'hip']]
const OSSOS = {
  quadril: TRONCO, sway: TRONCO, hinge: TRONCO, shift: TRONCO, arch: TRONCO, trunk: TRONCO,
  hipfirst: [['shoulder', 'hip'], ['hip', 'knee']], hipline: [['shoulder', 'hip'], ['hip', 'knee']],
  heel: [['ankle', 'heel'], ['heel', 'foot']], knees: [['hip', 'knee'], ['knee', 'ankle']], kneefix: [['hip', 'knee'], ['knee', 'ankle']],
  kneeflex: [['hip', 'knee'], ['knee', 'ankle']], stance: [['knee', 'ankle']],
  path: [['elbow', 'wrist']], close: [['elbow', 'wrist']],
  height: [['shoulder', 'elbow']], cap: [['shoulder', 'elbow']], mao: [['elbow', 'wrist']], alavanca: [['shoulder', 'elbow'], ['elbow', 'wrist']], flare: [['shoulder', 'elbow']],
}
/** Osso que fica vermelho quando a repetição fecha fora do padrão; amplitude e extensão usam a articulação do exercício. */
/** Comando curto na tela: o aluno lê de uma vez. */
const CURTO = {
  quadril: 'Suba peito e quadril juntos', hipfirst: 'Quadril baixo, cabeça acima do quadril', together: 'Quadril baixo, cabeça acima do quadril', hipline: 'Quadril na vertical do calcanhar', sway: 'Tronco mexendo', hinge: 'Incline o tronco',
  trunk: 'Peito pra cima', shift: 'Tronco torto', arch: 'Não jogue pra trás', heel: 'Calcanhar no chão', knees: 'Joelhos pra fora',
  kneefix: 'Trave o joelho', kneeflex: 'Dobre o joelho', stance: 'Abra a base', path: 'Barra reta', close: 'Barra colada',
  depth: 'Amplitude curta', extend: 'Estique o braço', lockout: 'Estenda tudo', height: 'Suba mais', cap: 'Subiu demais', mao: 'Mão na linha do cotovelo', alavanca: 'Braço longo, cotovelo firme', flare: 'Feche o cotovelo',
}
const curto = (c, ex) => (c.id === 'depth' && ['agachamento', 'hack', 'hackinv', 'afundo', 'bulgaro'].includes(ex.id) ? 'Desça mais' : c.id === 'extend' && ex.joint[1] === 'knee' ? 'Estique a perna' : CURTO[c.id] ?? c.cue ?? c.label)
const bonesOf = (id, ex) => OSSOS[id] ?? (ex.joint.includes('elbow') ? [['shoulder', 'elbow'], ['elbow', 'wrist']] : [['hip', 'knee'], ['knee', 'ankle']])
function badBones(issues) {
  const s = new Set()
  for (const i of issues) for (const [a, b] of i.bones || []) s.add(`${a}-${b}`)
  return s
}

const PLUMB = new Set(['agachamento', 'terra', 'stiff', 'remada', 'sumo'])
const mediana = (v) => { const s = [...v].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
/** Meio do pé (média entre calcanhar e ponta), estável (mediana dos últimos quadros): prumo de referência para o peso. */
function plumbOf(F, sd) {
  const s = nearSide(F, sd)
  const h = E.pt(F, 'heel', s), f = E.pt(F, 'foot', s)
  if (h && f) { (S.plumbBuf ??= []).push((h.x + f.x) / 2); if (S.plumbBuf.length > 40) S.plumbBuf.shift() }
  return S.plumbBuf?.length ? mediana(S.plumbBuf) : null
}
/** Distância do peso ao prumo do meio do pé, em cm (positivo = à frente). */
function plumbOffset(F, sd, px, mpp) {
  if (!mpp || px == null || !['wrist', 'shoulder'].includes(S.ex.key.part) || S.ex.id === 'sumo') return null
  const s = nearSide(F, sd), kp = E.pt(F, S.ex.key.part, s)
  return kp ? { kp, cm: (kp.x - px) * facingOf(F, s) * mpp * 100 } : null
}

/** F: quadro lido (correção); G: o mesmo aluno no instante mostrado (entre dois quadros lidos). */
function draw(ctx, F, G = F) {
  const { W, H } = F
  const u = U(W, H)
  const sess = S.sess
  const est = sess && S.cor ? S.cor.push(F, sess) : { ativos: [] }
  const seg = (l) => new Set(l.flatMap((e) => e.seg.map(([a, b]) => `${a}-${b}`)))
  if (S.source !== 'file' && F.peso) { (S.rastro ??= []).push(F); if (S.rastro.length > 90) S.rastro.shift() }
  if (G.lm && !G.oculto) skeleton(ctx, G, seg(est.ativos), 1, est.cores)
  if (!sess || S.mode === 'framing') return
  // topo: só exercício e repetições feitas
  const nome = (S.ex.hud ?? S.ex.name).toUpperCase(), n = S.cor?.janelas ? S.cor.janelas.filter((j) => F.t >= j[1] - 0.25).length : sess.count, fase = n ? `${n} ${n > 1 ? 'feitas' : 'feita'}` : est.exec ? 'Executando' : 'Preparando'
  ctx.font = `600 ${12 * u}px system-ui,sans-serif`; const w1 = ctx.measureText(nome).width
  ctx.font = `700 ${15 * u}px system-ui,sans-serif`; const w2 = ctx.measureText(fase).width
  const pw = Math.min(W - 16 * u, Math.max(w1, w2) + 28 * u)
  ctx.fillStyle = 'rgba(8,12,14,.6)'; roundRect(ctx, 8 * u, 8 * u, pw, 50 * u, 12 * u); ctx.fill()
  ctx.fillStyle = '#9fd8df'; ctx.font = `600 ${12 * u}px system-ui,sans-serif`; ctx.fillText(nome, 20 * u, 28 * u)
  ctx.fillStyle = YEL; ctx.font = `700 ${15 * u}px system-ui,sans-serif`; ctx.fillText(fase, 20 * u, 49 * u)
  flashBanner(ctx, W, H, u, est, sess)
}
/** Correção curta embaixo, uma linha só, sem cortar. */
function flashBanner(ctx, W, H, u, est, sess) {
  if (S.source === 'camera' && S.mode === 'running') {
    const el = Math.min(MAX_S, (performance.now() - S.runT0) / 1000)
    const txt = `${Math.floor(el / 60)}:${String(Math.floor(el % 60)).padStart(2, '0')}${el > MAX_S - 10 ? ' / 1:00' : ''}` // o limite só aparece nos 10 s finais
    ctx.font = `700 ${14 * u}px system-ui,sans-serif`
    const wdt = ctx.measureText(txt).width + 16 * u
    ctx.fillStyle = 'rgba(8,12,14,.6)'; roundRect(ctx, W - wdt - 8 * u, 8 * u, wdt, 28 * u, 8 * u); ctx.fill()
    ctx.fillStyle = el > MAX_S - 10 ? '#ffd60a' : '#fff'; ctx.fillText(txt, W - wdt - 8 * u + 8 * u, 8 * u + 20 * u)
  }
  const erro = est.msg ?? est.ativos[0]
  const f = erro ? { cor: 'rgba(200,20,20,.97)', text: `× ${erro.msg.replace(/\.$/, '')}` }
    : est.ver ? { cor: 'rgba(20,140,60,.96)', text: est.ver.tipo === 'corrigido' ? '✓ Corrigido' : '✓ Certo' } : null
  if (!f) return
  const h = 56 * u, x = 8 * u, w = W - 16 * u, y = H - h - 10 * u
  ctx.fillStyle = f.cor; roundRect(ctx, x, y, w, h, 10 * u); ctx.fill()
  let px = 28
  do { ctx.font = `800 ${px * u}px system-ui,sans-serif` } while (ctx.measureText(f.text).width > w - 24 * u && --px > 12)
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(f.text, W / 2, y + h / 2 + px * u * 0.35); ctx.textAlign = 'left'
}
const jointName = (p) => partName(p)


// ───────────────────────── painel em coluna (abaixo do vídeo; não cobre o aluno nem entra no vídeo gravado)
const velArrow = (v) => (v > 0.05 ? '▲' : v < -0.05 ? '▼' : '')
function liveNumbers(F, sd) {
  if (!F?.lm) return []
  const s = nearSide(F, sd), out = []
  const lat = S.ex.view !== 'frontal' || E.isLateral(F)
  if (lat) {
    const hipA = E.jointAngle(F, ['shoulder', 'hip', 'knee'], s), kneeA = E.jointAngle(F, ['hip', 'knee', 'ankle'], s), lean = E.trunkLean(F, s, true)
    const ear = E.pt(F, 'ear', s), sh = E.pt(F, 'shoulder', s), hp = E.pt(F, 'hip', s)
    const head = ear && sh && hp ? E.angle3(ear, sh, hp) : null
    out.push(['1', 'Quadril', hipA == null ? '—' : `${Math.round(hipA)}°`], ['2', 'Joelho', kneeA == null ? '—' : `${Math.round(kneeA)}°`],
      ['3', 'Tronco inclinado', lean == null ? '—' : `${Math.round(Math.abs(lean))}°`], ['4', 'Cabeça × tronco', head == null ? '—' : `${Math.round(head)}°`])
  } else {
    const raw = E.signal(F, S.ex, sd)
    out.push(['•', S.ex.sigShow ? S.ex.sigShow(0)[0] : 'Ângulo', raw == null ? '—' : S.ex.sigShow ? S.ex.sigShow(raw)[1] : `${Math.round(raw)}°`])
  }
  return out
}

function chartInto(cv, sess) {
  const dpr = 2, w = cv.clientWidth || 320, h = 84
  if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h)
  const pts = sess.chart, mpp = sess.mpp
  if (pts.length < 3) return
  const vals = pts.map((p) => (mpp ? p.h * mpp * 100 : sess.torso ? p.h / sess.torso : p.h))
  let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals)
  if (hi - lo < 1e-6) hi = lo + 1
  const t1 = pts.at(-1).t, t0 = t1 - 10
  const X = (t) => ((t - t0) / 10) * (w - 8) + 4, Y = (v) => h - 6 - ((v - lo) / (hi - lo)) * (h - 14)
  c.strokeStyle = 'rgba(255,255,255,.25)'; c.lineWidth = 1; c.beginPath(); c.moveTo(0, Y(0)); c.lineTo(w, Y(0)); c.stroke()
  c.strokeStyle = TEAL; c.lineWidth = 2; c.lineJoin = 'round'; c.beginPath()
  pts.forEach((p, i) => (i ? c.lineTo(X(p.t), Y(vals[i])) : c.moveTo(X(p.t), Y(vals[i])))); c.stroke()
  c.fillStyle = TEAL; c.beginPath(); c.arc(X(pts.at(-1).t), Y(vals.at(-1)), 4, 0, Math.PI * 2); c.fill()
}

function updatePanel(F) {
  const lp = $('lp'), sess = S.sess
  if (!lp || !sess || !['running', 'done'].includes(S.mode)) { if (lp) lp.hidden = true; return }
  lp.hidden = false
  const ex = S.ex, last = sess.reps.at(-1), mpp = sess.mpp
  // fases
  const ph = F ? sess.phaseName(F.lm ? F : null) : ''
  $('lpTabs').innerHTML = ex.phases.map((p) => `<span class="${p === ph ? 'on' : ''}">${esc(p)}</span>`).join('')
  // cartões de repetição: consistência com o próprio padrão + uma barrinha por medida
  const cards = sess.reps.slice(-6)
  $('lpReps').innerHTML = cards.length ? cards.map((r) => {
    const seg = r.checks.map((c) => `<i class="${!c.measured ? 'g' : c.pat && !c.ok ? 'r' : !c.pat && c.inside === false ? 'a' : 'k'}"></i>`).join('')
    return `<div class="rc ${r.lineFails?.length ? 'bad' : ''}"><small>rep ${r.n}</small><b>${r.score == null ? '—' : `${r.score}%`}</b><span class="seg">${seg}</span></div>`
  }).join('') : '<p class="lpn">As repetições aparecem aqui.</p>'
  // velocidade e curva
  const v = sess.vel
  $('lpVel').innerHTML = mpp ? `<b>${n1(Math.abs(v ?? 0), 2)}</b> <span>m/s ${velArrow(v ?? 0)}</span>` : '<span>informe a altura para ver m/s</span>'
  chartInto($('lpChart'), sess)
  // números da última repetição
  if (last) {
    const first = sess.reps.find((r) => r.peakVel != null)
    const vsFirst = last.peakVel != null && first?.peakVel ? Math.round((last.peakVel / first.peakVel - 1) * 100) : null
    $('lpNumsT').textContent = `Números da rep ${last.n}`
    $('lpNums').innerHTML = [
      ['Fase excêntrica', `${n1(last.ecc)} s`], ['Fase concêntrica', `${n1(last.conT)} s`],
      ['Pico de velocidade', last.peakVel != null ? `${n1(last.peakVel, 2)} m/s` : '—'], [`Pico vs rep ${first?.n ?? 1}`, vsFirst == null ? '—' : `${vsFirst > 0 ? '+' : ''}${vsFirst}%`],
      ...(sess.ex.romDeg === false || S.ajuda ? [] : [['Amplitude', `${n1(last.rom, 0)}°`]]), ['Medidas no padrão', last.score == null ? 'registrando' : `${last.within}/${last.measuredN}`],
    ].map(([k, x]) => `<div><small>${esc(k)}</small><b>${esc(x)}</b></div>`).join('')
  } else { $('lpNumsT').textContent = 'Números da repetição'; $('lpNums').innerHTML = '<p class="lpn">Disponíveis ao fechar a 1ª repetição.</p>' }
  // ao vivo
  const live = liveNumbers(F, sess.side)
  const extra = []
  if (F?.lm && PLUMB.has(ex.id)) {
    const px = plumbOf(F, sess.side), po = px != null ? plumbOffset(F, sess.side, px, mpp) : null
    if (po) extra.push(['Peso vs meio do pé', `${po.cm >= 0 ? '+' : ''}${Math.round(po.cm)} cm ${po.cm >= 0 ? 'à frente' : 'atrás'}`])
  }
  if (mpp && F?.lm) {
    const k = E.mid(F, ex.key.part, sess.side), rf = E.mid(F, ex.ref.part, sess.side)
    if (k && rf) extra.push([`${ex.key.label.replace(/ \(.*/, '')} vs ${ex.ref.label}`, `${Math.round((rf.y - k.y) * mpp * 100)} cm`])
  }
  $('lpLive').innerHTML = live.map(([n, k, x]) => `<li><span class="nb">${n}</span>${esc(k)}<b>${esc(x)}</b></li>`).join('') + extra.map(([k, x]) => `<li><span class="nb p"></span>${esc(k)}<b>${esc(x)}</b></li>`).join('')
  // checagens da última repetição: linha do exercício primeiro
  if (last) {
    const ck = last.checks.filter((c) => c.measured).sort((x, y) => (y.pat ? 1 : 0) - (x.pat ? 1 : 0))
    $('lpChT').textContent = `Checagens da rep ${last.n}`
    $('lpCh').innerHTML = ck.map((c) => `<li class="${c.pat && !c.ok ? 'r' : !c.pat && c.inside === false ? 'a' : ''}"><span>${c.pat ? (c.ok ? '✓' : '✗') : c.inside === false ? '↔' : '•'}</span>${esc(c.label)}<b>${esc(c.txt)}</b></li>`).join('') 
  } else { $('lpChT').textContent = 'Checagens'; $('lpCh').innerHTML = '<li class="g"><span>–</span>aguardando a 1ª repetição</li>' }
}

// ───────────────────────── foto anotada
const CHECK_BONES = {
  trunk: [['shoulder', 'hip']], sway: [['shoulder', 'hip']], arch: [['shoulder', 'hip']], dipTrunk: [['shoulder', 'hip']], shift: [['shoulder', 'hip']], together: [['shoulder', 'hip']],
  arm: [['shoulder', 'elbow']], elbow: [['shoulder', 'elbow'], ['elbow', 'wrist']], knees: [['hip', 'knee'], ['knee', 'ankle']], heel: [['ankle', 'heel'], ['heel', 'foot']],
  hinge: [['shoulder', 'hip'], ['hip', 'knee']], kneefix: [['hip', 'knee'], ['knee', 'ankle']], kneetop: [['hip', 'knee'], ['knee', 'ankle']], feet: [['knee', 'ankle']], chin: [['shoulder', 'elbow']], lean: [['shoulder', 'hip']], open: [['shoulder', 'elbow']], back: [['shoulder', 'hip']],
  close: [['elbow', 'wrist']], path: [['elbow', 'wrist']], hips: [['shoulder', 'hip']], mao: [['elbow', 'wrist']], alavanca: [['shoulder', 'elbow'], ['elbow', 'wrist']], shrug: [['shoulder', 'elbow']],
}
function failedBones(rep, ex) {
  const s = new Set()
  for (const c of rep.checks) {
    if (!c.measured || !(c.pat ? !c.ok : false)) continue
    const b = CHECK_BONES[c.id] ?? (['depth', 'lockout', 'top', 'bottom', 'extend', 'height', 'cap', 'dip', 'knee', 'sym'].includes(c.id) ? [[ex.joint[0], ex.joint[1]], [ex.joint[1], ex.joint[2]]] : [])
    for (const [a, z] of b) s.add(`${a}-${z}`)
  }
  return s
}

function renderPhoto(rep) {
  const ex = S.sess.ex, side = S.sess.side
  const key = rep?.key
  let base, F, k
  if (key) { base = key.canvas; F = key.F; k = key.scale }
  else { base = $('cv'); F = null; k = 1 }
  const u0 = U(base.width, base.height)
  const lines = rep && F ? rep.checks.filter((x) => !x.diagOff).map((x) => ({ col: !x.measured ? '#aeb9be' : x.pat && !x.ok ? '#ff6a5e' : !x.pat && x.inside === false ? AMBER : '#fff', t: `${!x.measured ? '–' : x.pat ? (x.ok ? '✓' : '✗') : x.inside === false ? '↔' : '•'} ${x.label}: ${x.txt}${!x.pat && x.inside === false ? `  · seu padrão ${x.patTxt}` : ''}` })) : []
  const lh = 21 * u0
  const foot = rep && F ? lines.length * lh + 70 * u0 : 0
  const c = document.createElement('canvas')
  c.width = base.width; c.height = base.height + foot
  const ctx = c.getContext('2d')
  ctx.drawImage(base, 0, 0)
  if (!rep || !F) return c // quadro atual já anotado
  const u = u0
  if (F.lm) skeleton(ctx, F, failedBones(rep, ex), k)
  dotted(ctx, rep.path, YEL, u, k)
  marker(ctx, rep.kpStart, 1, u, k); marker(ctx, rep.kpExt, 2, u, k); marker(ctx, rep.kpEnd, 3, u, k)
  // ângulos medidos
  const sides = S.diag ? [] : ex.sig && !ex.umLado ? [0] : side === 'both' ? [0, 1] : [side] // na diagonal o ângulo da articulação não vale
  for (const s of sides) {
    const a = ex.sig ? E.signal(F, ex, ex.umLado ? s : 'both') : E.jointAngle(F, ex.joint, s), vx = ex.sig && !ex.umLado ? E.mid(F, 'shoulder', 'both') : E.pt(F, ex.joint[1], s)
    if (a != null && vx) tag(ctx, `${jointName(ex.joint[1])} ${Math.round(a)}°`, vx.x * k + 14 * u, vx.y * k - 8 * u, u, '#fff', 'rgba(15,110,122,.92)', 15)
  }
  if (S.diag) { /* sem ângulo do tronco na diagonal */ } else if (ex.view === 'lateral') {
    const lean = E.trunkLean(F, side, true), hp = E.mid(F, 'hip', side), sh = E.mid(F, 'shoulder', side)
    if (lean != null && hp && sh) {
      ctx.save(); ctx.setLineDash([6 * u, 6 * u]); ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 2 * u
      ctx.beginPath(); ctx.moveTo(hp.x * k, hp.y * k); ctx.lineTo(hp.x * k, (hp.y - E.dist(hp, sh)) * k); ctx.stroke(); ctx.restore()
      tag(ctx, `tronco ${Math.round(Math.abs(lean))}°`, hp.x * k + 14 * u, hp.y * k + 22 * u, u, '#fff', 'rgba(0,0,0,.7)', 14)
    }
  } else {
    const sym = rep.checks.find((x) => x.id === 'sym')
    if (sym?.measured) tag(ctx, `diferença E/D ${sym.txt}`, 16 * u, base.height * 0.5, u, sym.inside === false ? AMBER : '#fff', 'rgba(0,0,0,.7)', 14)
  }
  // nota
  const bw = 120 * u, bx = c.width - bw - 12 * u, by = 12 * u
  ctx.fillStyle = 'rgba(8,12,14,.8)'; roundRect(ctx, bx, by, bw, 78 * u, 14 * u); ctx.fill()
  ctx.fillStyle = rep.score == null ? '#fff' : rep.within === rep.measuredN ? TEAL : AMBER; ctx.font = `800 ${34 * u}px system-ui,sans-serif`; ctx.textAlign = 'center'
  ctx.fillText(rep.score == null ? '—' : `${rep.within}/${rep.measuredN}`, bx + bw / 2, by + 46 * u)
  ctx.fillStyle = '#c9d2d6'; ctx.font = `600 ${11 * u}px system-ui,sans-serif`; ctx.fillText(`no padrão · rep ${rep.n}`, bx + bw / 2, by + 68 * u)
  ctx.textAlign = 'left'
  // faixa de baixo: dados e checagens (fora da imagem, não cobre o corpo)
  const y0 = base.height
  ctx.fillStyle = '#0b1416'; ctx.fillRect(0, y0, c.width, foot)
  const meta = [ex.name, $('student').value.trim(), new Date().toLocaleDateString('pt-BR'), num('load') ? `${n1(num('load'))} kg` : ''].filter(Boolean).join(' · ')
  ctx.fillStyle = '#fff'; ctx.font = `700 ${15 * u}px system-ui,sans-serif`; ctx.fillText(meta, 16 * u, y0 + 26 * u)
  ctx.font = `600 ${13 * u}px system-ui,sans-serif`
  lines.forEach((l, i) => { ctx.fillStyle = l.col; ctx.fillText(l.t, 16 * u, y0 + 50 * u + i * lh) })
  ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.font = `500 ${11 * u}px system-ui,sans-serif`
  ctx.fillText('1 início · 2 ponto extremo · 3 fim · linha pontilhada = trajetória · medidas estimadas por vídeo', 16 * u, y0 + foot - 12 * u)
  return c
}

async function showPhoto(rep) {
  if (rep?.key) rep.key.canvas = await abreFoto(rep.key)
  const c = renderPhoto(rep)
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92))
  if (!blob) return toast('Não foi possível gerar a foto.')
  S.lastPhoto = blob
  const url = URL.createObjectURL(blob)
  const name = `tecnica-${S.ex.id}${rep ? `-rep${rep.n}` : ''}.jpg`
  const file = new File([blob], name, { type: 'image/jpeg' })
  const canShare = !!navigator.canShare?.({ files: [file] })
  openSheet(`<img src="${url}" alt="Foto anotada">
    <div class="actions"><button id="pDl" class="primary">Baixar foto</button><button id="pSh" ${canShare ? '' : 'disabled'}>Compartilhar</button><button id="pX">Fechar</button></div>
    ${canShare ? '' : '<p class="note">Este navegador não compartilha arquivos direto: baixe a foto e envie pelo WhatsApp.</p>'}`, (el) => {
    el.querySelector('#pDl').onclick = () => download(blob, name)
    el.querySelector('#pSh').onclick = async () => { try { await navigator.share({ files: [file], title: 'Análise de técnica' }) } catch (e) { if (e?.name !== 'AbortError') toast('Compartilhamento recusado: use Baixar foto.') } }
    el.querySelector('#pX').onclick = () => { closeSheet(); URL.revokeObjectURL(url) }
  })
}

function snap() {
  const sess = S.sess
  if (!sess) return
  const rep = sess.reps.at(-1) ?? null
  if (!rep) toast('Ainda sem repetição completa: foto do quadro atual.')
  showPhoto(rep)
}

// ───────────────────────── gravação do vídeo anotado
function startRecording() {
  S.chunks = []; S.recBlob = null; S.rec = null; S.recNote = ''
  const cv = $('cv')
  if (!cv.captureStream || typeof MediaRecorder === 'undefined') { S.recNote = 'Este navegador não grava o vídeo anotado: use a foto anotada ou a gravação de tela do celular.'; return }
  try {
    const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported?.(t)) || ''
    const rec = new MediaRecorder(cv.captureStream(30), type ? { mimeType: type, videoBitsPerSecond: 4_000_000 } : undefined)
    rec.ondataavailable = (e) => { if (e.data?.size) S.chunks.push(e.data) }
    rec.onstop = () => { S.recBlob = S.chunks.length ? new Blob(S.chunks, { type: (rec.mimeType || type || 'video/webm').split(';')[0] }) : null; S.onRecStop?.() }
    rec.start(1000)
    S.recT0 = performance.now() / 1000
    S.rec = rec
    S.recType = type
  } catch {
    S.recNote = 'A gravação do vídeo anotado falhou neste navegador: use a foto anotada ou a gravação de tela do celular.'
  }
}
function stopRecording() {
  return new Promise((res) => {
    if (!S.rec || S.rec.state === 'inactive') return res()
    S.onRecStop = res
    try { S.rec.stop() } catch { res() }
  })
}

// ───────────────────────── guias sobre o vídeo (trajetória e correção simulada), compartilhadas por revisão e exportação
const sub = (arr, n) => (arr.length <= n ? arr : Array.from({ length: n }, (_, i) => arr[Math.round((i * (arr.length - 1)) / (n - 1))]))
function packRep(r, off) {
  const o = off ?? 0
  return {
    t0: Math.max(0, r.t0 - o), t1: Math.max(0, r.t1 - o), bad: !!r.lineFails?.length,
    path: sub(r.path || [], 24).map((p) => [Math.round(p.x), Math.round(p.y)]),
    target: r.target ? sub(r.target, 30).map((p) => [+(Math.max(0, p.t - o)).toFixed(2), Math.round(p.x), Math.round(p.y), Math.round(p.ay)]) : null,
  }
}
/** Desenha as guias da repetição que está em andamento em t. k = escala do vídeo original para o canvas. */
function drawGuides(ctx, k, ox, oy, rows, t, opts, u) {
  const r = rows.find((x) => t >= x.t0 - 0.2 && t <= x.t1 + 0.8)
  if (!r) return
  const P = (x, y) => [ox + x * k, oy + y * k]
  if (opts.path && r.path?.length > 1) {
    ctx.save(); ctx.setLineDash([2 * u, 6 * u]); ctx.lineCap = 'round'; ctx.strokeStyle = YEL; ctx.lineWidth = 3 * u
    ctx.beginPath(); r.path.forEach(([x, y], i) => { const [a, b] = P(x, y); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b) }); ctx.stroke(); ctx.restore()
  }
  if (opts.target && r.target?.length > 3) {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    ctx.setLineDash([12 * u, 8 * u]); ctx.strokeStyle = r.bad ? '#ff4a3d' : '#3df06a'; ctx.lineWidth = 5 * u
    ctx.beginPath(); let first = true
    for (const [pt, x, , ay] of r.target) { if (pt > t) break; const [a, b] = P(x, ay); first ? ctx.moveTo(a, b) : ctx.lineTo(a, b); first = false }
    ctx.stroke(); ctx.restore()
  }
}

// ───────────────────────── encerrar e relatório
async function finish() {
  if (S.mode !== 'running') return
  keepAwake(false)
  S.mode = 'done'
  S.sess.flush()
  for (const r of S.sess.reps) guardaFotosDaRep(r)
  S.fila = null
  const v = $('vid')
  v.pause()
  await stopRecording()
  stopStream()
  cancelAnimationFrame(S.raf)
  const meta = { student: $('student').value.trim(), load: num('load'), heightCm: num('height'), bodyKg: num('body'), goal: $('goal').value || null }
  const sum = E.summarize(S.sess, meta)
  sum.id = `${Date.now()}`
  if (S.obliquo) sum.obliquo = true
  if (S.diag) sum.diag = true
  if (S.frente) sum.frente = true
  sum.vista = S.vista
  const off = S.source === 'camera' ? S.recT0 : null
  S.camOff = off
  sum.repRows = S.sess.reps.map((r) => ({
    n: r.n, score: r.score, ecc: r.ecc, con: r.conT, rom: r.rom, peakVel: r.peakVel,
    t0: off != null ? Math.max(0, r.t0 - off) : null, t1: off != null ? Math.max(0, r.t1 - off) : null,
    within: r.within, total: r.measuredN,
    varied: (r.metrics || []).filter((m) => !m.inside).map((m) => E.varyText(m)),
    lineFails: (r.lineFails || []).map((c) => `${c.label}: ${c.txt} (referência ${c.crit})`),
    guide: packRep(r, off),
  }))
  sum.vw = $('cv').width; sum.vh = $('cv').height
  S.entry = sum
  S.vidSaved = false
  if (S.recBlob && sum.reps > 0) {
    try { await vPut(sum.id, S.recBlob); S.vidSaved = true; sum.hasVideo = true; await vPrune() } catch { S.vidSaved = false; sum.hasVideo = false }
  }
  const h = history()
  if (sum.reps > 0) { h.push(sum); S.saved = saveHistory(h); sincronizaHistorico() } else S.saved = false
  renderReport()
  show('report')
}

/** Posição do aluno e da anilha no instante t, entre dois quadros lidos: o desenho não fica parado quando o celular pula quadros. */
function entre(a, b, t) {
  if (!b?.lm || !a.lm || b.t - a.t > 0.8 || t <= a.t) return a
  const k = Math.min(1, (t - a.t) / (b.t - a.t)), m = (p, q) => p + (q - p) * k, pt = (p, q) => (p && q ? { ...p, x: m(p.x, q.x), y: m(p.y, q.y) } : p)
  return { ...a, t, lm: a.lm.map((p, i) => ({ ...pt(p, b.lm[i]) })), peso: pt(a.peso, b.peso), pesos: a.pesos && b.pesos ? a.pesos.map((p, i) => pt(p, b.pesos[i])) : a.pesos, barra: a.barra && b.barra ? { ...pt(a.barra, b.barra), frente: m(a.barra.frente, b.barra.frente) } : a.barra }
}
/** Gera o vídeo anotado do vídeo enviado (reproduz em tempo normal sobre o canvas e grava), com guias opcionais fixas no vídeo. */
async function renderExport(opts) {
  keepAwake(true)
  const v = $('vid'), cv = $('cv'), ctx = cv.getContext('2d')
  const report = S.sess, sum = S.entry, W = v.videoWidth, H = v.videoHeight
  // o vídeo anotado cobre só a execução (sem andar até a barra nem soltar), dentro do corte feito
  const T0 = Math.max(S.trim?.a ?? 0, S.trecho?.a ?? 0), dur = Math.min(S.trim?.b ?? v.duration, S.trecho?.b ?? v.duration)
  const rows = report.reps.map((r) => packRep(r, 0))
  const fresh = new E.Session(S.ex, { side: S.sideUsed, heightCm: num('height'), diag: S.diag, frente: S.frente, braco: S.umBraco, ajuda: !!S.ajuda })
  S.cor = S.obliquo ? null : new Corretor(S.ex, { diag: S.diag, frente: S.frente, braco: S.umBraco, ajuda: !!S.ajuda, ignorar: (S.revisao || []).filter((x) => !x.keep) })
  if (S.cor) { S.cor.janelas = report.reps.map((r) => [r.t0, r.t1]); S.cor.forcar = trechosDaTabela(report.reps); S.cor.erradas = repsErradas(report.reps) }
  for (const F of S.calibFrames || []) fresh.calibrate(F)
  S.abort = false; S.auto = true; S.source = 'file'; S.mode = 'running'; S.flash = null; S.live = null; S.plumbBuf = []; S.sess = fresh; S.showPath = false
  cv.width = W; cv.height = H
  show('stage'); $('framing').hidden = false
  for (const id of ['start', 'flip', 'stop', 'snap']) $(id).hidden = true
  $('fTitle').textContent = `${S.ex.name} — gerando o vídeo anotado`
  $('fTips').innerHTML = '<li>Roda em tempo normal, sem pular. Se sair do app, continua de onde parou quando você voltar.</li>'
  v.muted = true; v.pause(); v.playbackRate = 1
  await seek(v, T0)
  ctx.drawImage(v, 0, 0, W, H)
  startRecording()
  S.recT0 = performance.now() / 1000
  const frames = S.frames
  let fi = 0, lastF = null
  // saiu do app no meio: pausa o vídeo e a gravação, e continua do mesmo ponto na volta
  const saiu = () => {
    if (document.visibilityState === 'hidden') { v.pause(); try { if (S.rec?.state === 'recording') S.rec.pause() } catch {} } else { keepAwake(true); try { if (S.rec?.state === 'paused') S.rec.resume() } catch {} v.play().catch(() => {}) }
  }
  document.addEventListener('visibilitychange', saiu)
  try {
    await v.play()
    await new Promise((done) => {
      const tick = () => {
        if (S.abort || v.ended || v.currentTime >= dur - 0.04) return done()
        const t = v.currentTime
        while (fi < frames.length && frames[fi].t <= t) { lastF = frames[fi++]; if (fresh.push(lastF).includes('rep')) onRep() }
        ctx.drawImage(v, 0, 0, W, H)
        if (lastF) draw(ctx, lastF, entre(lastF, frames[fi], t))
        if (performance.now() - (S.lpT || 0) > 250) { S.lpT = performance.now(); updatePanel(lastF) }
        uploadStage(`Gerando vídeo… ${Math.round(((t - T0) / Math.max(dur - T0, 0.1)) * 100)}%`, (t - T0) / Math.max(dur - T0, 0.1))
        requestAnimationFrame(tick)
      }
      tick()
    })
  } catch {}
  document.removeEventListener('visibilitychange', saiu)
  v.pause()
  await stopRecording()
  S.sess = report; S.mode = 'done'; S.auto = false
  keepAwake(false)
  if (S.abort || !S.recBlob) { renderReport(); show('report'); toast('Não foi possível gerar o vídeo neste navegador.'); return }
  sum.repRows = report.reps.map((r) => ({ ...sum.repRows.find((x) => x.n === r.n), t0: Math.max(0, r.t0), t1: Math.max(0, r.t1), guide: null }))
  sum.baked = { path: !!opts.path, target: !!opts.target }
  S.vidSaved = false
  try { await vPut(sum.id, S.recBlob); S.vidSaved = true; sum.hasVideo = true; await vPrune() } catch { sum.hasVideo = false }
  saveHistory(history().map((h) => (h.id === sum.id ? { ...h, hasVideo: sum.hasVideo, repRows: sum.repRows, baked: sum.baked, vw: W, vh: H } : h)))
  // salva sozinho no celular; no iPhone o download abre outra tela, então lá fica no histórico
  S.baixado = !IOS
  if (S.baixado) { download(S.recBlob, vname(sum.id, S.recBlob)); toast('Vídeo salvo no celular.') }
  renderReport(); show('report')
}

/** Player do vídeo anotado + uma ficha por repetição (toque para ir direto àquela repetição). */
function reviewHtml(rows, overlay = true) {
  const fl = E.fatigueLine(rows)
  const hasTarget = rows.some((r) => r.guide?.target)
  return `<div class="review">
    <div class="vw"><video id="rvVid" controls playsinline preload="auto"></video><canvas id="rvOv"></canvas></div>
    ${fl ? `<p class="note"><b>${esc(fl)}</b></p>` : ''}
    <div class="chips" id="rvChips">${rows.map((r) => `<button class="chip ${r.lineFails?.length ? 'line' : r.score == null ? '' : r.score >= 80 ? 'good' : 'bad'}" data-rep="${r.n}">Rep ${r.n}${r.lineFails?.length ? ' ✗' : r.varied?.length ? ' ↔' : ''}${r.total ? ` <b>${r.within}/${r.total}</b>` : ''}</button>`).join('')}</div>
    <div id="rvWhy" class="note">Toque numa repetição para ver só aquele trecho e o que errou.</div>
  </div>`
}
function bindReview(root, rows, blob, vw = 0, vh = 0) {
  const v = root.querySelector('#rvVid')
  const ov = root.querySelector('#rvOv'), opts = { path: false, target: false }
  const paint = () => {
    if (!ov) return
    const cw = v.clientWidth, ch = v.clientHeight
    if (ov.width !== cw || ov.height !== ch) { ov.width = cw; ov.height = ch }
    const ctx = ov.getContext('2d')
    ctx.clearRect(0, 0, cw, ch)
    if (!(opts.path || opts.target) || !vw || !vh) return
    const k = Math.min(cw / vw, ch / vh), ox = (cw - vw * k) / 2, oy = (ch - vh * k) / 2
    drawGuides(ctx, k, ox, oy, rows.map((r) => ({ ...r.guide })).filter((g) => g.t1 != null), v.currentTime, opts, Math.max(0.6, cw / 640))
  }
  const loopPaint = () => { paint(); if (!v.paused && !v.ended) requestAnimationFrame(loopPaint) }
  for (const ev of ['play', 'seeked', 'timeupdate', 'pause', 'loadeddata']) v.addEventListener(ev, () => { if (ev === 'play') loopPaint(); else paint() })
  const tog = (id, key, label) => { const b = root.querySelector(id); if (b) b.onclick = () => { opts[key] = !opts[key]; b.textContent = `${label}: ${opts[key] ? 'on' : 'off'}`; b.setAttribute('aria-pressed', String(opts[key])); paint() } }
  const url = URL.createObjectURL(blob)
  v.src = url
  // vídeos gravados pelo navegador (WebM) chegam sem duração: força o cálculo para o seek funcionar
  v.addEventListener('loadedmetadata', () => { if (v.duration === Infinity) { v.currentTime = 1e101; v.addEventListener('timeupdate', () => { v.currentTime = 0 }, { once: true }) } })
  let stopAt = null
  v.addEventListener('timeupdate', () => { if (stopAt != null && v.currentTime >= stopAt) { v.pause(); stopAt = null } })
  v.addEventListener('seeking', () => { if (stopAt != null && v.currentTime > stopAt + 0.3) stopAt = null })
  root.querySelectorAll('[data-rep]').forEach((b) => (b.onclick = () => {
    const r = rows.find((x) => x.n === +b.dataset.rep)
    if (!r) return
    root.querySelectorAll('.chip').forEach((c) => c.classList.toggle('sel', c === b))
    const lineHtml = r.lineFails?.length ? `<b style="color:#c0392b">Rep ${r.n} — fora do padrão do exercício:</b><ul>${r.lineFails.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''
    root.querySelector('#rvWhy').innerHTML = lineHtml + (r.score == null
      ? `<b>Rep ${r.n}:</b> usada para registrar o padrão do aluno (precisa de ${E.MIN_PATTERN} repetições).`
      : r.varied?.length
        ? `<b>Rep ${r.n} — ${r.within} de ${r.total} métricas no padrão do aluno. Variou:</b><ul>${r.varied.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
        : `<b>Rep ${r.n} — ${r.within} de ${r.total}:</b> toda a execução dentro do padrão do aluno.`)
    if (r.t0 != null) { stopAt = r.t1 + 0.5; v.currentTime = Math.max(0, r.t0 - 0.5); v.play().catch(() => {}) }
  }))
  return url
}
async function shareVideo(blob, name) {
  const file = new File([blob], name, { type: blob.type || 'video/mp4' })
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Análise de técnica' }) } catch (e) { if (e?.name !== 'AbortError') toast('Compartilhamento recusado: use Baixar.') } }
  else { download(blob, name); toast('Este navegador não compartilha vídeo direto: baixei o arquivo para você enviar.') }
}
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const vname = (id, blob) => `tecnica-${id}.${(blob.type || '').includes('mp4') ? 'mp4' : 'webm'}`

async function reviewSaved(x) {
  let blob = null
  try { blob = await vGet(x.id) } catch {}
  if (!blob) { toast('Vídeo não está mais neste aparelho.'); return }
  openSheet(`<h2 style="margin-top:0">${esc(x.exerciseName)} · ${esc(x.student || 'sem nome')}</h2><p class="note">${esc(new Date(x.date).toLocaleDateString('pt-BR'))}${x.load ? ` · ${esc(n1(x.load))} kg` : ''} · ${x.avgScore != null ? `${x.avgScore}% das métricas no padrão` : ''}</p>
    ${reviewHtml(x.repRows || [])}
    <div class="actions"><button id="svSh" class="primary">Compartilhar vídeo</button><button id="svDl">Baixar</button><button id="svDel" class="danger">Apagar vídeo</button><button id="svX">Fechar</button></div>`, (el) => {
    const url = bindReview(el, x.repRows || [], blob, x.vw, x.vh)
    const close = () => { URL.revokeObjectURL(url); closeSheet() }
    el.querySelector('#svSh').onclick = () => shareVideo(blob, vname(x.id, blob))
    el.querySelector('#svDl').onclick = () => download(blob, vname(x.id, blob))
    el.querySelector('#svDel').onclick = async () => { try { await vDel(x.id) } catch {} saveHistory(history().map((h) => (h.id === x.id ? { ...h, hasVideo: false } : h))); close(); renderHistory() }
    el.querySelector('#svX').onclick = close
  })
}

function renderReport(cmpDays = null) {
  const sum = S.entry, sess = S.sess, ex = sess.ex, reps = sess.reps
  if (sum.obliquo) return renderObliquo(sum, sess, ex, reps)
  const hist = history().filter((h) => !h.obliquo && (h.vista ?? 'lado') === (sum.vista ?? 'lado')) // compara só com o mesmo ângulo de câmera
  // só erros dentro das repetições contadas (a tabela só mede essas)
  const fz = trechosDaTabela(reps), msgOf = (id) => BANK[ex.id]?.erros.find((e) => e.id === id)?.msg ?? id
  const corLog = [
    ...(S.cor?.log ?? []).filter((l) => !fz[l.id] && reps.some((r) => l.t0 >= r.t0 - 0.3 && l.t0 <= r.t1 + 0.3)),
    ...Object.entries(fz).flatMap(([id, ws]) => ws.map(([a]) => ({ id, msg: msgOf(id), t0: a }))),
  ].sort((a, b) => a.t0 - b.t0)
  const prev = E.findPrevious(hist, sum, cmpDays)
  const prev30 = E.findPrevious(hist, sum, 30)
  const cmp = prev ? E.compare(prev, sum) : null
  S.cmp = cmp
  const desc = (r) => (ex.conDir > 0 ? r.ecc : r.conT), asc = (r) => (ex.conDir > 0 ? r.conT : r.ecc)
  const cell = (c) => `<td class="${!c.measured ? 'nm' : c.pat && !c.ok ? 'bad' : !c.pat && c.inside === false ? 'var' : ''}">${!c.measured ? '' : `${c.pat && !c.ok ? '✗ ' : !c.pat && c.inside === false ? '↔ ' : ''}${esc(c.txt)}`}</td>`
  const flLine = E.fatigueLine(sum.repRows)
  const typical = sum.stats.filter((p) => p.median != null)
  const headline = [sum.student, new Date(sum.date).toLocaleDateString('pt-BR'), sum.load ? `${n1(sum.load)} kg` : null].filter(Boolean).map(esc).join(' · ')
  // só entra na tela o que foi medido
  const fora = (id) => !reps.some((r) => r.checks.find((c) => c.id === id)?.measured)
  const tips = dicas(reps, sum.frente || sum.diag ? { ...ex, romDeg: false } : ex, descartado, (BANK[ex.id]?.erros ?? []).map((e) => e.id))
  const shownChecks = ex.checks.filter((k) => !fora(k.id))
  const vAvg = sum.avgPeakVel != null ? `${n1(sum.avgPeakVel, 2)} m/s` : sum.calibrated ? '—' : 'sem calibração'
  $('report').innerHTML = `
  <h1>${esc(ex.name)}</h1><p class="note">${headline}</p>
  ${tips.length ? `<h2>Dicas para você</h2><ul>${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
  ${S.source === 'file' && !S.recBlob && (reps.length || S.revisao?.length) ? `<h2>Vídeo para o aluno</h2><p class="note">Gera o vídeo só com a correção (segmento vermelho e uma frase), em tempo normal, ${esc(n1(document.getElementById('vid').duration || 0, 0))} s.</p>
  <div class="actions"><button id="exGen" class="primary">Gerar vídeo anotado</button><button id="rImg">Imagem do relatório</button></div>` : ''}
  ${S.recBlob && reps.length ? `<h2>Vídeo da série</h2>${reviewHtml(sum.repRows, !sum.baked)}<div class="actions"><button id="rvSh" class="primary">Compartilhar vídeo</button><button id="rvDl">Baixar vídeo</button><button id="rImg">Imagem do relatório</button></div>${S.vidSaved ? '<p class="note">' + (S.source === 'file' && S.baixado ? 'Já foi para os downloads do celular. ' : '') + 'Vídeo salvo neste aparelho: fica no histórico em "Rever vídeo".</p>' : '<p class="note">Não foi possível guardar o vídeo no aparelho (sem espaço ou armazenamento bloqueado): baixe agora.</p>'}` : ''}
  ${!reps.length ? `<div class="warn"><b>Nenhuma repetição completa contada.</b>Confira o enquadramento (corpo inteiro, ângulo indicado) e se o movimento passou dos limiares do exercício.${S.source === 'camera' && S.recBlob ? '<div class="actions" style="margin-top:10px"><button id="rawDl">Baixar a gravação</button></div>' : ''}</div>` : ''}
  <div class="kpis">
    <div><span>Repetições</span><b>${sum.reps}</b></div>
    ${sum.line?.length ? `<div><span>Movimento no padrão do exercício</span><b>${sum.reps - (sum.lineRepsOut?.length || 0)} de ${sum.reps}</b></div>` : ''}
    <div><span>Métricas no padrão do aluno</span><b>${sum.avgScore != null ? `${sum.avgScore}%` : '—'}</b></div>
    <div><span>Descida média</span><b>${n1(reps.length ? E.MEAN(reps.map(desc)) : null)} s</b></div>
    <div><span>Subida média</span><b>${n1(reps.length ? E.MEAN(reps.map(asc)) : null)} s</b></div>
    ${sum.diag || sum.frente || ex.romDeg === false || S.ajuda ? '' : `<div><span>Amplitude média</span><b>${n1(sum.avgRom, 0)}°</b></div>`}
    <div><span>Velocidade de pico</span><b style="font-size:17px">${vAvg}</b></div>
  </div>
  ${S.source === 'file' && S.revisao?.some((l) => l.keep) ? `<h2>Imagem para o aluno</h2><p class="note">Uma página com o quadro de cada erro mantido na revisão, o segmento vermelho e a frase de correção.</p><div class="actions"><button id="imgGen" class="primary">Gerar imagem para o aluno</button></div>` : ''}
  ${S.source === 'file' && reps.length ? `<h2>Página do aluno</h2><p class="note">Tabela por repetição (✓ certa, ! ajustar), até 3 ajustes e o que está certo. Sem números.</p><div class="actions"><button id="pgGen">Gerar página do aluno</button></div>` : ''}

  <p class="note">${[
    sum.partials ? `${sum.partials} repetição(ões) incompleta(s) não contada(s).` : '',
    sum.invalidPct > 0.05 ? `${Math.round(sum.invalidPct * 100)}% dos quadros ficaram fora das métricas (ponto principal escondido).` : '',
    !reps.length ? '' : sum.calibrated ? 'Centímetros e velocidade estimados pela altura informada (aprox. ±10%).' : 'Sem altura informada: só ângulos e proporções, sem cm nem m/s.',
    S.saved ? 'Análise salva neste aparelho.' : reps.length ? 'Não foi possível salvar no aparelho (armazenamento bloqueado).' : '',
  ].filter(Boolean).join(' ')}</p>

  ${S.revisao?.length ? `<h2>Revisão do treinador</h2><p class="note">${S.trecho ? `Execução detectada: ${mmss(S.trecho.a)} a ${mmss(S.trecho.b)}. ` : ''}Onde começou cada falha. Desmarque o que não é erro: só o que ficar marcado entra no vídeo anotado.</p>
  ${S.revisao.map((l, i) => `<div class="rv"><label><input type="checkbox" data-rv="${i}" ${l.keep ? 'checked' : ''}> <b>${esc(l.msg.replace(/\.$/, ''))}</b> · ${mmss(l.t0)}</label> <button data-rvv="${i}">Ver</button></div>`).join('')}` : ''}

  ${reps.length ? `<h2>Amplitude por repetição</h2><p class="note">${reps.map((r) => `${r.n}ª: <b class="${r.complete === false ? 'bad' : ''}">${r.complete === false ? 'incompleta' : 'completa'}</b>`).join(' · ')}</p>` : ''}

  ${reps.length && sum.line?.length ? `<h2>Padrão do exercício (movimento)</h2>
  <div class="scroll"><table><thead><tr><th>Medida</th><th>Linha do exercício</th><th>Reps fora</th></tr></thead>
  <tbody>${sum.line.filter((l) => !fora(l.id)).map((l) => `<tr><td>${esc(l.label)}</td><td>${esc(l.crit)}</td><td class="${l.fail ? 'bad' : ''}">${l.fail ? `reps ${l.failReps.join(', ')}: ${esc(l.worst)}` : 'nenhuma'}</td></tr>`).join('')}</tbody></table></div>
  <p class="note">${esc(ex.lineNote || '')} Fora da linha = outro movimento, não estilo do aluno. A contagem continua incluindo essas repetições.</p>` : reps.length ? '<p class="note">Este exercício ainda não tem linha de padrão definida: o app só compara com o padrão do próprio aluno.</p>' : ''}

  ${reps.length < E.MIN_PATTERN ? `<div class="warn"><b>Poucas repetições para definir o padrão.</b>O app compara cada repetição com o valor típico do próprio aluno e precisa de pelo menos ${E.MIN_PATTERN}. Abaixo estão só os valores medidos.</div>` : `
  ${flLine ? `<p class="cue" style="font-size:18px">${esc(flLine)}</p>` : ''}
  ${sum.bestRep ? `<h2>Melhor execução</h2><p>Repetição <b>${sum.bestRep}</b>: ${esc(sum.bestText)}. É a mais próxima do padrão deste aluno nesta série, não um modelo universal.</p>` : ''}

  <h2>Padrão do aluno nesta série</h2>
  <div class="scroll"><table><thead><tr><th>Métrica</th><th>Valor típico</th><th>Variou entre</th><th>Saíram do padrão</th></tr></thead>
  <tbody>${typical.map((p) => `<tr><td>${esc(p.label)}</td><td><b>${esc(p.medianTxt)}</b></td><td>${esc(p.min)} a ${esc(p.max)}</td><td>${p.outReps.length ? `reps ${p.outReps.join(', ')}` : '—'}</td></tr>`).join('')}</tbody></table></div>
  <p class="note">Valor típico = mediana das repetições. Uma repetição sai do padrão quando passa da variação natural do aluno (no mínimo 6°, 0,35 s ou 6 pontos percentuais, ou 10% do valor típico).</p>

  ${reps.length >= 6 ? `<h2>Do começo ao fim da série</h2>${sum.trend.length ? `<ul>${sum.trend.map((t) => `<li><b>${esc(t.label)}</b>: ${esc(t.from)} → ${esc(t.to)}</li>`).join('')}</ul><p class="note">Mudanças maiores que a variação natural, comparando o primeiro e o último terço da série. Compatível com fadiga ou perda de controle; a câmera não mede força.</p>` : '<p class="note">Nenhuma métrica mudou além da variação natural do começo ao fim da série.</p>'}` : ''}

  ${reps.some((r) => r.metrics?.some((m) => !m.inside)) ? `<h2>Onde variou, repetição a repetição</h2><ul>${reps.filter((r) => r.metrics?.some((m) => !m.inside)).map((r) => `<li><b>Rep ${r.n}</b>: ${r.metrics.filter((m) => !m.inside).map((m) => esc(E.varyText(m))).join('; ')}</li>`).join('')}</ul>` : ''}`}

  ${reps.length ? `<h2>Repetição a repetição</h2><div class="scroll"><table>
    <thead><tr><th>Rep</th><th>Descida</th><th>Subida</th>${sum.diag || sum.frente || ex.romDeg === false || S.ajuda ? '' : '<th>Amplitude</th>'}<th>Vel. pico</th>${shownChecks.map((k) => `<th>${esc(k.label)}</th>`).join('')}<th>No padrão</th><th>Foto</th></tr></thead>
    <tbody>${reps.map((r) => `<tr><td>${r.n}</td><td>${n1(desc(r))} s</td><td>${n1(asc(r))} s</td>${sum.diag || sum.frente || ex.romDeg === false || S.ajuda ? '' : `<td>${n1(r.rom, 0)}°</td>`}<td>${r.peakVel != null ? `${n1(r.peakVel, 2)} m/s` : '—'}</td>${shownChecks.map((k) => cell(r.checks.find((c) => c.id === k.id))).join('')}<td><b>${r.score == null ? '—' : `${r.within}/${r.measuredN}`}</b></td><td><button data-photo="${r.n}">Ver</button></td></tr>`).join('')}</tbody>
  </table></div><p class="note">↔ marca o valor que saiu do padrão do próprio aluno.</p>` : ''}

  <details class="card"><summary>Referências gerais</summary>
    <div class="scroll"><table><thead><tr><th>Medida</th><th>Referência</th></tr></thead>
    <tbody>${ex.checks.filter((k) => !k.soFrente || sum.frente).map((k) => `<tr><td>${esc(k.label)}</td><td>${esc(k.crit)}</td></tr>`).join('')}</tbody></table></div>
    ${ex.note ? `<p class="note">${esc(ex.note)}</p>` : ''}
    <p class="note">Valores da literatura ou de convenção de treino, só como referência. Proporções (fêmur, tronco) e mobilidade (principalmente de tornozelo) mudam a inclinação do tronco, a posição do quadril e a profundidade: no agachamento, a mobilidade de dorsiflexão explicou 45% da variação na inclinação do tronco, e as proporções dos segmentos acrescentaram cerca de 15% (Fuglsang et al., 2017). Por isso o app compara cada repetição com o padrão do próprio aluno.</p>
  </details>

  <h2>Comparação</h2>
  ${cmp ? `<p class="note">Comparando com ${esc(new Date(prev.date).toLocaleDateString('pt-BR'))}${prev.load ? ` (${n1(prev.load)} kg)` : ''}.</p>
  <div class="scroll"><table><thead><tr><th>Métrica</th><th>Antes</th><th>Agora</th><th>Diferença</th><th>Resultado</th></tr></thead>
  <tbody>${cmp.map((r) => `<tr><td>${esc(r.label)}</td><td>${esc(r.a)}</td><td>${esc(r.b)}</td><td>${esc(r.diff)}</td><td class="st-${r.status}">${esc(r.status)}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="note">Sem análise anterior de ${esc(ex.name)} para ${esc(sum.student || 'este aluno (sem nome)')} neste aparelho.</p>`}
  <div class="actions">
    ${prev30 && cmpDays !== 30 ? '<button id="cmp30">Comparar com ~30 dias atrás</button>' : ''}
    ${cmpDays === 30 ? '<button id="cmpLast">Comparar com a anterior</button>' : ''}
  </div>

  <h2>Exportar</h2>
  <div class="actions">
    <button id="rTxt" class="primary">Copiar resumo (WhatsApp)</button>
    <button id="rCsv">Baixar CSV das repetições</button>
    <button id="rPhoto">Foto anotada</button>
    <button id="rNew">Nova série</button>
  </div>
  ${S.recBlob && reps.length ? '' : `<p class="note">${esc(S.recNote || 'Vídeo anotado indisponível nesta série.')}</p>`}
  <p class="note">A câmera mede geometria e tempo do movimento, não força nem ativação muscular.</p>`

  const R = $('report')
  R.querySelectorAll('[data-photo]').forEach((b) => (b.onclick = () => showPhoto(reps.find((r) => r.n === +b.dataset.photo))))
  const bestR = reps.find((r) => r.n === sum.bestRep) ?? reps[0]
  $('rPhoto').onclick = () => (bestR ? showPhoto(bestR) : toast('Sem repetição para fotografar.'))
  $('rTxt').onclick = () => copy(E.summaryText(sum, reps))
  $('rCsv').onclick = () => download(new Blob(['\ufeff' + E.csv(reps, ex)], { type: 'text/csv' }), `tecnica-${ex.id}-${sum.date.slice(0, 10)}.csv`)
  if (S.recBlob && reps.length) {
    if (S.rvUrl) URL.revokeObjectURL(S.rvUrl)
    S.rvUrl = bindReview(R, sum.repRows, S.recBlob, sum.vw, sum.vh)
    $('rvSh').onclick = () => shareVideo(S.recBlob, vname(sum.id, S.recBlob))
    $('rvDl').onclick = () => download(S.recBlob, vname(sum.id, S.recBlob))
  }
  document.querySelectorAll('[data-rv]').forEach((c) => { c.onchange = () => { S.revisao[+c.dataset.rv].keep = c.checked; if (S.recBlob) { S.recBlob = null; S.entry && (S.entry.baked = false); toast('Revisão mudou: gere o vídeo de novo.'); renderReport() } } })
  document.querySelectorAll('[data-rvv]').forEach((b) => { b.onclick = () => verErro(+b.dataset.rvv) })
  if ($('imgGen')) $('imgGen').onclick = () => imagemAluno(sum)
  if ($('pgGen')) $('pgGen').onclick = () => paginaAluno()
  if ($('exGen')) $('exGen').onclick = () => renderExport({ path: false, target: false })
  if ($('rImg')) $('rImg').onclick = () => showReportImage()
  // sem repetição contada a gravação não vai para o histórico: dá para baixar e analisar depois em "Enviar vídeo"
  if ($('rawDl')) $('rawDl').onclick = () => download(S.recBlob, `gravacao-${S.ex.id}.${(S.recBlob.type || '').includes('mp4') ? 'mp4' : 'webm'}`)
  $('rNew').onclick = () => { renderHistory(); show('setup') }
  if ($('cmp30')) $('cmp30').onclick = () => renderReport(30)
  if ($('cmpLast')) $('cmpLast').onclick = () => renderReport(null)
}

/** Erros que a tabela mediu num trecho (ex.: quadril antes do ombro, do fundo à metade da subida): { idDoErro: [[t0, t1], …] } só nas repetições reprovadas.
 *  Assim o vídeo anotado e "Onde começou a falha" mostram exatamente o que a tabela acusa. */
function trechosDaTabela(reps) {
  const ids = new Set((BANK[S.ex.id]?.erros ?? []).map((e) => e.id)), out = {}
  for (const r of reps) for (const c of r.checks) {
    if (!ids.has(c.id) || !c.pat || !c.measured || !c.win) continue
    out[c.id] ??= []
    if (!c.ok) out[c.id].push(c.win)
  }
  return out
}

/** Relatório do vídeo de trás ou na diagonal: só repetições e tempos (os ângulos sairiam distorcidos). */
function renderObliquo(sum, sess, ex, reps) {
  const desc = (r) => (ex.conDir > 0 ? r.ecc : r.conT), asc = (r) => (ex.conDir > 0 ? r.conT : r.ecc)
  const headline = [sum.student, new Date(sum.date).toLocaleDateString('pt-BR'), sum.load ? `${n1(sum.load)} kg` : null].filter(Boolean).map(esc).join(' · ')
  $('report').innerHTML = `
  <h1>${esc(ex.name)}</h1><p class="note">${headline}</p>
  <div class="warn" style="margin-bottom:12px"><b>Vídeo ${sum.vista === 'diagonal' ? 'na diagonal' : 'de frente ou de costas'}: só repetições e tempos.</b>Nesse ângulo os ângulos do corpo saem distorcidos, então o app não corrige a técnica deste exercício. Para corrigir a técnica, grave assim: ${esc(ex.tip.angle)}, a ${esc(ex.tip.dist)}.</div>
  ${!reps.length ? `<div class="warn"><b>Nenhuma repetição completa contada.</b>Confira o enquadramento (corpo inteiro) e o ângulo indicado.${S.source === 'camera' && S.recBlob ? '<div class="actions" style="margin-top:10px"><button id="rawDl">Baixar a gravação</button></div>' : ''}</div>` : ''}
  <div class="kpis">
    <div><span>Repetições</span><b>${sum.reps}</b></div>
    <div><span>Descida média</span><b>${n1(reps.length ? E.MEAN(reps.map(desc)) : null)} s</b></div>
    <div><span>Subida média</span><b>${n1(reps.length ? E.MEAN(reps.map(asc)) : null)} s</b></div>
  </div>
  ${reps.length ? `<h2>Repetição a repetição</h2>
  <div class="scroll"><table><thead><tr><th>Rep</th><th>Descida</th><th>Subida</th></tr></thead>
  <tbody>${reps.map((r) => `<tr><td>${r.n}</td><td>${n1(desc(r))} s</td><td>${n1(asc(r))} s</td></tr>`).join('')}</tbody></table></div>` : ''}
  <p class="note">${S.saved ? 'Análise salva neste aparelho (fica fora das comparações de técnica).' : ''}</p>
  <div class="actions"><button id="rNew" class="primary">Nova série</button></div>`
  $('rNew').onclick = () => { renderHistory(); show('setup') }
  if ($('rawDl')) $('rawDl').onclick = () => download(S.recBlob, `gravacao-${S.ex.id}.${(S.recBlob.type || '').includes('mp4') ? 'mp4' : 'webm'}`)
}

// ───────────────────────── imagem do relatório (para o aluno, sem PDF)
const IMG = { bg: '#F5F6F7', ink: '#14181D', sub: '#454d52', mute: '#6b7479', card: '#fff', red: '#D63B2F', teal: '#0D6E68', amb: '#C77700' }
let logoImg = null
const loadLogo = () => (logoImg ??= new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = '../pwa-192.png' }))
const nomeCurto = (n) => { const p = String(n || '').trim().split(/\s+/).filter(Boolean); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0].toUpperCase()}.` : p[0] || '' }
function linhas(ctx, txt, w) {
  const out = []; let cur = ''
  for (const wd of String(txt).split(/\s+/)) { const t = cur ? `${cur} ${wd}` : wd; if (ctx.measureText(t).width > w && cur) { out.push(cur); cur = wd } else cur = t }
  if (cur) out.push(cur)
  return out
}
/** Erro principal da série: checagem da linha do exercício que mais falhou (empate: maior peso). */
/** Erro que o treinador descartou por inteiro na revisão (todas as ocorrências desmarcadas). */
const MESMO_ERRO = { together: ['hipfirst'], hipfirst: ['together'] } // o mesmo erro tem id diferente na tabela e na correção ao vivo
function descartado(id) { const ids = [id, ...(MESMO_ERRO[id] ?? [])], l = (S.revisao ?? []).filter((x) => ids.includes(x.id)); return l.length > 0 && l.every((x) => !x.keep) }
function erroPrincipal(reps, ex, sum) {
  const fora = (k) => (sum.lateral && k.frontalOnly) || (sum.diag && !k.diag)
  // o que o treinador descartou na revisão não entra
  let best = null
  for (const k of ex.checks) {
    if (!k.pat || fora(k) || descartado(k.id)) continue
    const falhas = reps.filter((r) => { const c = r.checks.find((x) => x.id === k.id); return c?.measured && !c.ok })
    if (falhas.length && (!best || falhas.length > best.falhas.length || (falhas.length === best.falhas.length && k.weight > best.k.weight))) best = { k, falhas }
  }
  return best
}
/** Quadro do momento do erro (vídeo enviado: busca o instante no vídeo; câmera: quadro-chave da repetição). */
async function quadroDoErro(rep, id) {
  const c0 = rep?.checks.find((x) => x.id === id), v = $('vid')
  const t = c0?.win ? (c0.win[0] + c0.win[1]) / 2 : null
  if (S.source === 'file' && t != null && v.videoWidth && S.frames?.length) {
    await seek(v, t)
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d').drawImage(v, 0, 0)
    let F = S.frames[0]
    for (const x of S.frames) if (x.lm && Math.abs(x.t - t) < Math.abs(F.t - t)) F = x
    return { canvas: c, F, k: 1 }
  }
  return rep?.key ? { canvas: await abreFoto(rep.key), F: rep.key.F, k: rep.key.scale } : null
}
/** Cores de cada segmento nos instantes pedidos: as mesmas do vídeo anotado (corrige de novo a série até cada quadro). */
function coresEm(ts) {
  if (S.obliquo || !S.frames?.length) return ts.map(() => null)
  const reps = S.sess.reps, op = { diag: S.diag, frente: S.frente, braco: S.umBraco, ajuda: !!S.ajuda }
  const sess = new E.Session(S.ex, { side: S.sideUsed, heightCm: num('height'), ...op })
  const cor = new Corretor(S.ex, { ...op, ignorar: (S.revisao || []).filter((x) => !x.keep) })
  cor.janelas = reps.map((r) => [r.t0, r.t1]); cor.forcar = trechosDaTabela(reps); cor.erradas = repsErradas(reps)
  for (const F of S.calibFrames || []) sess.calibrate(F)
  const out = ts.map(() => null)
  for (const F of S.frames) {
    sess.push(F)
    const est = cor.push(F, sess)
    ts.forEach((t, i) => { if (F.lm && !F.oculto && (!out[i] || Math.abs(F.t - t) < Math.abs(out[i].F.t - t))) out[i] = { F, cores: { ...est.cores }, bad: new Set(est.ativos.flatMap((e) => e.seg.map(([a, b]) => `${a}-${b}`))) } })
  }
  return out
}
const repsErradas = (reps) => reps.filter((r) => r.semSaida || r.lineFails?.length || (S.revisao ?? []).some((l) => l.keep && l.t0 <= r.t1 && l.t1 >= r.t0)).map((r) => [r.t0 - 1.5, r.t1])
/** Quadros das fases com o traço, todos com o mesmo recorte (dá para ver o corpo subir e descer). */
async function fotosDasFases(f, ar, rep) {
  const v = $('vid'), vivo = S.source === 'camera' ? rep?.fotos : null
  if (!f || (!vivo && (S.source !== 'file' || !v.videoWidth))) return null
  const est = vivo ? vivo.map((q) => ({ ...q, q, cores: { ...q.cores }, bad: new Set(q.bad) })) : coresEm(instantes(f)), W = vivo ? vivo[0].F.W : v.videoWidth, H = vivo ? vivo[0].F.H : v.videoHeight
  if (est.some((e) => !e)) return null
  // recorte que pega o corpo e a carga nas quatro fotos
  const xs = [], ys = []
  for (const { F } of est) for (const q of F.lm) if ((q.visibility ?? 0) >= 0.5) { xs.push(q.x * W); ys.push(q.y * H) }
  const alt = ys.length ? Math.max(...ys) - Math.min(...ys) : 0
  for (const { F } of est) for (const q of F.pesos?.length === 2 ? [] : F.pesos ?? [F.peso]) if (q) { const m = q.anilha === false ? 0.03 * alt : 0.1 * alt; xs.push(q.x - m, q.x + m); ys.push(q.y - m, q.y + m) }
  if (!xs.length) return null
  const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(W, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(H, Math.max(...ys))
  let sh = Math.max((y1 - y0) * 1.22, ((x1 - x0) * 1.15) / ar), sw = sh * ar
  const k = Math.min(1, W / sw, H / sh); sw *= k; sh *= k
  const sx = Math.max(0, Math.min(W - sw, (x0 + x1 - sw) / 2)), sy = Math.max(0, Math.min(H - sh, (y0 + y1 - sh) / 2 - 0.03 * sh))
  const out = []
  // vermelho só na fase em que o erro aconteceu (no vídeo ele fica na tela um pouco mais, para dar tempo de ler)
  const erros = [...(S.revisao ?? []).filter((l) => l.keep).map((l) => [l.t0, l.t1]), ...S.sess.reps.flatMap((r) => r.checks.filter((c) => c.pat && c.measured && !c.ok && c.win && !descartado(c.id)).map((c) => c.win))]
  for (const e of est) if (!erros.some(([a, b]) => e.F.t >= a - 0.15 && e.F.t <= b + 0.15)) { e.bad = new Set(); for (const k in e.cores) if (e.cores[k] === 2) delete e.cores[k] }
  // ao vivo: o erro que a tabela mediu aparece em vermelho na foto do trecho dele
  if (vivo) for (const c of rep.checks) if (c.pat && c.measured && !c.ok && c.win && !descartado(c.id)) for (const e of est) if (e.F.t >= c.win[0] - 0.1 && e.F.t <= c.win[1]) for (const [a, b] of BANK[S.ex.id]?.erros.find((x) => x.id === c.id)?.seg ?? []) e.bad.add(`${a}-${b}`)
  for (const { F, cores, bad, q } of est) {
    const im = q ? await abreFoto(q) : null
    if (q && !im) return null
    if (!q) await seek(v, F.t)
    const c = document.createElement('canvas'); c.width = W; c.height = H
    const cx = c.getContext('2d'); cx.drawImage(im ?? v, 0, 0, W, H)
    skeleton(cx, F, bad, 1, cores)
    const r = document.createElement('canvas'); r.width = 454; r.height = Math.round(454 / ar)
    r.getContext('2d').drawImage(c, sx, sy, sw, sh, 0, 0, r.width, r.height)
    out.push(r)
  }
  return out
}
async function renderReportImage() {
  const sum = S.entry, ex = S.sess.ex, reps = S.sess.reps
  const main = erroPrincipal(reps, ex, sum)
  const bankErr = main ? BANK[ex.id]?.erros.find((e) => e.id === main.k.id) : null
  const W = 1080, PAD = 56, GAP = 24, FT = 'system-ui,sans-serif'
  const photoY = 186, photoW = 473, colX = PAD + photoW + GAP, colW = W - PAD - colX
  const meas = document.createElement('canvas').getContext('2d')
  const repFoto = main ? main.falhas.reduce((a, r) => { const va = a.checks.find((x) => x.id === main.k.id)?.v ?? 0, vr = r.checks.find((x) => x.id === main.k.id)?.v ?? 0; return vr > va ? r : a }) : reps.find((r) => r.n === sum.bestRep) ?? reps[0]
  // fases de cada repetição (a da foto vai no gráfico; os tempos são a média)
  const lim = { a: S.trim?.a, b: S.trim?.b }, nome = nomesDasFases(ex), quadros = S.source === 'file' ? S.frames : null
  const fs = reps.map((r) => fasesDaRep(r, quadros, ex, lim)), fase = fs[reps.indexOf(repFoto)] ?? null, ok = fs.filter(Boolean)
  const fotos = await fotosDasFases(fase, 227 / 426, repFoto).catch(() => null)
  // correção
  const titulo = main ? (bankErr?.msg ?? main.k.cue) : 'Sem correção nesta série'
  const expl = main ? main.k.fix : reps.some((r) => r.semSaida) ? 'Nenhum erro marcado nas repetições.' : 'Todas as repetições dentro da linha do exercício.'
  meas.font = `800 46px ${FT}`; const tL = linhas(meas, titulo.replace(/\.$/, ''), colW - 70)
  meas.font = `500 27px ${FT}`; const eL = linhas(meas, expl, colW - 70)
  const corrT = 34 + tL.length * 53 + 12 + eL.length * 37 // altura do texto
  // quadro por repetição
  const barras = main?.k.id === 'together' && main.falhas.length
  const duas = !barras && reps.length > 5, nl = duas ? Math.ceil(reps.length / 2) : reps.length
  const rowH = barras ? Math.max(30, Math.min(48, 260 / Math.max(1, nl))) : 50
  meas.font = `700 24px ${FT}`; const sL = barras ? linhas(meas, 'O certo é quadril e peito subirem juntos', colW - 60) : []
  const chartH = 54 + sL.length * 30 + 12 + nl * rowH + (barras ? 48 : 22)
  const photoH = Math.max(575, corrT + 76 + GAP + chartH), corrH = photoH - GAP - chartH // a foto acompanha a altura da coluna ao lado
  const chartY = photoY + corrH + GAP
  const pathY = photoY + photoH + 26, pathH = fase ? 418 : 0
  const tilesY = pathY + (fase ? pathH + 26 : 0), tilesH = 173
  const fotosY = tilesY + tilesH + 52, H = (fotos ? fotosY + 24 + 488 : tilesY + tilesH) + 84
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')
  const txt = (s, x, y, font, color, align = 'left', sp = 0) => { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; try { ctx.letterSpacing = `${sp}px` } catch {} ctx.fillText(s, x, y); try { ctx.letterSpacing = '0px' } catch {} }
  const box = (x, y, w, h, r, color) => { ctx.fillStyle = color; roundRect(ctx, x, y, w, h, r); ctx.fill() }
  ctx.fillStyle = IMG.bg; ctx.fillRect(0, 0, W, H)
  // cabeçalho
  ctx.fillStyle = IMG.ink; ctx.fillRect(0, 0, W, 150)
  const logo = await loadLogo()
  if (logo) { ctx.save(); roundRect(ctx, PAD, 36, 78, 78, 12); ctx.clip(); ctx.drawImage(logo, PAD, 36, 78, 78); ctx.restore() }
  txt('ANÁLISE DE EXECUÇÃO', 162, 58, `700 20px ${FT}`, '#9fb8b5', 'left', 3)
  ctx.font = `800 46px ${FT}`
  txt(linhas(ctx, ex.name.replace(/\s*\(.*\)\s*$/, ''), 560)[0], 162, 106, `800 46px ${FT}`, '#fff')
  const quem = nomeCurto(sum.student), quando = [new Date(sum.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), sum.load ? `${n1(sum.load)} kg` : ''].filter(Boolean).join(' · ')
  if (quem) txt(quem, W - PAD, 72, `600 26px ${FT}`, '#cfd6d9', 'right')
  txt(quando, W - PAD, quem ? 108 : 98, `600 26px ${FT}`, '#cfd6d9', 'right')
  // foto do momento do erro (ou da melhor repetição), com o traço vermelho
  const q = await quadroDoErro(repFoto, main?.k.id)
  ctx.save(); roundRect(ctx, PAD, photoY, photoW, photoH, 24); ctx.clip()
  ctx.fillStyle = '#20262b'; ctx.fillRect(PAD, photoY, photoW, photoH)
  if (q) {
    const src = document.createElement('canvas'); src.width = q.canvas.width; src.height = q.canvas.height
    const sx = src.getContext('2d'); sx.drawImage(q.canvas, 0, 0)
    const bad = new Set()
    for (const [a, z] of bankErr?.seg ?? [...failedBones(repFoto, ex)].map((k) => k.split('-'))) { bad.add(`${a}-${z}`); bad.add(`${z}-${a}`) }
    if (q.F?.lm) skeleton(sx, q.F, main ? bad : new Set(), q.k)
    // recorte no corpo (centro no quadril), proporção da moldura
    const ar = photoW / photoH, sw = Math.min(src.width, src.height * ar), sh = sw / ar
    const hp = q.F?.lm ? E.mid(q.F, 'hip', 'both') : null
    const cx = hp ? hp.x * q.k : src.width / 2, cy = hp ? hp.y * q.k : src.height / 2
    const x0 = Math.max(0, Math.min(src.width - sw, cx - sw / 2)), y0 = Math.max(0, Math.min(src.height - sh, cy - sh / 2))
    ctx.drawImage(src, x0, y0, sw, sh, PAD, photoY, photoW, photoH)
  }
  ctx.restore()
  if (repFoto) { box(PAD + 18, photoY + 18, 106, 48, 10, 'rgba(20,24,29,.86)'); txt(`Rep ${repFoto.n}`, PAD + 71, photoY + 51, `700 24px ${FT}`, '#fff', 'center') }
  // correção
  const cor = main ? IMG.red : IMG.teal
  box(colX, photoY, colW, corrH, 24, IMG.card)
  ctx.fillStyle = cor; ctx.save(); roundRect(ctx, colX, photoY, colW, corrH, 24); ctx.clip(); ctx.fillRect(colX, photoY, 10, corrH); ctx.restore()
  const cy0 = photoY + (corrH - corrT) / 2
  txt(main ? 'CORREÇÃO' : 'EXECUÇÃO', colX + 40, cy0 + 18, `800 20px ${FT}`, cor, 'left', 3)
  tL.forEach((l, i) => txt(l, colX + 40, cy0 + 76 + i * 53, `800 46px ${FT}`, IMG.ink))
  eL.forEach((l, i) => txt(l, colX + 40, cy0 + 76 + tL.length * 53 + 2 + i * 37, `500 27px ${FT}`, IMG.sub))
  // quadro por repetição
  box(colX, chartY, colW, chartH, 24, IMG.card)
  let y = chartY + 46
  txt(barras ? 'NA SAÍDA DO CHÃO' : 'POR REPETIÇÃO', colX + 30, y, `700 20px ${FT}`, IMG.mute, 'left', 3)
  sL.forEach((l) => { y += 32; txt(l, colX + 30, y, `700 24px ${FT}`, IMG.ink) })
  y += 20
  if (barras) {
    const bx = colX + 122, bw = colW - 152
    const top = Math.max(0.05, ...reps.map((r) => { const k = r.checks.find((x) => x.id === 'together'); return Math.max(k?.hr ?? 0, k?.sr ?? 0) }))
    for (const r of reps) {
      const k = r.checks.find((x) => x.id === 'together')
      txt(`Rep ${r.n}`, colX + 30, y + rowH / 2 + 6, `800 22px ${FT}`, IMG.ink)
      if (k?.measured) {
        const bh = Math.min(16, rowH / 3)
        box(bx, y + rowH / 2 - bh - 3, Math.max(bh, (bw * Math.max(0, k.hr)) / top), bh, bh / 2, IMG.red)
        box(bx, y + rowH / 2 + 3, Math.max(bh, (bw * Math.max(0, k.sr)) / top), bh, bh / 2, IMG.teal)
      }
      y += rowH
    }
    y += 22
    box(colX + 30, y - 12, 18, 12, 6, IMG.red); txt('quadril subiu', colX + 56, y, `600 19px ${FT}`, IMG.sub)
    box(colX + 220, y - 12, 18, 12, 6, IMG.teal); txt('peito subiu', colX + 246, y, `600 19px ${FT}`, IMG.sub)
  } else {
    const cw = duas ? (colW - 50) / 2 : colW - 60
    reps.forEach((r, i) => {
      const x = colX + 30 + Math.floor(i / nl) * cw, yy = y + (i % nl) * rowH
      // repetição com qualquer erro mantido na revisão não leva "Sem correção"
      const erro = r.lineFails.some((k) => !k.diagOff && !descartado(k.id)) || (S.revisao ?? []).some((l) => l.keep && l.t0 <= r.t1 && l.t1 >= r.t0)
      if (duas) { ctx.fillStyle = erro ? IMG.amb : IMG.teal; ctx.beginPath(); ctx.arc(x + 11, yy + 25, 11, 0, Math.PI * 2); ctx.fill(); txt(erro ? '!' : '✓', x + 11, yy + 32, `800 18px ${FT}`, '#fff', 'center'); txt(`Rep ${r.n}`, x + 34, yy + 33, `800 24px ${FT}`, IMG.ink); return }
      txt(`Rep ${r.n}`, x, yy + 34, `800 26px ${FT}`, IMG.ink)
      const lb = erro ? 'Ajustar' : 'Sem correção'
      ctx.font = `700 21px ${FT}`; const w = ctx.measureText(lb).width + 36, x1 = x + (r.n > 9 ? 102 : 88)
      box(x1, yy + 6, w, 40, 20, erro ? IMG.amb : IMG.teal); txt(lb, x1 + w / 2, yy + 34, `700 21px ${FT}`, '#fff', 'center')
    })
  }
  const sufixo = reps.length > 1 && repFoto ? ` · REP ${repFoto.n}` : ''
  // caminho da carga, com as fases
  if (fase) {
    box(PAD, pathY, W - 2 * PAD, pathH, 24, IMG.card)
    txt(nome.titulo + sufixo, PAD + 30, pathY + 47, `700 20px ${FT}`, IMG.mute, 'left', 3)
    const gx = PAD + 64, gw = W - PAD - 44 - gx, gy = pathY + 97, gh = 250, P = fase.pts, ta = P[0].t, tz = P[P.length - 1].t
    const X = (t) => gx + (gw * (t - ta)) / Math.max(1e-6, tz - ta), Y = (v) => gy + gh - 8 - (gh - 30) * Math.max(-0.02, Math.min(1.06, v))
    const faixas = [[fase.t0, fase.a, '#DCEAF4', nome.ida], [fase.a, fase.b, '#D5EBE4', nome.pausa], [fase.b, fase.t1, '#ECEEF1', nome.volta]]
    let livre = -1
    for (const [t0, t1, cor, lb] of faixas) {
      const x = X(t0), w = X(t1) - x
      if (w < 2) continue
      ctx.fillStyle = cor; ctx.fillRect(x, gy, w, gh)
      ctx.font = `600 25px ${FT}`
      let s = lb, tw = ctx.measureText(s).width
      if (tw > w - 8 && lb === nome.pausa) { s = 'Pausa'; tw = ctx.measureText(s).width }
      const lx = Math.max(gx, Math.min(gx + gw - tw, x + w / 2 - tw / 2))
      if (lx > livre + 14) { txt(s, lx, gy + gh + 42, `600 25px ${FT}`, '#30373d'); livre = lx + tw }
    }
    ctx.strokeStyle = '#c3c9cd'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(gx, gy + gh); ctx.lineTo(gx + gw, gy + gh); ctx.stroke()
    const traco = (l, cor, lw) => { ctx.strokeStyle = cor; ctx.lineWidth = lw; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); l.forEach((p, i) => (i ? ctx.lineTo(X(p.t), Y(p.y)) : ctx.moveTo(X(p.t), Y(p.y)))); ctx.stroke() }
    traco(P, '#1F9BDB', 8)
    // onde aconteceu o erro, no próprio caminho
    const win = main ? repFoto.checks.find((x) => x.id === main.k.id)?.win : null
    const a = win ? Math.max(ta, win[0]) : 0, z = win ? Math.min(tz, win[1]) : 0
    const dot = (t, cor) => { ctx.fillStyle = '#fff'; ctx.strokeStyle = cor; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(X(t), Y(alturaEm(P, t)), 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke() }
    if (win && z > a && z - a < 0.7 * (tz - ta)) traco([{ t: a, y: alturaEm(P, a) }, ...P.filter((p) => p.t > a && p.t < z), { t: z, y: alturaEm(P, z) }], IMG.red, 10)
    dot(fase.a, IMG.teal)
  }
  // números: média das repetições
  const tw = (W - 2 * PAD - 60) / 4, media = (k) => (ok.length ? E.MEAN(ok.map((f) => f[k])) : null), uma = reps.length === 1
  const asc = (r) => (ex.conDir > 0 ? r.conT : r.ecc), desc = (r) => (ex.conDir > 0 ? r.ecc : r.conT)
  const seg = (v) => (v == null ? '—' : `${n1(v)} s`), pausa = media('pausa')
  const tiles = ok.length ? [
    [nome.ida, seg(media('ida')), uma ? nome.ate : 'média'],
    pausa >= 0.15 ? [nome.fim, seg(pausa), uma ? 'sustentando' : 'média'] : [nome.fim, '0 s', 'sem pausa'],
    [nome.volta, seg(media('volta')), uma ? nome.fecha : 'média'],
  ] : [['Descida', seg(reps.length ? E.MEAN(reps.map(desc)) : null), 'média'], ['Subida', seg(reps.length ? E.MEAN(reps.map(asc)) : null), 'média']]
  tiles.unshift(['Repetições', `${sum.reps}`, sum.reps === 1 ? 'feita' : 'feitas'])
  tiles.forEach(([l, v, s2], i) => {
    const x = PAD + i * (tw + 20)
    box(x, tilesY, tw, tilesH, 22, IMG.card)
    txt(l.toUpperCase(), x + 24, tilesY + 45, `700 20px ${FT}`, IMG.mute, 'left', l.length > 9 ? 2 : 3)
    txt(v, x + 24, tilesY + 105, `800 56px ${FT}`, IMG.ink)
    txt(s2, x + 24, tilesY + 141, `500 23px ${FT}`, IMG.mute)
  })
  // fases do movimento
  if (fotos) {
    txt('FASES DO MOVIMENTO' + sufixo, PAD, fotosY, `700 20px ${FT}`, IMG.mute, 'left', 3)
    fotos.forEach((f, i) => {
      const x = PAD + i * (tw + 20), y0 = fotosY + 24
      ctx.save(); roundRect(ctx, x, y0, tw, 488, 24); ctx.clip()
      ctx.fillStyle = IMG.card; ctx.fillRect(x, y0, tw, 488); ctx.drawImage(f, x, y0, tw, 426); ctx.restore()
      box(x + 14, y0 + 14, 41, 40, 9, 'rgba(20,24,29,.9)'); txt(`${i + 1}`, x + 34.5, y0 + 42, `700 22px ${FT}`, '#fff', 'center')
      txt(nome.fotos[i], x + 18, y0 + 465, `700 23px ${FT}`, IMG.ink)
    })
  }
  txt(`Medido por vídeo${sum.diag ? ' · câmera na diagonal' : ''}`, PAD, H - 36, `500 21px ${FT}`, '#8a9397')
  txt('@emanuelcruzz', W - PAD, H - 36, `500 21px ${FT}`, '#8a9397', 'right')
  return c
}
async function showReportImage() {
  let c
  try { c = await renderReportImage() } catch (e) { return toast('Não foi possível gerar a imagem.') }
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
  if (!blob) return toast('Não foi possível gerar a imagem.')
  const url = URL.createObjectURL(blob)
  const name = `relatorio-${S.ex.id}-${(S.entry.date || '').slice(0, 10)}.png`
  const file = new File([blob], name, { type: 'image/png' })
  const canShare = !!navigator.canShare?.({ files: [file] })
  openSheet(`<img src="${url}" alt="Imagem do relatório">
    <div class="actions"><button id="iDl" class="primary">Baixar imagem</button><button id="iSh" ${canShare ? '' : 'disabled'}>Compartilhar</button><button id="iX">Fechar</button></div>`, (el) => {
    el.querySelector('#iDl').onclick = () => download(blob, name)
    el.querySelector('#iSh').onclick = async () => { try { await navigator.share({ files: [file] }) } catch (e) { if (e?.name !== 'AbortError') toast('Compartilhamento recusado: use Baixar imagem.') } }
    el.querySelector('#iX').onclick = () => { closeSheet(); URL.revokeObjectURL(url) }
  })
}

/** Página do aluno: tabela por repetição (só cor e ícone), até 3 ajustes e o que está certo. Sem números, nota ou frase motivacional. */
async function paginaAluno() {
  const sum = S.entry, ex = S.sess.ex, reps = S.sess.reps
  if (!reps.length) return toast('Nenhuma repetição contada.')
  const bank = BANK[ex.id]?.erros ?? []
  const ids = [...new Set(reps.flatMap((r) => r.checks.filter((c) => c.measured && !c.diagOff && c.ok != null).map((c) => c.id)))]
  const rows = ids.map((id) => {
    const cs = reps.map((r) => r.checks.find((c) => c.id === id)), c0 = cs.find((c) => c?.measured)
    const desc = descartado(id) // descartado na revisão: não conta como erro
    const st = cs.map((c) => (!c || !c.measured || c.ok == null ? null : desc ? true : !!c.ok))
    const msg = bank.find((e) => e.id === id)?.msg ?? c0.cue ?? c0.label
    return { id, label: ex.checks.find((k) => k.id === id)?.certo ?? c0.label, st, falhas: st.filter((x) => x === false).length, w: c0.weight ?? 1, msg }
  })
  const ruins = rows.filter((r) => r.falhas).sort((p, q) => q.falhas - p.falhas || q.w - p.w)
  const ajustes = ruins.slice(0, 3), certos = rows.filter((r) => !r.falhas && r.st.some((x) => x === true))
  const W = 1080, PAD = 56, VERDE = '#1E9E6A'
  const labW = 420, cell = Math.min(140, (W - 2 * PAD - labW) / Math.max(1, reps.length)), rowH = 64
  const meas = document.createElement('canvas').getContext('2d')
  meas.font = '600 28px system-ui,sans-serif'
  const lab = rows.map((r) => linhas(meas, r.label, labW - 24).slice(0, 2))
  meas.font = '700 30px system-ui,sans-serif'
  const adj = ajustes.map((r) => linhas(meas, r.msg.replace(/\.$/, ''), W - 2 * PAD - 70))
  const tabH = 56 + rows.length * rowH
  const H = 150 + 40 + tabH + 50 + (ajustes.length ? 70 + adj.reduce((s, l) => s + l.length * 40 + 24, 0) : 0) + (certos.length ? 70 + certos.length * 44 : 0) + 10
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')
  const txt = (s, x, y, font, color, align = 'left') => { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(s, x, y) }
  ctx.fillStyle = IMG.bg; ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = IMG.ink; ctx.fillRect(0, 0, W, 150)
  txt('ANÁLISE DE EXECUÇÃO', PAD, 62, '700 20px system-ui,sans-serif', '#9fb8b5')
  txt(ex.name.replace(/\s*\(.*\)\s*$/, ''), PAD, 116, '800 46px system-ui,sans-serif', '#fff')
  const quem = nomeCurto(sum.student), quando = new Date(sum.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  if (quem) txt(quem, W - PAD, 80, '600 26px system-ui,sans-serif', '#cfd6d9', 'right')
  txt(quando, W - PAD, quem ? 116 : 98, '600 26px system-ui,sans-serif', '#cfd6d9', 'right')
  let y = 190
  // tabela
  ctx.fillStyle = IMG.card; roundRect(ctx, PAD, y, W - 2 * PAD, tabH, 20); ctx.fill()
  const x0 = PAD + labW
  reps.forEach((r, i) => txt(`${i + 1}ª`, x0 + cell * i + cell / 2, y + 38, '700 24px system-ui,sans-serif', IMG.mute, 'center'))
  rows.forEach((r, k) => {
    const ry = y + 56 + k * rowH
    ctx.fillStyle = '#e6e9eb'; ctx.fillRect(PAD + 20, ry, W - 2 * PAD - 40, 2)
    const ls = lab[k]; ls.forEach((l, j) => txt(l, PAD + 24, ry + (ls.length > 1 ? 28 : 40) + j * 28, '600 26px system-ui,sans-serif', IMG.ink))
    r.st.forEach((s, i) => {
      const cx = x0 + cell * i + cell / 2, cy = ry + rowH / 2 + 1
      if (s == null) return txt('–', cx, cy + 9, '600 28px system-ui,sans-serif', IMG.mute, 'center')
      ctx.fillStyle = s ? VERDE : IMG.amb; ctx.beginPath(); ctx.arc(cx, cy, 17, 0, 7); ctx.fill()
      if (!s) return txt('!', cx, cy + 10, '800 28px system-ui,sans-serif', '#fff', 'center')
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath()
      ctx.moveTo(cx - 8, cy); ctx.lineTo(cx - 2, cy + 6); ctx.lineTo(cx + 8, cy - 6)
      ctx.stroke()
    })
  })
  y += tabH + 50
  if (ajustes.length) {
    txt('PARA AJUSTAR', PAD, y + 20, '800 22px system-ui,sans-serif', IMG.amb); y += 50
    ajustes.forEach((r, i) => {
      const ls = adj[i]
      ctx.fillStyle = IMG.amb; ctx.beginPath(); ctx.arc(PAD + 22, y + 22, 22, 0, 7); ctx.fill()
      txt(String(i + 1), PAD + 22, y + 32, '800 26px system-ui,sans-serif', '#fff', 'center')
      ls.forEach((l, j) => txt(l, PAD + 70, y + 32 + j * 40, '700 30px system-ui,sans-serif', IMG.ink))
      y += ls.length * 40 + 24
    })
    y += 20
  }
  if (certos.length) {
    txt('ESTÁ CERTO', PAD, y + 20, '800 22px system-ui,sans-serif', VERDE); y += 50
    certos.forEach((r) => { ctx.fillStyle = VERDE; ctx.beginPath(); ctx.arc(PAD + 12, y + 14, 8, 0, 7); ctx.fill(); txt(r.label, PAD + 40, y + 24, '600 27px system-ui,sans-serif', IMG.sub); y += 44 })
  }
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
  const url = URL.createObjectURL(blob), name = `pagina-aluno-${S.ex.id}-${(sum.date || '').slice(0, 10)}.png`
  const file = new File([blob], name, { type: 'image/png' })
  const canShare = !!navigator.canShare?.({ files: [file] })
  openSheet(`<img id="pgImg" src="${url}" alt="Página do aluno" style="width:100%;border-radius:12px">
    <div class="actions"><button id="pgSh" class="primary" ${canShare ? '' : 'disabled'}>Compartilhar</button><button id="pgDl">Baixar</button><button id="pgX">Fechar</button></div>`, (el) => {
    el.querySelector('#pgSh').onclick = async () => { try { await navigator.share({ files: [file] }) } catch (e) { if (e?.name !== 'AbortError') toast('Compartilhamento recusado: use Baixar.') } }
    el.querySelector('#pgDl').onclick = () => download(blob, name)
    el.querySelector('#pgX').onclick = () => { closeSheet(); URL.revokeObjectURL(url) }
  })
}

// ───────────────────────── utilitários
function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return toast('Copiado.') } catch {}
  openSheet(`<p class="note">Não deu para copiar sozinho: selecione o texto e copie.</p><textarea readonly>${esc(text)}</textarea><div class="actions"><button id="cX">Fechar</button></div>`, (el) => {
    const ta = el.querySelector('textarea'); ta.focus(); ta.select()
    try { if (document.execCommand('copy')) toast('Copiado.') } catch {}
    el.querySelector('#cX').onclick = closeSheet
  })
}
function openSheet(html, bind) { $('sheet').innerHTML = html; $('modal').hidden = false; bind?.($('sheet')) }
function closeSheet() { $('modal').hidden = true; $('sheet').innerHTML = '' }

function back() {
  keepAwake(false)
  S.abort = true; S.auto = false
  S.mode = 'idle'
  cancelAnimationFrame(S.raf)
  stopRecording()
  stopStream()
  $('vid').pause()
  renderHistory()
  show('setup')
}

// ───────────────────────── eventos
fillExercises()
renderHistory()
sincronizaHistorico()
loadModel().catch(() => {})
navigator.storage?.persist?.().catch(() => {}) // o navegador não apaga os vídeos salvos quando falta espaço
$('openCam').onclick = openCamera
$('file').onchange = (e) => { openFile(e.target.files?.[0]); e.target.value = '' }
$('start').onclick = start
$('stop').onclick = finish
$('snap').onclick = snap
$('back').onclick = back
$('flip').onclick = async () => {
  S.facing = S.facing === 'environment' ? 'user' : 'environment'
  try { await startCamera() } catch (e) { S.facing = S.facing === 'environment' ? 'user' : 'environment'; toast('Não foi possível trocar de câmera.'); try { await startCamera() } catch {} }
}
$('modal').onclick = (e) => { if (e.target === $('modal')) { closeSheet(); S.trimCancel?.(); S.trimCancel = null } }

if (location.hash === '#teste') window.__t = { S, draw, E, Corretor, askTrim, verErro }
