import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import type { ChatFocus } from '@/api/chat'
import { cn } from '@/lib/utils'
import { VoiceDialog } from './VoiceDialog'

/**
 * Em toda tela: falar não depende de onde você está. No celular, a tela do mês
 * reserva o centro da barra de abas para ele; flutuando, cobria valor e botão.
 * O modal repete o botão no mesmo lugar, porque o de fora fica atrás do fundo.
 */
export function VoiceFab({ focus, onClose }: { focus?: ChatFocus; onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  const inTabBar = useLocation().pathname === '/'

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Falar com o assistente"
        className={cn(
          'fixed right-6 bottom-6 z-40 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 max-lg:size-12',
          inTabBar &&
            'max-lg:right-auto max-lg:bottom-[calc(env(safe-area-inset-bottom)+0.25rem)] max-lg:left-1/2 max-lg:-translate-x-1/2',
        )}
      >
        <Sparkles className="size-6" />
      </button>

      {open && (
        <VoiceDialog
          focus={focus}
          onClose={() => {
            setOpen(false)
            onClose?.()
          }}
        />
      )}
    </>
  )
}
