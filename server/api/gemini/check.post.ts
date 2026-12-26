import { getAdminDatabase } from '../../utils/firebase-admin'
import { ServerValue } from 'firebase-admin/database'
import { defineAuthedHandler } from '../../utils/handler'
import { licenseFlags } from '../../utils/license'

// Daily estimate limits per tier
const BASE_DAILY_ESTIMATE_LIMIT = 25
const PREMIUM_AI_DAILY_ESTIMATE_LIMIT = 100
const FREE_USER_DAILY_ESTIMATE_LIMIT = 3

export default defineAuthedHandler(async ({ userId }) => {
  // Read user settings from Firebase
  const db = getAdminDatabase()
  const settingsRef = db.ref(`/${userId}/settings`)
  const settingsSnapshot = await settingsRef.once('value')
  const settings = settingsSnapshot.val() || {}

  // Derive entitlement from the settings we just read — no extra DB reads
  const { premium: isPremium, premiumAI: isPremiumAI } = licenseFlags(settings.license)

  // Daily limit depends on the user's tier
  let dailyLimit: number
  if (!isPremium) {
    dailyLimit = FREE_USER_DAILY_ESTIMATE_LIMIT
  } else if (isPremiumAI) {
    dailyLimit = PREMIUM_AI_DAILY_ESTIMATE_LIMIT
  } else {
    dailyLimit = BASE_DAILY_ESTIMATE_LIMIT
  }

  // Get current estimation count for today. The day is UTC, as in the AI
  // Calculator, which shows how many estimates remain.
  const today = new Date().toISOString().slice(0, 10)
  const estimateDate = settings.estimationDate
  const currentCount = estimateDate === today ? settings.estimationCount || 0 : 0

  // Check if user can make another estimate
  const allowed = currentCount + 1 <= dailyLimit
  const remaining = Math.max(0, dailyLimit - currentCount)

  // TODO: Make quota enforcement atomic.
  if (allowed) {
    if (estimateDate === today) {
      // The counter update itself is atomic.
      await settingsRef.update({ estimationCount: ServerValue.increment(1) })
    } else {
      // Start the counter for the new day.
      await settingsRef.update({
        estimationCount: 1,
        estimationDate: today
      })
    }
  }

  return {
    allowed,
    remaining,
    dailyLimit,
    resetAt: today // The date this count belongs to; the allowance resets on the next one
  }
})
