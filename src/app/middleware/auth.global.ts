// Page guard (convenience only: every API route checks the user and role again on the server).
export default defineNuxtRouteMiddleware(async (to) => {
  const s = useSession()
  if (!s.loaded.value) {
    try {
      await s.refresh()
    } catch {
      if (to.path !== '/login') return navigateTo('/login')
      return
    }
  }
  if (s.setupRequired.value && to.path !== '/setup' && to.path !== '/privacy') return navigateTo('/setup')
  if (!s.setupRequired.value && to.path === '/setup' && !(s.user.value?.role === 'admin' && s.desktopMode.value)) return navigateTo('/')
  const open = ['/login', '/setup', '/privacy']
  if (!s.user.value) return open.includes(to.path) ? undefined : navigateTo('/login')
  if (s.user.value.mustChangePassword && to.path !== '/account/password') return navigateTo('/account/password')
  const roles = to.meta.roles as string[] | undefined
  if (roles && !roles.includes(s.user.value.role)) return navigateTo(homeFor(s.user.value.role))
  if (to.path === '/' || to.path === '/login') return navigateTo(homeFor(s.user.value.role))
})
