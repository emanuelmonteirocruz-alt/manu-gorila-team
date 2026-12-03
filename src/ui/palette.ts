/**
 * Paletas do app e dos PDFs. A escolhida fica na marca (sincroniza com os PDFs: `primary` no cabeçalho e nas
 * barras de volume, `accent` nas séries pesadas e setas). O app usa os tons da paleta (claro e escuro) do CSS.
 */
export interface Palette { id: 'petroleo' | 'grafite' | 'azul'; name: string; hint: string; primary: string; accent: string; swatches: string[] }
export const PALETTES: Palette[] = [
  { id: 'petroleo', name: 'Petróleo', hint: 'recomendada · evolução do preto + verde-azulado', primary: '#14181D', accent: '#0D6E68', swatches: ['#14181D', '#0D6E68', '#E4F1EF', '#F5F6F7'] },
  { id: 'grafite', name: 'Grafite', hint: 'neutra · ações em grafite', primary: '#202327', accent: '#3F6E8C', swatches: ['#202327', '#2B2F36', '#ECEDEF', '#F5F6F7'] },
  { id: 'azul', name: 'Azul ardósia', hint: 'azul calmo', primary: '#152033', accent: '#2E5AAC', swatches: ['#152033', '#2E5AAC', '#EAF0FA', '#F5F6F7'] },
]
export type Theme = 'auto' | 'light' | 'dark'
const THEME_KEY = 'mgt_theme'
export function getTheme(): Theme {
  try { const t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'auto' } catch { return 'auto' }
}
export function setTheme(t: Theme) {
  try { localStorage.setItem(THEME_KEY, t) } catch { /* sem armazenamento */ }
  applyTheme(t)
}
export function applyTheme(t: Theme = getTheme()) {
  const r = document.documentElement
  if (t === 'auto') r.removeAttribute('data-theme')
  else r.setAttribute('data-theme', t)
}
/** Paleta pela cor de destaque da marca (cor personalizada = null). */
export function paletteOf(accent: string): Palette | null {
  return PALETTES.find((p) => p.accent.toLowerCase() === accent.toLowerCase()) ?? null
}
