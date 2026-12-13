/** GET /api/procurement/products: products from the SAP costed BOM, with the three totals. */
import { defineEventHandler } from 'h3'
import { all } from '../../../db'
import { requireActor, useDb, wrap } from '../../../utils/app'

export default defineEventHandler(wrap((event) => {
  requireActor(event, 'procurement', 'item_manager', 'admin')
  const rows = all(useDb(), `SELECT p.material, p.description, p.sap_costing_date, p.sap_total, p.old_costing_date, p.old_total,
    (SELECT count(*) FROM bom_lines b WHERE b.product = p.material) AS items,
    (SELECT count(*) FROM submissions s JOIN bom_lines b ON b.material = s.material WHERE b.product = p.material AND s.status = 'approved') AS approved,
    (SELECT count(*) FROM submissions s JOIN bom_lines b ON b.material = s.material WHERE b.product = p.material AND s.status = 'pending') AS pending
    FROM products p ORDER BY p.material`)
  return { products: rows }
}))
