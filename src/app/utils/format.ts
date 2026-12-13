// Display helpers. Numbers arrive from the server as exact decimal strings; they are only formatted here.
export function money(v: string | null | undefined, places = 4): string {
  if (v === null || v === undefined || v === '') return '–'
  const n = Number(v)
  if (!Number.isFinite(n)) return v
  return n.toLocaleString('en-MY', { minimumFractionDigits: places, maximumFractionDigits: places })
}

export function signed(v: string | null | undefined, places = 4): string {
  if (v === null || v === undefined) return '–'
  const n = Number(v)
  return (n > 0 ? '+' : '') + money(v, places)
}

export function pctText(v: string | null | undefined): string {
  if (v === null || v === undefined) return '–'
  const n = Number(v)
  return `${n > 0 ? '+' : ''}${n.toLocaleString('en-MY', { maximumFractionDigits: 2 })}%`
}

export function dirClass(v: string | null | undefined): string {
  const n = Number(v ?? 0)
  return n > 0 ? 'up' : n < 0 ? 'down' : ''
}

export function dateText(iso: string | null | undefined): string {
  if (!iso) return '–'
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00+08:00' : iso)
  return iso.length === 10
    ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' })
    : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kuala_Lumpur' })
}

/** SAP writes names in capitals. Keep capitals only for codes and units such as NTC or 2000W. */
export function itemName(s: string): string {
  const t = s.split(' ').map((w) => (/\d/.test(w) || !/[AEIOUY]/i.test(w) ? w : w.toLowerCase())).join(' ').replace(/(\d)(MM|IN)\b/g, (_, n: string, u: string) => n + u.toLowerCase())
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Prices keep their own decimals, with at least two: 4.2 is shown as 4.20. */
export function priceText(v: string): string {
  const [whole = '', part = ''] = v.split('.')
  return `${whole}.${part.padEnd(2, '0')}`
}

export function perText(per: number): string {
  return per === 1 ? 'each' : `per ${per}`
}

export function badgeClass(status: string): string {
  return 'badge ' + status.toLowerCase().replace(/[^a-z]+/g, '-')
}

export function todayKL(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}
