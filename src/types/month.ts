import type { PaymentMethodKind } from './payment-method'
import type { TransactionType } from './transaction'

/** O que a tela precisa para editar, encerrar ou excluir a conta da linha. */
export interface BillInfo {
  /** Conta única não se encerra, só se exclui. */
  recurring: boolean
  /** O dia que vale no mês da linha. Null quando não é mensal. */
  dueDay: number | null
  /** '2027-01'. Null = sem fim. */
  lastMonth: string | null
  payments: { count: number; total: number }
}

/** Linha dentro do cartão. Sem status: quem quita é a fatura. */
export interface CardItem {
  key: string
  description: string
  date: string
  amount: number
  /** `recurring`: conta recorrente no cartão, cobrada ou só prevista. */
  kind: 'purchase' | 'recurring'
  /** '8/10' em parcela. */
  tranche: string | null
  /** Só em parcela: o valor da compra inteira, que é o que se edita. */
  purchaseAmount: number | null
  transactionId: string | null
  billId: string | null
  /** A recorrência por trás, prevista ou cobrada. Null em compra e em fatura paga. */
  bill: BillInfo | null
}

export interface CardGroup {
  paymentMethod: { id: string; description: string }
  /** Null = fatura que ainda não existe no banco. */
  cycleId: string | null
  startDate: string
  endDate: string
  dueDate: string
  status: 'open' | 'closed' | 'paid'
  total: number
  /** O que o banco já lançou na fatura: `total` menos o que ainda vai cair. */
  charged: number
  items: CardItem[]
}

export interface MonthLine {
  key: string
  description: string
  date: string
  amount: number
  type: TransactionType
  status: 'paid' | 'pending'
  billId: string | null
  transactionId: string | null
  paymentMethod: string
  /** '8/10' em parcela. */
  tranche: string | null
  /** Só em parcela: o valor da compra inteira, que é o que se edita. */
  purchaseAmount: number | null
  /** Só nas contas pagas. */
  paidDate: string | null
  /** Null no avulso e na fatura. */
  bill: BillInfo | null
  /** Só na linha da fatura: o que identifica qual pagar, e a janela dela. */
  invoice: { paymentMethodId: string; startDate: string; endDate: string } | null
}

/** Receita positiva, despesa negativa: `balance` é a soma das outras. */
export interface MonthTotals {
  income: number
  /** Contas a pagar, sem as faturas. */
  bills: number
  /** Faturas que vencem no mês. */
  invoices: number
  /** Gastos avulsos. */
  entries: number
  balance: number
}

/** Espelha o `MonthOutput` do backend (`GET /month`). */
export interface MonthOutput {
  /** A fatura do ciclo que abre no mês, um por cartão. */
  cards: CardGroup[]
  /** Contas fora do cartão e as faturas que vencem no mês, pendentes primeiro. */
  bills: MonthLine[]
  /** Avulsos fora do cartão. */
  entries: MonthLine[]
  paymentMethods: { id: string; description: string; kind: PaymentMethodKind; closingDay: number | null }[]
  totals: {
    planned: MonthTotals
    actual: MonthTotals
    /** Saldo de cada seção da lista. `cards` não entra no balanço. */
    sections: { cards: number; bills: number; entries: number }
  }
}
