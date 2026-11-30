import { getAdminDatabase } from '../../utils/firebase-admin'
import { OwnFoodUpdateSchema } from '../../types/schemas'
import { defineAuthedHandler } from '../../utils/handler'
import { validateBody } from '../../utils/validation'
import { storedNumberEquals } from '../../utils/numeric'
import { hasMaterialFoodChange, normalizeFoodName } from '../../../shared/utils/material-food'

export default defineAuthedHandler(async ({ event, userId }) => {
  const { entryKey, data } = await validateBody(event, OwnFoodUpdateSchema)
  const now = Date.now()

  const db = getAdminDatabase()
  const ownFoodRef = db.ref(`/${userId}/ownFood/${entryKey}`)
  const ownFoodSnapshot = await ownFoodRef.once('value')
  const ownFood = ownFoodSnapshot.val()

  if (!ownFood) {
    throw createError({
      statusCode: 404,
      message: 'Own food entry not found'
    })
  }

  // Only name and Phe changes can introduce a duplicate. Keep unrelated edits
  // independent of duplicate validation.
  const normalizedName = normalizeFoodName(data.name)
  const identityChanged =
    normalizeFoodName(ownFood.name) !== normalizedName || !storedNumberEquals(ownFood.phe, data.phe)

  if (identityChanged) {
    const allOwnFoodSnapshot = await db.ref(`/${userId}/ownFood`).once('value')
    const allOwnFood = (allOwnFoodSnapshot.val() || {}) as Record<
      string,
      { name: string; phe: number | string }
    >
    // The entry being edited is not its own duplicate
    const isOwnDuplicate = Object.entries(allOwnFood).some(
      ([key, food]) =>
        key !== entryKey &&
        normalizeFoodName(food.name) === normalizedName &&
        storedNumberEquals(food.phe, data.phe)
    )
    if (isOwnDuplicate) {
      throw createError({
        statusCode: 409,
        message: 'A similar food already exists in your own foods',
        data: { code: 'duplicate-own-food' }
      })
    }
  }

  // Source fields are immutable; omitted conversion fields retain stored values.
  const nutrients = data.nutrients !== undefined ? data.nutrients : (ownFood.nutrients ?? null)
  const factor = data.factor !== undefined ? data.factor : (ownFood.factor ?? null)
  const materialChange = hasMaterialFoodChange(ownFood, { ...data, nutrients, factor })
  const materiallyEdited = ownFood.materiallyEdited === true || materialChange
  const provenance = {
    source: (ownFood.source ?? null) as string | null,
    sourceId: (ownFood.sourceId ?? null) as string | null,
    factor: factor as number | null,
    nutrients: nutrients as Record<string, unknown> | null,
    ...(materiallyEdited && { materiallyEdited: true })
  }

  // Field by field, so the update keeps merge semantics: the edit form sends no
  // provenance, and what it leaves out has to stay on the record. The stored
  // createdAt wins over anything the client sent, and a legacy entry stays
  // without one.
  const ownFoodUpdate: Record<string, unknown> = {
    ...data,
    ...provenance,
    ...(ownFood.createdAt != null && { createdAt: ownFood.createdAt }),
    updatedAt: now
  }
  const writes: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(ownFoodUpdate)) {
    // An absent optional field is not a field to clear
    if (value !== undefined) writes[`${userId}/ownFood/${entryKey}/${field}`] = value
  }

  await db.ref().update(writes)

  return {
    success: true,
    key: entryKey
  }
})
