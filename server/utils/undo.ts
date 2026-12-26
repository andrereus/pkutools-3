import { getAdminDatabase } from './firebase-admin'

// Undoing a deletion creates the entry again, where the free limits apply. An
// account can hold more entries than its limit (Premium has ended), and undo
// has to work there too. So a deletion leaves a marker with the key it removed,
// and a restore that names this key passes the limit. Every new entry clears
// the marker, so each deletion makes room for one entry.

export type UndoList = 'pheDiary' | 'labValues' | 'ownFood'

// Well past the few seconds the undo button shows
const UNDO_WINDOW = 5 * 60 * 1000

// The changes that delete an entry, for an update at the account's root
export const deletionOf = (list: UndoList, key: string) => ({
  [`${list}/${key}`]: null,
  [`undo/${list}`]: { key, deletedAt: Date.now() }
})

// The changes that create an entry, for an update at the account's root
export const creationOf = (list: UndoList, key: string, entry: object) => ({
  [`${list}/${key}`]: entry,
  [`undo/${list}`]: null
})

export const isUndoOfDeletion = async (
  userId: string,
  list: UndoList,
  restoreKey: string | undefined
): Promise<boolean> => {
  if (!restoreKey) return false
  const snapshot = await getAdminDatabase().ref(`/${userId}/undo/${list}`).once('value')
  const marker = snapshot.val() as { key?: string; deletedAt?: number } | null
  return marker?.key === restoreKey && Date.now() - (marker.deletedAt ?? 0) < UNDO_WINDOW
}
