import type { ReactNode } from 'react'
import { SignIn, useAuth } from '@clerk/react'

/**
 * Nada é público: sem sessão, a própria tela vira o login. Sem rota e sem
 * redirect — quando a sessão nasce, o mesmo componente passa a renderizar o app.
 * `hash` porque as etapas do login (código, segundo fator) não podem disputar
 * o path com o router do app.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth()

  if (!isLoaded) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <p className="text-sm text-muted-foreground">Carregando…</p>
      </div>
    )
  }

  if (!isSignedIn) {
    return (
      <div className="flex min-h-dvh items-center justify-center px-4">
        <SignIn routing="hash" />
      </div>
    )
  }

  return children
}
