/** GET /api/admin/users: all accounts (administrator only). Password hashes are never returned. */
import { defineEventHandler } from 'h3'
import { listUsers } from '../../../services/users'
import { requireActor, useDb, wrap } from '../../../utils/app'

export default defineEventHandler(wrap((event) => ({ users: listUsers(useDb(), requireActor(event, 'admin')) })))
