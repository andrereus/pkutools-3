import { getAdminDatabase } from '../../utils/firebase-admin'
import { CreateOwnFoodSchema } from '../../types/schemas'
import { defineAuthedHandler } from '../../utils/handler'
import { validateBody } from '../../utils/validation'
import { checkPremiumStatus } from '../../utils/license'
import { storedNumberEquals } from '../../utils/numeric'
import { creationOf, isUndoOfDeletion } from '../../utils/undo'
import { normalizeFoodName } from '../../../shared/utils/material-food'

export default defineAuthedHandler(async ({ event, userId }) => {
  const { restoreKey, ...foodData } = await validateBody(event, CreateOwnFoodSchema)

  const db = getAdminDatabase()
  const isPremium = await checkPremiumStatus(userId)
  const ownFoodRef = db.ref(`/${userId}/ownFood`)

  const ownFoodSnapshot = await ownFoodRef.once('value')
  const existingFoods = ownFoodSnapshot.val() as Record<
    string,
    {
      name: string
      phe: number
      source?: string | null
      sourceId?: string | null
    }
  > | null

  // Scanning the same product twice is a normal thing to do — the second scan
  // is the same food, not a new one. Where the source identifies the product
  // (a barcode), that is answered here rather than by a 409 the user has to
  // interpret: the existing entry is reported back untouched, and the caller
  // logs the diary entry it was really after. Values that moved on since (Open
  // Food Facts is edited by its users) are deliberately not written over the
  // entry the user already has — editing it is theirs to do.
  if (existingFoods && foodData.source && foodData.sourceId) {
    const existing = Object.entries(existingFoods).find(
      ([, food]) => food.source === foodData.source && food.sourceId === foodData.sourceId
    )
    if (existing) {
      return {
        success: true,
        key: existing[0],
        alreadyExists: true
      }
    }
  }

  // Duplicate = same name (case-insensitive) AND exact same phe value
  if (existingFoods) {
    const normalizedName = normalizeFoodName(foodData.name)
    const isDuplicate = Object.values(existingFoods).some(
      (food) =>
        normalizeFoodName(food.name) === normalizedName &&
        storedNumberEquals(food.phe, foodData.phe)
    )
    if (isDuplicate) {
      throw createError({
        statusCode: 409,
        message: 'A similar food already exists in your own foods',
        data: { code: 'duplicate-own-food' }
      })
    }
  }

  if (
    !isPremium &&
    existingFoods &&
    Object.keys(existingFoods).length >= 50 &&
    !(await isUndoOfDeletion(userId, 'ownFood', restoreKey))
  ) {
    throw createError({
      statusCode: 403,
      message: 'Own food limit reached. Upgrade to premium for unlimited entries.',
      data: { code: 'limit-reached' }
    })
  }

  // Timestamps are server-owned; client values are honored only so undo-restore
  // can keep the original ones.
  const now = Date.now()
  const newKey = ownFoodRef.push().key!
  await db.ref(`/${userId}`).update(
    creationOf('ownFood', newKey, {
      ...foodData,
      createdAt: foodData.createdAt ?? now,
      updatedAt: foodData.updatedAt ?? now
    })
  )

  return {
    success: true,
    key: newKey
  }
})
