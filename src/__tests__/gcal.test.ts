process.env.TZ = 'America/Sao_Paulo' // horários do teste no fuso do treinador
import { expect, test } from 'vitest'
import { eventsBetween, matchStudent } from '../domain/gcal'

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Google Inc//Google Calendar 70.9054//EN
BEGIN:VTIMEZONE
TZID:America/Sao_Paulo
BEGIN:STANDARD
TZOFFSETFROM:-0300
TZOFFSETTO:-0300
TZNAME:-03
DTSTART:19700101T000000
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:mv1
DTSTART;TZID=America/Sao_Paulo:20261102T070000
DTEND;TZID=America/Sao_Paulo:20261102T080000
RRULE:FREQ=WEEKLY;BYDAY=MO,WE
EXDATE;TZID=America/Sao_Paulo:20261202T070000
SUMMARY:Maria Vitória
END:VEVENT
BEGIN:VEVENT
UID:mv1
RECURRENCE-ID;TZID=America/Sao_Paulo:20261130T070000
DTSTART;TZID=America/Sao_Paulo:20261130T090000
DTEND;TZID=America/Sao_Paulo:20261130T100000
SUMMARY:Maria Vitória
END:VEVENT
BEGIN:VEVENT
UID:w1
DTSTART;TZID=America/Sao_Paulo:20261201T183000
DTEND;TZID=America/Sao_Paulo:20261201T193000
SUMMARY:Personal William
END:VEVENT
BEGIN:VEVENT
UID:dia
DTSTART;VALUE=DATE:20261201
DTEND;VALUE=DATE:20261202
SUMMARY:Feriado
END:VEVENT
END:VCALENDAR`

test('lê eventos repetidos, exceções e dias excluídos; ignora dia inteiro', () => {
  const ev = eventsBetween(ICS, '2026-11-30', '2026-12-06')
  expect(ev.map((e) => `${e.date} ${e.time} ${e.title}`)).toEqual([
    '2026-11-30 09:00 Maria Vitória', // segunda remarcada para 9h
    '2026-12-01 18:30 Personal William', // quarta 02/12 foi excluída
  ])
  expect(ev[0].minutes).toBe(60)
})

test('reconhece o aluno pelo nome do evento', () => {
  const st = [{ id: 'mv', full_name: 'Maria Vitória Souza' }, { id: 'w', full_name: 'William Cutuca' }, { id: 'g1', full_name: 'Gabi Correa' }, { id: 'g2', full_name: 'Gabi Azevedo' }]
  expect(matchStudent('Maria Vitória', st)).toBe('mv')
  expect(matchStudent('Personal William', st)).toBe('w')
  expect(matchStudent('Gabi', st)).toBeUndefined() // duas Gabis: não chuta
  expect(matchStudent('Gabi Azevedo - treino', st)).toBe('g2')
  expect(matchStudent('Dentista', st)).toBeUndefined()
  expect(matchStudent('Cutuca', st)).toBe('w') // sobrenome/apelido vale
  expect(matchStudent('Feedback alunos consultoria', st)).toBeUndefined()
  expect(matchStudent('Gabi', st, { gabi: 'g1' })).toBe('g1') // vínculo salvo pelo treinador
  expect(matchStudent('Body Health', st, { 'body health': 'none' })).toBeUndefined()
})

test('nome com grafia diferente: Jonathan = Jhonatan = Johnatan', () => {
  const st = [{ id: 'j', full_name: 'Jhonatan Teste' }, { id: 'o', full_name: 'Joana Exemplo' }]
  expect(matchStudent('Jonathan', st)).toBe('j')
  expect(matchStudent('Personal Johnatan', st)).toBe('j')
  expect(matchStudent('Joana', st)).toBe('o')
})
