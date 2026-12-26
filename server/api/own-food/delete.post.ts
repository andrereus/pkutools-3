import { getAdminDatabase } from '../../utils/firebase-admin'
import { defineAuthedHandler } from '../../utils/handler'
import { deletionOf } from '../../utils/undo'

export default defineAuthedHandler(async ({ event, userId }) => {
  const body = await readBody(event)
  const entryKey = body.entryKey

  // A key, not a path within an entry
  if (!entryKey || typeof entryKey !== 'string' || entryKey.includes('/')) {
    throw createError({
      statusCode: 400,
      message: 'Entry key is required'
    })
  }

  const db = getAdminDatabase()
  const ownFoodRef = db.ref(`/${userId}/ownFood/${entryKey}`)
  const ownFoodSnapshot = await ownFoodRef.once('value')

  if (!ownFoodSnapshot.exists()) {
    throw createError({
      statusCode: 404,
      message: 'Own food entry not found'
    })
  }

  await db.ref(`/${userId}`).update(deletionOf('ownFood', entryKey))

  return { success: true, key: entryKey }
})
