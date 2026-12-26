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
  const labValueRef = db.ref(`/${userId}/labValues/${entryKey}`)
  const labValueSnapshot = await labValueRef.once('value')

  if (!labValueSnapshot.exists()) {
    throw createError({
      statusCode: 404,
      message: 'Lab value entry not found'
    })
  }

  await db.ref(`/${userId}`).update(deletionOf('labValues', entryKey))

  return { success: true, key: entryKey }
})
