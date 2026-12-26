import { getAdminDatabase } from '../../../utils/firebase-admin'
import { defineAuthedHandler } from '../../../utils/handler'
import { validateBody } from '../../../utils/validation'
import { DeleteFoodItemSchema } from '../../../types/schemas'
import { resolveDiaryItemIndex } from '../../../utils/diary-item'
import { storedNumberOrZero } from '../../../utils/numeric'
import { deletionOf } from '../../../utils/undo'
import { sumOfKnown } from '../../../../shared/utils/day-total'

export default defineAuthedHandler(async ({ event, userId }) => {
  const key = getRouterParam(event, 'key')

  if (!key) {
    throw createError({
      statusCode: 400,
      message: 'Day entry key is required'
    })
  }

  const { itemId, logIndex } = await validateBody(event, DeleteFoodItemSchema)

  const db = getAdminDatabase()
  const diaryEntryRef = db.ref(`/${userId}/pheDiary/${key}`)
  const diaryEntrySnapshot = await diaryEntryRef.once('value')
  const existingDiaryEntry = diaryEntrySnapshot.val() as {
    log?: Array<{ itemId?: string; phe?: unknown; kcal?: unknown }>
  } | null

  if (!existingDiaryEntry) {
    throw createError({
      statusCode: 404,
      message: 'Diary entry not found'
    })
  }

  const currentLog = existingDiaryEntry.log || []
  const resolvedLogIndex = resolveDiaryItemIndex(currentLog, { itemId, logIndex })

  // Remove the log item
  currentLog.splice(resolvedLogIndex, 1)

  // A day comes into existence with its first food, so it goes with its last
  // one. Kept, it would be a day of 0 mg Phe that nobody logged.
  if (currentLog.length === 0) {
    await db.ref(`/${userId}`).update(deletionOf('pheDiary', key))
    return { success: true, key: key, deletedLogIndex: resolvedLogIndex }
  }

  // Recalculate totals
  const totalPhe = currentLog.reduce((sum: number, item) => sum + storedNumberOrZero(item.phe), 0)
  // null removes the field: a day without kcal has no kcal total
  const totalKcal = sumOfKnown(currentLog.map((item) => item.kcal))

  await diaryEntryRef.update({
    log: currentLog,
    phe: totalPhe,
    kcal: totalKcal,
    updatedAt: Date.now()
  })

  return { success: true, key: key, deletedLogIndex: resolvedLogIndex }
})
