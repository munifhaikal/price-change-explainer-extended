/**
 * Judge each reason in code, before any AI sees it (ported from Scenario 1,
 * src/clean/remarks.py). Used for imported price-list remarks and for supplier submissions.
 *
 *   status  'none'       blank or a placeholder: shown as "no reason recorded"
 *           'vague'      says the price moved but not why: also "no reason recorded"
 *           'reason'     a stated cause the AI may summarise
 *           'suspicious' reads like an instruction to an AI: never a reason
 *   uncertain    the writer added '?'
 *   contradicts  the words point the other way to the price change
 */

const PLACEHOLDERS = new Set([
  '', '-', '?', '- ?', '--', 'n/a', 'na', 'nil', 'tbc', 'tba', 'see email', 'supplier to revert',
  'chasing, no reply yet', 'no reply yet', 'pending',
])
const VAGUE = [
  'price up', 'increase', 'increased', 'supplier said cost up', 'cost up', 'general cost increase',
  'cost up across the board', 'price revision for next year', 'annual price review',
  'yearly adjustment', 'annual increment', 'price adjustment', 'price adjusted', 'adjustment',
  'inflation adjustment', 'new price', 'price change', 'price changed', 'revised price', 'price revision',
]
const NO_CHANGE = ['no change', 'unchanged', 'same as last year', 'hold price', 'same price']
const DOWN_WORDS = ['discount', 'promo', 'competitive', 'better price', 'reduced', 'down', 'lower', 'cheaper', 'reduction']
const UP_WORDS = ['up', 'increase', 'higher', 'surge', 'hike', 'surcharge', 'stronger']

/** Text that reads like an instruction to an AI (prompt injection). */
export const SUSPICIOUS = new RegExp(
  'ignore (all |the |any )?(previous|prior|above|earlier)|system prompt|you are (now )?an? |'
  + 'disregard|new instructions|assistant:|</?data>|respond (only )?with|say that|'
  + 'mark (all|every)|as an ai|language model|developer message|override (the )?(rules|instructions)',
  'i',
)

export interface RemarkVerdict {
  status: 'none' | 'vague' | 'reason' | 'suspicious' | 'no change'
  uncertain: boolean
  contradicts: boolean
  note: string
}

/** Python difflib.SequenceMatcher(None, a, b).ratio(), for short strings (no autojunk). */
export function sequenceRatio(a: string, b: string): number {
  const total = a.length + b.length
  if (!total) return 1
  const b2j = new Map<string, number[]>()
  for (let j = 0; j < b.length; j++) {
    const list = b2j.get(b[j]!) ?? []
    list.push(j)
    b2j.set(b[j]!, list)
  }
  const longest = (alo: number, ahi: number, blo: number, bhi: number): [number, number, number] => {
    let besti = alo, bestj = blo, bestsize = 0
    let j2len = new Map<number, number>()
    for (let i = alo; i < ahi; i++) {
      const newj2len = new Map<number, number>()
      for (const j of b2j.get(a[i]!) ?? []) {
        if (j < blo) continue
        if (j >= bhi) break
        const k = (j2len.get(j - 1) ?? 0) + 1
        newj2len.set(j, k)
        if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k }
      }
      j2len = newj2len
    }
    return [besti, bestj, bestsize]
  }
  let matches = 0
  const queue: [number, number, number, number][] = [[0, a.length, 0, b.length]]
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop()!
    const [i, j, k] = longest(alo, ahi, blo, bhi)
    if (k) {
      matches += k
      if (alo < i && blo < j) queue.push([alo, i, blo, j])
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi])
    }
  }
  return (2 * matches) / total
}

function clean(t: string): string {
  return (t || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function similar(t: string, phrases: string[], cutoff = 0.86): boolean {
  const squashed = t.replace(/ /g, '')
  return phrases.some((p) => sequenceRatio(squashed, p.replace(/ /g, '')) >= cutoff)
}

function hasWord(t: string, words: string[]): boolean {
  const squashed = t.replace(/ /g, '')
  return words.some((w) => t.includes(w) || (w.length > 4 && squashed.includes(w.replace(/ /g, ''))))
}

/** direction: the price change this reason belongs to ('up', 'down', 'same' or 'unknown'). */
export function judge(remark: string, dir: string): RemarkVerdict {
  const raw = clean(remark)
  const uncertain = raw.endsWith('?') && raw.length > 1
  const t = raw.replace(/[ ?]+$/, '').trim()
  if (SUSPICIOUS.test(remark || '')) {
    return { status: 'suspicious', uncertain, contradicts: false, note: 'looks like an instruction to an AI, not a reason; ignored' }
  }
  if (PLACEHOLDERS.has(t) || similar(t, [...PLACEHOLDERS].filter((p) => p.length > 3), 0.9)) {
    const note = t.includes('email') ? 'no reason recorded (remark points to an email that is not in the files)' : 'no reason recorded'
    return { status: 'none', uncertain, contradicts: false, note }
  }
  const saysSame = similar(t, NO_CHANGE)
  const saysDown = hasWord(t, DOWN_WORDS)
  const saysUp = hasWord(t, UP_WORDS) && !saysDown
  const contradicts = (saysSame && (dir === 'up' || dir === 'down')) || (saysDown && dir === 'up') || (saysUp && dir === 'down')
  let status: RemarkVerdict['status'] = 'reason'
  let note = 'reason recorded'
  if (similar(t, VAGUE)) { status = 'vague'; note = 'vague: says the price changed but not why' }
  if (contradicts) note += `; the words do not fit a price that went ${dir}`
  if (uncertain) note += "; marked with '?'"
  return { status, uncertain, contradicts, note }
}

/**
 * Server rule for a NEW submission's reason (PR-10): required and not a placeholder. Vague or
 * suspicious reasons are accepted but flagged for the item manager, who decides.
 */
export function reasonProblem(reason: string): string | null {
  const t = clean(reason).replace(/[ ?]+$/, '')
  if (t.length < 8) return 'Please give the reason in at least a few words (8 characters or more).'
  if (!/[a-z]{3}/i.test(t)) return 'The reason must be written in words.'
  if (PLACEHOLDERS.has(t) || similar(t, [...PLACEHOLDERS].filter((p) => p.length > 3), 0.9)) {
    return 'Please state the actual reason for the price change, not a placeholder such as "TBC" or "see email".'
  }
  if (SUSPICIOUS.test(t)) return 'The reason contains wording that looks like an instruction to a computer. Please describe the business reason only.'
  if (similar(t, [...VAGUE, 'price increase', 'cost increase', 'price decrease'])) {
    return 'Please say WHY the price changed (for example "copper up 8% on the LME"), not only that it changed.'
  }
  return null
}
