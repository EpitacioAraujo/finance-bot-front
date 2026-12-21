import { useEffect, useState } from 'react'
import { getMe } from '@/api/users'
import type { Me } from '@/types/user'

/** Quem está logado e com que papel: decide o link e os controles do admin. */
export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null)
  useEffect(() => {
    getMe().then(setMe).catch(() => setMe(null))
  }, [])
  return me
}
