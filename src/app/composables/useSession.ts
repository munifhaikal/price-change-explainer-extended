// Who is signed in, fetched from the server (the session cookie itself is httpOnly and never readable here).
export interface SessionUser {
  id: number
  name: string
  email: string
  role: 'supplier' | 'item_manager' | 'procurement' | 'admin'
  supplierId: number | null
  supplierName: string | null
  mustChangePassword: boolean
  isDemo: boolean
}

export function useSession() {
  const user = useState<SessionUser | null>('user', () => null)
  const loaded = useState<boolean>('session-loaded', () => false)
  const setupRequired = useState<boolean>('setup-required', () => false)
  const sampleMode = useState<boolean>('sample-mode', () => false)
  const desktopMode = useState<boolean>('desktop-mode', () => false)

  async function refresh() {
    const r = await $fetch<{ user: SessionUser | null; setupRequired: boolean; sampleMode: boolean; desktopMode: boolean }>('/api/auth/me')
    user.value = r.user
    setupRequired.value = r.setupRequired
    sampleMode.value = r.sampleMode
    desktopMode.value = r.desktopMode
    loaded.value = true
  }

  async function logout() {
    await $fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    user.value = null
    await navigateTo('/login')
  }

  return { user, loaded, setupRequired, sampleMode, desktopMode, refresh, logout }
}

export function homeFor(role: string | undefined): string {
  return role === 'supplier' ? '/supplier/submit' : role === 'item_manager' ? '/manager' : role === 'procurement' ? '/procurement' : role === 'admin' ? '/admin/users' : '/login'
}

export const ROLE_LABEL: Record<string, string> = {
  supplier: 'Supplier', item_manager: 'Item manager', procurement: 'Procurement', admin: 'Administrator',
}
