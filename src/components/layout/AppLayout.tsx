import { Outlet } from 'react-router-dom'
import { Toaster } from 'sonner'
import { useMobile } from '@/hooks/use-mobile'
import { useTheme } from '@/hooks/use-theme'
import { VoiceFab } from '@/components/voice/VoiceFab'

export function AppLayout() {
  const { theme } = useTheme()
  const mobile = useMobile()
  return (
    <>
      <main className="mx-auto w-full max-w-7xl px-4 py-4">
        <Outlet />
      </main>
      <VoiceFab />
      {/* Celular: no topo, abaixo do cabeçalho. Embaixo cobria os botões do modal e a barra. */}
      <Toaster
        theme={theme}
        position={mobile ? 'top-center' : 'bottom-right'}
        offset={mobile ? { top: '5.5rem' } : undefined}
        mobileOffset={{ top: '5.5rem' }}
        richColors
        closeButton
      />
    </>
  )
}
