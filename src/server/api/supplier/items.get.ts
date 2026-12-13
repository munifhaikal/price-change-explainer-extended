/** GET /api/supplier/items: only the items this supplier supplies (filtered on the server by its supplier id). */
import { defineEventHandler } from 'h3'
import { supplierItems } from '../../services/submissions'
import { requireActor, useDb, wrap } from '../../utils/app'

export default defineEventHandler(wrap((event) => ({ items: supplierItems(useDb(), requireActor(event, 'supplier')) })))
