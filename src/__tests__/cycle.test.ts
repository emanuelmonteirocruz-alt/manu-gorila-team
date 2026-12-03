/**
 * Ciclo de cada aluno da consultoria: conta a partir do dia do 1º treino colado (dados inventados).
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { cycleLabel, cycleStart, resolveCycleDow } from '../domain/cycle'
import { changeStatus, nextChangeAfter, nextWeekToPaste } from '../domain/plan'
import { suggestWeekFor } from '../data/reportData'
import { checkinOf } from '../ui/components/FollowUps'
import { db } from '../data/db'
import { importWhatsApp, newStudent, saveStudent, setManualChange, studentCycle, syncChangeDates } from '../data/repo'
import { buildWeeksCompare, listWeeks } from '../data/reportData'
import { parsePlainTrainings, regroupByDate } from '../parser/whatsapp'
import type { Student } from '../domain/types'

const TXT_1 = 'Treino A\nSupino reto 4x10 40kg\nCrucifixo 3x12 12kg\n\nTreino B\nPulley frente 4x10 50kg\nRemada baixa 3x10 45kg'
const TXT_2 = 'Treino A\nSupino reto 4x10 44kg\nCrucifixo 3x12 14kg\n\nTreino B\nPulley frente 4x10 55kg\nRemada baixa 3x10 50kg'
/** Colar um texto como a semana (início do ciclo) `wk`, como a tela Colar faz. */
async function paste(st: Student, text: string, wk: string, replace = true) {
  const dow = (await studentCycle(st)) ?? new Date(wk + 'T12:00:00').getDay()
  const ts = parsePlainTrainings(text, wk).map((t) => ({ ...t, date: wk, week: wk }))
  await importWhatsApp(st, regroupByDate(ts, dow), replace)
  await syncChangeDates()
  return (await db.students.get(st.id))!
}
async function newOnline(name: string, period: Student['plan_period'] = 'semanal') {
  return saveStudent(newStudent({ full_name: name, modality: 'online', plan_period: period }))
}

describe('datas do ciclo (puro)', () => {
  it('ciclo que começa na quarta: quarta a terça', () => {
    expect(resolveCycleDow(['2026-12-09', '2026-12-02'])).toBe(3)
    expect(cycleLabel(3)).toBe('Quarta a terça')
    expect(cycleStart('2026-12-08', 3)).toBe('2026-12-02') // terça ainda é do ciclo de 02/12
    expect(cycleStart('2026-12-09', 3)).toBe('2026-12-09')
    // escolhido na ficha vence o dia do 1º treino
    expect(resolveCycleDow(['2026-11-23'], [{ key: 'ciclo:2026-12-02', updated_at: '2026-12-02T10:00:00Z' }])).toBe(3)
    expect(resolveCycleDow([])).toBe(null)
  })

  it('troca: início + 7/14/28 dias começa o treino novo; a troca é a véspera, com avisos', () => {
    expect(nextChangeAfter('semanal', '2026-12-02', 3)).toBe('2026-12-08')
    expect(nextChangeAfter('quinzenal', '2026-12-02', 3)).toBe('2026-12-15')
    expect(nextChangeAfter('mensal', '2026-12-02', 3)).toBe('2026-12-29')
    const s = { modality: 'online', next_change_date: '2026-12-08' } as Student
    expect(changeStatus(s, '2026-12-06')?.label).toBe('faltam 2 dias')
    expect(changeStatus(s, '2026-12-07')?.label).toBe('falta 1 dia')
    expect(changeStatus(s, '2026-12-08')?.label).toBe('troca hoje')
    expect(changeStatus(s, '2026-12-11')?.label).toBe('atrasada 3 dias')
  })

  it('próxima semana a colar segue o ciclo (2 últimos dias = ciclo seguinte)', () => {
    expect(nextWeekToPaste('semanal', null, '2026-12-02', null)).toBe('2026-12-02') // aluno novo: começa no dia
    expect(nextWeekToPaste('semanal', '2026-12-02', '2026-12-04', 3)).toBe('2026-12-09')
    expect(suggestWeekFor('2026-12-06', 3)).toBe('2026-12-02') // domingo: ainda o ciclo de 02/12
    expect(suggestWeekFor('2026-12-07', 3)).toBe('2026-12-09') // segunda e terça: já o próximo
    expect(suggestWeekFor('2026-12-08', 3)).toBe('2026-12-09')
    // ciclo de segunda continua igual: sábado e domingo já são a semana seguinte
    expect(suggestWeekFor('2026-11-28')).toBe('2026-11-30')
    expect(nextWeekToPaste('semanal', '2026-11-23', '2026-11-29')).toBe('2026-11-30')
  })

  it('check-in completo 2 dias antes da troca de cada aluno', () => {
    const qua = { id: 'q', full_name: 'Teste Quarta', plan_period: 'semanal', next_change_date: '2026-12-08' } as Student
    expect(checkinOf(qua, '2026-12-05', [], { dow: 3, last: '2026-12-02' }).due).toBe(false)
    const c = checkinOf(qua, '2026-12-06', [], { dow: 3, last: '2026-12-02' })
    expect(c.due && c.full).toBe(true)
    expect(c.key).toBe('q:f:2026-12-02')
    // ciclo de segunda: sexta, como antes
    const seg = { id: 's', full_name: 'Teste Segunda', plan_period: 'semanal', next_change_date: '2026-12-06' } as Student
    expect(checkinOf(seg, '2026-12-03', [], { dow: 1, last: '2026-11-30' }).due).toBe(false)
    expect(checkinOf(seg, '2026-12-04', [], { dow: 1, last: '2026-11-30' }).key).toBe('s:f:2026-11-30')
    // quinzenal: rápido 7 dias depois da entrega
    const qz = { id: 'z', full_name: 'Teste Quinzenal', plan_period: 'quinzenal', next_change_date: '2026-12-15' } as Student
    expect(checkinOf(qz, '2026-12-08', [], { dow: 3, last: '2026-12-02' }).due).toBe(false)
    const r = checkinOf(qz, '2026-12-09', [], { dow: 3, last: '2026-12-02' })
    expect(r.due && !r.full).toBe(true)
    expect(checkinOf(qz, '2026-12-13', [], { dow: 3, last: '2026-12-02' }).full).toBe(true)
  })
})

describe('ciclo no banco (colar, corrigir, comparar)', () => {
  beforeEach(async () => { for (const t of db.tables) await t.clear() })

  it('aluno que começou na quarta 02/12: semanas quarta a terça e troca na terça', async () => {
    let st = await newOnline('Aluno Quarta')
    st = await paste(st, TXT_1, '2026-12-02')
    expect(await studentCycle(st)).toBe(3)
    expect(st.next_change_date).toBe('2026-12-08')
    st = await paste(st, TXT_2, '2026-12-09')
    expect(st.next_change_date).toBe('2026-12-15')
    expect((await listWeeks(st)).map((w) => w.wk)).toEqual(['2026-12-09', '2026-12-02'])
  })

  it('correção (substituir a semana) não mexe na contagem', async () => {
    let st = await newOnline('Aluno Correcao')
    st = await paste(st, TXT_1, '2026-12-02')
    // colou de novo no sábado (corrigindo): a semana continua a de 02/12 e a troca 08/12
    st = await paste(st, TXT_2, '2026-12-02')
    const sess = (await db.sessions.toArray()).filter((x) => !x._deleted)
    expect(sess.every((x) => x.date === '2026-12-02')).toBe(true)
    expect(sess.length).toBe(2)
    expect(st.next_change_date).toBe('2026-12-08')
    expect(await studentCycle(st)).toBe(3)
    // mesmo apagando todos os treinos, o ciclo gravado continua quarta
    for (const x of sess) await db.sessions.update(x.id, { _deleted: 1 })
    expect(await studentCycle(st)).toBe(3)
  })

  it('comparação de dois ciclos (quarta a terça)', async () => {
    let st = await newOnline('Aluno Compara')
    st = await paste(st, TXT_1, '2026-12-02')
    st = await paste(st, TXT_2, '2026-12-09')
    const c = await buildWeeksCompare(st, '2026-12-02', '2026-12-09')
    expect(c.before.label).toBe('02/12')
    expect(c.after.label).toBe('09/12')
    expect(c.before.agg.sessions).toBe(2)
    expect(c.after.agg.sessions).toBe(2)
    expect(c.after.agg.tonnageKg).toBeGreaterThan(c.before.agg.tonnageKg)
  })

  it('alunos antigos (treinos na segunda) continuam de segunda a domingo', async () => {
    let st = await newOnline('Aluno Antigo')
    // treinos antigos, gravados na segunda, sem registro de ciclo
    for (const wk of ['2026-11-23', '2026-11-30']) {
      const ts = parsePlainTrainings(TXT_1, wk).map((t) => ({ ...t, date: wk, week: wk }))
      for (const w of regroupByDate(ts)) for (const t of w.trainings) await db.sessions.put({ id: `${wk}-${t.label}`, student_id: st.id, date: wk, label: t.label, source: 'whatsapp', muscle_groups: [], exercises: [], created_at: `${wk}T10:00:00Z`, updated_at: `${wk}T10:00:00Z` })
    }
    await syncChangeDates()
    st = (await db.students.get(st.id))!
    expect(await studentCycle(st)).toBe(1)
    expect(st.next_change_date).toBe('2026-12-06') // domingo, como antes
    expect((await listWeeks(st)).map((w) => w.wk)).toEqual(['2026-11-30', '2026-11-23'])
    expect(nextWeekToPaste('semanal', '2026-11-30', '2026-12-05', 1)).toBe('2026-12-07') // sábado: próxima semana
  })

  it('repetir por mais uma semana: mesmo treino no ciclo seguinte e troca +7', async () => {
    let st = await newOnline('Aluno Repete')
    st = await paste(st, TXT_1, '2026-12-02')
    await setManualChange(st, '2026-12-15') // = troca 08/12 + 7 (o que o link faz)
    await syncChangeDates()
    st = (await db.students.get(st.id))!
    expect(st.next_change_date).toBe('2026-12-15')
    expect((await listWeeks(st)).map((w) => w.wk)).toEqual(['2026-12-09', '2026-12-02'])
  })
})
