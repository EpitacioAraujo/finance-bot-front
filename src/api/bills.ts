import { post, patch, del } from '@/lib/api'
import type { TransactionType } from '@/types/transaction'

export function createBill(data: {
  description: string
  type: TransactionType
  predictedAmount: number
  frequency: 'monthly'
  dueDay: number
  paymentMethodId: string
  /** O plano em que ela começa. */
  month: string
}): Promise<void> {
  return post('/bills', data)
}

export function updateBill(
  id: string,
  /**
   * `lastMonth` ('2027-01') encerra a conta nesse mês; null tira o fim.
   * `dueDay` novo vale de `dueDayFrom` em diante; antes fica o dia antigo.
   */
  data: {
    description?: string
    predictedAmount?: number
    lastMonth?: string | null
    dueDay?: number
    dueDayFrom?: string
    paymentMethodId?: string
  },
): Promise<void> {
  return patch(`/bills/${id}`, data)
}

/** Apaga de todos os meses, com os pagamentos junto. */
export function deleteBill(id: string): Promise<void> {
  return del(`/bills/${id}`)
}

/** Gera a transação do pagamento; sem `paymentMethod`, vale a forma da conta. */
export function payBill(
  id: string,
  data: { amount: number; date: string; occurrenceDate: string; paymentMethod?: string },
): Promise<void> {
  return post(`/bills/${id}/pay`, data)
}

/** Fecha a fatura e quita tudo que está nela. `date`: um dia dentro da janela. */
export function payConsolidated(data: { paymentMethodId: string; date: string }): Promise<void> {
  return post('/consolidated/pay', data)
}
