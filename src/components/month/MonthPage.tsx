import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, ChevronRight, EllipsisVertical, List, LogOut, Shield, Moon, Pencil, Plus, Scale, Sun, Undo2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button, buttonVariants } from '@/components/ui/button'
import { ActionMenu } from '@/components/ui/menu'
import { MonthSelector } from '@/components/MonthSelector'
import { getMonth, updateTurn } from '@/api/month'
import type { ChatFocus } from '@/api/chat'
import { createBill, deleteBill, payBill, payConsolidated, updateBill } from '@/api/bills'
import { createTransaction, deleteTransaction, updateTransaction } from '@/api/transactions'
import { createPaymentMethod, updatePaymentMethod } from '@/api/payment-methods'
import { useMobile } from '@/hooks/use-mobile'
import { useTheme } from '@/hooks/use-theme'
import { useMe } from '@/hooks/use-me'
import { useClerk } from '@clerk/react'
import type { CardGroup, CardItem, MonthLine, MonthOutput } from '@/types/month'
import { PAYMENT_METHOD_KIND_LABELS, type PaymentMethodKind } from '@/types/payment-method'
import { TransactionType } from '@/types/transaction'
import { competenciaAtual, formatCurrency, monthLabel, monthName, shiftMonth, shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { FINANCE_CHANGED } from '@/lib/events'
import { between, FormModal, positive, required, type FormSpec } from './SheetCells'

/** Pix primeiro: é o padrão do select de nova forma de pagamento. */
const KIND_ORDER: PaymentMethodKind[] = ['pix', 'credit', 'debit', 'cash', 'transfer']

/** Ação de cada linha de conta: rótulo do botão, estado feito e o que desfazer apaga. */
const ACTIONS = {
  pay: { verb: 'Pagar', done: 'pago', undo: 'o pagamento', back: 'a linha volta a ficar pendente' },
  receive: { verb: 'Receber', done: 'recebido', undo: 'o recebimento', back: 'a linha volta a ficar pendente' },
} as const
type LineAction = keyof typeof ACTIONS

const TABS = [
  ['list', 'Lista', List],
  ['balance', 'Balanço', Scale],
] as const
type Tab = (typeof TABS)[number][0]

/** Hoje em hora local: `toISOString()` é UTC e vira o dia seguinte depois das 21h. */
const todayISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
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

/** Em parcela, o valor é o da compra inteira: é o que se edita. */
const lineFocus = (line: MonthLine): ChatFocus => ({
  description: line.description,
  date: line.paidDate ?? line.date,
  amount: line.purchaseAmount ?? line.amount,
  billId: line.billId,
  transactionId: line.transactionId,
})

/**
 * O plano do mês: o que o próximo salário vai pagar. Uma lista (2/3) e o balanço
 * (1/3). A lista vem em três partes que se minimizam — cartões, contas, outros.
 * Cada cartão é a fatura que vence no mês do plano, e abre para mostrar compras,
 * parcelas e recorrências. Clicar na linha edita; criar, editar e pagar abrem um
 * modal.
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
  // Vazio é o plano atual, e só o backend sabe qual é: depende da virada.
  const requested = /^\d{4}-(0[1-9]|1[0-2])$/.test(param) ? param : ''

  // O mês carregado pode não ser o do título: enquanto troca, o antigo fica
  // esmaecido e sem clique, para ninguém pagar a conta do mês errado.
  const [loaded, setLoaded] = useState<{ requested: string; month: MonthOutput } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const lastLoad = useRef(0)
  const month = loaded?.month ?? null
  const stale = loaded?.requested !== requested
  const plan = month?.plan
  /** O plano do título. Vazio só antes da primeira resposta. */
  const competencia = requested || plan?.current || ''

  useEffect(() => {
    document.title = competencia ? `Plano de ${monthLabel(competencia)} · Finance Bot` : 'Finance Bot'
  }, [competencia])

  const [form, setForm] = useState<FormSpec | null>(null)
  const mobile = useMobile()
  const [tab, setTab] = useState<Tab>('list')
  // Balanço no celular: uma coluna por vez. 0 = previsto, 1 = efetivo.
  const [balanceView, setBalanceView] = useState<0 | 1>(0)
  // Seções abertas e cartões fechados (pelo id): a lista já mostra o total deles.
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['cards', 'bills', 'entries']))

  const load = useCallback(() => {
    // Só vale a resposta do último pedido: a atrasada traria outro mês.
    const id = ++lastLoad.current
    setFailed(null)
    getMonth(requested || undefined)
      .then((data) => {
        if (id === lastLoad.current) setLoaded({ requested, month: data })
      })
      .catch(() => {
        if (id === lastLoad.current) setFailed(requested)
      })
  }, [requested])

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
  const defaultDate = !plan || (today >= plan.startDate && today <= plan.endDate) ? today : plan.startDate

  /** Avisa o que foi gravado. Fora do plano aberto, diz onde está e leva até lá. */
  const created = (name: string, monthOf?: string, done = 'criado', where = 'Está') =>
    toast.success(
      `"${name.trim()}" ${done}`,
      !monthOf || monthOf === current.current.competencia
        ? undefined
        : {
            description: `${where} no plano de ${monthLabel(monthOf)}.`,
            action: { label: 'Ver', onClick: () => setSearchParams({ competencia: monthOf }) },
          },
    )

  // Conta nova começa no plano aberto; plano que já passou não muda.
  const billMonth = plan && competencia < plan.current ? plan.current : competencia

  /** O plano em que um gasto cai: no cartão, quando a fatura vence; fora dele, pela virada. */
  const entryMonth = (date: string, paymentMethodId: string, methods = month?.paymentMethods ?? []) => {
    const { closingDay, dueDay } = methods.find((method) => method.id === paymentMethodId) ?? {}
    const own = date.slice(0, 7)
    const day = Number(date.slice(8, 10))
    if (closingDay && dueDay) return shiftMonth(own, (day >= closingDay ? 1 : 0) + (dueDay <= closingDay ? 1 : 0))
    const turn = plan?.turnDays.filter(({ from }) => from <= own).at(-1)?.day ?? 1
    // Virada no dia 31 cai no último dia dos meses menores.
    const lastDay = new Date(Number(own.slice(0, 4)), Number(own.slice(5)), 0).getDate()
    return day >= Math.min(turn, lastDay) ? shiftMonth(own, 1) : own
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

  const toggleOpen = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  /**
   * Todo cadastro da lista. As respostas dizem o que gravar: "única" é um
   * lançamento; "mensal" é uma conta, que no cartão cai sozinha na fatura.
   * `methods` e `values` só vêm de quem volta depois de criar uma forma nova.
   */
  const addForm = ({
    methods = month?.paymentMethods ?? [],
    values,
  }: {
    methods?: MonthOutput['paymentMethods']
    values?: Record<string, string>
  } = {}): FormSpec => {
    const isCredit = (v: Record<string, string>) =>
      methods.find((method) => method.id === v.paymentMethodId)?.kind === 'credit'
    return {
      title: 'Adicionar',
      values,
      step: values ? 'paymentMethodId' : 'type',
      fields: [
        {
          key: 'type',
          label: 'Saiu ou entrou?',
          options: [
            { value: TransactionType.Expense, label: 'Saiu' },
            { value: TransactionType.Income, label: 'Entrou' },
          ],
        },
        {
          key: 'repeat',
          label: 'Frequência',
          options: [
            { value: 'once', label: 'Única' },
            { value: 'monthly', label: 'Mensal' },
          ],
        },
        { key: 'description', label: 'Descrição', check: required('Informe a descrição') },
        { key: 'amount', label: 'Valor', type: 'money', check: positive },
        {
          key: 'paymentMethodId',
          label: 'Forma de pagamento',
          // Fora do cartão primeiro: é o padrão. Dinheiro que entra não cai em fatura.
          options: (v) =>
            [
              ...methods.filter((method) => method.kind !== 'credit'),
              ...methods.filter((method) => method.kind === 'credit' && v.type === TransactionType.Expense),
            ].map((method) => ({ value: method.id, label: method.description })),
          check: required('Crie uma forma de pagamento que não seja cartão de crédito'),
          action: {
            label: 'Nova forma de pagamento',
            onClick: (typed) =>
              setForm({
                ...newMethod((method) =>
                  addForm({ methods: [...methods, method], values: { ...typed, paymentMethodId: method.id } }),
                ),
                back: addForm({ methods, values: typed }),
              }),
          },
        },
        {
          key: 'installments',
          label: 'Parcelas',
          initial: '1',
          inputMode: 'numeric',
          check: between(1, 99),
          hidden: (v) => v.repeat === 'monthly' || !isCredit(v),
        },
        // Por último: é o passo que quase sempre fica como veio.
        {
          key: 'date',
          label: 'Data',
          type: 'date',
          initial: defaultDate,
          check: required('Informe a data'),
          hidden: (v) => v.repeat === 'monthly',
        },
        {
          key: 'day',
          label: 'Dia do mês',
          initial: String(Number(today.slice(8))),
          inputMode: 'numeric',
          check: between(1, 31),
          hidden: (v) => v.repeat !== 'monthly',
        },
      ],
      hint: (v) =>
        v.repeat !== 'monthly'
          ? isCredit(v)
            ? 'Entra na fatura do cartão. Parcelado, o valor é o da compra inteira.'
            : `Conta como já ${v.type === TransactionType.Income ? 'recebido' : 'pago'} nessa data.`
          : isCredit(v)
            ? 'Cai sozinho na fatura todo mês.'
            : `Aparece todo mês em "A pagar / receber", para você marcar quando ${v.type === TransactionType.Income ? 'receber' : 'pagar'}.`,
      onSubmit: async (v) => {
        const common = {
          description: v.description,
          type: v.type as TransactionType,
          paymentMethodId: v.paymentMethodId,
        }
        if (v.repeat === 'monthly') {
          await run(createBill({ ...common, predictedAmount: Number(v.amount), frequency: 'monthly', dueDay: Number(v.day), month: billMonth }))
          created(v.description, billMonth)
          return
        }
        await run(
          createTransaction({
            ...common,
            amount: Number(v.amount),
            date: v.date,
            installments: isCredit(v) ? Number(v.installments) : undefined,
          }),
        )
        created(v.description, entryMonth(v.date, v.paymentMethodId, methods))
      },
    }
  }

  /** Quem precisa de uma forma para seguir abre aqui; `next` recebe a criada. */
  const newMethod = (next: (method: MonthOutput['paymentMethods'][number]) => FormSpec): FormSpec => ({
    title: 'Nova forma de pagamento',
    message: 'Cartão de crédito vira um grupo na lista; as outras formas aparecem em Outros.',
    fields: [
      { key: 'description', label: 'Nome (ex.: Nubank PF)', check: required('Informe o nome') },
      {
        key: 'kind',
        label: 'Tipo',
        options: KIND_ORDER.map((kind) => ({ value: kind, label: PAYMENT_METHOD_KIND_LABELS[kind] })),
      },
      { key: 'closingDay', label: 'Dia do fechamento', half: true, inputMode: 'numeric', check: between(1, 31), hidden: (v) => v.kind !== 'credit' },
      { key: 'dueDay', label: 'Dia do vencimento', half: true, inputMode: 'numeric', check: between(1, 31), hidden: (v) => v.kind !== 'credit' },
    ],
    onSubmit: async (v) => {
      const kind = v.kind as PaymentMethodKind
      const closingDay = kind === 'credit' ? Number(v.closingDay) : null
      const dueDay = kind === 'credit' ? Number(v.dueDay) : null
      const { id } = await createPaymentMethod({
        description: v.description,
        kind,
        ...(closingDay !== null && dueDay !== null && { closingDay, dueDay }),
      })
      current.current.load()
      created(v.description)
      setForm(next({ id, description: v.description.trim(), kind, closingDay, dueDay }))
    },
  })

  /** Sem nenhuma forma não há o que preencher: começa por ela. */
  const add = () =>
    setForm(
      month?.paymentMethods.length === 0
        ? newMethod((method) => addForm({ methods: [method] }))
        : addForm(),
    )

  /** O valor do mês pode vir diferente do previsto: o pagamento grava o real. */
  const pay = (line: MonthLine, action: LineAction) => {
    const { verb } = ACTIONS[action]
    setForm({
      title: `${verb} ${line.description}`,
      focus: lineFocus(line),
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

  /** A soma vem das compras: não há valor a informar. */
  const payInvoice = (c: CardGroup) =>
    setForm({
      title: `Pagar fatura ${c.paymentMethod.description}`,
      message: `Marca a fatura inteira como paga: ${formatCurrency(c.total)}. Não dá para desfazer.`,
      fields: [],
      submitLabel: 'Pagar',
      onSubmit: () => run(payConsolidated({ paymentMethodId: c.paymentMethod.id, date: c.startDate })),
    })

  const editTurn = ({ month: planMonth, turnDate }: MonthOutput['plan']) =>
    setForm({
      title: 'Mudar a virada',
      message: `No dia da virada, o plano de ${monthName(planMonth)} acaba e o próximo começa. O dia novo vale daqui para frente; os planos passados não mudam.`,
      fields: [
        {
          key: 'date',
          label: 'Próxima virada',
          type: 'date',
          initial: turnDate,
          check: (date) =>
            date.slice(0, 7) !== planMonth
              ? `Escolha um dia de ${monthName(planMonth)}`
              : date <= today
                ? 'Escolha um dia depois de hoje'
                : null,
        },
      ],
      hint: ({ date }) => (date ? `Depois, vira todo dia ${Number(date.slice(8))}.` : ''),
      submitLabel: 'Salvar',
      onSubmit: async ({ date }) => {
        if (date !== turnDate) await run(updateTurn(planMonth, date))
      },
    })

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
        title: `Excluir ${line.description}`,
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
        focus: lineFocus(line),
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

    // Encerrada antes deste mês: só o pagamento a mantém aqui.
    const ended = !!line.bill?.lastMonth && line.date.slice(0, 7) > line.bill.lastMonth

    const remove = () => {
      if (bill) return line.bill!.recurring ? endBill() : deleteAll()
      const message = charged
        ? `Apaga só esta cobrança de "${line.description}". ${ended ? 'A recorrência já foi encerrada, então ela some deste mês.' : 'A recorrência continua, e o mês dela volta a ficar previsto.'}`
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
    const undo = () =>
      words &&
      setForm({
        title: `Desfazer ${words.undo}`,
        message: `${words.undo[0].toUpperCase()}${words.undo.slice(1)} de "${line.description}" (${formatCurrency(line.amount)}) é apagado e ${ended ? 'a linha some deste mês, porque a recorrência já foi encerrada' : words.back}.`,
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
          : line.billId !== null || line.tranche || line.type === TransactionType.Income
            ? methodOptions(credit)
            : [...cashMethods, ...creditMethods]
      setForm({
        title: line.description,
        focus: lineFocus(line),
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
          if (!bill && method && (moved.paymentMethodId || 'date' in redated)) {
            const monthOf = entryMonth(v.date, moved.paymentMethodId ?? method)
            if (monthOf !== current.current.competencia) created(description, monthOf, 'salvo', line.tranche ? 'A 1ª parcela está' : undefined)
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

  /** Seção que se minimiza; o total fica. `total` é saldo: despesa sai negativa. */
  const section = (key: string, title: string, total: number | null, children: React.ReactNode) => {
    const open = expanded.has(key)
    return (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          aria-expanded={open}
          className="flex min-h-11 items-center gap-1.5 border-b border-border text-left hover:bg-muted/50 lg:min-h-9"
          onClick={() => toggleOpen(key)}
        >
          <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
          <span className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</span>
          {/* A margem é a coluna da ação mais a do x: alinha com os valores das linhas. */}
          {total !== null && <span className="px-1.5 font-medium tabular-nums lg:mr-38">{formatCurrency(total)}</span>}
        </button>
        {open && children}
      </div>
    )
  }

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
    const label =
      c.startDate > today
        ? 'futura'
        : c.status === 'closed'
          ? null
          : c.paidDate
            ? `paga em ${shortDate(c.paidDate)}`
            : 'aberta'
    // Só depois de fechada: pagar encerra a fatura, e aberta ela ainda recebe compras.
    const payable = c.status === 'closed' && c.total > 0
    const badge = label && (
      <span
        className={cn(
          'rounded-full px-2 py-0.5 text-xs',
          c.status === 'paid'
            ? 'bg-green-500/10 text-green-700 dark:text-green-400'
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
          onClick={() => toggleOpen(c.paymentMethod.id)}
        >
          {/* Botão para o teclado alcançar; o clique sobe para a linha. */}
          <button className="flex min-w-0 flex-1 items-center gap-1.5 text-left" aria-expanded={open}>
            <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
            <span className="flex min-w-0 flex-col">
              {/* Celular: o nome quebra em vez de cortar, senão os cartões ficam iguais. */}
              <span className="break-words font-medium lg:truncate">{c.paymentMethod.description}</span>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                <span>
                  {shortDate(c.startDate)} a {shortDate(c.endDate)} ·{' '}
                  {payable && c.dueDate < today ? (
                    <span className="font-medium text-red-700 dark:text-red-400">venceu em {shortDate(c.dueDate)}</span>
                  ) : (
                    `vence em ${shortDate(c.dueDate)}`
                  )}
                </span>
                {/* Para conferir com o app do banco, que não mostra o que ainda vai cair. */}
                {c.startDate <= today && c.charged !== c.total && (
                  <span className="text-foreground">já no cartão {formatCurrency(c.charged)}</span>
                )}
                <span className="lg:hidden">{badge}</span>
              </span>
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-2 max-lg:flex-col max-lg:items-end max-lg:gap-0.5">
            <span className="whitespace-nowrap px-1.5 text-right font-medium tabular-nums lg:w-28">{formatCurrency(c.total)}</span>
            {payable ? (
              <Button
                variant="outline"
                size="xs"
                className="max-lg:h-10 max-lg:w-24 lg:w-28"
                onClick={(e) => {
                  e.stopPropagation()
                  payInvoice(c)
                }}
              >
                Pagar
              </Button>
            ) : (
              <span className="text-right max-lg:hidden lg:w-28">{badge}</span>
            )}
          </div>
          {/* Vaga do × das outras linhas, para os valores ficarem na mesma coluna. */}
          <span className="w-6 max-lg:hidden" />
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
    `recorrente · dia ${item.bill?.dueDay ?? Number(item.date.slice(8, 10))}${item.transactionId || item.date <= today ? '' : ' · previsto'}`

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
        {plan ? (
          <MonthSelector
            month={competencia}
            current={plan.current}
            // `replace`: senão o Voltar do navegador refaz mês por mês.
            onChange={(v) => setSearchParams(v === plan?.current ? {} : { competencia: v }, { replace: true })}
          />
        ) : (
          <span />
        )}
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
      {plan && (
        <p className={cn('text-center text-xs text-muted-foreground tabular-nums', stale && 'invisible')}>
          Gastos de {shortDate(plan.startDate)} a {shortDate(plan.endDate)} · {plan.month < plan.current ? 'virou' : 'vira'} em{' '}
          {shortDate(plan.turnDate)}
          {plan.month >= plan.current && (
            <>
              {' · '}
              <button
                type="button"
                aria-label="Mudar a virada"
                // A área de toque passa do texto sem afastar as linhas.
                className="-m-2.5 p-2.5 text-foreground underline underline-offset-2"
                onClick={() => editTurn(plan)}
              >
                mudar
              </button>
            </>
          )}
        </p>
      )}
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
  if (!month || (stale && failed === requested)) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <div role="status" className="flex flex-col items-center gap-3 py-16 text-sm text-muted-foreground">
          {failed === requested ? (
            <>
              Não deu para carregar este plano.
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
  const { planned, actual, sections } = month.totals

  return (
    <div className="flex flex-col gap-5 max-lg:pb-20">
      {header}
      {/* Gravou mas não recarregou: sem avisar, o item novo parece perdido. Fica
          preso no topo porque quem edita o fim da lista está com a página rolada. */}
      {!stale && failed === requested && (
        <div
          role="alert"
          className="sticky top-24 z-20 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm lg:top-2 dark:bg-amber-950"
        >
          A lista está desatualizada: não deu para recarregar.
          <Button variant="outline" size="sm" onClick={load}>
            Tentar de novo
          </Button>
        </div>
      )}
      {!stale && month.previousPending > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950">
          <span className="min-w-0">
            O plano de {monthName(shiftMonth(competencia, -1))} ainda tem{' '}
            {month.previousPending === 1 ? '1 item em aberto' : `${month.previousPending} itens em aberto`}.
          </span>
          <Button
            variant="outline"
            size="sm"
            className="max-lg:h-10"
            onClick={() => setSearchParams({ competencia: shiftMonth(competencia, -1) })}
          >
            Ver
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
            <Button size="sm" className="max-lg:h-11 max-lg:px-4" onClick={() => add()}>
              <Plus /> Adicionar
            </Button>,
            <>
              {month.paymentMethods.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Crie uma forma de pagamento (Pix, cartão…) para começar.
                </p>
              )}

              {month.cards.length > 0 &&
                section(
                  'cards',
                  'Cartões',
                  sections.cards,
                  <div className="divide-y divide-border/60">{month.cards.map(card)}</div>,
                )}

              {section(
                'bills',
                'A pagar / receber',
                month.bills.length > 0 ? sections.bills : null,
                list(
                  month.bills.map((line) =>
                    row(
                      line,
                      line.type === TransactionType.Income ? 'receive' : 'pay',
                      // Conta única ou anual não tem dia fixo: mostra a data.
                      line.bill?.dueDay ? `dia ${line.bill.dueDay}` : `vence em ${shortDate(line.date)}`,
                    ),
                  ),
                  'Nada a pagar ou receber neste plano.',
                ),
              )}

              {section(
                'entries',
                'Outros',
                month.entries.length > 0 ? sections.entries : null,
                list(
                  month.entries.map((line) => row(line, null, `${shortDate(line.date)} · ${line.paymentMethod}`)),
                  'Nada em Outros neste plano.',
                ),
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

              {line3('Rendas', [planned.income, actual.income], 'text-income')}
              {line3('Contas', [planned.bills, actual.bills])}
              {line3('Faturas', [planned.invoices, actual.invoices])}
              {month.cards
                .filter((c) => c.total > 0)
                .map((c) =>
                  line3(
                    `· ${c.paymentMethod.description}`,
                    [-c.total, -c.charged],
                    sub3,
                    c.paymentMethod.id,
                  ),
                )}
              {line3('Outros', [planned.entries, actual.entries])}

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
                Previsto é o plano inteiro; efetivo, o que já entrou, saiu ou caiu no cartão.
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
      {/* Só fecha a si mesmo: quem salvou pode já ter aberto o próximo. */}
      {form && <FormModal key={form.title} spec={form} onClose={() => setForm((now) => (now === form ? (form.back ?? null) : now))} />}
    </div>
  )
}
