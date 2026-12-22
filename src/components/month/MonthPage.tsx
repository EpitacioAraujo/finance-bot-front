import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, ChevronRight, EllipsisVertical, List, LogOut, Shield, Moon, Pencil, Plus, Scale, Sun, Undo2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button, buttonVariants } from '@/components/ui/button'
import { ActionMenu } from '@/components/ui/menu'
import { MonthSelector } from '@/components/MonthSelector'
import { getMonth } from '@/api/month'
import { createBill, deleteBill, payBill, updateBill } from '@/api/bills'
import { createTransaction, deleteTransaction, updateTransaction } from '@/api/transactions'
import { createPaymentMethod, updatePaymentMethod } from '@/api/payment-methods'
import { useTheme } from '@/hooks/use-theme'
import { useMe } from '@/hooks/use-me'
import { useClerk } from '@clerk/react'
import type { CardGroup, CardItem, MonthLine, MonthOutput } from '@/types/month'
import { PAYMENT_METHOD_KIND_LABELS, type PaymentMethodKind } from '@/types/payment-method'
import { TransactionType } from '@/types/transaction'
import { competenciaAtual, formatCurrency, monthLabel, monthRange, shiftMonth, shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { FINANCE_CHANGED } from '@/lib/events'
import { between, FormModal, positive, required, type FormSpec } from './SheetCells'

/** Pix primeiro: é o padrão do select de nova forma de pagamento. */
const KIND_ORDER: PaymentMethodKind[] = ['pix', 'credit', 'debit', 'cash', 'transfer']

/** Ação de cada linha de conta: rótulo do botão, estado feito e o que desfazer apaga. */
const ACTIONS = {
  pay: { verb: 'Pagar', done: 'pago', undo: 'o pagamento', back: 'a conta volta a ficar pendente' },
  receive: { verb: 'Receber', done: 'recebido', undo: 'o recebimento', back: 'a conta volta a ficar pendente' },
} as const
type LineAction = keyof typeof ACTIONS

/** Abaixo de `lg` a tela vira abas: lista e balanço não cabem lado a lado. */
const MOBILE = '(max-width: 1023px)'

const TABS = [
  ['list', 'Lista', List],
  ['balance', 'Balanço', Scale],
] as const
type Tab = (typeof TABS)[number][0]

/** No celular a linha não edita na célula: um toque abre o menu dela. */
function useMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE).matches)
  useEffect(() => {
    const query = window.matchMedia(MOBILE)
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return mobile
}

/** Hoje em hora local: `toISOString()` é UTC e vira o dia seguinte depois das 21h. */
const todayISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const STATUS_LABEL: Record<CardGroup['status'], string> = {
  open: 'aberta',
  closed: 'fechada',
  paid: 'paga',
}

/** A linha do cartão no formato das outras: o mesmo `row` edita e remove. */
const cardLine = (item: CardItem, card: CardGroup): MonthLine => ({
  key: item.key,
  description: item.description,
  date: item.date,
  amount: item.amount,
  type: TransactionType.Expense,
  status: item.transactionId ? 'paid' : 'pending',
  billId: item.billId,
  transactionId: item.transactionId,
  paymentMethod: card.paymentMethod.description,
  tranche: item.tranche,
  purchaseAmount: item.purchaseAmount,
  paidDate: null,
  bill: item.bill,
})

/**
 * A tela do mês: uma lista (2/3) e o balanço (1/3). A lista vem em três partes
 * — cartões, contas, avulsos. Cada cartão é a fatura do ciclo que abre no mês,
 * e abre para mostrar compras, parcelas e recorrências. Clicar na linha edita;
 * criar, editar e pagar abrem um modal.
 *
 * Conta e lançamento são coisas diferentes por trás: na conta o valor é o
 * previsto de todo mês; o do mês nasce no pagamento.
 */
export function MonthPage() {
  const { theme, toggle } = useTheme()
  const { signOut } = useClerk()
  const me = useMe()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const param = searchParams.get('competencia') ?? ''
  const competencia = /^\d{4}-(0[1-9]|1[0-2])$/.test(param) ? param : competenciaAtual()
  const range = monthRange(competencia)

  useEffect(() => {
    document.title = `${monthLabel(competencia)} · Finance Bot`
  }, [competencia])

  // O mês carregado pode não ser o do título: enquanto troca, o antigo fica
  // esmaecido e sem clique, para ninguém pagar a conta do mês errado.
  const [loaded, setLoaded] = useState<{ competencia: string; month: MonthOutput } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const lastLoad = useRef(0)
  const month = loaded?.month ?? null
  const stale = loaded?.competencia !== competencia
  const [form, setForm] = useState<FormSpec | null>(null)
  const mobile = useMobile()
  const [tab, setTab] = useState<Tab>('list')
  // Balanço no celular: uma coluna por vez. 0 = previsto, 1 = efetivo.
  const [balanceView, setBalanceView] = useState<0 | 1>(0)
  // Cartões começam fechados: a lista mostra o total, e abre quem quer o detalhe.
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  const load = useCallback(() => {
    // Só vale a resposta do último pedido: a atrasada traria outro mês.
    const id = ++lastLoad.current
    setFailed(null)
    getMonth(monthRange(competencia))
      .then((data) => {
        if (id === lastLoad.current) setLoaded({ competencia, month: data })
      })
      .catch(() => {
        if (id === lastLoad.current) setFailed(competencia)
      })
  }, [competencia])

  useEffect(load, [load])

  // O assistente de voz grava por fora desta tela: a resposta dele recarrega o mês.
  useEffect(() => {
    window.addEventListener(FINANCE_CHANGED, load)
    return () => window.removeEventListener(FINANCE_CHANGED, load)
  }, [load])

  // A escrita pode terminar depois de trocar de mês: recarrega o mês aberto
  // agora, não o de quando ela começou.
  const current = useRef({ load, competencia })
  useEffect(() => {
    current.current = { load, competencia }
  }, [load, competencia])

  /** Toda escrita recarrega o mês: os totais saem do backend, não daqui. */
  const run = async (write: Promise<unknown>) => {
    await write
    current.current.load()
  }

  // Lançamento novo nasce hoje quando hoje cai na janela; senão no começo dela.
  const today = todayISO()
  const defaultDate = ({ from, to }: { from: string; to: string }) =>
    today >= from && today <= to ? today : from

  /** Avisa o que foi gravado. Fora do mês aberto, diz onde está e leva até lá. */
  const created = (name: string, monthOf?: string, done = 'criado') =>
    toast.success(
      `"${name.trim()}" ${done}`,
      !monthOf || monthOf === current.current.competencia
        ? undefined
        : {
            description: `Está em ${monthLabel(monthOf)}.`,
            action: { label: 'Ver', onClick: () => setSearchParams({ competencia: monthOf }) },
          },
    )

  // Conta vale do mês do cadastro em diante: num mês passado ela não aparece.
  const billMonth = competencia > competenciaAtual() ? competencia : competenciaAtual()

  /** No cartão, o mês é o da fatura que recebe a compra: a que abre nele. */
  const entryMonth = (date: string, paymentMethodId: string) => {
    const closingDay = month?.paymentMethods.find((method) => method.id === paymentMethodId)?.closingDay
    const own = date.slice(0, 7)
    return closingDay && Number(date.slice(8, 10)) < closingDay ? shiftMonth(own, -1) : own
  }

  const methodOptions = (credit: boolean) =>
    (month?.paymentMethods ?? [])
      .filter((method) => (method.kind === 'credit') === credit)
      .map((method) => ({ value: method.id, label: method.description }))
  const cashMethods = methodOptions(false)
  const creditMethods = methodOptions(true)
  const methodId = (description: string) =>
    month?.paymentMethods.find((method) => method.description === description)?.id
  const kindOf = (id: string) => month?.paymentMethods.find((method) => method.id === id)?.kind

  const toggleCard = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const newBill = () =>
    setForm({
      title: 'Nova conta mensal',
      message: 'Repete todo mês, fora do cartão (aluguel, energia, salário…).',
      fields: [
        { key: 'description', label: 'Descrição', check: required('Informe a descrição') },
        {
          key: 'type',
          label: 'Tipo',
          half: true,
          options: [
            { value: TransactionType.Expense, label: 'A pagar' },
            { value: TransactionType.Income, label: 'A receber' },
          ],
        },
        { key: 'day', label: 'Dia do vencimento', half: true, initial: '15', inputMode: 'numeric', check: between(1, 31) },
        { key: 'amount', label: 'Valor previsto', half: true, type: 'money', check: positive },
        { key: 'paymentMethodId', label: 'Forma de pagamento', half: true, options: cashMethods },
      ],
      onSubmit: (v) =>
        run(
          createBill({
            description: v.description,
            type: v.type as TransactionType,
            predictedAmount: Number(v.amount),
            frequency: 'monthly',
            dueDay: Number(v.day),
            paymentMethodId: v.paymentMethodId,
          }),
        ).then(() => created(v.description, billMonth)),
    })

  const newRecurring = (cardId?: string) =>
    setForm({
      title: 'Nova recorrência no cartão',
      message: 'Repete todo mês e cai sozinha na fatura (academia, streaming…).',
      fields: [
        { key: 'description', label: 'Descrição', check: required('Informe a descrição') },
        { key: 'day', label: 'Dia da cobrança', half: true, initial: '10', inputMode: 'numeric', check: between(1, 31) },
        { key: 'amount', label: 'Valor', half: true, type: 'money', check: positive },
        { key: 'paymentMethodId', label: 'Cartão', options: creditMethods, initial: cardId },
      ],
      onSubmit: (v) =>
        run(
          createBill({
            description: v.description,
            type: TransactionType.Expense,
            predictedAmount: Number(v.amount),
            frequency: 'monthly',
            dueDay: Number(v.day),
            paymentMethodId: v.paymentMethodId,
          }),
        ).then(() => created(v.description, billMonth)),
    })

  /** Sem cartão escolhido, o lançamento pergunta a forma; parcelas só no crédito. */
  const newEntry = (card?: CardGroup) =>
    setForm({
      title: card ? `Novo gasto · ${card.paymentMethod.description}` : 'Novo gasto',
      message: card && `Nesta fatura entram compras de ${shortDate(card.startDate)} a ${shortDate(card.endDate)}.`,
      fields: [
        { key: 'description', label: 'Descrição', check: required('Informe a descrição') },
        { key: 'date', label: 'Data', type: 'date', half: true, initial: defaultDate(card ? { from: card.startDate, to: card.endDate } : range), check: required('Informe a data') },
        { key: 'amount', label: 'Valor total', half: true, type: 'money', check: positive },
        ...(card
          ? []
          : [
              {
                key: 'paymentMethodId',
                label: 'Forma de pagamento',
                options: [...cashMethods, ...creditMethods],
              },
            ]),
        {
          key: 'installments',
          label: 'Parcelas',
          half: true,
          initial: '1',
          inputMode: 'numeric' as const,
          check: between(1, 99),
          hidden: (v: Record<string, string>) => !card && kindOf(v.paymentMethodId) !== 'credit',
        },
      ],
      onSubmit: (v) => {
        const paymentMethodId = card?.paymentMethod.id ?? v.paymentMethodId
        return run(
          createTransaction({
            description: v.description,
            amount: Number(v.amount),
            type: TransactionType.Expense,
            paymentMethodId,
            date: v.date,
            installments: kindOf(paymentMethodId) === 'credit' ? Number(v.installments) : undefined,
          }),
        ).then(() => created(v.description, entryMonth(v.date, paymentMethodId)))
      },
    })

  /** `missing`: aberto por quem precisava de uma forma que ainda não existe. */
  const newMethod = (missing?: { message: string; kind: PaymentMethodKind }) =>
    setForm({
      title: 'Nova forma de pagamento',
      message: missing?.message ?? 'Cartão de crédito vira um grupo na lista; as outras formas aparecem nos avulsos.',
      fields: [
        { key: 'description', label: 'Nome (ex.: Nubank PF)', check: required('Informe o nome') },
        {
          key: 'kind',
          label: 'Tipo',
          initial: missing?.kind,
          options: KIND_ORDER.map((kind) => ({ value: kind, label: PAYMENT_METHOD_KIND_LABELS[kind] })),
        },
        { key: 'closingDay', label: 'Dia do fechamento', half: true, inputMode: 'numeric', check: between(1, 31), hidden: (v) => v.kind !== 'credit' },
        { key: 'dueDay', label: 'Dia do vencimento', half: true, inputMode: 'numeric', check: between(1, 31), hidden: (v) => v.kind !== 'credit' },
      ],
      onSubmit: (v) =>
        run(
          createPaymentMethod({
            description: v.description,
            kind: v.kind as PaymentMethodKind,
            ...(v.kind === 'credit' && { closingDay: Number(v.closingDay), dueDay: Number(v.dueDay) }),
          }),
        ).then(() => created(v.description)),
    })

  /** O valor do mês pode vir diferente do previsto: o pagamento grava o real. */
  const pay = (line: MonthLine, action: LineAction) => {
    const { verb } = ACTIONS[action]
    setForm({
      title: `${verb} ${line.description}`,
      fields: [
        { key: 'amount', label: 'Valor', half: true, type: 'money', initial: String(line.amount), check: positive },
        { key: 'date', label: 'Data', type: 'date', half: true, initial: today, check: required('Informe a data') },
        {
          key: 'paymentMethod',
          label: 'Forma de pagamento',
          initial: line.paymentMethod,
          // O backend recebe o nome aqui; mandado só quando trocou.
          options: cashMethods.map((option) => ({ value: option.label, label: option.label })),
        },
      ],
      submitLabel: verb,
      onSubmit: (v) =>
        run(
          payBill(line.billId!, {
            amount: Number(v.amount),
            date: v.date,
            occurrenceDate: line.date,
            paymentMethod: v.paymentMethod !== line.paymentMethod ? v.paymentMethod : undefined,
          }),
        ),
    })
  }

  const addButton = (label: string, onClick: () => void, text?: string) => (
    <Button
      variant={text ? 'outline' : 'ghost'}
      size={text ? 'xs' : 'icon-xs'}
      className={cn('shrink-0', text ? 'max-lg:h-10 max-lg:px-3' : 'max-lg:size-11')}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Plus className="size-3.5" />
      {text}
    </Button>
  )

  /**
   * Uma linha; clicar nela edita. `bill` é conta: a edição vai para o cadastro
   * (ou para o pagamento, se já feito). `kind` põe o botão Pagar/Receber; sem ele a
   * linha não tem status próprio (avulso, ou item de cartão). `meta` é o texto
   * miúdo embaixo da descrição.
   */
  const row = (line: MonthLine, kind: LineAction | null, meta?: string) => {
    const bill = line.billId !== null && (kind !== null || line.transactionId === null)
    const pending = line.status === 'pending'
    const overdue = kind !== null && pending && line.date < today
    // Recorrência já cobrada no cartão: a linha é a compra, a conta segue por trás.
    const charged = !bill && line.billId !== null
    const sub =
      [
        meta ?? (line.tranche ? `parcela ${line.tranche}` : kind === null && !line.transactionId ? 'previsto' : null),
        line.bill?.lastMonth && `até ${monthLabel(line.bill.lastMonth)}`,
      ]
        .filter(Boolean)
        .join(' · ') || null

    const deleteAll = () => {
      const { count, total } = line.bill!.payments
      setForm({
        title: 'Excluir conta',
        message: (
          <>
            "{line.description}" some de todos os meses, passados e futuros.
            {count > 0 && (
              <span className="mt-2 block font-medium text-foreground">
                {count === 1 ? '1 pagamento' : `${count} pagamentos`} ({formatCurrency(total)}){' '}
                {count === 1 ? 'também será apagado' : 'também serão apagados'}.
              </span>
            )}
          </>
        ),
        fields: [],
        submitLabel: 'Excluir',
        destructive: true,
        onSubmit: () => run(deleteBill(line.billId!)),
      })
    }

    /** Encerrar não apaga o passado: por isso é o padrão, e excluir fica ao lado. */
    const endBill = () => {
      const current = line.bill!.lastMonth
      const earliest = shiftMonth(competenciaAtual(), -1)
      const initial = current ?? (competencia > earliest ? competencia : earliest)
      const months = Array.from({ length: 25 }, (_, i) => shiftMonth(earliest, i))
      if (!months.includes(initial)) months.push(initial)
      setForm({
        title: current ? `Mudar o fim de ${line.description}` : `Encerrar ${line.description}`,
        message: 'Depois do último mês ela não aparece mais. O que já passou e o que já foi pago continuam.',
        fields: [
          {
            key: 'lastMonth',
            label: 'Último mês',
            initial,
            options: [
              ...months.sort().map((month) => ({ value: month, label: monthLabel(month) })),
              ...(current ? [{ value: '', label: 'Sem data de fim' }] : []),
            ],
          },
        ],
        submitLabel: current ? 'Salvar' : 'Encerrar',
        actions: [{ label: 'Excluir de todos os meses', onClick: deleteAll }],
        onSubmit: (v) => run(updateBill(line.billId!, { lastMonth: v.lastMonth || null })),
      })
    }

    const remove = () => {
      if (bill) return line.bill!.recurring ? endBill() : deleteAll()
      const message = charged
        ? `Apaga só esta cobrança de "${line.description}". A recorrência continua, e o mês dela volta a ficar previsto.`
        : line.tranche
          ? `Remove a compra "${line.description}" inteira: ${line.tranche.split('/')[1]} parcelas${line.purchaseAmount === null ? '' : `, ${formatCurrency(line.purchaseAmount)} no total`}.`
          : `Remover "${line.description}"?`
      setForm({
        title: charged ? 'Remover cobrança' : 'Remover',
        message,
        fields: [],
        submitLabel: 'Remover',
        destructive: true,
        actions: charged && line.bill?.recurring ? [{ label: 'Encerrar a recorrência', onClick: endBill }] : [],
        onSubmit: () => run(deleteTransaction(line.transactionId!)),
      })
    }

    const words = kind && ACTIONS[kind]
    // Encerrada antes deste mês: só o pagamento a mantém aqui.
    const ended = !!line.bill?.lastMonth && line.date.slice(0, 7) > line.bill.lastMonth
    const undo = () =>
      words &&
      setForm({
        title: `Desfazer ${words.undo}`,
        message: `${words.undo[0].toUpperCase()}${words.undo.slice(1)} de "${line.description}" (${formatCurrency(line.amount)}) é apagado e ${ended ? 'a conta some deste mês, porque já foi encerrada' : words.back}.`,
        fields: [],
        submitLabel: 'Desfazer',
        destructive: true,
        onSubmit: () => run(deleteTransaction(line.transactionId!)),
      })

    /** Clicar na linha edita. Conta pendente grava no cadastro; o resto, no lançamento. */
    const edit = () => {
      const forecast = bill && pending
      // A linha mostra a parcela, mas o valor gravado é o da compra inteira.
      const total = line.purchaseAmount ?? line.amount
      // O dia novo vale do mês da linha em diante. Mês passado não muda, e nem
      // mostra o campo: o dia de lá pode não ser o que vale hoje.
      const dueDayFrom = line.date.slice(0, 7)
      const dueDay = forecast && dueDayFrom >= competenciaAtual() ? line.bill!.dueDay : null
      // Conta paga guarda a data do pagamento; conta pendente tem dia, não data.
      const date = forecast ? null : (line.paidDate ?? line.date)
      // Conta não troca entre cartão e fora dele: o que já foi pago do outro lado
      // sumiria da lista. Parcela só existe no cartão. A forma usada num pagamento
      // não vem na linha, então na conta paga não dá para editar.
      const method = methodId(line.paymentMethod)
      const credit = method !== undefined && kindOf(method) === 'credit'
      const methods =
        method === undefined || (bill && !forecast)
          ? []
          : line.billId !== null || line.tranche
            ? methodOptions(credit)
            : [...cashMethods, ...creditMethods]
      setForm({
        title: line.description,
        message: sub ?? undefined,
        fields: [
          { key: 'description', label: bill && line.bill!.recurring ? 'Descrição (todos os meses)' : 'Descrição', initial: line.description, check: required('Informe a descrição') },
          {
            key: 'amount',
            label: line.tranche
              ? `Valor total da compra (${line.tranche.split('/')[1]} parcelas)`
              : forecast
                ? line.bill!.recurring ? 'Valor previsto (todos os meses)' : 'Valor previsto'
                : words
                  ? `Valor ${words.done} neste mês`
                  : 'Valor',
            type: 'money',
            initial: String(total),
            check: positive,
          },
          ...(date
            ? [
                {
                  key: 'date',
                  label: bill ? 'Data do pagamento' : line.tranche ? 'Data da compra' : 'Data',
                  type: 'date' as const,
                  initial: date,
                  check: required('Informe a data'),
                },
              ]
            : []),
          ...(methods.length > 1
            ? [{ key: 'paymentMethodId', label: credit && line.billId ? 'Cartão' : 'Forma de pagamento', initial: method, options: methods }]
            : []),
          ...(dueDay
            ? [
                {
                  key: 'dueDay',
                  label: `Dia (de ${monthLabel(dueDayFrom)} em diante)`,
                  initial: String(dueDay),
                  options: Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `Dia ${i + 1}` })),
                },
              ]
            : []),
        ],
        submitLabel: 'Salvar',
        actions: [
          ...(words && !pending ? [{ label: `Desfazer ${words.undo}`, onClick: undo }] : []),
          { label: bill && line.bill!.recurring ? 'Encerrar ou excluir' : charged ? 'Remover cobrança' : 'Remover', onClick: remove },
        ],
        onSubmit: async (v) => {
          const description = v.description.trim()
          const renamed = description !== line.description ? { description } : {}
          const amount = Number(v.amount) !== total ? Number(v.amount) : undefined
          const moved =
            methods.length > 1 && v.paymentMethodId !== method ? { paymentMethodId: v.paymentMethodId } : {}
          const redated = date && v.date !== date ? { date: v.date } : {}
          const writes: Promise<unknown>[] = []
          if (bill) {
            const changes = {
              ...renamed,
              ...moved,
              ...(forecast && amount !== undefined && { predictedAmount: amount }),
              ...(dueDay && Number(v.dueDay) !== dueDay && { dueDay: Number(v.dueDay), dueDayFrom }),
            }
            if (Object.keys(changes).length > 0) writes.push(updateBill(line.billId!, changes))
          }
          if (!forecast) {
            const changes = { ...(!bill && { ...renamed, ...moved }), ...redated, ...(amount !== undefined && { amount }) }
            if (Object.keys(changes).length > 0) writes.push(updateTransaction(line.transactionId!, changes))
          }
          if (writes.length === 0) return
          await run(Promise.all(writes))
          // Data ou cartão novos podem levar a compra para outro mês: diz qual.
          if (!bill && !line.tranche && method) {
            const monthOf = entryMonth(v.date, moved.paymentMethodId ?? method)
            if (monthOf !== current.current.competencia) created(description, monthOf, 'salvo')
          }
        },
      })
    }

    // Pendente: o botão. Feito: quando, e desfazer.
    const action = !words ? null : pending ? (
      <Button
        variant="outline"
        size="xs"
        className="max-lg:h-10 max-lg:w-24 lg:w-28"
        onClick={(e) => {
          e.stopPropagation()
          pay(line, kind!)
        }}
      >
        {words.verb}
      </Button>
    ) : (
      <span
        className="flex items-center justify-end gap-1 whitespace-nowrap text-xs text-green-700 lg:w-28 dark:text-green-400"
        title={`${words.done} em ${shortDate(line.paidDate ?? line.date)}`}
      >
        <Check className="size-3.5" />
        {shortDate(line.paidDate ?? line.date)}
        {!mobile && (
          <button
            aria-label={`Desfazer ${words.undo} de ${line.description}`}
            title={`Desfazer ${words.undo}`}
            className="flex size-6 items-center justify-center text-muted-foreground hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation()
              undo()
            }}
          >
            <Undo2 className="size-3.5" />
          </button>
        )}
      </span>
    )

    return (
      <div
        key={line.key}
        className="flex min-h-11 cursor-pointer items-center gap-2 py-1.5 hover:bg-muted/50 active:bg-muted/50"
        onClick={edit}
      >
        <div className="min-w-0 flex-1">
          {/* Botão para o teclado alcançar; o clique sobe para a linha. */}
          <button type="button" title="Editar" className="block max-w-full break-words px-1.5 py-0.5 text-left">
            {line.description}
          </button>
          {(sub || overdue) && (
            <div className="break-words px-1.5 text-xs text-muted-foreground">
              {sub}
              {overdue && (
                <span className="font-medium text-red-700 dark:text-red-400">
                  {sub && ' · '}venceu em {shortDate(line.date)}
                </span>
              )}
            </div>
          )}
        </div>
        {/* Celular: valor em cima, botão ou selo embaixo, tudo à direita. */}
        <div className="flex shrink-0 items-center gap-2 max-lg:flex-col max-lg:items-end max-lg:gap-0.5">
          <span
            className={cn(
              'whitespace-nowrap px-1.5 py-0.5 text-right tabular-nums lg:w-28',
              line.type === TransactionType.Income && 'text-income',
            )}
          >
            {formatCurrency(line.amount)}
          </span>
          {/* Sem ação, a coluna fica reservada: os valores se alinham em toda a lista. */}
          {action ?? <span className="max-lg:hidden lg:w-28" />}
        </div>
        {!mobile && (
          <button
            aria-label={`Remover ${line.description}`}
            title={bill && line.bill!.recurring ? 'Encerrar ou excluir' : 'Remover'}
            className="flex size-6 items-center justify-center text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
            onClick={(e) => {
              e.stopPropagation()
              remove()
            }}
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    )
  }

  const list = (lines: React.ReactNode[], empty: string) =>
    lines.length === 0 ? (
      <p className="px-1.5 py-2 text-xs text-muted-foreground">{empty}</p>
    ) : (
      <div className="divide-y divide-border/60">{lines}</div>
    )

  const block = (title: string, action: React.ReactNode, children: React.ReactNode) => (
    <section className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-4 text-sm shadow-sm">
      <div className="flex flex-wrap items-center gap-2 pb-1">
        <h2 className="flex-1 text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )

  /** `total` é saldo, como no balanço: despesa sai negativa. */
  const heading = (title: string, total: number | null) => (
    <div className="flex items-center gap-2 border-b border-border pb-1.5 pt-3">
      <div className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</div>
      {/* A margem é a coluna da ação mais a do x: alinha com os valores das linhas. */}
      {total !== null && <span className="px-1.5 font-medium tabular-nums lg:mr-38">{formatCurrency(total)}</span>}
    </div>
  )

  const renameCard = (c: CardGroup) =>
    setForm({
      title: 'Renomear cartão',
      fields: [
        { key: 'description', label: 'Nome', initial: c.paymentMethod.description, check: required('Informe o nome') },
      ],
      submitLabel: 'Salvar',
      onSubmit: async (v) => {
        const description = v.description.trim()
        if (description !== c.paymentMethod.description) {
          await run(updatePaymentMethod(c.paymentMethod.id, { description }))
        }
      },
    })

  const card = (c: CardGroup) => {
    const open = expanded.has(c.paymentMethod.id)
    // Fatura vazia que já passou não tem o que pagar; a que não começou não está aberta.
    const label = c.startDate > today ? 'futura' : c.status === 'closed' && c.total === 0 ? null : STATUS_LABEL[c.status]
    const badge = label && (
      <span
        className={cn(
          'rounded-full px-2 py-0.5 text-xs',
          c.status === 'paid'
            ? 'bg-green-500/10 text-green-700 dark:text-green-400'
            : c.status === 'closed'
              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
              : 'bg-muted text-muted-foreground',
        )}
      >
        {label}
      </span>
    )
    return (
      <div key={c.paymentMethod.id} className="flex flex-col">
        <div
          className="flex min-h-11 cursor-pointer items-center gap-2 py-1.5 hover:bg-muted/50 max-lg:gap-0"
          onClick={() => toggleCard(c.paymentMethod.id)}
        >
          {/* Botão para o teclado alcançar; o clique sobe para a linha. */}
          <button className="flex min-w-0 flex-1 items-center gap-1.5 text-left" aria-expanded={open}>
            <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
            <span className="flex min-w-0 flex-col">
              {/* Celular: o nome quebra em vez de cortar, senão os cartões ficam iguais. */}
              <span className="break-words font-medium lg:truncate">{c.paymentMethod.description}</span>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                <span>
                  {shortDate(c.startDate)} a {shortDate(c.endDate)} · vence {shortDate(c.dueDate)}
                </span>
                <span className="lg:hidden">{badge}</span>
              </span>
            </span>
          </button>
          <span className="whitespace-nowrap px-1.5 text-right font-medium tabular-nums lg:w-28">{formatCurrency(c.total)}</span>
          <span className="text-right max-lg:hidden lg:w-28">{badge}</span>
          <span className="flex" onClick={(e) => e.stopPropagation()}>
            {addButton(`Novo gasto em ${c.paymentMethod.description}`, () => newEntry(c))}
          </span>
        </div>
        {open && (
          <div className="ml-5 border-l border-border pl-3">
            {list(
              c.items.map((item) =>
                row(
                  cardLine(item, c),
                  null,
                  item.kind === 'recurring'
                    ? recurringMeta(item)
                    : [shortDate(item.date), item.tranche && `parcela ${item.tranche}`].filter(Boolean).join(' · '),
                ),
              ),
              'Nada nesta fatura.',
            )}
            <div className="flex flex-wrap gap-1 py-1">
              <Button variant="ghost" size="xs" className="max-lg:h-10" onClick={() => newRecurring(c.paymentMethod.id)}>
                <Plus className="size-3.5" /> Recorrência
              </Button>
              <Button variant="ghost" size="xs" className="max-lg:h-10" onClick={() => renameCard(c)}>
                <Pencil className="size-3.5" /> Renomear cartão
              </Button>
            </div>
          </div>
        )}
      </div>
    )
  }

  const recurringMeta = (item: CardItem) =>
    `recorrente · dia ${item.bill?.dueDay ?? Number(item.date.slice(8, 10))}${item.transactionId ? '' : ' · previsto'}`

  /** Uma linha do balanço: rótulo, previsto e efetivo. `null` = não se aplica. */
  const line3 = (
    label: string,
    values: [number | null, number | null],
    className = '',
    key = label,
  ) => (
    <Fragment key={key}>
      <dt className={`min-w-0 truncate ${className}`} title={label}>{label}</dt>
      {values.map((value, i) => (
        <dd key={i} className={cn('whitespace-nowrap text-right', className, i !== balanceView && 'max-lg:hidden')}>
          {value === null ? '—' : formatCurrency(value)}
        </dd>
      ))}
    </Fragment>
  )
  const sub3 = 'pl-3 text-xs text-muted-foreground'

  // Celular: fixo no topo com o saldo, que de outro jeito fica no fim da página.
  const header = (
    <header className="flex flex-col gap-1 max-lg:sticky max-lg:top-0 max-lg:z-30 max-lg:-mx-4 max-lg:-mt-4 max-lg:border-b max-lg:border-border max-lg:bg-background/95 max-lg:px-4 max-lg:py-2 max-lg:backdrop-blur">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center">
        <h1 className="truncate text-lg font-semibold max-lg:invisible">Finance Bot</h1>
        <MonthSelector
          month={competencia}
          // `replace`: senão o Voltar do navegador refaz mês por mês.
          onChange={(v) => setSearchParams({ competencia: v }, { replace: true })}
        />
        {/* Celular: num menu só, para Sair não ficar colado no resto. */}
        <div className="justify-self-end lg:hidden">
          <ActionMenu
            trigger={
              <Button variant="ghost" size="icon-sm" className="size-11" aria-label="Mais opções">
                <EllipsisVertical className="size-4" />
              </Button>
            }
            items={[
              ...(me && me.role !== 'user'
                ? [{ label: 'Usuários', icon: <Shield />, onClick: () => void navigate('/admin') }]
                : []),
              {
                label: theme === 'light' ? 'Tema escuro' : 'Tema claro',
                icon: theme === 'light' ? <Moon /> : <Sun />,
                onClick: toggle,
              },
              { label: 'Sair', icon: <LogOut />, onClick: () => void signOut() },
            ]}
          />
        </div>
        <div className="flex items-center gap-1 justify-self-end max-lg:hidden">
          {me && me.role !== 'user' && (
            <Link to="/admin" className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })} aria-label="Admin">
              <Shield className="size-4" />
            </Link>
          )}
          <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label="Alternar tema">
            {theme === 'light' ? <Moon className="size-4" /> : <Sun className="size-4" />}
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => void signOut()} aria-label="Sair">
            <LogOut className="size-4" />
          </Button>
        </div>
      </div>
      {month && (
        // Trocando de mês, some sem perder o lugar: senão a lista pula.
        <p className={cn('text-center text-xs text-muted-foreground tabular-nums lg:hidden', stale && 'invisible')}>
          Saldo previsto{' '}
          <span className={cn('font-semibold', month.totals.planned.balance < 0 ? 'text-expense' : 'text-income')}>
            {formatCurrency(month.totals.planned.balance)}
          </span>{' '}
          · efetivo{' '}
          <span className={cn('font-semibold', month.totals.actual.balance < 0 ? 'text-expense' : 'text-income')}>
            {formatCurrency(month.totals.actual.balance)}
          </span>
        </p>
      )}
    </header>
  )

  const onTab = (key: Tab) => cn(tab !== key && 'max-lg:hidden')

  // Sem dado deste mês para mostrar: diz o que houve em vez de ficar em branco.
  if (!month || (stale && failed === competencia)) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <div role="status" className="flex flex-col items-center gap-3 py-16 text-sm text-muted-foreground">
          {failed === competencia ? (
            <>
              Não deu para carregar este mês.
              <Button variant="outline" size="sm" onClick={load}>
                Tentar de novo
              </Button>
            </>
          ) : (
            'Carregando…'
          )}
        </div>
      </div>
    )
  }
  const { planned, actual } = month.totals

  const additions = [
    ...(month.paymentMethods.length > 0 ? [{ label: 'Novo gasto', text: 'Gasto', onClick: () => newEntry() }] : []),
    {
      label: 'Nova conta mensal',
      text: 'Conta mensal',
      onClick: () =>
        cashMethods.length > 0
          ? newBill()
          : newMethod({ message: 'Para cadastrar uma conta mensal, crie antes uma forma fora do cartão (Pix, débito…).', kind: 'pix' }),
    },
    {
      label: 'Nova recorrência no cartão',
      text: 'Recorrência no cartão',
      onClick: () =>
        creditMethods.length > 0
          ? newRecurring()
          : newMethod({ message: 'Para cadastrar uma recorrência no cartão, crie antes um cartão de crédito.', kind: 'credit' }),
    },
    { label: 'Nova forma de pagamento', text: 'Forma de pagamento', onClick: () => newMethod() },
  ]

  return (
    <div className="flex flex-col gap-5 max-lg:pb-20">
      {header}
      {/* Gravou mas não recarregou: sem avisar, o item novo parece perdido. Fica
          preso no topo porque quem edita o fim da lista está com a página rolada. */}
      {!stale && failed === competencia && (
        <div
          role="alert"
          className="sticky top-[4.5rem] z-20 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm lg:top-2 dark:bg-amber-950"
        >
          A lista está desatualizada: não deu para recarregar.
          <Button variant="outline" size="sm" onClick={load}>
            Tentar de novo
          </Button>
        </div>
      )}
      <div
        className={cn('grid items-start gap-5 transition-opacity lg:grid-cols-3', stale && 'opacity-40')}
        inert={stale}
        aria-busy={stale}
      >
        <div className={cn('min-w-0 lg:col-span-2', onTab('list'))}>
          {block(
            'Lançamentos',
            <>
              <div className="sm:hidden">
                <ActionMenu
                  trigger={
                    <Button variant="outline" size="xs" className="h-10 px-3">
                      <Plus className="size-3.5" /> Adicionar
                    </Button>
                  }
                  items={additions.map(({ text, onClick }) => ({ label: text, onClick }))}
                />
              </div>
              <div className="flex flex-wrap gap-2 max-sm:hidden">
                {additions.map(({ label, text, onClick }) => (
                  <Fragment key={text}>{addButton(label, onClick, text)}</Fragment>
                ))}
              </div>
            </>,
            <>
              {month.paymentMethods.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Crie uma forma de pagamento (Pix, cartão…) para começar.
                </p>
              )}

              {month.cards.length > 0 && (
                <>
                  {heading('Cartões', planned.breakdown.cards)}
                  <div className="divide-y divide-border/60">{month.cards.map(card)}</div>
                </>
              )}

              {heading('Contas', month.bills.length > 0 ? planned.breakdown.bills : null)}
              {list(
                month.bills.map((line) =>
                  row(
                    line,
                    line.type === TransactionType.Income ? 'receive' : 'pay',
                    // Conta única ou anual não tem dia fixo: mostra a data.
                    line.bill?.dueDay ? `dia ${line.bill.dueDay}` : `vence em ${shortDate(line.date)}`,
                  ),
                ),
                'Nenhuma conta neste mês.',
              )}

              {heading('Avulsos', month.entries.length > 0 ? planned.breakdown.entries : null)}
              {list(
                month.entries.map((line) => row(line, null, `${shortDate(line.date)} · ${line.paymentMethod}`)),
                'Nenhum lançamento avulso neste mês.',
              )}
            </>,
          )}
        </div>

        <div className={cn('min-w-0', onTab('balance'))}>
          {block(
            'Balanço',
            <div className="flex rounded-md border border-border p-0.5 text-xs lg:hidden">
              {(['Previsto', 'Efetivo'] as const).map((label, i) => (
                <button
                  key={label}
                  aria-pressed={balanceView === i}
                  className={cn('rounded px-3 py-3', balanceView === i ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}
                  onClick={() => setBalanceView(i as 0 | 1)}
                >
                  {label}
                </button>
              ))}
            </div>,
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 tabular-nums lg:grid-cols-[minmax(0,1fr)_auto_auto]">
              <dt className="max-lg:hidden" />
              <dd className="text-right text-xs font-medium text-muted-foreground max-lg:hidden">Previsto</dd>
              <dd className="text-right text-xs font-medium text-muted-foreground max-lg:hidden">Efetivo</dd>

              {line3('Receitas', [planned.income, actual.income], 'text-income')}
              {line3('Despesas', [-planned.expense, -actual.expense], 'text-expense')}

              <dt className="col-span-full pt-2 text-xs font-medium text-muted-foreground">Saldo de cada parte da lista</dt>
              {line3('Cartões', [planned.breakdown.cards, actual.breakdown.cards], 'text-muted-foreground')}
              {month.cards
                .filter((c) => c.total > 0)
                .map((c) =>
                  line3(
                    `· ${c.paymentMethod.description}`,
                    [-c.total, c.status === 'paid' ? -c.total : 0],
                    sub3,
                    `card-${c.paymentMethod.id}`,
                  ),
                )}
              {line3('Contas', [planned.breakdown.bills, actual.breakdown.bills], 'text-muted-foreground')}
              {line3('Avulsos', [planned.breakdown.entries, actual.breakdown.entries], 'text-muted-foreground')}

              <dt className="border-t border-border pt-2 font-semibold">Saldo</dt>
              {[planned.balance, actual.balance].map((balance, i) => (
                <dd
                  key={i}
                  className={cn(
                    'border-t border-border pt-2 text-right font-semibold',
                    balance < 0 ? 'text-expense' : 'text-income',
                    i !== balanceView && 'max-lg:hidden',
                  )}
                >
                  {formatCurrency(balance)}
                </dd>
              ))}
              <p className="col-span-full pt-2 text-xs text-muted-foreground">
                Efetivo é o que já entrou ou saiu: no cartão, conta quando a fatura é paga.
              </p>
            </dl>,
          )}
        </div>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-[1fr_5rem_1fr] border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {TABS.map(([key, label, Icon]) => (
          <button
            key={key}
            aria-current={tab === key ? 'page' : undefined}
            className={cn(
              'flex flex-col items-center gap-0.5 py-2 text-xs',
              // O centro é do botão de voz, que flutua por cima (`VoiceFab`).
              key === 'balance' && 'col-start-3',
              tab === key ? 'font-medium text-primary' : 'text-muted-foreground',
            )}
            onClick={() => {
              setTab(key)
              window.scrollTo({ top: 0 })
            }}
          >
            <Icon className="size-5" />
            {label}
          </button>
        ))}
      </nav>

      {/* A key remonta o modal quando um menu abre outro (Remover, Desfazer). */}
      {form && <FormModal key={form.title} spec={form} onClose={() => setForm(null)} />}
    </div>
  )
}
