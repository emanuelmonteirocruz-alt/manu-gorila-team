/**
 * Proxy do calendário (Vercel Function): o navegador não consegue ler o link iCal do Google direto (CORS).
 * Só aceita endereços de calendário conhecidos (Google, iCloud, Outlook) — não é um proxy aberto.
 * GET /api/ics?url=<endereço secreto no formato iCal>
 */
const ALLOWED = [/^calendar\.google\.com$/, /^p\d+-caldav\.icloud\.com$/, /^outlook\.(office365|live)\.com$/]

export default async function handler(req, res) {
  const raw = String(req.query?.url ?? '')
  let u
  try { u = new URL(raw.replace(/^webcal:/i, 'https:')) } catch { return res.status(400).send('link inválido') }
  if (u.protocol !== 'https:' || !ALLOWED.some((re) => re.test(u.hostname))) return res.status(400).send('só links de calendário do Google, iCloud ou Outlook')
  try {
    const r = await fetch(u.toString(), { headers: { 'User-Agent': 'agenda-proxy' } })
    if (!r.ok) return res.status(r.status).send('o calendário recusou o link (confira se é o endereço secreto em formato iCal)')
    const text = await r.text()
    if (!/BEGIN:VCALENDAR/.test(text)) return res.status(422).send('o link não devolveu um calendário iCal')
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
    res.setHeader('Cache-Control', 'private, max-age=120')
    return res.status(200).send(text)
  } catch {
    return res.status(502).send('não consegui falar com o calendário agora')
  }
}
