import { getAdminDatabase } from '../../utils/firebase-admin'
import { defineAuthedHandler } from '../../utils/handler'
import { validateBody } from '../../utils/validation'
import { SettingsUpdateSchema } from '../../types/schemas'
import { storedNumberOrZero } from '../../utils/numeric'
import { convertBloodValue } from '../../../shared/utils/blood-units'

interface LabValueNumbers {
  phe?: unknown
  tyrosine?: unknown
}

export default defineAuthedHandler(async ({ event, userId }) => {
  const settings = await validateBody(event, SettingsUpdateSchema)

  const db = getAdminDatabase()
  const settingsRef = db.ref(`/${userId}/settings`)

  // Only update the fields that were provided
  // Use nullish coalescing to preserve null values (null is different from undefined)
  const updateData: Record<string, unknown> = {}
  if (settings.maxPhe !== undefined) {
    updateData.maxPhe = settings.maxPhe ?? null
  }
  if (settings.maxKcal !== undefined) {
    updateData.maxKcal = settings.maxKcal ?? null
  }
  if (settings.bloodPheMin !== undefined) {
    updateData.bloodPheMin = settings.bloodPheMin ?? null
  }
  if (settings.bloodPheMax !== undefined) {
    updateData.bloodPheMax = settings.bloodPheMax ?? null
  }
  if (settings.bloodTyrMin !== undefined) {
    updateData.bloodTyrMin = settings.bloodTyrMin ?? null
  }
  if (settings.bloodTyrMax !== undefined) {
    updateData.bloodTyrMax = settings.bloodTyrMax ?? null
  }
  if (settings.labUnit !== undefined) {
    updateData.labUnit = settings.labUnit
  }
  if (settings.progressStyle !== undefined) {
    updateData.progressStyle = settings.progressStyle
  }
  if (settings.preferredTool !== undefined) {
    updateData.preferredTool = settings.preferredTool
  }
  if (settings.license !== undefined) {
    updateData.license = settings.license ?? null
  }

  if (settings.convertBloodValues && settings.labUnit !== undefined) {
    const storedUnit = (await db.ref(`/${userId}/settings/labUnit`).once('value')).val() ?? 'mgdl'
    // A repeated request finds the unit already changed and converts nothing
    if (storedUnit !== settings.labUnit) {
      const labValues = (await db.ref(`/${userId}/labValues`).once('value')).val() ?? {}
      // One write for the unit and every value, so they always belong together
      const updates: Record<string, unknown> = {}
      for (const [field, value] of Object.entries(updateData)) updates[`settings/${field}`] = value
      for (const [key, entry] of Object.entries(labValues as Record<string, LabValueNumbers>)) {
        for (const substance of ['phe', 'tyrosine'] as const) {
          const value = storedNumberOrZero(entry[substance])
          if (value > 0) {
            updates[`labValues/${key}/${substance}`] = convertBloodValue(
              value,
              substance,
              settings.labUnit
            )
          }
        }
      }
      await db.ref(`/${userId}`).update(updates)
      return { success: true }
    }
  }

  await settingsRef.update(updateData)

  return { success: true }
})
