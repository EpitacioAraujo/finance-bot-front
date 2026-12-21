import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { ClerkProvider } from '@clerk/react'
import { ptBR } from '@clerk/localizations'
import { ui } from '@clerk/ui'
import { shadcn } from '@clerk/ui/themes'
import { AppLayout } from './components/layout/AppLayout'
import { RequireAuth } from './components/layout/RequireAuth'
import { ThemeProvider } from './hooks/use-theme'
import { MonthPage } from './components/month/MonthPage'
import { AdminUsersPage } from './components/admin/AdminUsersPage'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ClerkProvider
      publishableKey={import.meta.env.VITE_CLERK_PUBLISHABLE_KEY}
      // UI empacotada no bundle em vez de baixada do CDN do Clerk em runtime.
      ui={ui}
      localization={ptBR}
      // O tema shadcn lê as mesmas variáveis CSS do app: claro/escuro acompanha.
      appearance={{ theme: shadcn }}
      afterSignOutUrl="/"
    >
      <ThemeProvider>
        <BrowserRouter>
          <Routes>
            <Route
              element={
                <RequireAuth>
                  <AppLayout />
                </RequireAuth>
              }
            >
              <Route index element={<MonthPage />} />
              <Route path="admin" element={<AdminUsersPage />} />
              {/* Rota desconhecida cai na tela do mês em vez de tela branca. */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </ThemeProvider>
    </ClerkProvider>
  </StrictMode>,
)
