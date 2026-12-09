/**
 * Story do Instagram (1080×1920) do treino do dia — padrão Strava: rótulo pequeno em cima, número grande embaixo.
 * Só o treino do dia (funciona já no 1º treino do aluno). Cores e logo da marca; nome do aluno abreviado.
 */
import { aggregateSessions, fmtBR, fmtNum, type ProfileLookup } from '../engine/metrics'
import { focusOf } from '../data/reportData'
import type { Session } from '../domain/types'
import { saveFile } from '../artifact/claude'

export const STORY_HANDLE = '@emanuelcruzz'
/** Mensagem que vai junto com o story (legenda no WhatsApp). */
export const STORY_TEXT = `Tenha orgulho do seu processo! Poste seu treino no Insta e me marque: ${STORY_HANDLE}`

export interface StoryData {
  focus: string
  kg: number // quilos levantados (0 = sem carga registrada)
  sets: number
  exercises: number
  reps: number
  kcal: number
  student: string // "Ana T."
  date: string // "04/12 · treino A"
  /** cardio do mesmo dia (discreto na figurinha): minutos e kcal; 0 = sem cardio */
  cardioMin?: number
  cardioKcal?: number
}

/** "Ana Teixeira Souza" → "Ana S." */
export function shortName(full: string): string {
  const p = full.trim().split(/\s+/)
  return p.length > 1 ? `${p[0]} ${p[p.length - 1][0].toUpperCase()}.` : p[0] ?? ''
}

export function storyData(session: Session, lookup: ProfileLookup, studentName: string, pse: number | null = null): StoryData {
  const a = aggregateSessions([session], lookup, pse != null ? [{ id: 'x', session_id: session.id, pse, reported_by: 'trainer', created_at: '', updated_at: '' }] : [])
  const list = session.exercises.filter((e) => e.valid_sets > 0)
  const reps = list.reduce((t, e) => t + e.reps.reduce((s, r) => s + (r.min + r.max) / 2, 0), 0)
  const label = /^treino/i.test(session.label) ? `treino${session.label.slice(6)}` : `treino ${session.label}`
  return {
    focus: focusOf(a).name || session.muscle_groups.map((g) => g.replace('Perna - ', '')).slice(0, 2).join(' e '),
    kg: Math.round(a.tonnageKg),
    sets: a.validSets,
    exercises: list.length,
    reps: Math.round(reps),
    kcal: Math.round(a.kcal),
    student: shortName(studentName),
    date: `${fmtBR(session.date)} · ${label}`,
  }
}

const loadImg = (src: string) => new Promise<HTMLImageElement | null>((ok) => {
  const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src
})

/** Quebra o título em até 2 linhas pela largura. */
function wrap(c: CanvasRenderingContext2D, txt: string, w: number): string[] {
  const words = txt.split(' '), out: string[] = []
  let line = ''
  for (const wd of words) {
    const t = line ? `${line} ${wd}` : wd
    if (c.measureText(t).width > w && line) { out.push(line); line = wd } else line = t
  }
  if (line) out.push(line)
  return out.slice(0, 2)
}

export async function renderStory(s: StoryData, brand: { primary: string; accent: string; logo: string | null }): Promise<Blob> {
  const W = 1080, H = 1920, M = 88
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const c = cv.getContext('2d')!
  const F = (px: number, bold = true) => `${bold ? 800 : 500} ${px}px Inter, "Helvetica Neue", Helvetica, Arial, sans-serif`
  const INK = brand.primary, SUB = '#64748B', LINE = '#E2E8F0'
  const spaced = (t: string, x: number, y: number, px: number, color: string, gap: number) => {
    c.font = F(px); c.fillStyle = color
    let cx = x
    for (const ch of t) { c.fillText(ch, cx, y); cx += c.measureText(ch).width + gap }
  }
  // fundo e cabeçalho com a logo
  c.fillStyle = '#F5F6F7'; c.fillRect(0, 0, W, H)
  c.fillStyle = brand.primary; c.fillRect(0, 0, W, 290)
  c.fillStyle = brand.accent; c.fillRect(0, 290, W, 10)
  const logo = brand.logo ? await loadImg(brand.logo) : null
  if (logo) {
    const h = 290, w = h * (logo.width / logo.height)
    c.globalCompositeOperation = 'lighten' // fundo preto da logo some no cabeçalho
    c.drawImage(logo, (W - w) / 2, 0, w, h)
    c.globalCompositeOperation = 'source-over'
  } else { c.font = F(56); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText('MANU TEAM', W / 2, 170); c.textAlign = 'left' }

  // conteúdo centralizado na área entre o cabeçalho e o rodapé
  c.font = F(88)
  const title = wrap(c, s.focus || 'Treino do dia', W - 2 * M)
  const hasKg = s.kg > 0
  const stats: [string, number][] = hasKg
    ? [['SÉRIES', s.sets], ['EXERCÍCIOS', s.exercises], ['REPETIÇÕES', s.reps], ['KCAL', s.kcal]]
    : [['EXERCÍCIOS', s.exercises], ['REPETIÇÕES', s.reps], ['KCAL', s.kcal]]
  const blockH = 30 + 34 + title.length * 96 + 130 + 36 + 200 + 70 + 160
  let y = 300 + (1640 - 300 - blockH) / 2 + 30
  spaced('TREINO DE HOJE', M, y, 30, brand.accent, 7)
  y += 34
  c.font = F(88); c.fillStyle = INK
  for (const l of title) { y += 96; c.fillText(l, M, y - 14) }
  y += 130
  spaced(hasKg ? 'QUILOS LEVANTADOS' : 'SÉRIES DE TRABALHO', M, y, 28, SUB, 5)
  y += 200
  let big = hasKg ? `${fmtNum(s.kg)} kg` : String(s.sets), px = 192
  c.font = F(px); while (c.measureText(big).width > W - 2 * M && px > 100) { px -= 8; c.font = F(px) }
  c.fillStyle = brand.accent; c.fillText(big, M - 6, y)
  y += 70
  c.fillStyle = LINE; c.fillRect(M, y, W - 2 * M, 2)
  y += 30
  const colW = (W - 2 * M) / stats.length
  stats.forEach(([k, v], i) => {
    const x = M + i * colW + (i ? 32 : 0)
    if (i) { c.fillStyle = LINE; c.fillRect(M + i * colW, y + 10, 2, 120) }
    spaced(k, x, y + 40, 24, SUB, 2)
    c.font = F(76); c.fillStyle = INK; c.fillText(fmtNum(v), x, y + 124)
  })

  // rodapé: aluno abreviado, data e @
  c.font = F(40); c.fillStyle = INK; c.fillText(s.student, M, H - 170)
  c.font = F(30, false); c.fillStyle = SUB; c.fillText(s.date, M, H - 108)
  c.textAlign = 'right'; c.fillText(STORY_HANDLE, W - M, H - 108); c.textAlign = 'left'
  return new Promise((ok) => cv.toBlob((b) => ok(b!), 'image/png'))
}

/** Logo recortada só no "MANU" (sem a borda preta sobrando e sem o "PERSONAL TRAINER"). */
async function logoCutout(src: string): Promise<HTMLCanvasElement | null> {
  const img = await loadImg(src)
  if (!img) return null
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height
  const c = cv.getContext('2d')!
  c.drawImage(img, 0, 0)
  const d = c.getImageData(0, 0, cv.width, cv.height)
  // linhas e colunas com desenho claro; só o bloco "MANU" (o maior), sem o "PERSONAL TRAINER" embaixo
  const W = cv.width, Hh = cv.height
  const lit = (x: number, y: number) => Math.max(d.data[(y * W + x) * 4], d.data[(y * W + x) * 4 + 1], d.data[(y * W + x) * 4 + 2]) > 90
  const rowOn = Array.from({ length: Hh }, (_, y) => { for (let x = 0; x < W; x++) if (lit(x, y)) return true; return false })
  let best: [number, number] = [0, -1], st = -1
  for (let y = 0; y <= Hh; y++) {
    if (y < Hh && rowOn[y]) { if (st < 0) st = y } else if (st >= 0) { if (y - st > best[1] - best[0]) best = [st, y - 1]; st = -1 }
  }
  const [y0, y1] = best
  let x0 = W, x1 = 0
  for (let y = y0; y <= y1; y++) for (let x = 0; x < W; x++) if (lit(x, y)) { if (x < x0) x0 = x; if (x > x1) x1 = x }
  if (x1 <= x0) return null
  // recorte da logo ORIGINAL (fundo preto mantido): o gorila preto dentro do "A" continua aparecendo
  const out = document.createElement('canvas'); out.width = x1 - x0 + 1; out.height = y1 - y0 + 1
  out.getContext('2d')!.drawImage(img, -x0, -y0)
  return out
}

/**
 * Figurinha transparente (estilo Strava): logo e números em branco, com sombra leve, sem fundo.
 * O aluno cola em cima da própria foto no story (figurinhas → Galeria).
 */
export async function renderSticker(s: StoryData, brand: { logo: string | null }): Promise<Blob> {
  const PAD = 40, F = (px: number, w = 800) => `${w} ${px}px Inter, "Helvetica Neue", Helvetica, Arial, sans-serif`
  const hasKg = s.kg > 0
  const big = hasKg ? `${fmtNum(s.kg)} kg` : String(s.sets)
  const stats: [string, number][] = hasKg
    ? [['SÉRIES', s.sets], ['EXERCÍCIOS', s.exercises], ['REPETIÇÕES', s.reps], ['KCAL', s.kcal]]
    : [['EXERCÍCIOS', s.exercises], ['REPETIÇÕES', s.reps], ['KCAL', s.kcal]]
  const foot = `${s.student} · ${s.date} · ${STORY_HANDLE}`
  const cardio = s.cardioMin ? `+ ${fmtNum(s.cardioMin)} min de cardio${s.cardioKcal ? ` · ${fmtNum(s.cardioKcal)} kcal` : ''}` : ''
  const logo = brand.logo ? await logoCutout(brand.logo) : null
  const LOGO_H = 72, BP = 16 // logo "MANU" num selo preto justo (o gorila aparece)
  const logoW = logo ? LOGO_H * logo.width / logo.height : 0
  // mede para a figurinha ter só o tamanho do conteúdo
  const m = document.createElement('canvas').getContext('2d')!
  const tw = (t: string, f: string, gap = 0) => { m.font = f; return m.measureText(t).width + gap * t.length }
  const colW = stats.map(([k, v]) => Math.max(tw(k, F(19), 3), tw(fmtNum(v), F(54))) + 44)
  const W = Math.ceil(PAD * 2 + Math.max(tw(big, F(124)), tw(s.focus, F(54)), colW.reduce((a, b) => a + b, 0) - 44, tw(foot, F(24, 500)), tw(cardio, F(28, 600)), logo ? logoW + 2 * BP : 0))
  const H = PAD * 2 + (logo ? LOGO_H + 2 * BP + 36 : 0) + 30 + 64 + 40 + 30 + 120 + 40 + 26 + 60 + 40 + 26 + (cardio ? 44 : 0)
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const c = cv.getContext('2d')!
  c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 16; c.shadowOffsetY = 2
  c.fillStyle = '#ffffff'
  const spaced = (t: string, x: number, y: number, px: number, gap: number) => {
    c.font = F(px, 700); let cx = x
    for (const ch of t) { c.fillText(ch, cx, y); cx += c.measureText(ch).width + gap }
  }
  let y = PAD
  if (logo) {
    c.fillStyle = '#000000'; c.beginPath(); c.roundRect(PAD, y, logoW + 2 * BP, LOGO_H + 2 * BP, 16); c.fill()
    c.shadowColor = 'transparent'; c.drawImage(logo, PAD + BP, y + BP, logoW, LOGO_H)
    c.shadowColor = 'rgba(0,0,0,0.55)'; c.fillStyle = '#ffffff'
    y += LOGO_H + 2 * BP + 36
  }
  y += 22; spaced('TREINO DE HOJE', PAD, y, 22, 4)
  y += 64; c.font = F(54); c.fillText(s.focus || 'Treino do dia', PAD, y - 8)
  y += 40 + 22; spaced(hasKg ? 'QUILOS LEVANTADOS' : 'SÉRIES DE TRABALHO', PAD, y, 22, 4)
  y += 120; c.font = F(124); c.fillText(big, PAD - 4, y - 6)
  y += 40 + 19
  let x = PAD
  stats.forEach(([k, v], i) => {
    spaced(k, x, y, 19, 3)
    c.font = F(54); c.fillText(fmtNum(v), x, y + 60)
    x += colW[i]
  })
  // cardio do dia: uma linha discreta logo abaixo dos números
  if (cardio) { y += 60 + 40 + 6; c.font = F(28, 600); c.fillText(cardio, PAD, y); y += 44 - 6 - 40 - 60 }
  y += 60 + 40 + 24; c.font = F(24, 500); c.fillText(foot, PAD, y)
  return new Promise((ok) => cv.toBlob((b) => ok(b!), 'image/png'))
}

/** Momento de mandar o story (botão em destaque): 1º treino ou recorde de carga. null = dia comum (botão discreto). */
export function storyMoment(session: Session, bests: Record<string, number>, first: boolean): string | null {
  if (first) return '1º treino'
  const pr = session.exercises.some((e) => {
    const peak = Math.max(e.load_kg ?? 0, ...(e.loads ?? []).map((k) => k ?? 0))
    return peak > 0 && bests[e.exercise_key] != null && peak > bests[e.exercise_key]
  })
  return pr ? 'recorde' : null
}

/** Story pronto do treino (gera a imagem já ao abrir: o botão compartilha na hora). */
export async function makeStory(session: Session, lookup: ProfileLookup, pse: number | null, studentName: string, brand: { primary: string; accent: string; logo: string | null }): Promise<Blob> {
  // figurinha transparente; para voltar ao story preenchido: renderStory(storyData(...), brand)
  const { cardioSummary } = await import('../data/repo')
  const cd = await cardioSummary(session.student_id, session.date, session.date).catch(() => null)
  return renderSticker({ ...storyData(session, lookup, studentName, pse), cardioMin: cd?.minutes ?? 0, cardioKcal: cd?.kcal ?? 0 }, brand)
}

/** Envia o story (no celular abre o compartilhar: escolha o Instagram). No computador baixa o PNG. */
export async function shareStory(blob: Promise<Blob> | Blob, filename: string) {
  const name = filename.replace(/\.(pdf|png)$/i, '') + '-story.png'
  const file = new File([await blob], name, { type: 'image/png' })
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
  if (nav.canShare?.({ files: [file] })) {
    // só a imagem: com legenda junto o WhatsApp recomprime e a figurinha perde a transparência.
    // a mensagem vai para a área de transferência (é só colar na conversa)
    void navigator.clipboard?.writeText(STORY_TEXT).catch(() => {})
    try { await nav.share({ files: [file] }); return } catch { /* cancelado: salva */ }
  }
  await saveFile(name, file)
}

/** Salva o story no aparelho (sem abrir o compartilhar). */
export async function saveStory(blob: Promise<Blob> | Blob, filename: string) {
  await saveFile(filename.replace(/\.(pdf|png)$/i, '') + '-story.png', await blob)
}
