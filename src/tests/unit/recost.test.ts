// Re-costing must reproduce SAP's own costed BOM (CS03) to the last decimal, line by line.
import { beforeAll, describe, expect, it } from 'vitest'
import { all, type DB } from '../../server/db'
import { compareProduct } from '../../server/services/compare'
import { lineValue, roundUnit } from '../../server/services/costing'
import { D } from '../../server/utils/money'
import { sampleDb } from '../helpers'

let db: DB
beforeAll(() => { db = sampleDb() })

describe('re-costing reproduces SAP CS03 on the sample data', () => {
  const expected: Record<string, string> = { 200001: '61.6005', 200004: '56.139', 200006: '53.8554' }
  for (const [product, total] of Object.entries(expected)) {
    it(`product ${product}`, () => {
      const c = compareProduct(db, product)!
      expect(c).not.toBeNull()
      expect(c.reproducesSap).toBe(true)
      expect(D(c.totals.sap).eq(total)).toBe(true)
      expect(D(c.totals.baseline).eq(total)).toBe(true)
      for (const i of c.items) if (i.sap.value) expect(i.sap.reproduced, `${product} item ${i.material}`).toBe(true)
    })
  }

  it('imports exactly the three sample products and none of the unseen ones', () => {
    const p = all(db, 'SELECT material FROM products ORDER BY material').map((r) => r.material)
    expect(p).toEqual(['200001', '200004', '200006'])
  })
})

describe('SAP rounding rules', () => {
  it('rounds the unit cost to 5 decimals, half up', () => {
    expect(roundUnit(D('1.234565')).toString()).toBe('1.23457')
    expect(roundUnit(D('1.234564')).toString()).toBe('1.23456')
  })
  it('rounds the line value like SAP (binary float, then 4 decimals)', () => {
    // 1 x 2.00005 is exactly half way, but the binary number is 2.0000499999..., so SAP shows 2.0000
    expect(lineValue(D('1'), D('2.00005')).toString()).toBe('2')
    expect(lineValue(D('1'), D('1.00005')).toString()).toBe('1.0001')
    expect(lineValue(D('2'), D('1.5')).toString()).toBe('3')
  })
})
