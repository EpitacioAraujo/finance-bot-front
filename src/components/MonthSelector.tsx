import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { monthName, shiftMonth } from '@/lib/format'
import { cn } from '@/lib/utils'

interface MonthSelectorProps {
  month: string
  /** O plano em que hoje cai: é para onde o título volta. */
  current: string
  onChange: (month: string) => void
}

export function MonthSelector({ month, current, onChange }: MonthSelectorProps) {
  // O ano só quando muda: repetido, deixa o título comprido à toa.
  const year = month.slice(0, 4)
  const label = `Plano de ${monthName(month)}${year === current.slice(0, 4) ? '' : ` de ${year}`}`

  return (
    <div className="flex items-center lg:gap-5">
      <Button variant="ghost" size="icon-sm" className="max-lg:size-11" onClick={() => onChange(shiftMonth(month, -1))} aria-label="Plano anterior">
        <ChevronLeft className="size-4" />
      </Button>
      <button
        type="button"
        // Sublinhado só fora do plano atual: é quando o clique leva a algum lugar.
        className={cn(
          'text-base font-medium max-lg:min-h-11 md:text-lg lg:whitespace-nowrap',
          month !== current && 'underline decoration-dotted underline-offset-4 hover:decoration-solid',
        )}
        disabled={month === current}
        title={month === current ? undefined : 'Voltar ao plano atual'}
        onClick={() => onChange(current)}
      >
        {label}
      </button>
      <Button variant="ghost" size="icon-sm" className="max-lg:size-11" onClick={() => onChange(shiftMonth(month, 1))} aria-label="Próximo plano">
        <ChevronRight className="size-4" />
      </Button>
    </div>
  )
}
