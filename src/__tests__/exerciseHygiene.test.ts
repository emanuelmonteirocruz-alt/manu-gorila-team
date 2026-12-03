import { expect, test } from 'vitest'
import { looksLikeChatter, tooShort } from '../domain/exerciseHygiene'

test('nomes de exercício normais não são conversa', () => {
  for (const n of ['Agachamento livre', 'Leg press 45', 'Remada baixa no triângulo', 'Elevação pélvica na máquina', 'Cadeira extensora', 'Puxada aberta pela frente', 'Supino inclinado com halteres'])
    expect(looksLikeChatter(n), n).toBe(false)
})

test('trechos de conversa do áudio são marcados', () => {
  for (const n of ['então eu vou pegar uma água', 'oi tudo bem', 'você viu o jogo ontem', 'ah não sei se vai dar para ir amanhã cedo lá no trabalho', 'tá bom'])
    expect(looksLikeChatter(n), n).toBe(true)
  expect(tooShort('e a 3')).toBe(true)
  expect(tooShort('Remo')).toBe(false)
})

import { parseSpoken } from '../voice/spokenParser'
test('áudio: conversa sem séries não vira exercício; o exercício ditado continua', () => {
  expect(parseSpoken('então eu vou pegar uma água')).toEqual([])
  const r = parseSpoken('cadeira extensora 3 séries de 12 com 20 kg. aí você viu o jogo ontem')
  expect(r.map((e) => e.name)).toEqual(['cadeira extensora'])
  expect(parseSpoken('leg press').map((e) => e.name)).toEqual(['leg press']) // nome sozinho continua (para completar no card)
})
