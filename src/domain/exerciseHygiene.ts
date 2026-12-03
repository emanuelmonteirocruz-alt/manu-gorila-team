/**
 * Exercícios "quebrados" no catálogo: trechos de conversa que o áudio transformou em exercício.
 * Nome de exercício é curto e técnico; conversa tem pronomes, verbos do dia a dia e muitas palavras.
 */
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

const CHAT = new Set(('eu voce ce ele ela eles elas nos gente que nao sim ai entao ta ne vou vai vamos cara beleza tipo hoje amanha ontem porque mas aqui la isso esse essa isto aquilo falei falou fala tudo bom boa dia tarde noite oi ola obrigado obrigada tchau ja meu minha seu sua dele dela agua celular whatsapp casa quero queria acho sei pode posso tem tenho estou to tava era fazer fiz ver olha espera calma certo ok pronto mano mae pai filho filha trabalho comer comi almoco janta')
  .split(' '))

/** Parece conversa, não nome de exercício. */
export function looksLikeChatter(name: string): boolean {
  const n = norm(name)
  if (!n) return true
  const words = n.split(' ')
  if (words.length > 7 || n.length > 50) return true
  const chat = words.filter((w) => CHAT.has(w)).length
  return chat >= 2 || (chat === 1 && words.length <= 2 && words.every((w) => CHAT.has(w) || w.length <= 2))
}

/** Nome sem nenhuma letra útil (só números, "e", "a"...). */
export const tooShort = (name: string) => norm(name).replace(/\b\w{1,2}\b/g, '').trim().length < 3
