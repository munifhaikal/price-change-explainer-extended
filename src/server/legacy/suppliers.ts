/**
 * Match supplier names written by hand in the Excel files to SAP vendor numbers (LFA1).
 * Ported from Scenario 1. A name matches a vendor when its comparison key equals the
 * vendor's key or is the start of it; if that leaves several, the vendors SAP lists for the
 * item decide. Anything else stays unmatched and is flagged, not dropped.
 */
import { nameKey } from './normalize'

export class SupplierMatcher {
  private keys: Map<string, string>
  constructor(vendors: Map<string, { name: string }>, private itemVendors: Map<string, Set<string>> = new Map()) {
    this.keys = new Map([...vendors].map(([code, v]) => [code, nameKey(v.name)]))
  }

  match(name: string, material: string | null): [string | null, string] {
    const key = nameKey(name)
    if (key.length < 3) return [null, 'name too short to match']
    const exact = [...this.keys].filter(([, k]) => k === key).map(([c]) => c)
    if (exact.length === 1) return [exact[0]!, 'exact']
    const prefix = [...this.keys].filter(([, k]) => k.startsWith(key)).map(([c]) => c)
    if (prefix.length === 1) return [prefix[0]!, 'short name']
    if (prefix.length > 1 && material && this.itemVendors.has(material)) {
      const narrowed = prefix.filter((c) => this.itemVendors.get(material)!.has(c))
      if (narrowed.length === 1) return [narrowed[0]!, 'short name, narrowed by SAP item vendors']
    }
    if (prefix.length) return [null, `ambiguous: matches ${prefix.length} vendors`]
    return [null, 'not a vendor in SAP (LFA1)']
  }
}
