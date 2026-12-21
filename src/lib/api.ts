const BASE_URL = '/api'

async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${BASE_URL}${endpoint}`
  // Fora de componente não há hook: o Clerk carregado fica em `window.Clerk`.
  // O getToken devolve do cache ou renova — o token do Clerk vive um minuto.
  const token = await window.Clerk?.session?.getToken()
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
    ...(token && { Authorization: `Bearer ${token}` }),
  }

  if (options.body && typeof options.body === 'string') {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(url, { ...options, headers })

  // Sessão recusada pelo backend: encerra no Clerk e o RequireAuth mostra o
  // login, em vez de deixar a tela mostrar "Erro 401".
  if (res.status === 401) {
    await window.Clerk?.signOut()
    throw new Error('Sessão expirada')
  }

  if (!res.ok) {
    const text = await res.text()
    let message: string
    try {
      const json = JSON.parse(text)
      message =
        json.message ?? json.errors?.[0]?.message ?? `Erro ${res.status}`
    } catch {
      message = text || `Erro ${res.status}`
    }
    throw new Error(message)
  }

  if (res.status === 204) {
    return undefined as T
  }

  return res.json()
}

export async function get<T>(endpoint: string): Promise<T> {
  return apiFetch<T>(endpoint)
}

export async function post<T>(endpoint: string, body?: unknown): Promise<T> {
  return apiFetch<T>(endpoint, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
  })
}

/** Multipart: quem põe o boundary é o navegador, então nada de Content-Type. */
export async function postForm<T>(endpoint: string, body: FormData): Promise<T> {
  return apiFetch<T>(endpoint, { method: 'POST', body })
}

export async function patch<T>(endpoint: string, body: unknown): Promise<T> {
  return apiFetch<T>(endpoint, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export async function del(endpoint: string): Promise<void> {
  return apiFetch<void>(endpoint, { method: 'DELETE' })
}

/** Monta a query ignorando o que estiver indefinido. */
export function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  return search.toString()
}
