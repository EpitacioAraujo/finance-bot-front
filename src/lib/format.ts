/** O `+ 0` tira o sinal do zero negativo: sem ele sai '-R$ 0,00'. */
export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value + 0)
}

/** 'YYYY-MM-DD' → '15/08'. */
export function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`
}

/** 'YYYY-MM' do mês corrente, em hora local. */
export function competenciaAtual(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** O backend recebe janela [from, to]; a UI escolhe o mês. */
export function monthRange(month: string): { from: string; to: string } {
  const [year, monthNum] = month.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` }
}

/** Soma meses a um 'YYYY-MM'. */
export function shiftMonth(month: string, delta: number): string {
  const [year, monthNum] = month.split('-').map(Number)
  return new Date(Date.UTC(year, monthNum - 1 + delta, 1)).toISOString().slice(0, 7)
}

/** 'YYYY-MM' → 'jan/2027'. */
export function monthLabel(month: string): string {
  const name = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('pt-BR', { month: 'short', timeZone: 'UTC' })
  return `${name.replace('.', '')}/${month.slice(0, 4)}`
}

/**
 * Texto colado → número cru ('1500.50'), ou null se não há número. Aceita
 * '1.500,00', '1,500.00' e '1500.50': com os dois separadores, o último é o
 * decimal; com um só, é decimal se sobram 1 ou 2 dígitos, senão é milhar.
 */
export function parseMoney(text: string): string | null {
  const clean = text.replace(/[^\d.,]/g, '').replace(/[.,]+$/, '')
  if (!/\d/.test(clean)) return null
  const last = Math.max(clean.lastIndexOf('.'), clean.lastIndexOf(','))
  if (last < 0) return clean
  const separator = clean[last]
  const mixed = clean.includes('.') && clean.includes(',')
  const single = clean.indexOf(separator) === last
  const decimals = clean.length - last - 1
  if (!single || (!mixed && decimals > 2)) return clean.replace(/[.,]/g, '')
  return `${clean.slice(0, last).replace(/[.,]/g, '') || '0'}.${clean.slice(last + 1)}`
}

/**
 * Telefone digitado → '5511912345678', ou null se não é um número brasileiro
 * com DDD. Sem o 55 (10 ou 11 dígitos), completa: é o caso comum de quem digita.
 */
export function brazilianPhone(text: string): string | null {
  const digits = text.replace(/\D/g, '')
  if (/^\d{10,11}$/.test(digits)) return `55${digits}`
  return /^55\d{10,11}$/.test(digits) ? digits : null
}
