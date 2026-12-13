/** POST /api/supplier/submissions/:id/withdraw: withdraw one of your own pending submissions. */
import { defineEventHandler, getRouterParam } from 'h3'
import { withdrawSubmission } from '../../../../services/submissions'
import { metaOf, parseId, requireActor, useDb, wrap } from '../../../../utils/app'

export default defineEventHandler(wrap((event) => ({
  submission: withdrawSubmission(useDb(), requireActor(event, 'supplier'), parseId(getRouterParam(event, 'id')), metaOf(event)),
})))
