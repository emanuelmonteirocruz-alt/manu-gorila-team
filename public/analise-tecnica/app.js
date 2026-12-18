import * as E from './engine.js'

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0'
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'
const HKEY = 'manuLiveHistory.v1'
const BR = '#0f6e7a', OK = '#34c759', BAD = '#ff3b30', YEL = '#ffd60a'

const $ = (id) => document.getElementById(id)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const n1 = (v, d = 1) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d).replace('.', ','))
const num = (id) => { const v = parseFloat($(id).value.replace(',', '.')); return Number.isFinite(v) && v > 0 ? v : null }
const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600) }

// ───────────────────────── modelo
let lmk = null, lmkP = null
function loadModel() {
  lmkP ??= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import(`${MP}/vision_bundle.mjs`)
    const fs = await FilesetResolver.forVisionTasks(`${MP}/wasm`)
    const opt = (delegate) => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 })
    try { lmk = await PoseLandmarker.createFromOptions(fs, opt('GPU')) } catch { lmk = await PoseLandmarker.createFromOptions(fs, opt('CPU')) }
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
  expanded: false, rec: null, chunks: [], recBlob: null, recNote: '', recType: '', entry: null, keyCv: null, lastKeyAt: 0,
}

// ───────────────────────── setup
function fillExercises() {
  const groups = [...new Set(E.EXERCISES.map((e) => e.group))]
  $('ex').innerHTML = groups.map((g) => `<optgroup label="${esc(g)}">${E.EXERCISES.filter((e) => e.group === g).map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</optgroup>`).join('')
  $('ex').onchange = () => { S.ex = E.getExercise($('ex').value); showTip() }
  showTip()
}
function showTip() {
  const t = S.ex.tip
  $('exTip').innerHTML = `<b>${S.ex.view === 'lateral' ? 'Vista lateral' : 'Vista frontal'}</b> · ${esc(t.angle)} · distância ${esc(t.dist)} · ${esc(t.height)}.${S.ex.note ? `<br><small>${esc(S.ex.note)}</small>` : ''}`
}

function history() { try { return JSON.parse(localStorage.getItem(HKEY) || '[]') } catch { return [] } }
function saveHistory(list) { try { localStorage.setItem(HKEY, JSON.stringify(list.slice(-200))); return true } catch { return false } }
function renderHistory() {
  const h = history().slice().reverse().slice(0, 12)
  $('hist').innerHTML = h.length
    ? h.map((x) => `<div><span>${esc(new Date(x.date).toLocaleDateString('pt-BR'))} · ${esc(x.student || 'sem nome')} · ${esc(x.exerciseName)}${x.load ? ` · ${esc(n1(x.load))} kg` : ''}</span><b>${x.avgScore ?? '—'}/100</b>${x.hasVideo ? `<button data-rever="${esc(x.id)}">Rever vídeo</button>` : ''}</div>`).join('') + '<button id="clearHist" style="margin-top:8px">Apagar histórico</button>'
    : '<p class="note">Nenhuma análise salva ainda.</p>'
  $('hist').querySelectorAll('[data-rever]').forEach((b) => (b.onclick = () => reviewSaved(h.find((x) => x.id === b.dataset.rever))))
  const c = $('clearHist')
  if (c) c.onclick = () => openSheet(`<p>Apagar todas as análises e vídeos salvos neste aparelho?</p><div class="actions"><button id="yes" class="danger">Apagar</button><button id="no">Cancelar</button></div>`, (el) => {
    el.querySelector('#yes').onclick = () => { try { localStorage.removeItem(HKEY) } catch {} vClear().catch(() => {}); closeSheet(); renderHistory() }
    el.querySelector('#no').onclick = closeSheet
  })
}

function show(id) { for (const s of ['setup', 'stage', 'report']) $(s).hidden = s !== id; window.scrollTo(0, 0) }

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
  stopStream()
  const v = $('vid')
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: S.facing }, width: { ideal: 1280 }, height: { ideal: 720 } } })
  S.stream = stream
  v.srcObject = stream
  v.removeAttribute('src')
  await v.play().catch(() => {})
}
function stopStream() { S.stream?.getTracks().forEach((t) => t.stop()); S.stream = null }

async function openCamera() {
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
  try { res = lmk.detectForVideo(v, ts) } catch {}
  return { t, lm: res?.landmarks?.[0] ?? null, wl: res?.worldLandmarks?.[0] ?? null, W, H }
}

function uploadStage(msg, pct) {
  $('fInd').className = 'ind bad'
  $('fInd').textContent = msg
  $('pbar').hidden = pct == null
  $('pbar').firstElementChild.style.width = `${Math.round((pct ?? 0) * 100)}%`
}

async function openFile(f) {
  if (!f) return
  stopStream(); stopRecording()
  cancelAnimationFrame(S.raf)
  const v = $('vid')
  v.srcObject = null
  if (v._url) URL.revokeObjectURL(v._url)
  v._url = URL.createObjectURL(f)
  v.src = v._url
  v.loop = false
  S.source = 'file'; S.auto = true; S.abort = false; S.mode = 'scan'
  S.sess = null; S.recBlob = null; S.rec = null; S.recNote = 'Vídeo enviado: o vídeo anotado só existe na análise ao vivo pela câmera. Use a foto anotada de cada repetição.'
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

async function analyzeUpload(v) {
  const ex = S.ex, W = v.videoWidth, H = v.videoHeight, dur = v.duration
  const cv = $('cv'), ctx = cv.getContext('2d')
  cv.width = W; cv.height = H
  // 1) procura o corpo inteiro nos primeiros 20 s (passo de 0,1 s: o rastreador perde a pessoa em saltos maiores): define o lado e calibra
  const scanEnd = Math.min(dur, 20)
  const sc = [0, 0], oks = [], miss = {}
  let side = 0
  for (let t = 0, i = 0; t <= scanEnd && oks.length < 12; t += 0.1, i++) {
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
    uploadStage('Procurando o corpo inteiro no vídeo…', (t / Math.max(scanEnd, 1)) * 0.1)
    if (i % 3 === 0) await idle()
  }
  if (oks.length < 3) {
    const worst = Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p]) => (p === 'pessoa' ? 'nenhuma pessoa detectada' : partName(p))).join(', ')
    throw new Error(`Não achei o corpo inteiro nos primeiros 20 s (${worst || 'sem detalhes'}). Grave de novo seguindo a dica: ${ex.tip.angle}, a ${ex.tip.dist}, ${ex.tip.height}.`)
  }
  // 2) análise completa
  S.sess = new E.Session(ex, { side, heightCm: num('height') })
  for (const F of oks) S.sess.calibrate(F)
  S.tsBase = S.lastTs + 1000
  S.mode = 'running'; S.keyCv = null
  $('framing').hidden = false
  const step = Math.max(1 / 20, dur / 1500)
  for (let t = 0, i = 0; t <= dur && !S.abort; t += step, i++) {
    await seek(v, Math.min(t, dur))
    const F = detectAt(v, W, H, v.currentTime)
    const ev = S.sess.push(F)
    if (ev.includes('extreme')) captureKey(v, F)
    ctx.drawImage(v, 0, 0, W, H)
    draw(ctx, F)
    uploadStage(`Analisando… ${S.sess.count} rep(s) até agora`, 0.1 + 0.9 * Math.min(1, t / dur))
    if (i % 2 === 0) await idle()
  }
  if (S.abort) return
  S.auto = false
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
  let ts = performance.now()
  if (ts <= S.lastTs) ts = S.lastTs + 1
  S.lastTs = ts
  let res
  try { res = lmk.detectForVideo(v, ts) } catch { return }
  const t = S.source === 'file' ? v.currentTime : ts / 1000
  const F = { t, lm: res.landmarks?.[0] ?? null, wl: res.worldLandmarks?.[0] ?? null, W, H }

  if (S.mode === 'framing') framing(F, ts / 1000)
  else if (S.mode === 'countdown') {
    S.calib.push(F); if (S.calib.length > 90) S.calib.shift()
    const left = Math.ceil((S.countEnd - performance.now()) / 1000)
    if (left <= 0) beginRun()
    else if (left !== S.lastBeep) { S.lastBeep = left; beep(left <= 2 ? 880 : 660, 90) }
  } else if (S.mode === 'running') {
    if (S.source === 'camera' && (performance.now() - S.runT0) / 1000 >= MAX_S) { toast('Limite de 1 minuto: série encerrada.'); finish() }
    if (S.source !== 'file' || t !== S.lastVT) {
      S.lastVT = t
      const ev = S.sess.push(F)
      if (ev.includes('extreme')) captureKey(v, F)
      if (ev.includes('rep')) onRep()
    }
  }
  draw(ctx, F)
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
  if (!F.lm) { ind.className = 'ind bad'; ind.textContent = 'Nenhuma pessoa detectada'; S.okSince = null; $('start').disabled = true; return }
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
    $('start').disabled = true
    return
  }
  S.okSince ??= now
  const ready = now - S.okSince >= 1
  ind.className = ready ? 'ind ok' : 'ind bad'
  ind.textContent = ready ? `Corpo inteiro visível${ex.view === 'lateral' ? ` · lado ${side ? 'direito' : 'esquerdo'}` : ''}${hint}` : 'Corpo visível… segure a posição'
  $('start').disabled = !ready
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

const COUNT_S = 5, MAX_S = 60
function start() {
  $('framing').hidden = true
  $('stop').hidden = true; $('snap').hidden = true
  S.mode = 'countdown'
  S.countEnd = performance.now() + COUNT_S * 1000
  S.lastBeep = null
  keepAwake(true)
  beep(660, 80) // libera o áudio no toque do usuário
  $('stageNote').textContent = 'Posicione o celular e entre na posição inicial.'
}

function beginRun() {
  const side = S.sideSc[1] > S.sideSc[0] ? 1 : 0
  S.sess = new E.Session(S.ex, { side, heightCm: num('height') })
  for (const F of S.calib) S.sess.calibrate(F)
  S.mode = 'running'
  S.lastVT = -1
  S.keyCv = null
  S.flash = null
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
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
  cur.key = { canvas: c, F, scale }
}

function onRep() {
  const r = S.sess.reps.at(-1)
  const fail = r.checks.find((c) => c.measured && !c.ok)
  S.flash = { ok: (r.score ?? 0) >= 80, n: r.n, score: r.score, why: fail ? `${fail.label}: ${fail.txt}` : null, until: performance.now() + 2500 }
  if (navigator.vibrate) try { navigator.vibrate(r.score >= 80 ? 40 : [40, 60, 40]) } catch {}
}

// ───────────────────────── desenho
const BONES = [['shoulder', 'shoulder', 11, 12], ['hip', 'hip', 23, 24]]
const LIMBS = [['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'heel'], ['heel', 'foot'], ['ankle', 'foot']]
const POINTS = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]
const U = (W, H) => Math.max(W, H) / 640

function skeleton(ctx, F, bad, k = 1) {
  const u = U(F.W, F.H) * k
  const P = (i) => { const p = F.lm[i]; return { x: p.x * F.W * k, y: p.y * F.H * k, v: p.visibility ?? 0 } }
  ctx.lineCap = 'round'
  const line = (i, j, isBad) => {
    const a = P(i), b = P(j)
    if (a.v < 0.2 || b.v < 0.2) return
    ctx.strokeStyle = isBad ? BAD : 'rgba(255,255,255,.85)'
    ctx.lineWidth = (isBad ? 5 : 3) * u
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
  }
  for (const [, , i, j] of BONES) line(i, j, false)
  for (const [a, b] of LIMBS) for (const s of [0, 1]) line(E.IDX[a][s], E.IDX[b][s], bad.has(`${a}-${b}`) || bad.has(`${b}-${a}`))
  for (const i of POINTS) {
    const p = P(i)
    ctx.fillStyle = p.v >= E.VIS ? OK : BAD
    ctx.beginPath(); ctx.arc(p.x, p.y, 4.5 * u, 0, Math.PI * 2); ctx.fill()
  }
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

function badBones(issues) {
  const s = new Set()
  for (const i of issues) for (const [a, b] of i.bones || []) s.add(`${a}-${b}`)
  return s
}

function draw(ctx, F) {
  const { W, H } = F
  const u = U(W, H)
  const sess = S.sess
  const bad = sess && S.mode === 'running' ? badBones(sess.liveIssues) : new Set()
  if (F.lm) skeleton(ctx, F, bad)
  if (!sess || S.mode === 'framing') return

  // trajetória e marcadores
  const last = sess.reps.at(-1)
  if (sess.cur) {
    dotted(ctx, sess.lastPath, 'rgba(255,214,10,.35)', u)
    dotted(ctx, sess.cur.path, YEL, u)
    marker(ctx, sess.cur.kpStart, 1, u)
    if (sess.state >= 1 && sess.state <= 2) marker(ctx, sess.cur.kpExt, 2, u)
  } else if (last) {
    dotted(ctx, last.path, YEL, u)
    marker(ctx, last.kpStart, 1, u); marker(ctx, last.kpExt, 2, u); marker(ctx, last.kpEnd, 3, u)
  }

  // ângulo principal no vértice
  const raw = F.lm ? E.signal(F, S.ex, sess.side) : null
  if (raw != null) {
    const vx = E.mid(F, S.ex.joint[1], sess.side)
    if (vx) tag(ctx, `${Math.round(raw)}°`, vx.x + 14 * u, vx.y - 10 * u, u, '#fff', 'rgba(15,110,122,.9)', 16)
  } else if (S.mode === 'running') {
    tag(ctx, 'Ponto principal não visível: quadro fora das métricas', 16 * u, H - 20 * u, u, '#fff', 'rgba(217,58,43,.9)')
  }

  // painel ao vivo: compacto por padrão (não cobre ombros e braços); toque na tela alterna o detalhado
  const full = S.expanded
  const pw = full ? Math.min(W * 0.62, 300 * u) : Math.min(W * 0.4, 190 * u), x0 = 8 * u, y0 = 8 * u
  const lines = full ? 5 : 2
  const ph = (full ? 40 + lines * 19 + 14 : 40 + lines * 22 + 12) * u
  ctx.fillStyle = 'rgba(8,12,14,.6)'; roundRect(ctx, x0, y0, pw, ph, 12 * u); ctx.fill()
  let y = y0 + 22 * u
  const tx = x0 + 10 * u
  ctx.fillStyle = '#9fd8df'; ctx.font = `600 ${11 * u}px system-ui,sans-serif`; ctx.fillText(S.ex.name.toUpperCase(), tx, y)
  y += 30 * u
  ctx.fillStyle = '#fff'; ctx.font = `800 ${28 * u}px system-ui,sans-serif`; ctx.fillText(`${sess.count}`, tx, y)
  ctx.font = `600 ${12 * u}px system-ui,sans-serif`; ctx.fillStyle = '#c9d2d6'
  ctx.fillText('reps', tx + (sess.count >= 10 ? 42 : 24) * u, y)
  ctx.font = `700 ${14 * u}px system-ui,sans-serif`; ctx.fillStyle = YEL
  ctx.fillText(sess.phaseName(F.lm ? F : null), tx + 84 * u, y - 4 * u)
  const row = (label, val, color = '#fff') => {
    y += (full ? 19 : 22) * u
    ctx.font = `500 ${(full ? 12.5 : 13) * u}px system-ui,sans-serif`; ctx.fillStyle = '#aeb9be'; ctx.fillText(label, tx, y)
    ctx.font = `700 ${(full ? 13.5 : 15) * u}px system-ui,sans-serif`; ctx.fillStyle = color; ctx.fillText(val, tx + (full ? 112 : 62) * u, y)
  }
  const scores = sess.reps.map((r) => r.score)
  row('Ângulo', raw != null ? `${Math.round(raw)}°` : 'não medido', raw != null ? '#fff' : BAD)
  row('Nota', last ? `${last.score ?? '—'}/100` : '—', last ? scoreColor(last.score) : '#fff')
  if (full) {
    row('Anteriores', scores.length > 1 ? scores.slice(-7, -1).map((x) => x ?? '—').join(' · ') : '—')
    const mpp0 = sess.mpp
    row('Velocidade', mpp0 ? `${n1(Math.abs(sess.vel ?? 0), 2)} m/s ${sess.vel > 0.05 ? '↑' : sess.vel < -0.05 ? '↓' : ''}` : 'sem altura = sem m/s')
    row('Excêntrica', last ? `${n1(last.ecc)} s` : '—')
  }
  const mpp = sess.mpp
  const items = S.mode === 'running' && sess.liveIssues.length
    ? sess.liveIssues.map((i) => ({ ok: false, txt: i.msg }))
    : last ? last.checks.map((c) => ({ ok: c.ok, nm: !c.measured, txt: `${c.label}: ${c.txt}${c.measured ? ` (${c.crit})` : ''}` })) : []
  const lh = 24 * u, bh = items.length ? items.length * lh + 14 * u : 0
  const byBase = H - bh - 10 * u - (raw == null && S.mode === 'running' ? 34 * u : 0)

  // gráfico: faixa fina logo acima das checagens (fora de ombros e braços)
  {
    const ch = 46 * u, cw = Math.min(W - 20 * u, 520 * u), cx = 10 * u, cy = byBase - ch - 26 * u
    ctx.fillStyle = 'rgba(8,12,14,.6)'; roundRect(ctx, cx - 2 * u, cy - 20 * u, cw + 4 * u, ch + 26 * u, 10 * u); ctx.fill()
    ctx.font = `600 ${13 * u}px system-ui,sans-serif`; ctx.fillStyle = '#c9d2d6'
    const unit = mpp ? 'cm' : '× tronco'
    ctx.fillText(`${S.ex.key.label} vs ${S.ex.ref.label} (${unit}) · acima da linha = ${S.ex.key.label} acima`, cx + 4 * u, cy - 5 * u)
    const pts = sess.chart
    if (pts.length > 2) {
      const conv = (h) => (mpp ? h * mpp * 100 : sess.torso ? h / sess.torso : h)
      const vals = pts.map((p) => conv(p.h))
      let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals)
      if (hi - lo < 1e-6) hi = lo + 1
      const t1 = pts.at(-1).t, t0 = t1 - 8
      const X = (t) => cx + ((t - t0) / 8) * cw, Y = (v) => cy + ch - ((v - lo) / (hi - lo)) * ch
      ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1 * u
      ctx.beginPath(); ctx.moveTo(cx, Y(0)); ctx.lineTo(cx + cw, Y(0)); ctx.stroke()
      ctx.strokeStyle = YEL; ctx.lineWidth = 2 * u
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p.t), Y(vals[i])) : ctx.moveTo(X(p.t), Y(vals[i])))); ctx.stroke()
      ctx.fillStyle = '#fff'; ctx.font = `700 ${13 * u}px system-ui,sans-serif`
      ctx.fillText(mpp ? `${Math.round(vals.at(-1))}` : n1(vals.at(-1), 2), cx + cw - 40 * u, cy + 14 * u)
    }
  }

  // painel inferior: sinais ao vivo ou checagens da última rep
  if (items.length) {
    const by = byBase
    const bw = Math.min(W - 20 * u, 520 * u)
    ctx.fillStyle = 'rgba(8,12,14,.72)'; roundRect(ctx, 10 * u, by, bw, bh, 12 * u); ctx.fill()
    items.forEach((it, i) => {
      ctx.font = `600 ${15 * u}px system-ui,sans-serif`
      ctx.fillStyle = it.nm ? '#aeb9be' : it.ok ? OK : BAD
      ctx.fillText(`${it.nm ? '–' : it.ok ? '✓' : '✗'} ${it.txt}`, 22 * u, by + 24 * u + i * lh)
    })
  }
  flashBanner(ctx, W, H, u)
}
function flashBanner(ctx, W, H, u) {
  if (S.source === 'camera' && S.mode === 'running') {
    const el = Math.min(MAX_S, (performance.now() - S.runT0) / 1000)
    const txt = `${Math.floor(el / 60)}:${String(Math.floor(el % 60)).padStart(2, '0')} / 1:00`
    ctx.font = `700 ${14 * u}px system-ui,sans-serif`
    const wdt = ctx.measureText(txt).width + 16 * u
    ctx.fillStyle = 'rgba(8,12,14,.6)'; roundRect(ctx, W - wdt - 8 * u, 8 * u, wdt, 28 * u, 8 * u); ctx.fill()
    ctx.fillStyle = el > MAX_S - 10 ? '#ffd60a' : '#fff'; ctx.fillText(txt, W - wdt - 8 * u + 8 * u, 8 * u + 20 * u)
  }
  const f = S.flash
  if (f && performance.now() < f.until) {
    const x = Math.max(W * 0.42, 150 * u), w = W - x - 8 * u, h = (f.why && !f.ok ? 58 : 38) * u, y = 8 * u
    ctx.fillStyle = f.ok ? 'rgba(26,158,99,.92)' : 'rgba(217,58,43,.93)'; roundRect(ctx, x, y, w, h, 10 * u); ctx.fill()
    ctx.fillStyle = '#fff'; ctx.font = `800 ${17 * u}px system-ui,sans-serif`
    ctx.fillText(`Rep ${f.n} ${f.ok ? '✓ certa' : '✗ errada'} · ${f.score ?? '—'}`, x + 10 * u, y + 25 * u)
    if (f.why && !f.ok) { ctx.font = `600 ${13 * u}px system-ui,sans-serif`; ctx.fillText(f.why.length > 34 ? `${f.why.slice(0, 33)}…` : f.why, x + 10 * u, y + 46 * u) }
  }
}
const scoreColor = (s) => (s == null ? '#fff' : s >= 80 ? OK : s >= 60 ? YEL : BAD)
const jointName = (p) => partName(p)

// ───────────────────────── foto anotada
const CHECK_BONES = {
  trunk: [['shoulder', 'hip']], sway: [['shoulder', 'hip']], arch: [['shoulder', 'hip']], dipTrunk: [['shoulder', 'hip']], shift: [['shoulder', 'hip']], together: [['shoulder', 'hip']],
  arm: [['shoulder', 'elbow']], elbow: [['shoulder', 'elbow'], ['elbow', 'wrist']], knees: [['hip', 'knee'], ['knee', 'ankle']], heel: [['ankle', 'heel'], ['heel', 'foot']],
  hinge: [['shoulder', 'hip'], ['hip', 'knee']], kneefix: [['hip', 'knee'], ['knee', 'ankle']], kneetop: [['hip', 'knee'], ['knee', 'ankle']], feet: [['knee', 'ankle']], chin: [['shoulder', 'elbow']], lean: [['shoulder', 'hip']], open: [['shoulder', 'elbow']], back: [['shoulder', 'hip']],
  close: [['elbow', 'wrist']], path: [['elbow', 'wrist']], level: [['elbow', 'wrist']], hips: [['shoulder', 'hip']], shrug: [['shoulder', 'elbow']],
}
function failedBones(rep, ex) {
  const s = new Set()
  for (const c of rep.checks) {
    if (!c.measured || c.ok) continue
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
  const lines = rep && F ? rep.checks.map((x) => ({ col: !x.measured ? '#aeb9be' : x.ok ? OK : BAD, t: `${!x.measured ? '–' : x.ok ? '✓' : '✗'} ${x.label}: ${x.txt}${x.measured ? `  (${x.crit})` : ''}` })) : []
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
  const sides = ex.sig ? [0] : side === 'both' ? [0, 1] : [side]
  for (const s of sides) {
    const a = ex.sig ? E.signal(F, ex, 'both') : E.jointAngle(F, ex.joint, s), vx = ex.sig ? E.mid(F, 'shoulder', 'both') : E.pt(F, ex.joint[1], s)
    if (a != null && vx) tag(ctx, `${jointName(ex.joint[1])} ${Math.round(a)}°`, vx.x * k + 14 * u, vx.y * k - 8 * u, u, '#fff', 'rgba(15,110,122,.92)', 15)
  }
  if (ex.view === 'lateral') {
    const lean = E.trunkLean(F, side, true), hp = E.mid(F, 'hip', side), sh = E.mid(F, 'shoulder', side)
    if (lean != null && hp && sh) {
      ctx.save(); ctx.setLineDash([6 * u, 6 * u]); ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 2 * u
      ctx.beginPath(); ctx.moveTo(hp.x * k, hp.y * k); ctx.lineTo(hp.x * k, (hp.y - E.dist(hp, sh)) * k); ctx.stroke(); ctx.restore()
      tag(ctx, `tronco ${Math.round(Math.abs(lean))}°`, hp.x * k + 14 * u, hp.y * k + 22 * u, u, '#fff', 'rgba(0,0,0,.7)', 14)
    }
  } else {
    const sym = rep.checks.find((x) => x.id === 'sym')
    if (sym?.measured) tag(ctx, `diferença E/D ${sym.txt}`, 16 * u, base.height * 0.5, u, sym.ok ? OK : BAD, 'rgba(0,0,0,.7)', 14)
  }
  // nota
  const bw = 120 * u, bx = c.width - bw - 12 * u, by = 12 * u
  ctx.fillStyle = 'rgba(8,12,14,.8)'; roundRect(ctx, bx, by, bw, 78 * u, 14 * u); ctx.fill()
  ctx.fillStyle = scoreColor(rep.score); ctx.font = `800 ${40 * u}px system-ui,sans-serif`; ctx.textAlign = 'center'
  ctx.fillText(String(rep.score ?? '—'), bx + bw / 2, by + 48 * u)
  ctx.fillStyle = '#c9d2d6'; ctx.font = `600 ${12 * u}px system-ui,sans-serif`; ctx.fillText(`nota · rep ${rep.n}`, bx + bw / 2, by + 68 * u)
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

// ───────────────────────── encerrar e relatório
async function finish() {
  if (S.mode !== 'running') return
  keepAwake(false)
  S.mode = 'done'
  S.sess.flush()
  const v = $('vid')
  v.pause()
  await stopRecording()
  stopStream()
  cancelAnimationFrame(S.raf)
  const meta = { student: $('student').value.trim(), load: num('load'), heightCm: num('height'), bodyKg: num('body'), goal: $('goal').value || null }
  const sum = E.summarize(S.sess, meta)
  sum.id = `${Date.now()}`
  const off = S.source === 'camera' ? S.recT0 : null
  sum.repRows = S.sess.reps.map((r) => ({
    n: r.n, score: r.score, ecc: r.ecc, con: r.conT, rom: r.rom, peakVel: r.peakVel,
    t0: off != null ? Math.max(0, r.t0 - off) : null, t1: off != null ? Math.max(0, r.t1 - off) : null,
    fails: r.checks.filter((c) => c.measured && !c.ok).map((c) => ({ label: c.label, txt: c.txt, crit: c.crit })),
  }))
  S.entry = sum
  S.vidSaved = false
  if (S.recBlob && sum.reps > 0) {
    try { await vPut(sum.id, S.recBlob); S.vidSaved = true; sum.hasVideo = true; await vPrune() } catch { S.vidSaved = false; sum.hasVideo = false }
  }
  const h = history()
  if (sum.reps > 0) { h.push(sum); S.saved = saveHistory(h) } else S.saved = false
  renderReport()
  show('report')
}

/** Player do vídeo anotado + uma ficha por repetição (toque para ir direto àquela repetição). */
function reviewHtml(rows) {
  const fl = E.fatigueLine(rows)
  return `<div class="review">
    <video id="rvVid" controls playsinline preload="auto"></video>
    ${fl ? `<p class="note"><b>${esc(fl)}</b></p>` : ''}
    <div class="chips" id="rvChips">${rows.map((r) => `<button class="chip ${r.score == null ? '' : r.score >= 80 ? 'good' : 'bad'}" data-rep="${r.n}">Rep ${r.n} ${r.score == null ? '' : r.score >= 80 ? '✓' : '✗'} <b>${r.score ?? '—'}</b></button>`).join('')}</div>
    <div id="rvWhy" class="note">Toque numa repetição para ver só aquele trecho e o que errou.</div>
  </div>`
}
function bindReview(root, rows, blob) {
  const v = root.querySelector('#rvVid')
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
    root.querySelector('#rvWhy').innerHTML = r.fails?.length
      ? `<b>Rep ${r.n} — nota ${r.score ?? '—'}:</b><ul>${r.fails.map((f) => `<li>${esc(f.label)}: ${esc(f.txt)} <small>(critério ${esc(f.crit)})</small></li>`).join('')}</ul>`
      : `<b>Rep ${r.n} — nota ${r.score ?? '—'}:</b> tudo dentro do critério.`
    if (r.t0 != null) { stopAt = r.t1 + 0.5; v.currentTime = Math.max(0, r.t0 - 0.5); v.play().catch(() => {}) }
  }))
  return url
}
async function shareVideo(blob, name) {
  const file = new File([blob], name, { type: blob.type || 'video/mp4' })
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Análise de técnica' }) } catch (e) { if (e?.name !== 'AbortError') toast('Compartilhamento recusado: use Baixar.') } }
  else { download(blob, name); toast('Este navegador não compartilha vídeo direto: baixei o arquivo para você enviar.') }
}
const vname = (id, blob) => `tecnica-${id}.${(blob.type || '').includes('mp4') ? 'mp4' : 'webm'}`

async function reviewSaved(x) {
  let blob = null
  try { blob = await vGet(x.id) } catch {}
  if (!blob) { toast('Vídeo não está mais neste aparelho.'); return }
  openSheet(`<h2 style="margin-top:0">${esc(x.exerciseName)} · ${esc(x.student || 'sem nome')}</h2><p class="note">${esc(new Date(x.date).toLocaleDateString('pt-BR'))}${x.load ? ` · ${esc(n1(x.load))} kg` : ''} · nota média ${x.avgScore ?? '—'}</p>
    ${reviewHtml(x.repRows || [])}
    <div class="actions"><button id="svSh" class="primary">Compartilhar vídeo</button><button id="svDl">Baixar</button><button id="svDel" class="danger">Apagar vídeo</button><button id="svX">Fechar</button></div>`, (el) => {
    const url = bindReview(el, x.repRows || [], blob)
    const close = () => { URL.revokeObjectURL(url); closeSheet() }
    el.querySelector('#svSh').onclick = () => shareVideo(blob, vname(x.id, blob))
    el.querySelector('#svDl').onclick = () => download(blob, vname(x.id, blob))
    el.querySelector('#svDel').onclick = async () => { try { await vDel(x.id) } catch {} saveHistory(history().map((h) => (h.id === x.id ? { ...h, hasVideo: false } : h))); close(); renderHistory() }
    el.querySelector('#svX').onclick = close
  })
}

function renderReport(cmpDays = null) {
  const sum = S.entry, sess = S.sess, ex = sess.ex, reps = sess.reps
  const hist = history()
  const prev = E.findPrevious(hist, sum, cmpDays)
  const prev30 = E.findPrevious(hist, sum, 30)
  const cmp = prev ? E.compare(prev, sum) : null
  S.cmp = cmp
  const desc = (r) => (ex.conDir > 0 ? r.ecc : r.conT), asc = (r) => (ex.conDir > 0 ? r.conT : r.ecc)
  const cell = (c) => `<td class="${!c.measured ? 'nm' : c.ok ? 'ok' : 'bad'}">${!c.measured ? 'não medido' : `${c.ok ? '✓' : '✗'} ${esc(c.txt)}`}</td>`
  const headline = [sum.student, new Date(sum.date).toLocaleDateString('pt-BR'), sum.load ? `${n1(sum.load)} kg` : null].filter(Boolean).map(esc).join(' · ')
  const vAvg = sum.avgPeakVel != null ? `${n1(sum.avgPeakVel, 2)} m/s` : sum.calibrated ? '—' : 'sem calibração'
  $('report').innerHTML = `
  <h1>${esc(ex.name)}</h1><p class="note">${headline}</p>
  ${S.recBlob && reps.length ? `<h2>Vídeo da série</h2>${reviewHtml(sum.repRows)}<div class="actions"><button id="rvSh" class="primary">Compartilhar vídeo</button><button id="rvDl">Baixar vídeo</button></div>${S.vidSaved ? '<p class="note">Vídeo salvo neste aparelho: fica no histórico em "Rever vídeo".</p>' : '<p class="note">Não foi possível guardar o vídeo no aparelho (sem espaço ou armazenamento bloqueado): baixe agora.</p>'}` : ''}
  ${!reps.length ? '<div class="warn"><b>Nenhuma repetição completa contada.</b>Confira o enquadramento (corpo inteiro, ângulo indicado) e se o movimento passou dos limiares do exercício.</div>' : ''}
  <div class="kpis">
    <div><span>Repetições</span><b>${sum.reps}</b></div>
    <div><span>Nota média</span><b style="color:${sum.avgScore >= 80 ? 'var(--ok)' : sum.avgScore >= 60 ? '#b08900' : 'var(--bad)'}">${sum.avgScore ?? '—'}</b></div>
    <div><span>Descida média</span><b>${n1(reps.length ? E.MEAN(reps.map(desc)) : null)} s</b></div>
    <div><span>Subida média</span><b>${n1(reps.length ? E.MEAN(reps.map(asc)) : null)} s</b></div>
    <div><span>Amplitude média</span><b>${n1(sum.avgRom, 0)}°</b></div>
    <div><span>Velocidade de pico</span><b style="font-size:17px">${vAvg}</b></div>
  </div>
  <p class="note">${[
    sum.partials ? `${sum.partials} repetição(ões) incompleta(s) não contada(s).` : '',
    sum.invalidPct > 0.05 ? `${Math.round(sum.invalidPct * 100)}% dos quadros ficaram fora das métricas (ponto principal escondido).` : '',
    !reps.length ? '' : sum.calibrated ? 'Centímetros e velocidade estimados pela altura informada (aprox. ±10%).' : 'Sem altura informada: só ângulos e proporções, sem cm nem m/s.',
    S.saved ? 'Análise salva neste aparelho.' : reps.length ? 'Não foi possível salvar no aparelho (armazenamento bloqueado).' : '',
  ].filter(Boolean).join(' ')}</p>

  ${sum.cue ? `<h2>Comando para o aluno</h2><p class="cue">“${esc(sum.cue)}”</p>` : reps.length ? '<h2>Comando para o aluno</h2><p class="cue">“Repete igual”</p>' : ''}

  ${sum.fix.length ? `<h2>O que corrigir (ordem de prioridade)</h2><ol>${sum.fix.map((s) => `<li><b>${esc(s.label)}</b>: ${s.measured - s.pass} de ${s.measured} reps fora do critério (${esc(s.crit)}). ${esc(s.fix)}.</li>`).join('')}</ol>` : ''}
  ${sum.right.length ? `<h2>O que está certo</h2><ul>${sum.right.map((s) => `<li><b>${esc(s.label)}</b>: ${s.pass} de ${s.measured} reps dentro (${esc(s.crit)}).</li>`).join('')}</ul>` : ''}
  ${reps.length && sum.notMeasured.length ? `<h2>Não medido</h2><p class="note">${sum.notMeasured.map((s) => esc(s.label)).join(', ')}: ponto fora do quadro ou escondido. Ajuste o enquadramento para medir.</p>` : ''}

  ${reps.length ? `<h2>Repetição a repetição</h2><div class="scroll"><table>
    <thead><tr><th>Rep</th><th>Descida</th><th>Subida</th><th>Amplitude</th><th>Vel. pico</th>${ex.checks.map((k) => `<th>${esc(k.label)}<small>${esc(k.crit)}</small></th>`).join('')}<th>Nota</th><th>Foto</th></tr></thead>
    <tbody>${reps.map((r) => `<tr><td>${r.n}</td><td>${n1(desc(r))} s</td><td>${n1(asc(r))} s</td><td>${n1(r.rom, 0)}°</td><td>${r.peakVel != null ? `${n1(r.peakVel, 2)} m/s` : '—'}</td>${ex.checks.map((k) => cell(r.checks.find((c) => c.id === k.id))).join('')}<td><b>${r.score ?? '—'}</b></td><td><button data-photo="${r.n}">Ver</button></td></tr>`).join('')}</tbody>
  </table></div>

  <h2>Onde perdeu pontos</h2>
  <ul>${reps.map((r) => { const l = E.lossLines(r); return `<li><b>Rep ${r.n} (${r.score ?? '—'}/100)</b>: ${l.length ? l.map(esc).join('; ') : 'sem perda'}${r.checks.some((c) => !c.measured) ? ` · não medido: ${r.checks.filter((c) => !c.measured).map((c) => esc(c.label)).join(', ')}` : ''}</li>` }).join('')}</ul>` : ''}

  <h2>Como a nota é calculada</h2>
  <div class="scroll"><table><thead><tr><th>Checagem</th><th>Critério</th><th>Peso</th></tr></thead>
  <tbody>${ex.checks.map((k) => `<tr><td>${esc(k.label)}</td><td>${esc(k.crit)}</td><td>${k.weight}</td></tr>`).join('')}</tbody></table></div>
  <p class="note">Nota da rep = soma dos pesos aprovados ÷ soma dos pesos medidos × 100. Checagem não medida não tira nem dá ponto.</p>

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
    <button id="rPrompt">Copiar prompt para o Claude</button>
    <button id="rNew">Nova série</button>
  </div>
  ${S.recBlob && reps.length ? '' : `<p class="note">${esc(S.recNote || 'Vídeo anotado indisponível nesta série.')}</p>`}
  <p class="note">A câmera mede geometria e tempo do movimento, não força nem ativação muscular.</p>`

  const R = $('report')
  R.querySelectorAll('[data-photo]').forEach((b) => (b.onclick = () => showPhoto(reps.find((r) => r.n === +b.dataset.photo))))
  const worst = reps.slice().sort((a, b) => (a.score ?? 101) - (b.score ?? 101))[0]
  $('rPhoto').onclick = () => (worst ? showPhoto(worst) : toast('Sem repetição para fotografar.'))
  $('rTxt').onclick = () => copy(E.summaryText(sum, reps))
  $('rCsv').onclick = () => download(new Blob(['\ufeff' + E.csv(reps, ex)], { type: 'text/csv' }), `tecnica-${ex.id}-${sum.date.slice(0, 10)}.csv`)
  if (S.recBlob && reps.length) {
    if (S.rvUrl) URL.revokeObjectURL(S.rvUrl)
    S.rvUrl = bindReview(R, sum.repRows, S.recBlob)
    $('rvSh').onclick = () => shareVideo(S.recBlob, vname(sum.id, S.recBlob))
    $('rvDl').onclick = () => download(S.recBlob, vname(sum.id, S.recBlob))
  }
  $('rPrompt').onclick = () => copy(E.claudePrompt(sum, reps, S.cmp))
  $('rNew').onclick = () => { renderHistory(); show('setup') }
  if ($('cmp30')) $('cmp30').onclick = () => renderReport(30)
  if ($('cmpLast')) $('cmpLast').onclick = () => renderReport(null)
}

// ───────────────────────── utilitários
function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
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
loadModel().catch(() => {})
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
$('modal').onclick = (e) => { if (e.target === $('modal')) closeSheet() }
