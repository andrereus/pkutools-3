import { getAdminDatabase } from '../../utils/firebase-admin'
import { defineAuthedHandler } from '../../utils/handler'
import { validateBody } from '../../utils/validation'
import { checkPremiumStatus } from '../../utils/license'
import { creationOf, isUndoOfDeletion } from '../../utils/undo'
import { CreateDaySchema } from '../../types/schemas'

export default defineAuthedHandler(async ({ event, userId }) => {
  const { date, phe, kcal, incomplete, restoreKey, createdAt, updatedAt } = await validateBody(
    event,
    CreateDaySchema
  )

  const db = getAdminDatabase()
  const isPremium = await checkPremiumStatus(userId)

  const diaryRef = db.ref(`/${userId}/pheDiary`)

  // Duplicate date check — uses the date index, so it's accurate regardless of
  // how many entries the user has (e.g. someone who downgraded from premium and
  // still has more than the free cap).
  const duplicateSnapshot = await diaryRef.orderByChild('date').equalTo(date).once('value')
  if (duplicateSnapshot.exists()) {
    throw createError({
      statusCode: 409,
      message: 'An entry with this date already exists. Please edit the existing entry instead.',
      data: { code: 'duplicate-date' }
    })
  }

  // Reject creation when a free user already has 14 entries
  if (!isPremium) {
    const diarySnapshot = await diaryRef.limitToFirst(15).once('value')
    if (
      diarySnapshot.numChildren() >= 14 &&
      !(await isUndoOfDeletion(userId, 'pheDiary', restoreKey))
    ) {
      throw createError({
        statusCode: 403,
        message: 'Diary limit reached. Upgrade to premium for unlimited entries.',
        data: { code: 'limit-reached' }
      })
    }
  }

  // Create a new day entry. Timestamps are server-owned; client values are
  // honored only so undo-restore can keep the original ones.
  const now = Date.now()
  const newKey = diaryRef.push().key!
  await db.ref(`/${userId}`).update(
    creationOf('pheDiary', newKey, {
      date,
      phe,
      // null leaves the field out: a day entered without kcal has none
      kcal: kcal ?? null,
      log: [], // Empty log array - this is a day entry, not a food item entry
      // Only a day flagged as incomplete has the field, as in the day update
      incomplete: incomplete ? true : null,
      createdAt: createdAt ?? now,
      updatedAt: updatedAt ?? now
    })
  )

  return {
    success: true,
    key: newKey
  }
})
