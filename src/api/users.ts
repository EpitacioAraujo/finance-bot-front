import { get, patch, post } from '@/lib/api'
import type { AdminUser, Me } from '@/types/user'

export function getMe(): Promise<Me> {
  return get<Me>('/me')
}

export function listAdminUsers(): Promise<AdminUser[]> {
  return get<AdminUser[]>('/admin/users')
}

export function createAdminUser(body: { name: string; email: string; phone: string }): Promise<AdminUser> {
  return post<AdminUser>('/admin/users', body)
}

export function setUserActive(id: string, active: boolean): Promise<AdminUser> {
  return patch<AdminUser>(`/admin/users/${id}/active`, { active })
}

export function setUserRole(id: string, role: 'user' | 'admin'): Promise<{ id: string; role: string }> {
  return patch(`/admin/users/${id}/role`, { role })
}
