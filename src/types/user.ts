export type Role = 'user' | 'admin' | 'super_admin'

export interface Me {
  id: string
  name: string
  role: Role
}

export interface AdminUser {
  id: string
  name: string
  phone: string
  email: string | null
  role: Role
  active: boolean
  lastSignInAt: string | null
  createdAt: string
}
