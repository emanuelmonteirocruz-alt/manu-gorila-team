/**
 * Google Agenda → Agenda do app. O treinador cola o "endereço secreto no formato iCal" da agenda dele;
 * o app lê os eventos (inclusive os que se repetem toda semana, exceções e cancelamentos) e reconhece
 * o aluno pelo nome escrito no evento ("Maria Vitória", "Personal William"...).
 */
import ICAL from 'ical.js'
import { normalizeKey } from '../engine/exerciseSeed'

export interface CalEvent { uid: string; title: string; date: string; time: string; minutes: number; studentId?: string }

const pad = (n: number) => String(n).padStart(2, '0')
const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

/** Eventos com horário entre `from` e `to` (YYYY-MM-DD, inclusive), já com as repetições expandidas. */
export function eventsBetween(ics: string, from: string, to: string): Omit<CalEvent, 'studentId'>[] {
  const root = new ICAL.Component(ICAL.parse(ics))
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz)
  const start = new Date(from + 'T00:00:00'), end = new Date(to + 'T23:59:59')
  const all = root.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v))
  // exceções (um dia remarcado de um evento repetido) entram no evento principal
  const masters = new Map<string, ICAL.Event>()
  for (const e of all) if (!e.isRecurrenceException()) masters.set(e.uid, e)
  for (const e of all) if (e.isRecurrenceException()) masters.get(e.uid)?.relateException(e)
  const out: Omit<CalEvent, 'studentId'>[] = []
  const push = (uid: string, title: string, s: ICAL.Time, e: ICAL.Time) => {
    if (s.isDate) return // evento de dia inteiro não é atendimento
    const sd = s.toJSDate(), ed = e.toJSDate()
    if (sd < start || sd > end) return
    out.push({ uid, title: title.trim(), date: isoDate(sd), time: hhmm(sd), minutes: Math.max(15, Math.round((ed.getTime() - sd.getTime()) / 60000)) })
  }
  for (const ev of masters.values()) {
    if ((ev.component.getFirstPropertyValue('status') ?? '').toString().toUpperCase() === 'CANCELLED') continue
    if (!ev.isRecurring()) { push(ev.uid, ev.summary ?? '', ev.startDate, ev.endDate); continue }
    const it = ev.iterator()
    for (let t = it.next(), guard = 0; t && guard < 2000; t = it.next(), guard++) {
      if (t.toJSDate() > end) break
      const occ = ev.getOccurrenceDetails(t)
      if ((occ.item.component.getFirstPropertyValue('status') ?? '').toString().toUpperCase() === 'CANCELLED') continue
      push(ev.uid + '|' + occ.recurrenceId.toString(), occ.item.summary ?? ev.summary ?? '', occ.startDate, occ.endDate)
    }
  }
  return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
}

/** Título do evento normalizado (chave dos vínculos "Maria" → aluno escolhido pelo treinador). */
export const titleKey = (title: string) => normalizeKey(title)

/** Eventos de rotina que nunca são atendimento (feedback, vencimento de conta…). */
const NOT_CLASS = /\b(feedback|vencimento|vence|pagamento|pagar|boleto|cartao|fatura|aniversario|reuniao|dentista|medico|consulta|viagem|stay|pousada|retorno|feriado)\b/

/**
 * Qual aluno é o evento. Ordem: vínculo salvo pelo treinador ("Maria" = Maria Vitória) → nome no título.
 * Vale qualquer parte do nome (primeiro nome, sobrenome ou apelido: "Cutuca", "Nerso"); se dois alunos
 * empatam, não chuta (o treinador vincula uma vez). Devolve 'none' para o que foi marcado como "não é aluno".
 */
export function matchStudent(title: string, students: { id: string; full_name: string }[], aliases: Record<string, string> = {}): string | undefined {
  const key = titleKey(title)
  if (aliases[key]) return aliases[key] === 'none' ? undefined : aliases[key]
  if (NOT_CLASS.test(key)) return undefined
  // grafia solta: "Jonathan" = "Jhonatan" = "Johnatan" (sem h e sem letra dobrada)
  const loose = (w: string) => w.replace(/h/g, '').replace(/(.)\1/g, '$1')
  const t = ' ' + key.replace(/\b(personal|treino|aula|atendimento|presencial|com)\b/g, ' ').replace(/\s+/g, ' ').trim().split(' ').map(loose).join(' ') + ' '
  let best: { id: string; score: number } | undefined
  let tie = false
  for (const s of students) {
    const parts = normalizeKey(s.full_name).split(' ').filter((p) => p.length >= 3).map(loose).filter((p) => p.length >= 3)
    if (!parts.length) continue
    const hits = parts.filter((p) => t.includes(' ' + p + ' ')).length
    if (!hits) continue
    const score = hits + (t.includes(' ' + parts[0] + ' ') ? 0.3 : 0) + (hits === parts.length ? 0.5 : 0)
    if (!best || score > best.score) { best = { id: s.id, score }; tie = false }
    else if (score === best.score) tie = true
  }
  return best && !tie ? best.id : undefined
}

/** Evento que parece de rotina (feedback, vencimento…): fica fora da agenda de alunos. */
export const isRoutine = (title: string) => NOT_CLASS.test(titleKey(title))
