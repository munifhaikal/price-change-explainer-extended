// A thin wrapper over $fetch that turns server errors into plain-language messages.
export interface ApiError { status: number; message: string; code: string; details?: { field: string; message: string }[] }

export function apiError(e: unknown): ApiError {
  const err = e as { statusCode?: number; status?: number; data?: { data?: { message?: string; code?: string; details?: unknown }; message?: string } }
  const status = err?.statusCode ?? err?.status ?? 0
  const inner = err?.data?.data
  if (status === 0) return { status, code: 'network', message: 'The server could not be reached. Check your connection and try again.' }
  const message = inner?.message ?? (status >= 500 ? 'Something went wrong on the server. Please try again.' : err?.data?.message ?? 'The request failed.')
  return { status, code: inner?.code ?? 'error', message, details: Array.isArray(inner?.details) ? (inner!.details as ApiError['details']) : undefined }
}

export async function api<T>(url: string, opts: Parameters<typeof $fetch>[1] = {}): Promise<T> {
  try {
    return (await $fetch(url, opts as never)) as T
  } catch (e) {
    const err = apiError(e)
    if (err.status === 401 && !url.startsWith('/api/auth/')) {
      useSession().user.value = null
      await navigateTo('/login')
    }
    throw err
  }
}

export function newClientKey(): string {
  return (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`)
}
