import { getAdminDatabase } from '../../utils/firebase-admin'
import { defineAuthedHandler } from '../../utils/handler'
import { formatValidationError } from '../../utils/validation'
import { ResetSchema } from '../../types/schemas'

export default defineAuthedHandler(async ({ event, userId }) => {
  const body = await readBody(event)
  const validation = ResetSchema.safeParse(body.type)

  if (!validation.success) {
    formatValidationError(validation.error)
  }

  const db = getAdminDatabase()
  const resetType = validation.data

  switch (resetType) {
    case 'diary': {
      const dataRef = db.ref(`/${userId}/pheDiary`)
      await dataRef.remove()
      break
    }
    case 'labValues': {
      const dataRef = db.ref(`/${userId}/labValues`)
      await dataRef.remove()
      break
    }
    case 'ownFood': {
      const dataRef = db.ref(`/${userId}/ownFood`)
      await dataRef.remove()
      break
    }
    default:
      throw createError({
        statusCode: 400,
        message: 'Invalid reset type'
      })
  }

  return { success: true, type: resetType }
})
