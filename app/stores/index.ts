import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  sendPasswordResetEmail,
  updateProfile,
  type User as FirebaseUser
} from 'firebase/auth'
import {
  getDatabase,
  ref,
  onValue,
  type DatabaseReference,
  type Unsubscribe
} from 'firebase/database'
import { defineStore } from 'pinia'
import type { AddedFrom, FoodNutrients, FoodSource } from '../composables/useApi'

// Log entries saved by older app versions can hold their Phe per 100 g as text,
// like "150". Read it through the helpers in utils/nutrition.ts, never with `+`.
type StoredReference = number | string

// Every list item carries its database key, added when the list is loaded.
export type Listed<T> = T & { '.key': string }

export interface User {
  id: string
  name: string | null
  email: string | null
  photoUrl: string | null
}

export interface DiaryEntry {
  itemId?: string
  name: string
  emoji?: string | null
  icon?: string | null
  pheReference?: StoredReference | null
  kcalReference?: number | null
  weight: number
  phe: number
  // Optional: an entry without kcal has none, never 0.
  kcal?: number | null
  note?: string | null
  nutrients?: FoodNutrients | null
  factor?: number | null
  source?: FoodSource | null
  sourceId?: string | null
  materiallyEdited?: boolean
  addedFrom?: AddedFrom | null
  createdAt?: number
  updatedAt?: number
}

export interface DiaryDay {
  date: string
  phe: number
  // The sum of the entries' kcal; a day whose entries have none has no kcal.
  kcal?: number
  log?: DiaryEntry[]
  // Not every food was logged, so the day stays out of the chart and stats.
  incomplete?: boolean
  createdAt?: number
  updatedAt?: number
}

export interface LabValue {
  date: string
  phe?: number | null
  tyrosine?: number | null
  note?: string | null
  createdAt?: number
  updatedAt?: number
}

export interface OwnFood {
  name: string
  emoji?: string | null
  icon?: string | null
  phe: number
  // Optional: a food without kcal has none, never 0.
  kcal?: number
  note?: string | null
  nutrients?: FoodNutrients | null
  factor?: number | null
  source?: FoodSource | null
  sourceId?: string | null
  materiallyEdited?: boolean
  createdAt?: number
  updatedAt?: number
}

export interface ConsentChange {
  action: 'given' | 'revoked'
  date: string
}

export interface Settings {
  maxPhe: number | null
  maxKcal: number | null
  bloodPheMin: number | null
  bloodPheMax: number | null
  bloodTyrMin: number | null
  bloodTyrMax: number | null
  labUnit: 'mgdl' | 'umoll'
  progressStyle: 'bars' | 'circles' | 'totals'
  preferredTool: 'food-search' | 'barcode-scanner' | 'ai-calculator' | 'phe-calculator'
  license: string | null
  healthDataConsent: boolean
  healthDataConsentDate: string | null
  healthDataConsentHistory: ConsentChange[]
  emailConsent: boolean
  emailConsentDate: string | null
  emailConsentHistory: ConsentChange[]
  gettingStartedCompleted: boolean
  estimationCount: number
  estimationDate: string | null
}

interface State {
  user: User | null
  pheDiary: Listed<DiaryDay>[]
  labValues: Listed<LabValue>[]
  ownFood: Listed<OwnFood>[]
  settings: Settings
  settingsLoaded: boolean
  authChecked: boolean
  pheDiaryLoaded: boolean
  labValuesLoaded: boolean
  ownFoodLoaded: boolean
  userDataFailed: boolean
  readState: {
    loaded: boolean
    news: { lastReadAt: number | null; lastSeenRevision: number | null }
  }
  unsubscribeFunctions: Record<string, Unsubscribe>
}

const defaultSettings: Settings = {
  maxPhe: null,
  maxKcal: null,
  bloodPheMin: null,
  bloodPheMax: null,
  bloodTyrMin: null,
  bloodTyrMax: null,
  labUnit: 'mgdl',
  progressStyle: 'bars',
  preferredTool: 'food-search',
  license: null,
  healthDataConsent: false,
  healthDataConsentDate: null,
  healthDataConsentHistory: [],
  emailConsent: false,
  emailConsentDate: null,
  emailConsentHistory: [],
  gettingStartedCompleted: false,
  estimationCount: 0,
  estimationDate: null
}

export const useStore = defineStore('main', {
  state: (): State => ({
    user: null,
    pheDiary: [],
    labValues: [],
    ownFood: [],
    settings: { ...defaultSettings },
    // False until a settings snapshot has come back from Firebase. Anything
    // that branches on settings (onboarding checks, post-sign-in routing) must
    // wait for this, otherwise it decides against the local defaults.
    settingsLoaded: false,
    // False until Firebase has reported the restored sign-in state once. Until
    // then user is null for signed-in users too, so views that differ by
    // sign-in state wait for this instead of showing the signed-out version.
    authChecked: false,
    // False until the first snapshot of each list, so an empty list can be told
    // apart from one that hasn't loaded yet.
    pheDiaryLoaded: false,
    labValuesLoaded: false,
    ownFoodLoaded: false,
    // True once the user data listeners couldn't be set up or one was refused.
    // Views stop waiting then and show what they have; the loaded flags stay
    // false, so nothing that checks settingsLoaded decides against the local
    // defaults.
    userDataFailed: false,
    // What the account has seen: `news` is its last News visit and newest app
    // update seen, for the unread dots and the bell.
    readState: {
      loaded: false,
      news: { lastReadAt: null, lastSeenRevision: null }
    },
    unsubscribeFunctions: {}
  }),
  actions: {
    async signInGoogle() {
      const auth = getAuth()
      const result = await signInWithPopup(auth, new GoogleAuthProvider())
      this.user = {
        id: result.user.uid,
        name: result.user.displayName,
        email: result.user.email,
        photoUrl: result.user.photoURL
      }
      this.initRef()
    },
    async registerWithEmail(email: string, password: string, name: string | null) {
      const auth = getAuth()
      auth.useDeviceLanguage()
      const result = await createUserWithEmailAndPassword(auth, email, password)
      await updateProfile(result.user, {
        displayName: name
      })
      this.user = {
        id: result.user.uid,
        name: result.user.displayName,
        email: result.user.email,
        photoUrl: result.user.photoURL
      }
      this.initRef()
    },
    async signInWithEmail(email: string, password: string) {
      const auth = getAuth()
      auth.useDeviceLanguage()
      const result = await signInWithEmailAndPassword(auth, email, password)
      this.user = {
        id: result.user.uid,
        name: result.user.displayName,
        email: result.user.email,
        photoUrl: result.user.photoURL
      }
      this.initRef()
    },
    autoSignIn(user: FirebaseUser) {
      this.user = {
        id: user.uid,
        name: user.displayName,
        email: user.email,
        photoUrl: user.photoURL
      }
      // Onboarding is checked in the layout, once the settings have loaded
    },
    checkAuthState() {
      const auth = getAuth()
      onAuthStateChanged(auth, (user) => {
        if (user) {
          this.autoSignIn(user)
          try {
            this.initRef()
          } catch (error) {
            console.error('Failed to load user data:', error)
            this.userDataFailed = true
          }
        } else {
          this.unsubscribeAll()
          this.user = null
          this.resetUserData()
        }
        this.authChecked = true
      })
    },
    async signOut() {
      const auth = getAuth()
      try {
        await signOut(auth)
        this.unsubscribeAll()
        this.user = null
        this.resetUserData()
      } catch (error) {
        console.error(error)
      }
    },
    async resetPassword(email: string) {
      const auth = getAuth()
      auth.useDeviceLanguage()
      await sendPasswordResetEmail(auth, email)
    },
    initRef() {
      // Tear down any existing listeners before re-binding. initRef is called
      // both by the sign-in actions and by the onAuthStateChanged handler, so
      // without this every login would register a second set of listeners and
      // orphan the first (leak + duplicate state writes).
      this.unsubscribeAll()
      // Drop the previous account's data before binding the new listeners, so
      // nothing of theirs is readable in the window before the first snapshot.
      this.resetUserData()

      const db = getDatabase()
      const userId = this.user!.id
      const initialState = {
        pheDiary: [],
        labValues: [],
        ownFood: [],
        settings: { ...defaultSettings }
      }

      // Database values arrive unchecked, as Firebase delivers them, so they
      // are written into the store without type checks here.
      const state = this as unknown as Record<string, unknown>

      const bindRef = (key: keyof typeof initialState, dbRef: DatabaseReference) => {
        const unsubscribe = onValue(
          dbRef,
          (snapshot) => {
            const data = snapshot.val()
            const isInitiallyArray = Array.isArray(initialState[key])

            if (data && typeof data === 'object') {
              if (isInitiallyArray) {
                state[key] = Object.entries(data).map(([key, value]) => ({
                  ...(value as object),
                  '.key': key
                }))
              } else if (key === 'settings') {
                state[key] = { ...defaultSettings, ...data }
              } else {
                state[key] = data
              }
            } else {
              if (isInitiallyArray) {
                state[key] = []
              } else if (key === 'settings') {
                state[key] = { ...defaultSettings }
              } else {
                state[key] = {}
              }
            }

            state[`${key}Loaded`] = true
          },
          (error) => {
            console.error(`Failed to load ${key}:`, error)
            this.userDataFailed = true
          }
        )
        this.unsubscribeFunctions[key] = unsubscribe
      }

      bindRef('pheDiary', ref(db, `${userId}/pheDiary`))
      bindRef('labValues', ref(db, `${userId}/labValues`))
      bindRef('ownFood', ref(db, `${userId}/ownFood`))
      bindRef('settings', ref(db, `${userId}/settings`))

      const marker = (value: unknown) =>
        typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
      this.unsubscribeFunctions['readState'] = onValue(
        ref(db, `${userId}/readState/news`),
        (snapshot) => {
          const data = snapshot.val()
          this.readState = {
            loaded: true,
            news: {
              lastReadAt: marker(data?.lastReadAt),
              lastSeenRevision: marker(data?.lastSeenRevision)
            }
          }
        },
        () => {
          // The browser's News marker stands in, as for a signed-out visitor.
          this.readState = { ...this.readState, loaded: true }
        }
      )
    },
    resetUserData() {
      this.pheDiary = []
      this.labValues = []
      this.ownFood = []
      this.readState = {
        loaded: false,
        news: { lastReadAt: null, lastSeenRevision: null }
      }
      this.settings = { ...defaultSettings }
      this.settingsLoaded = false
      this.pheDiaryLoaded = false
      this.labValuesLoaded = false
      this.ownFoodLoaded = false
      this.userDataFailed = false
    },
    unsubscribeAll() {
      Object.values(this.unsubscribeFunctions).forEach((unsubscribe) => {
        if (typeof unsubscribe === 'function') {
          unsubscribe()
        }
      })
      this.unsubscribeFunctions = {}
    }
  }
})
