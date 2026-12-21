/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CLERK_PUBLISHABLE_KEY: string
}

// O ClerkProvider publica a instância carregada aqui; o api.ts lê fora do React.
interface Window {
  Clerk?: import('@clerk/react/types').LoadedClerk
}
