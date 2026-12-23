import { Fragment, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Dialog } from '@base-ui/react/dialog'
import { Check, X } from 'lucide-react'
import { NumericFormat } from 'react-number-format'
import { cn } from '@/lib/utils'
import { parseMoney } from '@/lib/format'

/**
 * Campo de dinheiro com máscara R$ 1.234,56. `value` e `onChange` trocam o
 * número cru ('1234.56'): a máscara é só da tela.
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
  const wrapper = useRef<HTMLSpanElement>(null)
  const change = useRef(onChange)
  useEffect(() => {
    change.current = onChange
  })

  // O ponto digitado pode ser decimal ('12.50') ou milhar ('1.500'). Entra como
  // decimal e, no terceiro dígito depois dele, vira milhar. `beforeinput` e não
  // `keydown`, que no teclado do Android não diz qual tecla foi.
  useEffect(() => {
    let dot: { base: string; digits: string } | null = null
    const onBeforeInput = (event: Event) => {
      const { data, inputType } = event as InputEvent
      const input = event.target as HTMLInputElement
      if (data === '.') {
        const comma = input.value.indexOf(',')
        const end = comma < 0 ? input.value.length : comma
        // Nas casas já preenchidas, a máscara põe o cursor logo depois da vírgula.
        const caret = input.selectionStart
        const atEnd = caret === input.selectionEnd && (caret === end || caret === end + 1)
        dot = atEnd ? { base: input.value.slice(0, end).replace(/\D/g, ''), digits: '' } : null
        return
      }
      if (!dot || inputType.startsWith('delete') || !data || !/^\d$/.test(data)) {
        dot = null
        return
      }
      // Só continua o mesmo número: campo selecionado ou mudado por fora recomeça.
      const [whole, cents] = input.value.split(',')
      const same =
        input.selectionStart === input.selectionEnd &&
        whole.replace(/\D/g, '') === dot.base &&
        cents === dot.digits.padEnd(2, '0')
      if (!same) {
        dot = null
        return
      }
      dot.digits += data
      if (dot.digits.length < 3) return
      event.preventDefault()
      const next = dot.base + dot.digits
      dot = null
      // Na hora, e com o cursor antes da vírgula: a próxima tecla já continua
      // o número certo, mesmo digitando rápido.
      flushSync(() => change.current(next))
      const comma = input.value.indexOf(',')
      input.setSelectionRange(comma, comma)
    }
    const node = wrapper.current
    node?.addEventListener('beforeinput', onBeforeInput)
    return () => node?.removeEventListener('beforeinput', onBeforeInput)
  }, [])

  return (
    // As duas casas já vêm cheias: sem selecionar tudo, digitar no fim não muda
    // o valor. Fora do NumericFormat e no próximo tick, porque ele adia o
    // próprio `onFocus` e reposiciona o cursor.
    <span
      ref={wrapper}
      className="contents"
      onPasteCapture={(e) => {
        e.preventDefault()
        const pasted = parseMoney(e.clipboardData.getData('text'))
        if (pasted) onChange(pasted)
      }}
      // Clique com o mouse andando um pouco vira seleção parcial, e digitar por
      // cima dela multiplica o valor: ao soltar, seleciona tudo de novo.
      onMouseDown={(e) => {
        const input = e.target as HTMLInputElement
        if (document.activeElement === input) return
        window.addEventListener('mouseup', () => setTimeout(() => input.select(), 20), { once: true })
      }}
      onFocus={(e) => {
        const input = e.target as HTMLInputElement
        setTimeout(() => input.select(), 20)
      }}
    >
      <NumericFormat
        value={value}
        valueIsNumericString
        onValueChange={(v) => onChange(v.value)}
        thousandSeparator="."
        decimalSeparator=","
        prefix="R$ "
        decimalScale={2}
        fixedDecimalScale
        allowNegative={false}
        inputMode="decimal"
        placeholder="R$ 0,00"
        className={cn('tabular-nums', className)}
      />
    </span>
  )
}

type Values = Record<string, string>
type Options = { value: string; label: string }[]

export interface FormField {
  key: string
  label: string
  initial?: string
  /**
   * Com opções vira select; sem `initial`, o primeiro valor é o padrão. Como
   * função, muda com as outras respostas: se a escolhida sai, vale a primeira.
   */
  options?: Options | ((values: Values) => Options)
  /**
   * `money`: máscara R$; o valor sai como número cru ('1234.56').
   * `choice`: as opções lado a lado, para poucas e curtas.
   */
  type?: 'text' | 'date' | 'money' | 'choice'
  /** Botão logo abaixo do campo, que recebe o que já foi digitado. */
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
  /** Texto embaixo dos campos, que muda com as respostas. */
  hint?: (values: Values) => string
  /** Para onde voltar ao fechar. */
  back?: FormSpec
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

/**
 * Todo cadastro e todo pagamento passam por aqui: título, campos com rótulo,
 * Cancelar e confirmar. Enter confirma, Esc ou clicar fora fecha — menos com
 * algo digitado: aí só Cancelar e o X descartam.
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
      label?.querySelector<HTMLElement>('input, select')?.focus({ preventScroll: true })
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
          // O primeiro campo de preencher, e não o X; sem campos, o Cancelar.
          initialFocus={() =>
            popup.current?.querySelector<HTMLElement>('input:not([type=radio]), select, [data-cancel]') ?? true
          }
          className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-md rounded-t-xl bg-popover text-popover-foreground shadow-xl dark:border dark:border-border outline-none sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-xl"
        >
          {/* Cabeçalho e botões fixos: em tela baixa, ou com o teclado aberto, quem rola é o meio. */}
          <form
            className="flex max-h-[90dvh] flex-col gap-4 py-5"
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="flex items-start justify-between gap-2 px-5">
              <Dialog.Title className="min-w-0 break-words text-base font-semibold">{spec.title}</Dialog.Title>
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

              {spec.fields.length > 0 && (
                <div className="grid grid-cols-2 gap-3">
                  {spec.fields
                    .filter((f) => !f.hidden?.(values))
                    .map((f) =>
                      f.type === 'choice' ? (
                        <fieldset key={f.key} className={cn('flex min-w-0 flex-col gap-1.5', !f.half && 'col-span-2')}>
                          <legend className="mb-1.5 text-xs font-medium text-muted-foreground">{f.label}</legend>
                          <div className="flex h-10 rounded-md border border-input bg-background p-0.5">
                            {optionsOf(f, values)?.map((option) => (
                              <label
                                key={option.value}
                                className="flex flex-1 cursor-pointer items-center justify-center rounded px-1 text-sm whitespace-nowrap text-muted-foreground has-checked:bg-primary has-checked:font-medium has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
                              >
                                <input
                                  type="radio"
                                  name={f.key}
                                  className="sr-only"
                                  checked={values[f.key] === option.value}
                                  onChange={() => set(f.key, option.value)}
                                />
                                {option.label}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      ) : (
                        <Fragment key={f.key}>
                          <label data-field={f.key} className={cn('flex flex-col gap-1.5', !f.half && 'col-span-2')}>
                            <span className="text-xs font-medium text-muted-foreground">{f.label}</span>
                            {f.options ? (
                              <select
                                className={field}
                                value={values[f.key]}
                                onChange={(e) => set(f.key, e.target.value)}
                              >
                                {optionsOf(f, values)?.map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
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
                              />
                            )}
                            {errors[f.key] && (
                              <span role="alert" className="text-xs text-red-600 dark:text-red-400">
                                {errors[f.key]}
                              </span>
                            )}
                          </label>
                          {f.action && (
                            <button
                              type="button"
                              className="min-h-11 self-end justify-self-start text-sm underline underline-offset-4 hover:no-underline sm:min-h-10"
                              disabled={saving}
                              onClick={() => f.action!.onClick(values)}
                            >
                              {f.action.label}
                            </button>
                          )}
                        </Fragment>
                      ),
                    )}
                </div>
              )}
              {spec.hint && <p className="text-xs text-muted-foreground">{spec.hint(values)}</p>}
            </div>

            {/* Fora da parte que rola: em tela baixa ficariam escondidos. */}
            {failure && (
              <p role="alert" className="px-5 text-sm text-red-600 dark:text-red-400">
                {failure}
              </p>
            )}

            {held && dirty && (
              <p role="alert" className="px-5 text-xs text-amber-700 dark:text-amber-400">
                Há alterações não salvas. Salve ou use Cancelar para descartar.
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
                <button
                  type="submit"
                  className={cn(
                    'flex h-11 items-center gap-1.5 rounded-md px-4 text-sm font-medium hover:opacity-90 disabled:opacity-50 sm:h-9',
                    spec.destructive ? 'bg-red-600 text-white' : 'bg-primary text-primary-foreground',
                  )}
                  disabled={saving}
                >
                  {!spec.destructive && <Check className="size-4" />}
                  {/* Excluir → Excluindo…: todo rótulo daqui é um verbo no infinitivo. */}
                  {saving ? `${submitLabel.slice(0, -1)}ndo…` : submitLabel}
                </button>
              </div>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
