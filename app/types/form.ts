import type { AddedFrom, FoodNutrients, FoodSource } from '../composables/useApi'

// What a number field holds: a number, '' once cleared, or a stored reference
// as text (see StoredReference in the store).
export type FieldValue = number | string | null

// Nutrients while they are edited: protein is a number field.
export type EditedNutrients = Omit<FoodNutrients, 'protein'> & { protein?: FieldValue }

// A diary entry in its edit dialog. Phe and kcal are results the dialog
// calculates; the number fields hold what their inputs send.
export interface EditedDiaryEntry {
  itemId?: string
  name: string
  emoji?: string | null
  icon?: string | null
  pheReference?: FieldValue
  kcalReference?: FieldValue
  weight: FieldValue
  phe: number | null
  // Entries from older app versions have no kcal.
  kcal?: number | null
  note?: string | null
  nutrients?: EditedNutrients | null
  factor?: number | null
  source?: FoodSource | null
  sourceId?: string | null
  addedFrom?: AddedFrom | null
  materiallyEdited?: boolean
  createdAt?: number
  updatedAt?: number
}
