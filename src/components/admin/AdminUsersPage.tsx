import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { ArrowLeft, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button, buttonVariants } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { FormModal, required, type FormSpec } from '@/components/month/SheetCells'
import { createAdminUser, listAdminUsers, setUserActive, setUserRole } from '@/api/users'
import { brazilianPhone } from '@/lib/format'
import { useMe } from '@/hooks/use-me'
import type { AdminUser, Role } from '@/types/user'

const ROLE_LABEL: Record<Role, string> = {
  user: 'Usuário',
  admin: 'Admin',
  super_admin: 'Super admin',
}

const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'

/**
 * Usuários do banco com o que o Clerk sabe deles. Os controles seguem as
 * mesmas regras do backend — esconder aqui é conforto, quem barra é a API.
 */
export function AdminUsersPage() {
  const me = useMe()
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<FormSpec | null>(null)

  const load = useCallback(() => {
    setError(null)
    listAdminUsers()
      .then(setUsers)
      .catch((err: Error) => setError(err.message))
  }, [])
  useEffect(load, [load])
  useEffect(() => {
    document.title = 'Usuários · Finance Bot'
  }, [])

  /** Tira ou dá acesso a outra pessoa: confirma antes, e o modal mostra o erro. */
  const confirm = (spec: Pick<FormSpec, 'title' | 'message' | 'submitLabel' | 'destructive'>, action: () => Promise<unknown>, done: string) =>
    setForm({
      ...spec,
      fields: [],
      onSubmit: async () => {
        await action()
        load()
        toast.success(done)
      },
    })

  const toggleActive = (user: AdminUser) =>
    confirm(
      user.active
        ? {
            title: `Desativar ${user.name}`,
            message: 'A pessoa perde o acesso ao app e ao bot. Os dados dela continuam, e dá para reativar.',
            submitLabel: 'Desativar',
            destructive: true,
          }
        : { title: `Ativar ${user.name}`, message: 'A pessoa volta a ter acesso ao app e ao bot.', submitLabel: 'Ativar' },
      () => setUserActive(user.id, !user.active),
      `${user.name} ${user.active ? 'desativado' : 'ativado'}`,
    )

  const changeRole = (user: AdminUser, role: 'user' | 'admin') =>
    confirm(
      {
        title: role === 'admin' ? `Tornar ${user.name} admin` : `Tirar o admin de ${user.name}`,
        message:
          role === 'admin'
            ? 'Admin cria usuários e ativa ou desativa o acesso deles.'
            : 'A pessoa volta a ser usuário comum e perde o painel de usuários.',
        submitLabel: 'Confirmar',
      },
      () => setUserRole(user.id, role),
      `${user.name} agora é ${ROLE_LABEL[role].toLowerCase()}`,
    )

  // Super admin mexe em todos menos em si; admin só em quem é usuário comum.
  const canEdit = (user: AdminUser) =>
    !!me &&
    user.id !== me.id &&
    user.role !== 'super_admin' &&
    (me.role === 'super_admin' || user.role === 'user')

  const openCreate = () =>
    setForm({
      title: 'Novo usuário',
      message: 'A pessoa entra com o Google, ou cria a senha em "Esqueci a senha".',
      fields: [
        { key: 'name', label: 'Nome', check: required('Informe o nome') },
        {
          key: 'email',
          label: 'E-mail',
          check: (v) => (/^\S+@\S+\.\S+$/.test(v.trim()) ? null : 'Informe um e-mail válido'),
        },
        {
          key: 'phone',
          label: 'Telefone com DDD',
          inputMode: 'numeric',
          check: (v) => (brazilianPhone(v) ? null : 'Informe DDD e número, ex.: 11 91234-5678'),
        },
      ],
      submitLabel: 'Criar',
      onSubmit: async (values) => {
        await createAdminUser({ name: values.name, email: values.email.trim(), phone: brazilianPhone(values.phone)! })
        toast.success(`"${values.name.trim()}" criado`)
        load()
      },
    })

  const roleControl = (user: AdminUser) =>
    me?.role === 'super_admin' && canEdit(user) ? (
      <Select
        label={`Papel de ${user.name}`}
        className="h-11 min-w-28 rounded-md border border-input bg-background px-2 text-base md:h-8 md:text-sm"
        value={user.role}
        onChange={(role) => changeRole(user, role as 'user' | 'admin')}
        options={[
          { value: 'user', label: ROLE_LABEL.user },
          { value: 'admin', label: ROLE_LABEL.admin },
        ]}
      />
    ) : (
      ROLE_LABEL[user.role]
    )

  const activeControl = (user: AdminUser) => (
    <input
      type="checkbox"
      className="size-5 accent-primary"
      checked={user.active}
      disabled={!canEdit(user)}
      aria-label={`${user.active ? 'Desativar' : 'Ativar'} ${user.name}`}
      onChange={() => toggleActive(user)}
    />
  )

  if (me?.role === 'user') return <Navigate to="/" replace />

  return (
    // O espaço no fim é do botão de voz, que flutua por cima.
    <div className="flex flex-col gap-4 max-lg:pb-20">
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link to="/" className={buttonVariants({ variant: 'ghost', size: 'icon-sm', className: 'max-lg:size-11' })} aria-label="Voltar">
            <ArrowLeft className="size-4" />
          </Link>
          <h1 className="text-lg font-semibold">Usuários</h1>
        </div>
        <Button size="sm" className="max-lg:h-11" onClick={openCreate}>
          <Plus className="size-4" /> Novo usuário
        </Button>
      </header>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
          {error}
          <Button variant="outline" size="sm" className="max-lg:h-11" onClick={load}>
            Tentar de novo
          </Button>
        </div>
      )}
      {!users && !error && <p className="text-sm text-muted-foreground">Carregando…</p>}

      {users && (
        <>
          {/* Celular: um cartão por pessoa; na tabela, papel e ativo ficavam fora da tela. */}
          <ul className="flex flex-col gap-3 md:hidden">
            {users.map((user) => (
              <li key={user.id} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-sm">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">{user.name}</span>
                  <span className="break-all text-muted-foreground">{user.email ?? 'sem e-mail'}</span>
                  <span className="text-muted-foreground tabular-nums">{user.phone}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">Último login: {dateTime(user.lastSignInAt)}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  {roleControl(user)}
                  <label className="flex min-h-11 items-center gap-2">
                    Ativo {activeControl(user)}
                  </label>
                </div>
              </li>
            ))}
          </ul>

          <div className="overflow-x-auto rounded-lg border border-border bg-card max-md:hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Nome</th>
                  <th className="px-3 py-2 font-medium">Telefone</th>
                  <th className="px-3 py-2 font-medium">E-mail</th>
                  <th className="px-3 py-2 font-medium">Papel</th>
                  <th className="px-3 py-2 font-medium">Último login</th>
                  <th className="px-3 py-2 font-medium">Ativo</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id} className="border-t border-border">
                    <td className="px-3 py-2">{user.name}</td>
                    <td className="px-3 py-2 tabular-nums">{user.phone}</td>
                    <td className="px-3 py-2">{user.email ?? '—'}</td>
                    <td className="px-3 py-2">{roleControl(user)}</td>
                    <td className="px-3 py-2 tabular-nums">{dateTime(user.lastSignInAt)}</td>
                    <td className="px-3 py-2">{activeControl(user)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {form && <FormModal key={form.title} spec={form} onClose={() => setForm(null)} />}
    </div>
  )
}
