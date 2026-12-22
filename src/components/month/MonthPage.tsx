import { Fragment, useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Check, ChevronRight, List, LogOut, Shield, Moon, Plus, Scale, Sun, Undo2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button, buttonVariants } from '@/components/ui/button'
import { MonthSelector } from '@/components/MonthSelector'
import { getMonth } from '@/api/month'
import { createBill, deleteBill, payBill, updateBill } from '@/api/bills'
import { createTransaction, deleteTransaction, updateTransaction } from '@/api/transactions'
import { createPaymentMethod } from '@/api/payment-methods'
import { useTheme } from '@/hooks/use-theme'
import { useMe } from '@/hooks/use-me'
import { useClerk } from '@clerk/react'
import type { CardGroup, CardItem, MonthLine, MonthOutput } from '@/types/month'
import { PAYMENT_METHOD_KIND_LABELS, type PaymentMethodKind } from '@/types/payment-method'
import { TransactionType } from '@/types/transaction'
import { competenciaAtual, formatCurrency, monthLabel, monthRange, shiftMonth, shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { FINANCE_CHANGED } from '@/lib/events'
import { Cell, FormModal, type FormSpec } from './SheetCells'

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
  paidDate: null,
  bill: item.bill,
})

/**
 * A tela do mês: uma lista (2/3) e o balanço (1/3). A lista vem em três partes
 * — cartões, contas, avulsos. Cada cartão é a fatura do ciclo que abre no mês,
 * e abre para mostrar compras, parcelas e recorrências. Descrição e valor se
 * editam na própria célula; criar e pagar abrem um modal.
 *
 * Conta e lançamento são coisas diferentes por trás: na conta o valor é o
 * previsto de todo mês; o do mês nasce no pagamento.
 */
export function MonthPage() {
  const { theme, toggle } = useTheme()
  const { signOut } = useClerk()
  const me = useMe()
  const [searchParams, setSearchParams] = useSearchParams()
  const competencia = searchParams.get('competencia') ?? competenciaAtual()
  const range = monthRange(competencia)

  const [month, setMonth] = useState<MonthOutput | null>(null)
  const [form, setForm] = useState<FormSpec | null>(null)
  const mobile = useMobile()
  const [tab, setTab] = useState<Tab>('list')
  // Balanço no celular: uma coluna por vez. 0 = previsto, 1 = efetivo.
  const [balanceView, setBalanceView] = useState<0 | 1>(0)
  // Cartões começam fechados: a lista mostra o total, e abre quem quer o detalhe.
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  const load = useCallback(() => {
    getMonth(monthRange(competencia))
      .then(setMonth)
      .catch(() => toast.error('Erro ao carregar o mês'))
  }, [competencia])

  useEffect(load, [load])

  // O assistente de voz grava por fora desta tela: a resposta dele recarrega o mês.
  useEffect(() => {
    window.addEventListener(FINANCE_CHANGED, load)
    return () => window.removeEventListener(FINANCE_CHANGED, load)
  }, [load])

  /** Toda escrita recarrega o mês: os totais saem do backend, não daqui. */
  const run = async (write: Promise<unknown>) => {
    await write
    load()
  }

  // Lançamento novo nasce hoje quando hoje é deste mês; senão no começo dele.
  const today = todayISO()
  const defaultDate = (start: string) => (today >= range.from && today <= range.to ? today : start)

  const methodOptions = (credit: boolean) =>
    (month?.paymentMethods ?? [])
      .filter((method) => (method.kind === 'credit') === credit)
      .map((method) => ({ value: method.id, label: method.description }))
  const cashMethods = methodOptions(false)
  const creditMethods = methodOptions(true)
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
      title: 'Nova conta',
      fields: [
        { key: 'description', label: 'Descrição' },
        {
          key: 'type',
          label: 'Tipo',
          half: true,
          options: [
            { value: TransactionType.Expense, label: 'A pagar' },
            { value: TransactionType.Income, label: 'A receber' },
          ],
        },
        { key: 'day', label: 'Dia do vencimento', half: true, initial: '15', inputMode: 'numeric' },
        { key: 'amount', label: 'Valor previsto', half: true, type: 'money' },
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
        ),
    })

  const newRecurring = (cardId?: string) =>
    setForm({
      title: 'Nova recorrência',
      message: 'Cobrança que cai sozinha no cartão todo mês (academia, streaming…).',
      fields: [
        { key: 'description', label: 'Descrição' },
        { key: 'day', label: 'Dia da cobrança', half: true, initial: '10', inputMode: 'numeric' },
        { key: 'amount', label: 'Valor', half: true, type: 'money' },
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
        ),
    })

  /** Sem cartão escolhido, o lançamento pergunta a forma; parcelas só no crédito. */
  const newEntry = (card?: CardGroup) =>
    setForm({
      title: card ? `Novo gasto · ${card.paymentMethod.description}` : 'Novo gasto',
      fields: [
        { key: 'description', label: 'Descrição' },
        { key: 'date', label: 'Data', type: 'date', half: true, initial: defaultDate(card?.startDate ?? range.from) },
        { key: 'amount', label: 'Valor total', half: true, type: 'money' },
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
            installments: kindOf(paymentMethodId) === 'credit' ? Number(v.installments) || undefined : undefined,
          }),
        )
      },
    })

  const newMethod = () =>
    setForm({
      title: 'Nova forma de pagamento',
      message: 'Cartão de crédito vira um grupo na lista; as outras formas aparecem nos avulsos.',
      fields: [
        { key: 'description', label: 'Nome (ex.: Nubank PF)' },
        {
          key: 'kind',
          label: 'Tipo',
          options: KIND_ORDER.map((kind) => ({ value: kind, label: PAYMENT_METHOD_KIND_LABELS[kind] })),
        },
        { key: 'closingDay', label: 'Dia do fechamento', half: true, inputMode: 'numeric', hidden: (v) => v.kind !== 'credit' },
        { key: 'dueDay', label: 'Dia do vencimento', half: true, inputMode: 'numeric', hidden: (v) => v.kind !== 'credit' },
      ],
      onSubmit: (v) =>
        run(
          createPaymentMethod({
            description: v.description,
            kind: v.kind as PaymentMethodKind,
            ...(v.kind === 'credit' && { closingDay: Number(v.closingDay), dueDay: Number(v.dueDay) }),
          }),
        ),
    })

  /** O valor do mês pode vir diferente do previsto: o pagamento grava o real. */
  const pay = (line: MonthLine, action: LineAction) => {
    const { verb } = ACTIONS[action]
    setForm({
      title: `${verb} ${line.description}`,
      fields: [
        { key: 'amount', label: 'Valor', half: true, type: 'money', initial: String(line.amount) },
        { key: 'date', label: 'Data', type: 'date', half: true, initial: today },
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
    <Button variant={text ? 'outline' : 'ghost'} size={text ? 'xs' : 'icon-xs'} className="shrink-0" aria-label={label} title={label} onClick={onClick}>
      <Plus className="size-3.5" />
      {/* No celular fica só o +: o texto empurrava a página para o lado. */}
      {text && <span className="max-sm:hidden">{text}</span>}
    </Button>
  )

  /**
   * Uma linha. `bill` é conta recorrente: descrição e valor editam o cadastro
   * (ou o pagamento, se já feito). `kind` põe o botão Pagar/Receber; sem ele a
   * linha não tem status próprio (avulso, ou item de cartão). `meta` é o texto
   * miúdo embaixo da descrição.
   */
  const row = (line: MonthLine, kind: LineAction | null, meta?: string) => {
    const bill = line.billId !== null && (kind !== null || line.transactionId === null)
    const pending = line.status === 'pending'
    const sub =
      [
        meta ?? (line.tranche ? `parcela ${line.tranche}` : kind === null && !line.transactionId ? 'previsto' : null),
        line.bill?.lastMonth && `até ${monthLabel(line.bill.lastMonth)}`,
      ]
        .filter(Boolean)
        .join(' · ') || null

    const saveDescription = (description: string) =>
      run(
        bill
          ? updateBill(line.billId!, { description })
          : updateTransaction(line.transactionId!, { description }),
      )

    // Parcela mostra a tranche, mas o valor gravado é o da compra inteira.
    const saveAmount = line.tranche
      ? undefined
      : (amount: string) =>
          run(
            bill && pending
              ? updateBill(line.billId!, { predictedAmount: Number(amount) })
              : updateTransaction(line.transactionId!, { amount: Number(amount) }),
          )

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
        title: `Encerrar ${line.description}`,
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
        submitLabel: 'Encerrar',
        actions: [{ label: 'Excluir de todos os meses', onClick: deleteAll }],
        onSubmit: (v) => run(updateBill(line.billId!, { lastMonth: v.lastMonth || null })),
      })
    }

    const remove = () => {
      if (bill) return line.bill!.recurring ? endBill() : deleteAll()
      const message = line.tranche
        ? `Remover "${line.description}" e todas as parcelas?`
        : `Remover "${line.description}"?`
      setForm({
        title: 'Remover',
        message,
        fields: [],
        submitLabel: 'Remover',
        destructive: true,
        onSubmit: () => run(deleteTransaction(line.transactionId!)),
      })
    }

    const words = kind && ACTIONS[kind]
    const undo = () =>
      words &&
      setForm({
        title: `Desfazer ${words.undo}`,
        message: `${words.undo[0].toUpperCase()}${words.undo.slice(1)} de "${line.description}" (${formatCurrency(line.amount)}) é apagado e ${words.back}.`,
        fields: [],
        submitLabel: 'Desfazer',
        destructive: true,
        onSubmit: () => run(deleteTransaction(line.transactionId!)),
      })

    // Celular: editar, desfazer e remover num menu só, aberto pelo toque na linha.
    const openMenu = () =>
      setForm({
        title: line.description,
        message: sub ?? undefined,
        fields: [
          { key: 'description', label: 'Descrição', initial: line.description },
          ...(saveAmount
            ? [{ key: 'amount', label: bill && pending ? 'Valor previsto (todos os meses)' : 'Valor', type: 'money' as const, initial: String(line.amount) }]
            : []),
        ],
        submitLabel: 'Salvar',
        actions: [
          ...(words && !pending ? [{ label: `Desfazer ${words.undo}`, onClick: undo }] : []),
          { label: bill && line.bill!.recurring ? 'Encerrar ou excluir' : 'Remover', onClick: remove },
        ],
        onSubmit: async (v) => {
          if (v.description.trim() && v.description !== line.description) await saveDescription(v.description.trim())
          if (saveAmount && v.amount && Number(v.amount) !== line.amount) await saveAmount(v.amount)
        },
      })

    // Pendente: o botão. Feito: quando, e desfazer.
    const action = !words ? null : pending ? (
      <Button
        variant="outline"
        size="xs"
        className="w-20 lg:w-24"
        onClick={(e) => {
          e.stopPropagation()
          pay(line, kind!)
        }}
      >
        {words.verb}
      </Button>
    ) : (
      <span
        className="flex items-center justify-end gap-1 whitespace-nowrap text-xs text-green-600 lg:w-24 dark:text-green-400"
        title={`${words.done} em ${shortDate(line.paidDate ?? line.date)}`}
      >
        <Check className="size-3.5" />
        {shortDate(line.paidDate ?? line.date)}
        {!mobile && (
          <button
            aria-label={`Desfazer ${words.undo} de ${line.description}`}
            title={`Desfazer ${words.undo}`}
            className="text-muted-foreground hover:text-foreground"
            onClick={undo}
          >
            <Undo2 className="size-3.5" />
          </button>
        )}
      </span>
    )

    return (
      <div
        key={line.key}
        className={cn('flex min-h-11 items-center gap-2 py-1.5', mobile && 'active:bg-muted/50')}
        onClick={mobile ? openMenu : undefined}
      >
        <div className="min-w-0 flex-1">
          <Cell value={line.description} onSave={mobile ? undefined : saveDescription} wrap />
          {sub && <div className="break-words px-1.5 text-xs text-muted-foreground">{sub}</div>}
        </div>
        {/* Celular: valor em cima, botão ou selo embaixo, tudo à direita. */}
        <div className="flex shrink-0 items-center gap-2 max-lg:flex-col max-lg:items-end max-lg:gap-0.5">
          <Cell
            value={line.amount}
            money
            onSave={mobile ? undefined : saveAmount}
            hint={bill && pending ? 'Valor previsto de todos os meses' : undefined}
            className={cn('lg:w-28', line.type === TransactionType.Income && 'text-income')}
          />
          {action}
        </div>
        {!mobile && (
          <button
            aria-label={`Remover ${line.description}`}
            title={bill && line.bill!.recurring ? 'Encerrar ou excluir' : 'Remover'}
            className="w-4 text-muted-foreground/40 hover:text-red-500"
            onClick={remove}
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

  const heading = (title: React.ReactNode, total: number | null, action?: React.ReactNode) => (
    <div className="flex items-center gap-2 border-b border-border pb-1.5 pt-3">
      <div className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</div>
      {total !== null && <span className="font-medium tabular-nums">{formatCurrency(total)}</span>}
      {action}
    </div>
  )

  const card = (c: CardGroup) => {
    const open = expanded.has(c.paymentMethod.id)
    return (
      <div key={c.paymentMethod.id} className="flex flex-col">
        <div className="flex min-h-11 items-center gap-2 py-1.5">
          <button
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            aria-expanded={open}
            onClick={() => toggleCard(c.paymentMethod.id)}
          >
            <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{c.paymentMethod.description}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {shortDate(c.startDate)} a {shortDate(c.endDate)} · vence {shortDate(c.dueDate)}
              </span>
            </span>
          </button>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-xs',
              c.status === 'paid'
                ? 'bg-green-500/10 text-green-600 dark:text-green-400'
                : c.status === 'closed'
                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                  : 'bg-muted text-muted-foreground',
            )}
          >
            {STATUS_LABEL[c.status]}
          </span>
          <span className="w-28 text-right font-medium tabular-nums">{formatCurrency(c.total)}</span>
          {addButton(`Novo gasto em ${c.paymentMethod.description}`, () => newEntry(c))}
        </div>
        {open && (
          <div className="ml-5 border-l border-border pl-3">
            {list(
              c.items.map((item) => row(cardLine(item, c), null, item.kind === 'recurring' ? recurringMeta(item) : undefined)),
              'Nada nesta fatura.',
            )}
            <div className="py-1">
              <Button variant="ghost" size="xs" onClick={() => newRecurring(c.paymentMethod.id)}>
                <Plus className="size-3.5" /> Recorrência
              </Button>
            </div>
          </div>
        )}
      </div>
    )
  }

  const recurringMeta = (item: CardItem) =>
    `recorrente · dia ${item.date.slice(8, 10)}${item.transactionId ? '' : ' · previsto'}`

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
          onChange={(v) => setSearchParams(v ? { competencia: v } : {})}
        />
        <div className="flex items-center justify-self-end">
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
        <p className="text-center text-xs text-muted-foreground tabular-nums lg:hidden">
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

  if (!month) return <div className="flex flex-col gap-5">{header}</div>
  const { planned, actual } = month.totals

  return (
    <div className="flex flex-col gap-5 max-lg:pb-20">
      {header}
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className={cn('min-w-0 lg:col-span-2', onTab('list'))}>
          {block(
            'Lançamentos',
            <>
              {cashMethods.length > 0 && addButton('Nova conta', newBill, 'Conta')}
              {creditMethods.length > 0 && addButton('Nova recorrência no cartão', () => newRecurring(), 'Recorrência')}
              {month.paymentMethods.length > 0 && addButton('Novo gasto', () => newEntry(), 'Gasto')}
              {addButton('Nova forma de pagamento', newMethod, 'Forma de pagamento')}
            </>,
            <>
              {month.paymentMethods.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Crie uma forma de pagamento (Pix, cartão…) para começar.
                </p>
              )}

              {month.cards.length > 0 && (
                <>
                  {heading('Cartões', -planned.breakdown.cards)}
                  <div className="divide-y divide-border/60">{month.cards.map(card)}</div>
                </>
              )}

              {heading('Contas', null)}
              {list(
                month.bills.map((line) => row(line, line.type === TransactionType.Income ? 'receive' : 'pay')),
                'Nenhuma conta neste mês.',
              )}

              {heading('Avulsos', null)}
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
                  className={cn('rounded px-2.5 py-1', balanceView === i ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}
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
              {line3('Despesas', [planned.expense, actual.expense], 'text-expense')}

              <dt className="col-span-full pt-2 text-xs font-medium text-muted-foreground">Por parte da lista</dt>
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

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {TABS.map(([key, label, Icon]) => (
          <button
            key={key}
            className={cn(
              'flex flex-col items-center gap-0.5 py-2 text-xs',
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
