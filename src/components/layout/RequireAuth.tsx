import { useEffect, useState, type ReactNode } from 'react'
import { SignIn, useAuth } from '@clerk/react'
import { Button } from '@/components/ui/button'
import { NO_ACCESS, SESSION_EXPIRED } from '@/lib/events'

/**
 * Nada é público: sem sessão, a própria tela vira o login. Sem rota e sem
 * redirect — quando a sessão nasce, o mesmo componente passa a renderizar o app.
 * `hash` porque as etapas do login (código, segundo fator) não podem disputar
 * o path com o router do app.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, signOut } = useAuth()
  const [noAccess, setNoAccess] = useState(false)
  // O Clerk vem da internet: se não chegar, `isLoaded` nunca muda.
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    if (isLoaded) return
    const timer = setTimeout(() => setSlow(true), 10_000)
    return () => clearTimeout(timer)
  }, [isLoaded])

  useEffect(() => {
    const block = () => setNoAccess(true)
    window.addEventListener(NO_ACCESS, block)
    return () => window.removeEventListener(NO_ACCESS, block)
  }, [])

  useEffect(() => {
    if (isSignedIn) sessionStorage.removeItem(SESSION_EXPIRED)
    else setNoAccess(false)
  }, [isSignedIn])

  if (!isLoaded) {
    return (
      <div role="status" className="flex min-h-dvh flex-col items-center justify-center gap-3 px-4 text-center text-sm text-muted-foreground">
        {slow ? (
          <>
            O login não carregou. Confira a internet e tente de novo.
            <Button variant="outline" onClick={() => window.location.reload()}>
              Recarregar
            </Button>
          </>
        ) : (
          'Carregando…'
        )}
      </div>
    )
  }

  if (!isSignedIn) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4">
        {sessionStorage.getItem(SESSION_EXPIRED) && (
          <p role="status" className="text-sm text-muted-foreground">
            Sua sessão expirou. Entre de novo.
          </p>
        )}
        <SignIn routing="hash" />
      </div>
    )
  }

  if (noAccess) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-4 text-center">
        <h1 className="text-lg font-semibold">Sem acesso</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          Sua conta está desativada ou com o cadastro incompleto. Fale com o administrador.
        </p>
        <Button variant="outline" onClick={() => void signOut()}>
          Sair
        </Button>
      </div>
    )
  }

  return children
}
