import { useEffect, useState } from 'react'

/** Abaixo de `lg` a tela vira abas: lista e balanço não cabem lado a lado. */
const MOBILE = '(max-width: 1023px)'

export function useMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE).matches)
  useEffect(() => {
    const query = window.matchMedia(MOBILE)
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return mobile
}
