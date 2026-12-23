import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Dialog } from '@base-ui/react/dialog'
import { Check, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { Select } from '@/components/ui/select'
import { VoiceFab } from '@/components/voice/VoiceFab'
import { useMobile } from '@/hooks/use-mobile'
import { FINANCE_CHANGED } from '@/lib/events'
import type { ChatFocus } from '@/api/chat'
import { cn } from '@/lib/utils'
import { formatCurrency, parseMoney } from '@/lib/format'

/** Doze algarismos: até R$ 9.999.999.999,99. */
const MAX_DIGITS = 12

/**
 * Campo de dinheiro como em maquininha: cada algarismo entra pela direita, a
 * partir dos centavos (1 → 0,01; 100 → 1,00), e apagar tira o último. `value` e
 * `onChange` trocam o número cru ('1234.56'): a máscara é só da tela.
 */
export function MoneyInput({
  value,
  onChange,
  className,
}: {
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  // Focar seleciona tudo: num valor já preenchido, digitar troca em vez de somar
  // algarismos. No próximo tick, porque o clique ainda vai posicionar o cursor.
  const selectAll = (input: HTMLInputElement) => setTimeout(() => input.select(), 20)

  return (
    <input
      type="text"
      inputMode="numeric"
      placeholder="R$ 0,00"
      className={cn('tabular-nums', className)}
      value={Number(value) > 0 ? formatCurrency(Number(value)) : ''}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '').replace(/^0+/, '')
        if (digits.length > MAX_DIGITS) return
        onChange(digits ? (Number(digits) / 100).toFixed(2) : '')
      }}
      // Colado vem com vírgula ou ponto no lugar certo: vale o número, não os algarismos.
      onPaste={(e) => {
        e.preventDefault()
        const pasted = Number(parseMoney(e.clipboardData.getData('text')))
        if (pasted > 0 && pasted < 10 ** (MAX_DIGITS - 2)) onChange(pasted.toFixed(2))
      }}
      // O cursor fica sempre no fim: no meio, o algarismo entraria no lugar errado.
      onSelect={(e) => {
        const { selectionStart, selectionEnd, value: text } = e.currentTarget
        if (selectionStart === selectionEnd && selectionEnd !== text.length) {
          e.currentTarget.setSelectionRange(text.length, text.length)
        }
      }}
      onFocus={(e) => selectAll(e.currentTarget)}
      onMouseDown={(e) => {
        const input = e.currentTarget
        if (document.activeElement === input) return
        window.addEventListener('mouseup', () => selectAll(input), { once: true })
      }}
    />
  )
}

type Values = Record<string, string>
type Options = { value: string; label: string }[]

export interface FormField {
  key: string
  label: string
  initial?: string
  /**
   * Com opções vira lista de seleção; sem `initial`, o primeiro valor é o padrão. Como
   * função, muda com as outras respostas: se a escolhida sai, vale a primeira.
   */
  options?: Options | ((values: Values) => Options)
  /**
   * `money`: máscara R$; o valor sai como número cru ('1234.56').
   */
  type?: 'text' | 'date' | 'money'
  /** Só em passos: botão depois das opções; recebe o que já foi digitado. */
  action?: { label: string; onClick: (values: Values) => void }
  inputMode?: 'numeric'
  /** Ocupa uma coluna só (dia, valor); o resto ocupa a linha inteira. */
  half?: boolean
  /** Some conforme o que já foi escolhido (ex.: dias só no cartão). */
  hidden?: (values: Values) => boolean
  /** Confere antes de enviar; devolve a mensagem de erro, ou null se está certo. */
  check?: (value: string) => string | null
}

/** `check` de campo que não pode ficar vazio. */
export const required = (message: string) => (value: string) => (value.trim() ? null : message)

/** `check` de dinheiro: o backend recusa zero. */
export const positive = (value: string) => (Number(value) > 0 ? null : 'Informe um valor maior que zero')

/** `check` de número inteiro dentro de uma faixa (dia, parcelas). */
export const between = (min: number, max: number) => (value: string) =>
  /^\d{1,2}$/.test(value.trim()) && Number(value) >= min && Number(value) <= max
    ? null
    : `Use um número de ${min} a ${max}`

export interface FormSpec {
  title: string
  message?: React.ReactNode
  fields: FormField[]
  /** Já digitado antes de o modal abrir: conta como alteração, ao contrário de `initial`. */
  values?: Values
  /** Um campo por vez, começando por este; sem ele, todos juntos. */
  step?: string
  /** Texto embaixo dos campos, que muda com as respostas; em passos, só no último. */
  hint?: (values: Values) => string
  /** Para onde voltar ao fechar. */
  back?: FormSpec
  /** A linha de que o modal trata: o assistente de voz sabe de quem se fala. */
  focus?: ChatFocus
  submitLabel?: string
  destructive?: boolean
  /** Botões à esquerda do rodapé (Desfazer, Remover…): cada um abre o próprio modal. */
  actions?: { label: string; onClick: () => void }[]
  onSubmit: (values: Values) => Promise<unknown>
}

const optionsOf = (f: FormField, values: Values) =>
  typeof f.options === 'function' ? f.options(values) : f.options

/** Troca pela primeira opção a escolha que as outras respostas tiraram da lista. */
const settle = (fields: FormField[], values: Values) =>
  fields.reduce((acc, f) => {
    const options = typeof f.options === 'function' && f.options(acc)
    if (!options || options.some((option) => option.value === acc[f.key])) return acc
    return { ...acc, [f.key]: options[0]?.value ?? '' }
  }, values)

// 16px no celular: abaixo disso o Safari do iPhone dá zoom ao focar.
const field =
  'h-10 w-full rounded-md border border-input bg-background px-3 text-base outline-none focus:ring-2 sm:text-sm focus:ring-ring/50'

/** Resposta de um passo anterior, para a linha de resumo. */
const answer = (f: FormField, values: Values) => {
  const value = values[f.key]
  if (f.options) return optionsOf(f, values)?.find((option) => option.value === value)?.label
  if (f.type === 'money') return formatCurrency(Number(value))
  // O único número no meio dos passos é o de parcelas.
  return f.inputMode === 'numeric' ? `${value}x` : value
}

// O campo do passo, ou o primeiro do formulário, e não o X; sem campos, o Cancelar.
const FOCUS = 'input:not([aria-hidden]), [role=combobox], [data-chosen], [data-cancel]'

/**
 * Todo cadastro e todo pagamento passam por aqui: título, campos com rótulo,
 * Cancelar e confirmar. Enter confirma, Esc ou clicar fora fecha — menos com
 * algo digitado: aí só Cancelar e o X descartam. Com `step`, vira um campo por
 * tela: tocar numa opção já avança, e Enter continua.
 *
 * No celular desce do topo: embaixo ficam o teclado e o botão de voz.
 */
export function FormModal({ spec, onClose }: { spec: FormSpec; onClose: () => void }) {
  // Na ordem dos campos: as opções de um podem depender dos anteriores.
  const [initial] = useState<Values>(() =>
    spec.fields.reduce<Values>(
      (acc, f) => ({ ...acc, [f.key]: f.initial ?? optionsOf(f, acc)?.[0]?.value ?? '' }),
      {},
    ),
  )
  const submitLabel = spec.submitLabel ?? 'Adicionar'
  const [values, setValues] = useState(() => settle(spec.fields, { ...initial, ...spec.values }))
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [held, setHeld] = useState(false)
  // No próprio modal: no celular um toast cobriria Cancelar e Salvar.
  const [failure, setFailure] = useState<string | null>(null)
  const popup = useRef<HTMLDivElement>(null)
  const mobile = useMobile()

  const [step, setStep] = useState(spec.step)
  const visible = spec.fields.filter((f) => !f.hidden?.(values))
  const index = visible.findIndex((f) => f.key === step)
  const last = !step || index === visible.length - 1

  /** Já na tela e com foco no mesmo toque: senão o iPhone não abre o teclado. */
  const go = (key: string) => {
    flushSync(() => setStep(key))
    popup.current?.querySelector<HTMLElement>(FOCUS)?.focus()
  }

  /** Grava a resposta do passo e segue; ela pode mudar quais passos vêm depois. */
  const advance = (value: string) => {
    const current = visible[index]
    const message = current.check?.(value)
    if (message) {
      setErrors({ [current.key]: message })
      return
    }
    const next = settle(spec.fields, { ...values, [current.key]: value })
    setValues(next)
    const steps = spec.fields.filter((f) => !f.hidden?.(next))
    go(steps[steps.findIndex((f) => f.key === current.key) + 1].key)
  }

  // Dinheiro compara como número: a máscara devolve '120.00' para '120'.
  const dirty = spec.fields.some((f) =>
    f.type === 'money'
      ? Number(values[f.key]) !== Number(initial[f.key])
      : values[f.key] !== initial[f.key],
  )

  /** Só sai do modal por aqui se não houver nada digitado a perder. */
  const leave = (next: () => void) => {
    if (saving) return
    if (dirty) setHeld(true)
    else next()
  }

  // O que o assistente gravou pode ter mudado esta linha: ao fechar a voz, o
  // modal fecha junto, a não ser que haja algo digitado.
  const spoke = useRef(false)
  useEffect(() => {
    const mark = () => {
      spoke.current = true
    }
    window.addEventListener(FINANCE_CHANGED, mark)
    return () => window.removeEventListener(FINANCE_CHANGED, mark)
  }, [])

  const submit = async () => {
    const found: Record<string, string> = {}
    for (const f of spec.fields) {
      const message = f.hidden?.(values) ? null : f.check?.(values[f.key])
      if (message) found[f.key] = message
    }
    // Já na tela, para rolar até a mensagem, que fica abaixo do campo.
    flushSync(() => setErrors(found))
    const [wrong] = Object.keys(found)
    if (wrong) {
      const label = popup.current?.querySelector(`[data-field="${wrong}"]`)
      label?.querySelector<HTMLElement>('input:not([aria-hidden]), [role=combobox]')?.focus({ preventScroll: true })
      label?.scrollIntoView({ block: 'nearest' })
      return
    }

    setFailure(null)
    setSaving(true)
    try {
      await spec.onSubmit(values)
      onClose()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Não deu para salvar')
    } finally {
      setSaving(false)
    }
  }

  const set = (key: string, value: string) => {
    setValues(settle(spec.fields, { ...values, [key]: value }))
    setErrors({ ...errors, [key]: '' })
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && leave(onClose)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/50 dark:bg-black/65" />
        <Dialog.Popup
          ref={popup}
          // Celular: sem foco em campo, senão o teclado abre e cobre o botão de voz.
          initialFocus={() => (mobile && !step ? popup.current : popup.current?.querySelector<HTMLElement>(FOCUS)) ?? true}
          // A tela toda, para o botão de voz caber dentro do modal. O toque no vazio fecha.
          className="fixed inset-0 z-50 flex flex-col outline-none sm:justify-center"
          onPointerDown={(e) => e.target === e.currentTarget && leave(onClose)}
        >
          {/* Cabeçalho e botões fixos: em tela baixa, ou com o teclado aberto, quem rola é o meio. */}
          <form
            className="mx-auto flex max-h-[calc(100dvh-5.5rem)] w-full max-w-md flex-col gap-4 rounded-b-xl bg-popover pt-[calc(env(safe-area-inset-top)+1.25rem)] pb-5 text-popover-foreground shadow-xl transition-transform duration-200 motion-reduce:transition-none max-sm:starting:-translate-y-full sm:rounded-xl dark:border dark:border-border"
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              if (last) submit()
              else advance(values[visible[index].key])
            }}
          >
            <div className="flex items-start justify-between gap-2 px-5">
              {index > 0 && (
                <button
                  type="button"
                  aria-label="Passo anterior"
                  className="-m-3 flex size-11 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-50"
                  disabled={saving}
                  onClick={() => go(visible[index - 1].key)}
                >
                  <ChevronLeft className="size-5" />
                </button>
              )}
              <Dialog.Title className="mr-auto min-w-0 break-words text-base font-semibold">{spec.title}</Dialog.Title>
              <button
                type="button"
                aria-label="Fechar"
                className="-m-3 flex size-11 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-50"
                // Fechar no meio do salvamento deixaria ele fechar o modal seguinte.
                disabled={saving}
                onClick={onClose}
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 py-0.5">
              {spec.message && (
                <Dialog.Description render={<div />} className="text-sm text-muted-foreground">
                  {spec.message}
                </Dialog.Description>
              )}

              {step && (
                <p className="text-xs break-words text-muted-foreground tabular-nums">
                  {[`Passo ${index + 1} de ${visible.length}`, ...visible.slice(0, index).map((f) => answer(f, values))].join(' · ')}
                </p>
              )}

              {spec.fields.length > 0 && (
                <div className="grid grid-cols-2 gap-3">
                  {visible
                    .filter((f) => !step || f.key === step)
                    .map((f) =>
                      step && f.options ? (
                        <div key={f.key} role="group" aria-label={f.label} className="col-span-2 flex flex-col gap-2">
                          <span className="text-sm font-medium">{f.label}</span>
                          {optionsOf(f, values)?.map((option) => {
                            const chosen = values[f.key] === option.value
                            return (
                              <button
                                key={option.value}
                                type="button"
                                data-chosen={chosen || undefined}
                                aria-pressed={chosen}
                                className={cn(
                                  'flex min-h-11 items-center justify-between gap-2 rounded-md border px-3 text-left text-base outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-sm',
                                  chosen ? 'border-primary font-medium' : 'border-input',
                                )}
                                onClick={() => advance(option.value)}
                              >
                                <span className="min-w-0 break-words">{option.label}</span>
                                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                              </button>
                            )
                          })}
                          {f.action && (
                            <button
                              type="button"
                              className="flex min-h-11 items-center gap-2 rounded-md border border-dashed border-input px-3 text-left text-base outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-sm"
                              onClick={() => f.action!.onClick(values)}
                            >
                              <Plus className="size-4" /> {f.action.label}
                            </button>
                          )}
                        </div>
                      ) : (
                        <label key={f.key} data-field={f.key} className={cn('flex flex-col gap-1.5', (step || !f.half) && 'col-span-2')}>
                          <span className={step ? 'text-sm font-medium' : 'text-xs font-medium text-muted-foreground'}>{f.label}</span>
                          {f.options ? (
                            <Select
                              label={f.label}
                              className={field}
                              value={values[f.key]}
                              onChange={(value) => set(f.key, value)}
                              options={optionsOf(f, values) ?? []}
                            />
                          ) : f.type === 'money' ? (
                            <MoneyInput
                              className={field}
                              value={values[f.key]}
                              onChange={(value) => set(f.key, value)}
                            />
                          ) : (
                            <input
                              type={f.type ?? 'text'}
                              inputMode={f.inputMode}
                              className={field}
                              value={values[f.key]}
                              onChange={(e) => set(f.key, e.target.value)}
                              // Dia e parcelas já vêm preenchidos: digitar troca o número.
                              onFocus={(e) => f.inputMode && e.target.select()}
                            />
                          )}
                          {errors[f.key] && (
                            <span role="alert" className="text-xs text-red-600 dark:text-red-400">
                              {errors[f.key]}
                            </span>
                          )}
                        </label>
                      ),
                    )}
                </div>
              )}
              {spec.hint && last && <p className="text-xs text-muted-foreground">{spec.hint(values)}</p>}
            </div>

            {/* Fora da parte que rola: em tela baixa ficariam escondidos. */}
            {failure && (
              <p role="alert" className="px-5 text-sm text-red-600 dark:text-red-400">
                {failure}
              </p>
            )}

            {held && dirty && (
              <p role="alert" className="px-5 text-xs text-amber-700 dark:text-amber-400">
                Há alterações não salvas. Para descartar, use o X.
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2 px-5">
              {spec.actions?.map((action, i) => (
                <button
                  key={action.label}
                  type="button"
                  className={cn('h-11 px-2 text-sm text-red-600 hover:underline sm:h-9 dark:text-red-400', i === 0 && 'mr-auto')}
                  disabled={saving}
                  onClick={() => leave(action.onClick)}
                >
                  {action.label}
                </button>
              ))}
              {/* Juntos: sem espaço, descem os dois, e não um só. */}
              <div className="ml-auto flex gap-2">
                <button
                  type="button"
                  data-cancel
                  className="h-11 rounded-md border border-input px-4 text-sm hover:bg-muted sm:h-9"
                  disabled={saving}
                  onClick={onClose}
                >
                  Cancelar
                </button>
                {/* Passo de opções não tem Continuar: a escolha já avança. */}
                <button
                  type="submit"
                  hidden={!last && !!visible[index].options}
                  className={cn(
                    '[&[hidden]]:hidden',
                    'flex h-11 items-center gap-1.5 rounded-md px-4 text-sm font-medium hover:opacity-90 disabled:opacity-50 sm:h-9',
                    spec.destructive ? 'bg-red-600 text-white' : 'bg-primary text-primary-foreground',
                  )}
                  disabled={saving}
                >
                  {!spec.destructive && last && <Check className="size-4" />}
                  {/* Excluir → Excluindo…: todo rótulo daqui é um verbo no infinitivo. */}
                  {saving ? `${submitLabel.slice(0, -1)}ndo…` : last ? submitLabel : 'Continuar'}
                </button>
              </div>
            </div>
          </form>
          <VoiceFab focus={spec.focus} onClose={() => spoke.current && !dirty && onClose()} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
