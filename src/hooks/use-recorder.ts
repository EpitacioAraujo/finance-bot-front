import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { sendAudio, type ChatFocus, type ChatReply } from '@/api/chat'
import { FINANCE_CHANGED } from '@/lib/events'

export type VoiceState = 'idle' | 'recording' | 'sending' | 'denied' | 'error'

/** Abaixo disso foi toque acidental — não vale uma transcrição. */
const MIN_MS = 300
/** Teto da gravação: segura o limite de corpo do nginx e o timeout da rota. */
export const MAX_MS = 60_000

/** O Safari não grava webm, grava mp4. O AssemblyAI aceita os dois. */
const pickMime = (): string =>
  ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) =>
    MediaRecorder.isTypeSupported(type),
  ) ?? ''

/**
 * `start` começa a gravar e `stop` envia; segurar ou tocar é com quem chama. Ao
 * parar, sobe o áudio, espera a resposta e toca de volta — sem fila, sem polling.
 */
export function useRecorder(focus?: ChatFocus) {
  const [state, setState] = useState<VoiceState>('idle')
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)
  const [reply, setReply] = useState<ChatReply | null>(null)
  const [error, setError] = useState<string | null>(null)

  const stream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const context = useRef<AudioContext | null>(null)
  const startedAt = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  // Na primeira vez o navegador pede permissão e `start` demora. Se o dedo
  // soltar nesse meio-tempo, `stop` não tem o que parar — sem isto o microfone
  // ficaria aberto até o teto de 60s.
  const stopped = useRef(false)
  // Tocar de novo durante o pedido de permissão abriria dois microfones.
  const asking = useRef(false)
  const playing = useRef<HTMLAudioElement | null>(null)
  // A janela fechou: o trecho gravado é descartado e nada mais toca.
  const closed = useRef(false)

  const hush = useCallback(() => {
    playing.current?.pause()
    playing.current = null
  }, [])

  // Sem isto o ponto de "gravando" do navegador fica aceso depois de fechar.
  const release = useCallback(() => {
    window.clearTimeout(timer.current)
    hush()
    stream.current?.getTracks().forEach((track) => track.stop())
    void context.current?.close()
    stream.current = null
    context.current = null
    recorder.current = null
    setAnalyser(null)
  }, [hush])

  // Parar o microfone dispara o `onstop` do gravador, que enviaria o trecho:
  // `closed` é o que o faz descartar.
  const discard = useCallback(() => {
    closed.current = true
    release()
  }, [release])

  const start = useCallback(async () => {
    if (state === 'recording' || state === 'sending') return
    // Apertar o microfone interrompe: ninguém fala por cima da resposta.
    hush()
    stopped.current = false
    closed.current = false
    if (asking.current) return
    setReply(null)
    setError(null)

    let media: MediaStream
    asking.current = true
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      const name = err instanceof DOMException ? err.name : ''
      if (name === 'NotAllowedError') {
        setState('denied')
      } else {
        setError(name === 'NotFoundError' ? 'Nenhum microfone encontrado' : 'Não deu para abrir o microfone')
        setState('error')
      }
      return
    } finally {
      asking.current = false
    }
    // Fechou enquanto o navegador pedia permissão.
    if (closed.current) {
      media.getTracks().forEach((track) => track.stop())
      return
    }
    stream.current = media

    const ctx = new AudioContext()
    const node = ctx.createAnalyser()
    node.fftSize = 64
    ctx.createMediaStreamSource(media).connect(node)
    context.current = ctx
    setAnalyser(node)

    const mime = pickMime()
    const chunks: Blob[] = []
    const rec = new MediaRecorder(media, mime ? { mimeType: mime } : undefined)

    rec.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    rec.onstop = () => {
      if (closed.current) return
      const duration = Date.now() - startedAt.current
      const blob = new Blob(chunks, { type: mime || 'audio/webm' })
      release()

      if (duration < MIN_MS || blob.size === 0) {
        setError('Não deu para ouvir: a gravação foi curta demais')
        setState('idle')
        return
      }

      setState('sending')
      sendAudio(blob, focus)
        .then((data) => {
          // O assistente pode ter gravado algo: a tela do mês recarrega.
          window.dispatchEvent(new Event(FINANCE_CHANGED))
          // Já enviado, o pedido não volta atrás: fechada a janela, ao menos
          // um aviso diz o que foi feito.
          if (closed.current) {
            toast(data.reply, { duration: 15_000 })
            return
          }
          setReply(data)
          setState('idle')
          const audio = new Audio(`data:audio/mpeg;base64,${data.audio}`)
          playing.current = audio
          // ponytail: se o navegador barrar o autoplay, o texto fica na tela.
          // Se isso virar problema no iPhone, aí entra o botão de tocar.
          void audio.play().catch(() => undefined)
        })
        .catch((err: unknown) => {
          if (closed.current) {
            toast.error('O assistente não conseguiu responder')
            return
          }
          setError(err instanceof Error ? err.message : 'Não deu para enviar')
          setState('error')
        })
    }

    recorder.current = rec
    startedAt.current = Date.now()
    rec.start()
    setState('recording')
    timer.current = window.setTimeout(() => rec.stop(), MAX_MS)
    if (stopped.current) rec.stop()
  }, [state, release, hush, focus])

  const stop = useCallback(() => {
    stopped.current = true
    if (recorder.current?.state === 'recording') recorder.current.stop()
  }, [])

  useEffect(() => discard, [discard])

  return { state, analyser, reply, error, start, stop }
}
