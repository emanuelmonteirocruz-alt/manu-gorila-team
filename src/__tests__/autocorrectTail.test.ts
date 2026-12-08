import { describe, it, expect } from 'vitest'
import { dropRepeatedTail } from '../voice/autocorrect'

describe('nome padrão sem repetir palavras', () => {
  it('"flexão de braço" não vira "Flexão de braço de braço"', () => {
    expect('Flexão de braço' + dropRepeatedTail('Flexão de braço', ' de braço 4 séries de 20')).toBe('Flexão de braço 4 séries de 20')
    expect('Flexão de braço' + dropRepeatedTail('Flexão de braço', ' de braço, 4x20')).toBe('Flexão de braço, 4x20')
    expect('Flexão de braço' + dropRepeatedTail('Flexão de braço', ' 4 séries de 20')).toBe('Flexão de braço 4 séries de 20')
  })
})
