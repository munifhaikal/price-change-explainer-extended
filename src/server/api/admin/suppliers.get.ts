/** GET /api/admin/suppliers: suppliers imported from SAP and the price lists, with SAP status. */
import { defineEventHandler } from 'h3'
import { all } from '../../db'
import { requireActor, useDb, wrap } from '../../utils/app'

export default defineEventHandler(wrap((event) => {
  requireActor(event, 'admin', 'item_manager')
  const rows = all(useDb(), `SELECT s.id, s.vendor_code, s.name, s.country, s.currency, s.known_in_sap,
    (SELECT count(*) FROM supplier_items si WHERE si.supplier_id = s.id) AS items,
    (SELECT count(*) FROM users u WHERE u.supplier_id = s.id AND u.disabled = 0) AS accounts
    FROM suppliers s ORDER BY s.known_in_sap DESC, s.name`)
  return { suppliers: rows.map((r) => ({ ...r, known_in_sap: !!r.known_in_sap })) }
}))
