/** GET /api/supplier/submissions: this supplier's own history, newest first. Nothing is overwritten. */
import { defineEventHandler } from 'h3'
import { listOwnSubmissions } from '../../services/submissions'
import { requireActor, useDb, wrap } from '../../utils/app'

export default defineEventHandler(wrap((event) => ({ submissions: listOwnSubmissions(useDb(), requireActor(event, 'supplier')) })))
