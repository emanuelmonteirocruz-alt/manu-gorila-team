/**
 * Gerar treino pela IA (Vercel Function).
 * O treinador descreve o que quer; a IA monta a semana SÓ com os exercícios que ele já usa
 * (a lista vai como enum no formato de saída, então outro nome não sai).
 * Protegida pelo login do app (token do Supabase). A chave da Anthropic fica só na Vercel (ANTHROPIC_API_KEY).
 * Nada de nome/telefone do aluno vem para cá: só a descrição, a lista de exercícios, a semana de referência
 * e os lembretes da anamnese (restrições).
 * POST /api/treino { descricao, exercicios: string[], referencia?, dias?, nivel?, lembretes?: string[] }
 */
import Anthropic from '@anthropic-ai/sdk'

const CLOUD_URL = 'https://vprmpzimmbbyefhebngn.supabase.co'
const CLOUD_KEY = 'sb_publishable_yRrwS67KM2YqQiS1STl-mA_3MBlVNE8'

const SYSTEM = `Você monta treinos de musculação para um personal trainer brasileiro (consultoria online).
Regras:
- Use SOMENTE exercícios da lista permitida, com o nome exatamente como está nela.
- Siga o pedido do treinador à risca (dias, divisão, ênfase, exercícios a incluir ou evitar, métodos, volume).
- Respeite as restrições e lembretes da anamnese do aluno.
- Se houver semana de referência, mantenha o estilo dela (ordem, número de séries, faixas de repetição, observações) e mude só o que o pedido mandar.
- Bi-set/supersérie: dois nomes no mesmo exercício.
- "reps": "10-12", "12" ou série a série "12/10/8"; "Máx" para falha. Repetições antes do kg sempre.
- "obs": instrução curta para o aluno executar (ex.: "1x drop na última", "descanso 60s"); vazio se não precisar. Sem frases motivacionais.
- "avisos": o que você não conseguiu atender (ex.: exercício pedido que não está na lista). Vazio se atendeu tudo.`

const schema = (names, strictNames = true) => ({
  type: 'object',
  additionalProperties: false,
  required: ['treinos', 'avisos'],
  properties: {
    treinos: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['titulo', 'exercicios'],
        properties: {
          titulo: { type: 'string', description: 'Ex.: "Treino A"' },
          exercicios: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['nomes', 'series', 'reps', 'obs'],
              properties: {
                nomes: { type: 'array', items: strictNames ? { type: 'string', enum: names } : { type: 'string' } },
                series: { type: 'integer' },
                reps: { type: 'string' },
                obs: { type: 'string' },
              },
            },
          },
        },
      },
    },
    avisos: { type: 'array', items: { type: 'string' } },
  },
})

async function loggedIn(req) {
  const auth = String(req.headers?.authorization ?? '')
  if (!/^Bearer \S+/.test(auth)) return false
  try {
    const r = await fetch(`${CLOUD_URL}/auth/v1/user`, { headers: { apikey: CLOUD_KEY, Authorization: auth } })
    return r.ok
  } catch {
    return false
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'use POST' })
  if (!(await loggedIn(req))) return res.status(401).json({ erro: 'Entre na sua conta do app para usar a IA.' })
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ erro: 'Falta a chave da IA: cadastre ANTHROPIC_API_KEY nas variáveis de ambiente da Vercel e faça um novo deploy.' })

  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {}
  const descricao = String(b.descricao ?? '').trim().slice(0, 4000)
  const names = [...new Set((Array.isArray(b.exercicios) ? b.exercicios : []).map((x) => String(x).trim()).filter(Boolean))].slice(0, 600)
  if (!descricao) return res.status(400).json({ erro: 'Escreva o que você quer no treino.' })
  if (names.length < 3) return res.status(400).json({ erro: 'Ainda não há exercícios suficientes nos seus treinos para a IA usar.' })

  const parts = [
    `Pedido do treinador:\n${descricao}`,
    b.dias ? `Dias de treino por semana (ficha/anamnese): ${Number(b.dias)}` : '',
    b.nivel ? `Nível do aluno: ${String(b.nivel).slice(0, 40)}` : '',
    Array.isArray(b.lembretes) && b.lembretes.length ? `Restrições e lembretes da anamnese:\n- ${b.lembretes.map(String).slice(0, 40).join('\n- ')}` : '',
    b.referencia ? `Semana de referência (último treino enviado, no padrão do treinador):\n${String(b.referencia).slice(0, 12000)}` : 'Aluno sem semana de referência: monte a 1ª semana.',
    `Exercícios permitidos (${names.length}): ${names.join(' | ')}`,
  ].filter(Boolean)

  try {
    const client = new Anthropic()
    const ask = (full) => {
      const req = {
        model: 'claude-opus-5-5',
        max_tokens: 16000,
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: schema(names, full) } },
        system: SYSTEM,
        messages: [{ role: 'user', content: parts.join('\n\n') }],
      }
      // completo: nomes travados na lista + outro modelo se este recusar; simples: só a conferência daqui de baixo
      return full ? client.beta.messages.create({ ...req, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }) : client.messages.create(req)
    }
    let msg
    try {
      msg = await ask(true)
    } catch (e) {
      if (!(e instanceof Anthropic.BadRequestError) || /credit|billing|balance/i.test(e.message)) throw e
      msg = await ask(false) // lista grande demais para travar no formato: a conferência abaixo continua garantindo os nomes
    }
    if (msg.stop_reason === 'refusal') return res.status(422).json({ erro: 'A IA não aceitou este pedido. Reescreva a descrição.' })
    if (msg.stop_reason === 'max_tokens') return res.status(422).json({ erro: 'O treino ficou grande demais. Peça menos treinos por vez.' })
    const txt = msg.content.filter((c) => c.type === 'text').map((c) => c.text).join('')
    const out = JSON.parse(txt)
    // conferência final: nenhum exercício fora da lista
    const allowed = new Set(names)
    const avisos = Array.isArray(out.avisos) ? out.avisos.map(String) : []
    for (const t of out.treinos ?? []) {
      t.exercicios = (t.exercicios ?? []).filter((e) => {
        const ok = Array.isArray(e.nomes) && e.nomes.length > 0 && e.nomes.every((n) => allowed.has(n))
        if (!ok) avisos.push(`Tirei "${(e.nomes ?? []).join(' + ')}": não está nos seus exercícios.`)
        return ok
      })
    }
    return res.status(200).json({ treinos: out.treinos ?? [], avisos })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return res.status(503).json({ erro: 'A chave ANTHROPIC_API_KEY da Vercel não vale. Confira e faça um novo deploy.' })
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ erro: 'Muitos pedidos agora. Tente de novo em 1 minuto.' })
    if (e instanceof Anthropic.APIError && /credit|billing|balance/i.test(e.message)) return res.status(402).json({ erro: 'A conta da Anthropic está sem saldo: adicione crédito em console.anthropic.com (Faturamento) e tente de novo.' })
    if (e instanceof Anthropic.APIError) return res.status(502).json({ erro: `A IA respondeu com erro (${e.status}): ${String(e.error?.error?.message ?? e.message).slice(0, 200)}` })
    if (e instanceof SyntaxError) return res.status(502).json({ erro: 'A IA devolveu uma resposta incompleta. Tente de novo.' })
    return res.status(502).json({ erro: 'Não consegui falar com a IA agora.' })
  }
}
