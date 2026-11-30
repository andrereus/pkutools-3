import { getAdminDatabase } from '../../utils/firebase-admin'
import { defineAuthedHandler } from '../../utils/handler'

export default defineAuthedHandler(async ({ event, userId }) => {
  const body = await readBody(event)
  const entryKey = body.entryKey

  if (!entryKey || typeof entryKey !== 'string') {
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

  await ownFoodRef.remove()

  return { success: true, key: entryKey }
})
