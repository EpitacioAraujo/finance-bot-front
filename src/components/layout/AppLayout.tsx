import { Outlet } from 'react-router-dom'
import { Toaster } from 'sonner'
import { useTheme } from '@/hooks/use-theme'
import { VoiceFab } from '@/components/voice/VoiceFab'

export function AppLayout() {
  const { theme } = useTheme()
  return (
    <>
      <main className="mx-auto w-full max-w-7xl px-4 py-4">
        <Outlet />
      </main>
      <VoiceFab />
      <Toaster theme={theme} position="bottom-right" richColors closeButton />
    </>
  )
}
