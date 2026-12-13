/** POST /api/manager/exports/:id/entered: the item manager confirms the prices were keyed into SAP. */
import { defineEventHandler, getRouterParam } from 'h3'
import { markEnteredInSap } from '../../../../services/submissions'
import { metaOf, parseId, requireActor, useDb, wrap } from '../../../../utils/app'

export default defineEventHandler(wrap((event) => markEnteredInSap(useDb(), requireActor(event, 'item_manager'), parseId(getRouterParam(event, 'id')), metaOf(event))))
