import { useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import { NumericFormat } from 'react-number-format'
import { cn } from '@/lib/utils'

/**
 * Campo de dinheiro com máscara R$ 1.234,56. `value` e `onChange` trocam o
 * número cru ('1234.56'): a máscara é só da tela.
 */
export function MoneyInput({
  value,
  onChange,
  className,
  ...rest
}: {
  value: string
  onChange: (value: string) => void
  className?: string
  autoFocus?: boolean
}) {
  return (
    // As duas casas já vêm cheias: sem selecionar tudo, digitar no fim não muda
    // o valor. Fora do NumericFormat e no próximo tick, porque ele adia o
    // próprio `onFocus` e reposiciona o cursor.
    <span
      className="contents"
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
        {...rest}
        value={value}
        valueIsNumericString
        onValueChange={(v) => onChange(v.value)}
        thousandSeparator="."
        decimalSeparator=","
        // Sem isto o ponto vale como vírgula, e "1.500,00" vira R$ 1,50.
        allowedDecimalSeparators={[',']}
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

export interface FormField {
  key: string
  label: string
  initial?: string
  /** Com opções vira select; sem `initial`, o primeiro valor é o padrão. */
  options?: { value: string; label: string }[]
  /** `money`: máscara R$; o valor sai como número cru ('1234.56'). */
  type?: 'text' | 'date' | 'money'
  inputMode?: 'numeric'
  /** Ocupa uma coluna só (dia, valor); o resto ocupa a linha inteira. */
  half?: boolean
  /** Some conforme o que já foi escolhido (ex.: dias só no cartão). */
  hidden?: (values: Record<string, string>) => boolean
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
  submitLabel?: string
  destructive?: boolean
  /** Botões à esquerda do rodapé (Desfazer, Remover…): cada um abre o próprio modal. */
  actions?: { label: string; onClick: () => void }[]
  onSubmit: (values: Record<string, string>) => Promise<unknown>
}

const field =
  'h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring/50'

/**
 * Todo cadastro e todo pagamento passam por aqui: título, campos com rótulo,
 * Cancelar e confirmar. Enter confirma, Esc ou clicar fora fecha — menos com
 * algo digitado: aí só Cancelar e o X descartam.
 */
export function FormModal({ spec, onClose }: { spec: FormSpec; onClose: () => void }) {
  const [initial] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      spec.fields.map((f) => [f.key, f.initial ?? f.options?.[0]?.value ?? '']),
    ),
  )
  const [values, setValues] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [held, setHeld] = useState(false)
  // No próprio modal: no celular um toast cobriria Cancelar e Salvar.
  const [failure, setFailure] = useState<string | null>(null)
  // Selecionar texto e soltar o mouse fora do modal também gera clique no fundo.
  const pressedOutside = useRef(false)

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
    setErrors(found)
    if (Object.keys(found).length > 0) return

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
    setValues({ ...values, [key]: value })
    setErrors({ ...errors, [key]: '' })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (pressedOutside.current && e.target === e.currentTarget) leave(onClose)
      }}
    >
      <form
        className="flex w-full max-w-md flex-col gap-4 rounded-t-xl bg-card p-5 shadow-xl sm:rounded-xl"
        noValidate
        onKeyDown={(e) => e.key === 'Escape' && leave(onClose)}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-semibold">{spec.title}</h3>
          <button
            type="button"
            aria-label="Fechar"
            className="text-muted-foreground hover:text-foreground disabled:opacity-50"
            // Fechar no meio do salvamento deixaria ele fechar o modal seguinte.
            disabled={saving}
            onClick={onClose}
          >
            <X className="size-4" />
          </button>
        </div>

        {spec.message && <div className="text-sm text-muted-foreground">{spec.message}</div>}

        {spec.fields.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            {spec.fields
              .filter((f) => !f.hidden?.(values))
              .map((f, index) => (
                <label key={f.key} className={cn('flex flex-col gap-1.5', !f.half && 'col-span-2')}>
                  <span className="text-xs font-medium text-muted-foreground">{f.label}</span>
                  {f.options ? (
                    <select
                      className={field}
                      value={values[f.key]}
                      onChange={(e) => set(f.key, e.target.value)}
                    >
                      {f.options.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : f.type === 'money' ? (
                    <MoneyInput
                      autoFocus={index === 0}
                      className={field}
                      value={values[f.key]}
                      onChange={(value) => set(f.key, value)}
                    />
                  ) : (
                    <input
                      autoFocus={index === 0}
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
              ))}
          </div>
        )}

        {failure && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {failure}
          </p>
        )}

        {held && dirty && (
          <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
            Há alterações não salvas. Salve ou use Cancelar para descartar.
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {spec.actions?.map((action, i) => (
            <button
              key={action.label}
              type="button"
              className={cn('h-9 px-2 text-sm text-red-600 hover:underline', i === 0 && 'mr-auto')}
              disabled={saving}
              onClick={() => leave(action.onClick)}
            >
              {action.label}
            </button>
          ))}
          <button
            type="button"
            className="h-9 rounded-md border border-input px-4 text-sm hover:bg-muted"
            disabled={saving}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className={cn(
              'flex h-9 items-center gap-1.5 rounded-md px-4 text-sm font-medium hover:opacity-90 disabled:opacity-50',
              spec.destructive ? 'bg-red-600 text-white' : 'bg-primary text-primary-foreground',
            )}
            disabled={saving}
          >
            {!spec.destructive && <Check className="size-4" />}
            {saving ? 'Salvando…' : (spec.submitLabel ?? 'Adicionar')}
          </button>
        </div>
      </form>
    </div>
  )
}
