import { useEffect, useRef, useState } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Mic, Send, X } from 'lucide-react'
import type { ChatFocus } from '@/api/chat'
import { MAX_MS, useRecorder } from '@/hooks/use-recorder'
import { VoiceWaves } from './VoiceWaves'

const HINT: Record<string, string> = {
  idle: 'Toque ou segure para falar',
  recording: 'Solte para enviar',
  sending: 'Pensando...',
  denied: 'Libere o microfone nas permissões do navegador',
  error: 'Toque para tentar de novo',
}

/** Soltou antes disso foi toque, não segurar: continua gravando até o próximo. */
const TAP_MS = 400

/** Quanto já gravou e o limite: no limite, o áudio é enviado sozinho. */
function Elapsed() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  return (
    <span className="tabular-nums">
      {clock(seconds)} / {clock(MAX_MS / 1000)}
    </span>
  )
}

export function VoiceDialog({ focus, onClose }: { focus?: ChatFocus; onClose: () => void }) {
  const { state, analyser, reply, error, start, stop } = useRecorder(focus)
  const busy = state === 'sending'
  const recording = state === 'recording'
  const mic = useRef<HTMLButtonElement>(null)
  // Quando o dedo desceu para começar a gravar; null se ele desceu para enviar.
  const pressedAt = useRef<number | null>(null)
  const [tapped, setTapped] = useState(false)

  const release = () => {
    if (pressedAt.current === null) return
    if (Date.now() - pressedAt.current < TAP_MS) setTapped(true)
    else stop()
    pressedAt.current = null
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Popup
          initialFocus={mic}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-8 bg-black/70 outline-none backdrop-blur-sm"
          onClick={onClose}
        >
          <Dialog.Title className="sr-only">Assistente de voz</Dialog.Title>
          <button
            onClick={onClose}
            aria-label="Fechar"
            className="absolute right-3 top-3 flex size-11 items-center justify-center rounded-full text-white/60 hover:text-white"
          >
            <X className="size-5" />
          </button>

          {/* O clique no conteúdo não fecha; só o clique no fundo. */}
          <div
            className="flex flex-col items-center gap-8"
            onClick={(event) => event.stopPropagation()}
          >
            {focus && (
              <p className="max-w-sm px-6 text-center text-sm break-words text-white/80">
                Sobre: <span className="font-medium text-white">{focus.description}</span>
              </p>
            )}
            <VoiceWaves analyser={analyser} loading={busy} />

            <div
              aria-live="polite"
              className="flex max-h-[30dvh] min-h-16 max-w-sm flex-col items-center gap-1 overflow-y-auto px-6 text-center"
            >
              {reply && (
                <>
                  <p className="text-sm text-white/50">{reply.transcript}</p>
                  <p className="text-base text-white">{reply.reply}</p>
                </>
              )}
              {error && <p className="text-sm text-red-400">{error}</p>}
            </div>

            {/* Pointer events cobrem mouse e toque com um caminho só. A captura é o
                que garante o `pointerup` mesmo se o dedo sair do botão. */}
            <button
              ref={mic}
              // `aria-disabled` e não `disabled`: desabilitado, o botão perde o foco.
              aria-disabled={busy}
              aria-label={recording ? 'Enviar' : 'Falar'}
              onContextMenu={(event) => event.preventDefault()}
              onPointerDown={(event) => {
                if (busy) return
                event.currentTarget.setPointerCapture(event.pointerId)
                if (recording) {
                  stop()
                  return
                }
                pressedAt.current = Date.now()
                setTapped(false)
                void start()
              }}
              onPointerUp={release}
              onPointerCancel={release}
              // Enter segurado repete o clique: ligaria e desligaria sem parar.
              onKeyDown={(event) => event.repeat && event.preventDefault()}
              // Teclado e leitor de tela: clique sem ponteiro, com `detail` zero.
              onClick={(event) => {
                if (event.detail !== 0 || busy) return
                setTapped(true)
                if (recording) stop()
                else void start()
              }}
              className={`flex size-16 touch-none select-none items-center justify-center rounded-full transition-transform focus-visible:ring-4 focus-visible:ring-white/50 focus-visible:outline-none aria-disabled:opacity-40 ${
                recording ? 'scale-110 bg-red-500 text-white' : 'bg-white text-black'
              }`}
            >
              {recording && tapped ? <Send className="size-7" /> : <Mic className="size-7" />}
            </button>

            <p aria-live="polite" className="text-sm text-white/80">
              {recording && tapped ? 'Toque para enviar' : HINT[state]}
            </p>
            {/* Fora do aria-live: o leitor de tela falaria a cada segundo. */}
            <p className="-mt-6 h-5 text-sm text-white/60">{recording && <Elapsed />}</p>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
