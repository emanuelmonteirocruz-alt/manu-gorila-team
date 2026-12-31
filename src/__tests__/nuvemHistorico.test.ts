import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS da página de análise
import { junta, leve } from '../../public/analise-tecnica/nuvem.js'

const a = { id: '1', date: '2026-12-01', hasVideo: true, repRows: [{ n: 1, guide: [1, 2] }] }
const b = { id: '2', date: '2026-12-02', repRows: [] }

describe('histórico entre aparelhos', () => {
  it('não envia vídeo nem guia', () => {
    expect(leve(a)).toEqual({ id: '1', date: '2026-12-01', repRows: [{ n: 1 }] })
  })
  it('junta sem substituir o local e sem trazer os apagados', () => {
    const r = junta([a], [leve(a), b])
    expect(r.lista).toEqual([a, { ...b, hasVideo: false }])
    expect(r.enviar).toEqual([])
    expect(junta([], [b], ['2']).lista).toEqual([])
    expect(junta([a], []).enviar).toEqual([leve(a)])
  })
})
