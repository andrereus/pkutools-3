import { getAdminDatabase } from '../../utils/firebase-admin'
import { DiaryEntrySchema, RestoreKeySchema } from '../../types/schemas'
import { format } from 'date-fns'
import { defineAuthedHandler } from '../../utils/handler'
import { validateBody } from '../../utils/validation'
import { checkPremiumStatus } from '../../utils/license'
import { storedNumberOrZero } from '../../utils/numeric'
import { creationOf, isUndoOfDeletion } from '../../utils/undo'
import { dayTotalEntry, sumOfKnown } from '../../../shared/utils/day-total'
import { z } from 'zod'

const MAX_ITEMS_PER_REQUEST = 100

// Either a single log entry or `{ items }`, several entries for the same day
// (a meal split into ingredients). A list is appended in one write, so the day
// never ends up holding only part of it. The other fields are not part of
// DiaryEntrySchema: they are about the day and the place in its log.
const DiaryFoodItemRequestSchema = z.preprocess(
  // A single entry is the same request with one item
  (body) => {
    if (body === null || typeof body !== 'object') return body
    const request = body as Record<string, unknown>
    if (Array.isArray(request.items)) return body
    const { date, logIndex, dayTotalName, incomplete, restoreKey } = request
    return { date, logIndex, dayTotalName, incomplete, restoreKey, items: [body] }
  },
  z.object({
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format')
      .optional(),
    // For undo-restore: the position the items had in the day's log. Without
    // it, or past the end of the log, they are appended.
    logIndex: z.number().int().nonnegative('Log index must be non-negative').optional(),
    // What the total of a day entered by hand is called once it joins the log,
    // in the user's language
    dayTotalName: z.string().min(1).max(200).default('Entered manually'),
    // For undo-restore of a day: whether it was flagged as incomplete, and the
    // key it had. Both only matter when the day is created again.
    incomplete: z.boolean().optional(),
    restoreKey: RestoreKeySchema,
    items: z
      .array(DiaryEntrySchema)
      .min(1, 'At least one food item is required')
      .max(MAX_ITEMS_PER_REQUEST, 'Too many food items')
  })
)

export default defineAuthedHandler(async ({ event, userId }) => {
  const {
    date: requestDate,
    logIndex,
    dayTotalName,
    incomplete,
    restoreKey,
    items
  } = await validateBody(event, DiaryFoodItemRequestSchema)

  // Timestamps are server-owned; client values are honored only so
  // undo-restore can keep the original creation time of a deleted item.
  const now = Date.now()
  const logEntriesData = items.map((item) => ({
    ...item,
    createdAt: item.createdAt ?? now,
    updatedAt: item.updatedAt ?? now
  }))

  const db = getAdminDatabase()
  const isPremium = await checkPremiumStatus(userId)

  // Push ids are unique and stable; timestamps are not. A restored item may
  // keep its original id as long as that id is not already present in the day
  // or earlier in the same request.
  const newItemId = () => db.ref(`/${userId}/pheDiary/logItemIds`).push().key!
  const withItemIds = (existingLog: Array<{ itemId?: string }> = []) => {
    const takenIds = new Set(existingLog.map((item) => item.itemId))
    return logEntriesData.map((logEntryData) => {
      const requestedId = logEntryData.itemId
      const itemId = requestedId && !takenIds.has(requestedId) ? requestedId : newItemId()
      takenIds.add(itemId)
      return { ...logEntryData, itemId }
    })
  }

  const date = requestDate || format(new Date(), 'yyyy-MM-dd')

  // Find existing entry for this date efficiently
  const querySnapshot = await db
    .ref(`/${userId}/pheDiary`)
    .orderByChild('date')
    .equalTo(date)
    .limitToFirst(1)
    .once('value')

  let existingEntryKey: string | null = null
  let existingEntryVal: unknown = null

  if (querySnapshot.exists()) {
    const data = querySnapshot.val()
    // exists() guarantees at least one child key
    existingEntryKey = Object.keys(data)[0]!
    existingEntryVal = data[existingEntryKey]
  }

  // Check diary entry limit for free users (only when creating new date entry)
  if (!isPremium && !existingEntryKey) {
    const diaryRef = db.ref(`/${userId}/pheDiary`)
    // Reject creation when a free user already has 14 entries
    const diarySnapshot = await diaryRef.limitToFirst(15).once('value')
    const entryCount = diarySnapshot.numChildren()

    if (entryCount >= 14 && !(await isUndoOfDeletion(userId, 'pheDiary', restoreKey))) {
      throw createError({
        statusCode: 403,
        message: 'Diary limit reached. Upgrade to premium for unlimited entries.',
        data: { code: 'limit-reached' }
      })
    }
  }

  if (existingEntryKey) {
    // TODO: Make full-day log updates concurrency-safe.
    // Update existing entry - add new log items
    interface DiaryEntry {
      date: string
      log?: Array<{ itemId?: string; phe: unknown; kcal?: unknown }>
      phe: number
      kcal?: number
      createdAt?: number
    }
    // Use the value we already fetched from the query
    const existingEntry = existingEntryVal as DiaryEntry
    const existingLog = existingEntry.log || []
    if (existingLog.length === 0) {
      const dayTotal = dayTotalEntry(existingEntry, dayTotalName)
      if (dayTotal) {
        existingLog.push({
          ...dayTotal,
          itemId: newItemId(),
          ...(existingEntry.createdAt !== undefined && { createdAt: existingEntry.createdAt }),
          updatedAt: now
        } as (typeof existingLog)[number])
      }
    }
    const logEntries = withItemIds(existingLog)
    const insertAt = Math.min(logIndex ?? existingLog.length, existingLog.length)
    const updatedLog = [
      ...existingLog.slice(0, insertAt),
      ...logEntries,
      ...existingLog.slice(insertAt)
    ]

    const totalPhe = updatedLog.reduce((sum: number, item) => sum + storedNumberOrZero(item.phe), 0)
    // null removes the field: a day without kcal has no kcal total
    const totalKcal = sumOfKnown(updatedLog.map((item) => item.kcal))

    await db.ref(`/${userId}/pheDiary/${existingEntryKey}`).update({
      log: updatedLog,
      phe: totalPhe,
      kcal: totalKcal,
      updatedAt: now
    })

    return {
      success: true,
      key: existingEntryKey,
      updated: true
    }
  } else {
    // Create new entry
    // TODO: Make date creation atomic.
    const logEntries = withItemIds()
    const totalPhe = logEntries.reduce((sum, item) => sum + storedNumberOrZero(item.phe), 0)
    const totalKcal = sumOfKnown(logEntries.map((item) => item.kcal))

    const newKey = db.ref(`/${userId}/pheDiary`).push().key!
    await db.ref(`/${userId}`).update(
      creationOf('pheDiary', newKey, {
        date,
        phe: totalPhe,
        kcal: totalKcal,
        log: logEntries,
        // Only a day flagged as incomplete has the field, as in the day update
        incomplete: incomplete ? true : null,
        // The day comes into existence with its first item, so it inherits that
        // item's createdAt — on undo-restore this recovers the original day
        // creation time (the first restored item is the oldest one).
        createdAt: logEntries[0]!.createdAt,
        updatedAt: now
      })
    )

    return {
      success: true,
      key: newKey,
      updated: false
    }
  }
})
