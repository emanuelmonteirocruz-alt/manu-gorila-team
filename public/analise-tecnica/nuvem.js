// Histórico da análise entre aparelhos (só números e textos; os vídeos ficam no aparelho).
// Usa o login do app Manu Team neste mesmo endereço. Sem login ou sem internet, não faz nada.
const URL_ = 'https://vprmpzimmbbyefhebngn.supabase.co'
const KEY = 'sb_publishable_yRrwS67KM2YqQiS1STl-mA_3MBlVNE8' // chave pública: quem protege é o login + RLS
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm'

/** O que sobe para a nuvem: sem o que só serve junto do vídeo. */
export function leve(e) {
  const { hasVideo, baked, repRows, ...resto } = e
  return { ...resto, repRows: (repRows || []).map(({ guide, ...r }) => r) }
}

/** Junta o histórico do aparelho com o da nuvem. O do aparelho nunca é substituído. */
export function junta(local, nuvem, ocultos = []) {
  const tem = new Set(local.map((e) => e.id))
  const fora = new Set(ocultos)
  const novos = nuvem.filter((e) => !tem.has(e.id) && !fora.has(e.id)).map((e) => ({ ...e, hasVideo: false }))
  const naNuvem = new Set(nuvem.map((e) => e.id))
  return {
    lista: [...local, ...novos].sort((a, b) => new Date(a.date) - new Date(b.date)),
    enviar: local.filter((e) => !naNuvem.has(e.id)).map(leve),
  }
}

let sb = null
export async function sincroniza(ler, gravar, ocultos) {
  if (!navigator.onLine) return false
  try {
    if (!sb) sb = (await import(LIB)).createClient(URL_, KEY)
    const { data: s } = await sb.auth.getSession()
    if (!s.session) return false
    const { data, error } = await sb.from('analysis_history').select('data').order('created_at', { ascending: false }).limit(200)
    if (error) return false
    const { lista, enviar } = junta(ler(), data.map((r) => r.data), ocultos())
    gravar(lista)
    if (enviar.length) {
      const r = await sb.from('analysis_history').upsert(enviar.map((e) => ({ id: String(e.id), data: e })), { onConflict: 'trainer_id,id', ignoreDuplicates: true })
      if (r.error) return false
    }
    return true
  } catch { return false }
}
