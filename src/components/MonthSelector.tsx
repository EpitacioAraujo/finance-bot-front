import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface MonthSelectorProps {
  month: string
  onChange: (month: string) => void
}

export function MonthSelector({ month, onChange }: MonthSelectorProps) {
  const [year, monthNum] = month.split('-').map(Number)
  const date = new Date(year, monthNum - 1, 1)

  const raw = date.toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  })
  // Só a inicial: `capitalize` do CSS pegaria o "de" também.
  const label = raw.charAt(0).toUpperCase() + raw.slice(1)

  const goToPrev = () => {
    const prev = new Date(year, monthNum - 2, 1)
    const y = prev.getFullYear()
    const m = String(prev.getMonth() + 1).padStart(2, '0')
    onChange(`${y}-${m}`)
  }

  const goToNext = () => {
    const next = new Date(year, monthNum, 1)
    const y = next.getFullYear()
    const m = String(next.getMonth() + 1).padStart(2, '0')
    onChange(`${y}-${m}`)
  }

  return (
    <div className="flex items-center lg:gap-5">
      <Button variant="ghost" size="icon-sm" className="max-lg:size-11" onClick={goToPrev} aria-label="Mês anterior">
        <ChevronLeft className="size-4" />
      </Button>
      <span className="text-base font-medium whitespace-nowrap md:text-lg">
        {label}
      </span>
      <Button variant="ghost" size="icon-sm" className="max-lg:size-11" onClick={goToNext} aria-label="Próximo mês">
        <ChevronRight className="size-4" />
      </Button>
    </div>
  )
}
