import * as E from './engine.js'

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0'
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'
const HKEY = 'manuLiveHistory.v1'
const BR = '#0f6e7a', OK = '#34c759', BAD = '#ff3b30', YEL = '#ffd60a', TEAL = '#4fd1c5', AMBER = '#ffb340'

const $ = (id) => document.getElementById(id)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const n1 = (v, d = 1) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d).replace('.', ','))
const num = (id) => { const v = parseFloat($(id).value.replace(',', '.')); return Number.isFinite(v) && v > 0 ? v : null }
const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600) }

// ───────────────────────── modelo
let PoseLandmarker_ = null
let lmk = null, lmkP = null, lmkDel = 'GPU', lmkFs = null, lmkOpt = null
function loadModel() {
  lmkP ??= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import(`${MP}/vision_bundle.mjs`)
    const fs = await FilesetResolver.forVisionTasks(`${MP}/wasm`)
    lmkFs = fs
    const opt = lmkOpt = (delegate) => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 })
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
    ? h.map((x) => `<div><span>${esc(new Date(x.date).toLocaleDateString('pt-BR'))} · ${esc(x.student || 'sem nome')} · ${esc(x.exerciseName)}${x.load ? ` · ${esc(n1(x.load))} kg` : ''}</span><b>${x.avgScore != null ? `${x.avgScore}% no padrão` : '—'}</b>${x.hasVideo ? `<button data-rever="${esc(x.id)}">Rever vídeo</button>` : ''}</div>`).join('') + '<button id="clearHist" style="margin-top:8px">Apagar histórico</button>'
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

const bench = { ms: 0, n: 0, tried: false, gpuAvg: 0 }
/** Mede o tempo por quadro; se o GPU estiver lento (comum em aparelhos sem GPU útil), testa o CPU e fica com o mais rápido. Mesmo modelo, mesma qualidade. */
async function tuneDelegate() {
  if (bench.n < 10 || (bench.tried && !bench.after)) return false
  const avg = bench.ms / bench.n
  if (bench.after) {
    bench.after = false
    if (lmkDel === 'CPU' && avg >= bench.gpuAvg) {
      try { const back = await PoseLandmarker_.createFromOptions(lmkFs, lmkOpt('GPU')); lmk.close?.(); lmk = back; lmkDel = 'GPU'; return true } catch { return false }
    }
    return false
  }
  if (lmkDel === 'GPU' && avg > 110 && PoseLandmarker_) {
    bench.tried = true; bench.gpuAvg = avg
    try { const next = await PoseLandmarker_.createFromOptions(lmkFs, lmkOpt('CPU')); lmk.close?.(); lmk = next; lmkDel = 'CPU'; bench.ms = 0; bench.n = 0; bench.after = true; return true } catch { return false }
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
  S.frames = []; S.calibFrames = oks; S.sideUsed = side
  if ('requestVideoFrameCallback' in v) {
    // reproduz e analisa cada quadro que o aparelho consegue processar; o vídeo desacelera sozinho se o aparelho for lento
    await seek(v, 0)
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
        const ev = S.sess.push(F)
        if (ev.includes('extreme')) captureKey(v, F)
        if (n++ % 3 === 0) { ctx.drawImage(v, 0, 0, W, H); skeleton(ctx, F, new Set()) }
        avg = 0.7 * avg + 0.3 * (performance.now() - t0)
        if (!bench.tried || bench.after) {
          bench.ms += tDet; bench.n++
          if (bench.n >= 10) { v.pause(); tuneDelegate().then((sw) => { if (sw) { bench.ms = 0; bench.n = 0 } avg = 100; v.play().catch(done); v.requestVideoFrameCallback(onFrame) }); return }
        }
        try { v.playbackRate = Math.max(0.25, Math.min(1, 110 / avg)) } catch {}
        uploadStage(`Analisando… ${S.sess.count} rep(s) até agora`, 0.1 + 0.9 * Math.min(1, meta.mediaTime / dur))
        if (meta.mediaTime >= dur - 0.05) return done()
        v.requestVideoFrameCallback(onFrame)
      }
      v.requestVideoFrameCallback(onFrame)
      v.play().catch(done)
    })
    if (S.abort) return
    S.auto = false
    await finish()
    return
  }
  const step = Math.max(1 / 10, dur / 900)
  for (let t = 0, i = 0; t <= dur && !S.abort; t += step, i++) {
    await seek(v, Math.min(t, dur))
    const F = detectAt(v, W, H, v.currentTime)
    S.frames.push(F)
    const ev = S.sess.push(F)
    if (ev.includes('extreme')) captureKey(v, F)
    if (i % 5 === 0) { ctx.drawImage(v, 0, 0, W, H); skeleton(ctx, F, new Set()) }
    uploadStage(`Analisando… ${S.sess.count} rep(s) até agora`, 0.1 + 0.9 * Math.min(1, t / dur))
    if (i % 4 === 0) await idle()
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
  const out = (r.metrics || []).filter((m) => !m.inside).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
  const lf = (r.lineFails || [])[0]
  S.flash = {
    n: r.n, kind: lf ? 'line' : r.score == null ? 'learn' : out.length ? 'vary' : 'in', within: r.within, total: r.measuredN,
    why: lf ? `${lf.label}: ${lf.txt}` : out[0] ? E.varyText(out[0]) : null, until: performance.now() + (lf ? 3200 : 2500),
  }
  if (navigator.vibrate) try { navigator.vibrate(40) } catch {}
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
  const bad = badBones(sess?.liveIssues || [])
  if (F.lm) skeleton(ctx, F, bad)
  if (!sess || S.mode === 'framing') return

  // trajetória e marcadores
  const last = sess.reps.at(-1)
  if (S.showPath) {
    if (sess.cur) {
      dotted(ctx, sess.lastPath, 'rgba(255,214,10,.35)', u)
      dotted(ctx, sess.cur.path, YEL, u)
    } else if (last) dotted(ctx, last.path, YEL, u)
  }

  // ângulo principal no vértice
  const raw = F.lm ? E.signal(F, S.ex, sess.side) : null
  if (raw != null) {
    const vx = E.mid(F, S.ex.joint[1], sess.side)
    if (vx) tag(ctx, S.ex.sigShow ? S.ex.sigShow(raw)[1] : `${Math.round(raw)}°`, vx.x + 14 * u, vx.y - 10 * u, u, '#fff', 'rgba(15,110,122,.9)', 16)
  } else if (S.mode === 'running') {
    tag(ctx, 'Ponto principal não visível: quadro fora das métricas', 16 * u, H - 20 * u, u, '#fff', 'rgba(217,58,43,.9)')
  }

  // painel ao vivo: compacto por padrão (não cobre ombros e braços); toque na tela alterna o detalhado
  const full = S.expanded
  const pw = full ? Math.min(W * 0.62, 300 * u) : Math.min(W * 0.4, 190 * u), x0 = 8 * u, y0 = 8 * u
  const lines = (full ? 5 : 2) + (S.ex.checks.some((k) => k.pat) ? 1 : 0)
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
    ctx.font = `700 ${(full ? 13.5 : 15) * u}px system-ui,sans-serif`; ctx.fillStyle = color; ctx.fillText(val, tx + (full ? 112 : 74) * u, y)
  }
  const scores = sess.reps.map((r) => r.score)
  const anterior = scores.length > 1 ? scores.slice(-7, -1).map((x) => (x == null ? '—' : `${x}%`)).join(' · ') : '—'
  const sh = raw != null ? (S.ex.sigShow ? S.ex.sigShow(raw) : ['Ângulo', `${Math.round(raw)}°`]) : [S.ex.sigShow ? S.ex.sigShow(0)[0] : 'Ângulo', 'não medido']
  row(sh[0], sh[1], raw != null ? '#fff' : BAD)
  if (S.ex.checks.some((k) => k.pat)) row('Movimento', !last ? '—' : last.lineFails?.length ? 'fora do padrão' : 'no padrão', !last ? '#fff' : last.lineFails?.length ? BAD : TEAL)
  row('Padrão', !last ? '—' : last.score == null ? `registrando (${sess.count}/${E.MIN_PATTERN})` : `${last.within}/${last.measuredN} no padrão`, last?.score == null ? '#fff' : last.within === last.measuredN ? TEAL : AMBER)
  if (full) {
    row('Anteriores', anterior)
    const mpp0 = sess.mpp
    row('Velocidade', mpp0 ? `${n1(Math.abs(sess.vel ?? 0), 2)} m/s ${sess.vel > 0.05 ? '↑' : sess.vel < -0.05 ? '↓' : ''}` : 'sem altura = sem m/s')
    row('Excêntrica', last ? `${n1(last.ecc)} s` : '—')
  }
  const mpp = sess.mpp
  const items = last ? last.checks.filter((c) => c.measured).map((c) => ({ nm: !c.measured, line: !!c.pat && c.measured, bad: !!c.pat && c.measured && !c.ok, out: !c.pat && c.inside === false, txt: `${c.label}: ${c.txt}${!c.pat && c.inside === false ? ` · seu padrão ${c.patTxt}` : ''}` })) : []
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
      ctx.fillStyle = it.nm ? '#aeb9be' : it.bad ? '#ff6a5e' : it.out ? AMBER : '#fff'
      ctx.fillText(`${it.nm ? '–' : it.bad ? '✗' : it.line ? '✓' : it.out ? '↔' : '•'} ${it.txt}`, 22 * u, by + 24 * u + i * lh)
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
    const x = Math.max(W * 0.42, 150 * u), w = W - x - 8 * u, h = (f.why ? 58 : 38) * u, y = 8 * u
    ctx.fillStyle = f.kind === 'line' ? 'rgba(190,40,30,.95)' : f.kind === 'vary' ? 'rgba(176,112,0,.93)' : f.kind === 'in' ? 'rgba(15,110,122,.93)' : 'rgba(60,70,76,.93)'
    roundRect(ctx, x, y, w, h, 10 * u); ctx.fill()
    ctx.fillStyle = '#fff'; ctx.font = `800 ${(f.kind === 'line' ? 14.5 : 16) * u}px system-ui,sans-serif`
    const head = f.kind === 'line' ? `Rep ${f.n} · fora do padrão` : f.kind === 'learn' ? `Rep ${f.n} · registrando padrão` : f.kind === 'in' ? `Rep ${f.n} · no seu padrão` : `Rep ${f.n} · variou do padrão`
    ctx.fillText(head, x + 10 * u, y + 24 * u)
    if (f.why) { ctx.font = `600 ${13 * u}px system-ui,sans-serif`; ctx.fillText(f.why.length > 36 ? `${f.why.slice(0, 35)}…` : f.why, x + 10 * u, y + 45 * u) }
  }
}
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
  const lines = rep && F ? rep.checks.map((x) => ({ col: !x.measured ? '#aeb9be' : x.pat && !x.ok ? '#ff6a5e' : !x.pat && x.inside === false ? AMBER : '#fff', t: `${!x.measured ? '–' : x.pat ? (x.ok ? '✓' : '✗') : x.inside === false ? '↔' : '•'} ${x.label}: ${x.txt}${!x.pat && x.inside === false ? `  · seu padrão ${x.patTxt}` : ''}` })) : []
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
    t0: Math.max(0, r.t0 - o), t1: Math.max(0, r.t1 - o),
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
    const tp = () => { ctx.beginPath(); r.target.forEach(([, x, y], i) => { const [a, b] = P(x, y); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b) }) }
    ctx.setLineDash([]); ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = 9 * u; tp(); ctx.stroke()
    ctx.strokeStyle = '#3df06a'; ctx.lineWidth = 5 * u; tp(); ctx.stroke()
    ctx.setLineDash([12 * u, 8 * u]); ctx.strokeStyle = '#ff6a5e'; ctx.lineWidth = 5 * u
    ctx.beginPath(); let first = true
    for (const [pt, x, , ay] of r.target) { if (pt > t) break; const [a, b] = P(x, ay); first ? ctx.moveTo(a, b) : ctx.lineTo(a, b); first = false }
    ctx.stroke(); ctx.restore()
    const last = r.target.filter((p) => p[0] <= t).at(-1) ?? r.target[0]
    const [a, b] = P(last[1], last[2])
    ctx.fillStyle = '#3df06a'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.arc(a, b, 10 * u, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.font = `700 ${13 * u}px system-ui,sans-serif`
    const lw = Math.max(ctx.measureText('verde: quadril na linha do calcanhar (simulação)').width, ctx.measureText('vermelho tracejado: como subiu').width)
    const lx = ctx.canvas.width - lw - 18 * u
    tag(ctx, 'verde: quadril na linha do calcanhar (simulação)', lx, 178 * u, u, '#fff', 'rgba(15,110,122,.92)', 13)
    tag(ctx, 'vermelho tracejado: como subiu', lx, 202 * u, u, '#fff', 'rgba(190,40,30,.92)', 13)
  }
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
  if (sum.reps > 0) { h.push(sum); S.saved = saveHistory(h) } else S.saved = false
  renderReport()
  show('report')
}

/** Gera o vídeo anotado do vídeo enviado (reproduz em tempo normal sobre o canvas e grava), com guias opcionais fixas no vídeo. */
async function renderExport(opts) {
  const v = $('vid'), cv = $('cv'), ctx = cv.getContext('2d')
  const report = S.sess, sum = S.entry, W = v.videoWidth, H = v.videoHeight, dur = v.duration
  const rows = report.reps.map((r) => packRep(r, 0))
  const fresh = new E.Session(S.ex, { side: S.sideUsed, heightCm: num('height') })
  for (const F of S.calibFrames || []) fresh.calibrate(F)
  S.abort = false; S.auto = true; S.source = 'file'; S.mode = 'running'; S.flash = null; S.sess = fresh; S.showPath = false
  cv.width = W; cv.height = H
  show('stage'); $('framing').hidden = false
  for (const id of ['start', 'flip', 'stop', 'snap']) $(id).hidden = true
  $('fTitle').textContent = `${S.ex.name} — gerando o vídeo anotado`
  $('fTips').innerHTML = '<li>Roda em tempo normal, sem pular. Não troque de aba até terminar.</li>'
  v.muted = true; v.pause(); v.playbackRate = 1
  await seek(v, 0)
  ctx.drawImage(v, 0, 0, W, H)
  startRecording()
  S.recT0 = performance.now() / 1000
  const frames = S.frames
  let fi = 0, lastF = null
  try {
    await v.play()
    await new Promise((done) => {
      const tick = () => {
        if (S.abort || v.ended || v.currentTime >= dur - 0.04) return done()
        const t = v.currentTime
        while (fi < frames.length && frames[fi].t <= t) { lastF = frames[fi++]; if (fresh.push(lastF).includes('rep')) onRep() }
        ctx.drawImage(v, 0, 0, W, H)
        if (lastF) draw(ctx, lastF)
        drawGuides(ctx, 1, 0, 0, rows, t, opts, U(W, H))
        uploadStage(`Gerando vídeo… ${Math.round((t / dur) * 100)}%`, t / dur)
        requestAnimationFrame(tick)
      }
      tick()
    })
  } catch {}
  v.pause()
  await stopRecording()
  S.sess = report; S.mode = 'done'; S.auto = false
  if (S.abort || !S.recBlob) { renderReport(); show('report'); toast('Não foi possível gerar o vídeo neste navegador.'); return }
  sum.repRows = report.reps.map((r) => ({ ...sum.repRows.find((x) => x.n === r.n), t0: Math.max(0, r.t0), t1: Math.max(0, r.t1), guide: null }))
  sum.baked = { path: !!opts.path, target: !!opts.target }
  S.vidSaved = false
  try { await vPut(sum.id, S.recBlob); S.vidSaved = true; sum.hasVideo = true; await vPrune() } catch { sum.hasVideo = false }
  saveHistory(history().map((h) => (h.id === sum.id ? { ...h, hasVideo: sum.hasVideo, repRows: sum.repRows, baked: sum.baked, vw: W, vh: H } : h)))
  renderReport(); show('report')
}

/** Player do vídeo anotado + uma ficha por repetição (toque para ir direto àquela repetição). */
function reviewHtml(rows, overlay = true) {
  const fl = E.fatigueLine(rows)
  const hasTarget = rows.some((r) => r.guide?.target)
  return `<div class="review">
    <div class="vw"><video id="rvVid" controls playsinline preload="auto"></video><canvas id="rvOv"></canvas></div>
    ${overlay ? `<div class="actions"><button id="rvPath" aria-pressed="false">Trajetória: off</button>${hasTarget ? '<button id="rvTgt" aria-pressed="false">Correção: off</button>' : ''}</div>` : ''}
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
  tog('#rvPath', 'path', 'Trajetória'); tog('#rvTgt', 'target', 'Correção')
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
  const hist = history()
  const prev = E.findPrevious(hist, sum, cmpDays)
  const prev30 = E.findPrevious(hist, sum, 30)
  const cmp = prev ? E.compare(prev, sum) : null
  S.cmp = cmp
  const desc = (r) => (ex.conDir > 0 ? r.ecc : r.conT), asc = (r) => (ex.conDir > 0 ? r.conT : r.ecc)
  const cell = (c) => `<td class="${!c.measured ? 'nm' : c.pat && !c.ok ? 'bad' : !c.pat && c.inside === false ? 'var' : ''}">${!c.measured ? 'não medido' : `${c.pat && !c.ok ? '✗ ' : !c.pat && c.inside === false ? '↔ ' : ''}${esc(c.txt)}`}</td>`
  const flLine = E.fatigueLine(sum.repRows)
  const typical = sum.stats.filter((p) => p.median != null)
  const headline = [sum.student, new Date(sum.date).toLocaleDateString('pt-BR'), sum.load ? `${n1(sum.load)} kg` : null].filter(Boolean).map(esc).join(' · ')
  const shownChecks = ex.checks.filter((k) => !(sum.lateral && k.frontalOnly))
  const vAvg = sum.avgPeakVel != null ? `${n1(sum.avgPeakVel, 2)} m/s` : sum.calibrated ? '—' : 'sem calibração'
  $('report').innerHTML = `
  <h1>${esc(ex.name)}</h1><p class="note">${headline}</p>
  ${S.source === 'file' && !S.recBlob && reps.length ? `<h2>Vídeo para o aluno</h2><p class="note">Gera o vídeo anotado (esqueleto, aviso de repetição fora do padrão) em tempo normal, ${esc(n1(S.ex ? (document.getElementById('vid').duration || 0) : 0, 0))} s. Escolha o que entra no vídeo:</p>
  <div class="chips"><label class="chip"><input type="checkbox" id="exPath"> Trajetória</label>${reps.some((r) => r.target) ? '<label class="chip"><input type="checkbox" id="exTgt" checked> Correção (simulação)</label>' : ''}</div>
  <div class="actions"><button id="exGen" class="primary">Gerar vídeo anotado</button></div>` : ''}
  ${S.recBlob && reps.length ? `<h2>Vídeo da série</h2>${reviewHtml(sum.repRows, !sum.baked)}<div class="actions"><button id="rvSh" class="primary">Compartilhar vídeo</button><button id="rvDl">Baixar vídeo</button></div>${S.vidSaved ? '<p class="note">Vídeo salvo neste aparelho: fica no histórico em "Rever vídeo".</p>' : '<p class="note">Não foi possível guardar o vídeo no aparelho (sem espaço ou armazenamento bloqueado): baixe agora.</p>'}` : ''}
  ${!reps.length ? '<div class="warn"><b>Nenhuma repetição completa contada.</b>Confira o enquadramento (corpo inteiro, ângulo indicado) e se o movimento passou dos limiares do exercício.</div>' : ''}
  <div class="kpis">
    <div><span>Repetições</span><b>${sum.reps}</b></div>
    ${sum.line?.length ? `<div><span>Movimento no padrão do exercício</span><b>${sum.reps - (sum.lineRepsOut?.length || 0)} de ${sum.reps}</b></div>` : ''}
    <div><span>Métricas no padrão do aluno</span><b>${sum.avgScore != null ? `${sum.avgScore}%` : '—'}</b></div>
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

  ${reps.length && sum.line?.length ? `<h2>Padrão do exercício (movimento)</h2>
  <div class="scroll"><table><thead><tr><th>Medida</th><th>Linha do exercício</th><th>Reps fora</th></tr></thead>
  <tbody>${sum.line.filter((l) => !(sum.lateral && ex.checks.find((k) => k.id === l.id)?.frontalOnly)).map((l) => `<tr><td>${esc(l.label)}</td><td>${esc(l.crit)}</td><td class="${l.fail ? 'bad' : ''}">${l.measured ? (l.fail ? `reps ${l.failReps.join(', ')}: ${esc(l.worst)}` : 'nenhuma') : 'não medido'}</td></tr>`).join('')}</tbody></table></div>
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
  ${reps.length && sum.notMeasured.length ? `<h2>Não medido</h2><p class="note">${sum.notMeasured.filter((k) => !(sum.lateral && ex.checks.find((x) => x.id === k.id)?.frontalOnly)).map((k) => esc(k.label)).join(', ')}: ponto fora do quadro ou escondido. Ajuste o enquadramento para medir.</p>` : ''}

  ${reps.length ? `<h2>Repetição a repetição</h2><div class="scroll"><table>
    <thead><tr><th>Rep</th><th>Descida</th><th>Subida</th><th>Amplitude</th><th>Vel. pico</th>${shownChecks.map((k) => `<th>${esc(k.label)}</th>`).join('')}<th>No padrão</th><th>Foto</th></tr></thead>
    <tbody>${reps.map((r) => `<tr><td>${r.n}</td><td>${n1(desc(r))} s</td><td>${n1(asc(r))} s</td><td>${n1(r.rom, 0)}°</td><td>${r.peakVel != null ? `${n1(r.peakVel, 2)} m/s` : '—'}</td>${shownChecks.map((k) => cell(r.checks.find((c) => c.id === k.id))).join('')}<td><b>${r.score == null ? '—' : `${r.within}/${r.measuredN}`}</b></td><td><button data-photo="${r.n}">Ver</button></td></tr>`).join('')}</tbody>
  </table></div><p class="note">↔ marca o valor que saiu do padrão do próprio aluno.</p>` : ''}

  <details class="card"><summary>Referências gerais</summary>
    <div class="scroll"><table><thead><tr><th>Medida</th><th>Referência</th></tr></thead>
    <tbody>${ex.checks.map((k) => `<tr><td>${esc(k.label)}</td><td>${esc(k.crit)}</td></tr>`).join('')}</tbody></table></div>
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
    <button id="rPrompt">Copiar prompt para o Claude</button>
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
  if ($('exGen')) $('exGen').onclick = () => renderExport({ path: $('exPath').checked, target: !!$('exTgt')?.checked })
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
