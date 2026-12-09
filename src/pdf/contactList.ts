/** Lista simples (nome e telefone) dos alunos, em PDF A4, para anexar em outras plataformas. */
import type { Student } from '../domain/types'

const titleCase = (s: string) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())

export async function contactListPdf(students: Student[], title: string): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const d = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = d.internal.pageSize.getWidth(), H = d.internal.pageSize.getHeight(), M = 48, ROW = 24
  const list = [...students].sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR'))
  const today = new Date().toLocaleDateString('pt-BR')
  const xNum = M, xName = M + 34, xPhone = W - M - 150
  const head = (first: boolean) => {
    let y = M
    if (first) {
      d.setFont('helvetica', 'bold'); d.setFontSize(16); d.setTextColor(20); d.text(title, M, y + 4)
      d.setFont('helvetica', 'normal'); d.setFontSize(9.5); d.setTextColor(110); d.text(`${list.length} alunos · ${today}`, M, y + 22)
      y += 44
    }
    d.setFillColor(238, 240, 242); d.rect(M, y, W - 2 * M, ROW, 'F')
    d.setFont('helvetica', 'bold'); d.setFontSize(9.5); d.setTextColor(60)
    d.text('#', xNum + 6, y + 16); d.text('Nome', xName, y + 16); d.text('Telefone', xPhone, y + 16)
    return y + ROW
  }
  let y = head(true)
  list.forEach((s, i) => {
    if (y + ROW > H - M) { d.addPage(); y = head(false) }
    if (i % 2) { d.setFillColor(248, 249, 250); d.rect(M, y, W - 2 * M, ROW, 'F') }
    d.setFont('helvetica', 'normal'); d.setFontSize(10.5); d.setTextColor(110); d.text(String(i + 1), xNum + 6, y + 16)
    d.setTextColor(20); d.text(d.splitTextToSize(titleCase(s.full_name), xPhone - xName - 10)[0] ?? '', xName, y + 16)
    d.text(s.phone?.trim() || '—', xPhone, y + 16)
    y += ROW
  })
  return d.output('blob')
}
