import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

let adminDb = null
let adminAuth = null

export async function initFirebaseAdmin() {
  const serviceAccountPath = path.resolve(__dirname, '../serviceAccountKey.json')
  const envJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON

  if (!fs.existsSync(serviceAccountPath) && !envJson) {
    return { adminDb: null, adminAuth: null }
  }

  try {
    const adminModule = await import('firebase-admin')
    const admin = adminModule.default || adminModule
    const serviceAccount = envJson
      ? JSON.parse(envJson)
      : JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'))

    if (!admin.apps?.length) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      })
    }
    adminDb = admin.firestore()
    adminAuth = admin.auth()
    console.log('[TechGrid Express] Firebase Admin SDK connected.')
  } catch (err) {
    console.warn('[TechGrid Express] Firebase Admin SDK skipped:', err.message)
  }

  return { adminDb, adminAuth }
}

export function getAdminDb() {
  return adminDb
}

export function getAdminAuth() {
  return adminAuth
}

// Server-side Firebase Identity Toolkit REST verification for existing Firebase Auth accounts
export async function verifyFirebasePassword(email, password) {
  const apiKey = process.env.FIREBASE_API_KEY
  if (!apiKey) return null
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      }
    )
    if (!resp.ok) return null
    const data = await resp.json()
    return {
      uid: data.localId,
      email: data.email,
      displayName: data.displayName || '',
    }
  } catch {
    return null
  }
}

export async function createFirebaseAccount(email, password, displayName = '') {
  const apiKey = process.env.FIREBASE_API_KEY
  if (!apiKey) return null
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      }
    )
    if (!resp.ok) return null
    const data = await resp.json()
    if (displayName && data.idToken) {
      await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:update?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: data.idToken, displayName, returnSecureToken: false }),
      }).catch(() => {})
    }
    return { uid: data.localId, email: data.email }
  } catch {
    return null
  }
}
