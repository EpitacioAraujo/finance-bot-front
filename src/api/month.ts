import { get, patch, query } from '@/lib/api'
import type { MonthOutput } from '@/types/month'

/** Sem mês, o plano atual. */
export function getMonth(month?: string): Promise<MonthOutput> {
  return get<MonthOutput>(`/month?${query({ month })}`)
}

/** O plano de `month` passa a virar em `date`, e os seguintes no mesmo dia. */
export function updateTurn(month: string, date: string): Promise<unknown> {
  return patch('/notebook/turn', { month, date })
}
