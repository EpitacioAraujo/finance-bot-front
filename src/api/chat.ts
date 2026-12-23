import { postForm } from '@/lib/api'

export interface ChatReply {
  /** O que o backend entendeu do áudio. */
  transcript: string
  reply: string
  /** mp3 em base64, já pronto para tocar. */
  audio: string
}

/** A linha aberta na tela: é dela que se fala em "muda para 130". */
export interface ChatFocus {
  description: string
  date: string
  amount: number
  billId: string | null
  transactionId: string | null
}

export function sendAudio(blob: Blob, focus?: ChatFocus): Promise<ChatReply> {
  const form = new FormData()
  // O nome importa: o AssemblyAI usa a extensão como dica do container.
  form.append('audio', blob, blob.type.includes('mp4') ? 'fala.mp4' : 'fala.webm')
  for (const [key, value] of Object.entries(focus ?? {})) {
    if (value !== null) form.append(key, String(value))
  }
  return postForm<ChatReply>('/chat', form)
}
