import crypto from 'node:crypto'
import { dbStore } from '../db/store.js'
import { createFirebaseAccount, verifyFirebasePassword } from '../config/firebaseAdmin.js'
import { AppError, asyncHandler } from '../middleware/errorHandler.js'
import {
  REFRESH_COOKIE_NAME,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
} from '../utils/jwt.js'
import { hashPassword, verifyPassword, isAdminEmail, sanitizeUser } from '../utils/helpers.js'

function issueAuthSession(res, safeUser) {
  const accessToken = signAccessToken(safeUser)
  const { token: refreshToken, jti } = signRefreshToken(safeUser)

  dbStore.saveRefreshToken({
    jti,
    uid: safeUser.uid,
    createdAt: new Date().toISOString(),
  })

  setRefreshCookie(res, refreshToken)
  return { accessToken, refreshToken }
}

export const register = asyncHandler(async (req, res) => {
  const { name = '', email = '', password = '', phone = '', city = 'Karachi' } = req.body || {}
  const cleanEmail = String(email).trim().toLowerCase()
  const cleanName = String(name).trim()

  if (!cleanName || cleanName.length < 2) {
    throw new AppError('Please enter your full name (at least 2 characters).', 400, 'VALIDATION_ERROR')
  }
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new AppError('Please enter a valid email address.', 400, 'VALIDATION_ERROR')
  }
  if (!password || String(password).length < 6) {
    throw new AppError('Password must be at least 6 characters long.', 400, 'VALIDATION_ERROR')
  }

  const existing = dbStore.findUserByEmail(cleanEmail)
  if (existing) {
    throw new AppError('An account with this email already exists. Please sign in.', 409, 'EMAIL_EXISTS')
  }

  // Optional sync to Firebase Auth so credentials stay unified
  const fbCreated = await createFirebaseAccount(cleanEmail, password, cleanName)
  const uid = fbCreated?.uid || `tg-u-${crypto.randomBytes(8).toString('hex')}`
  const now = new Date().toISOString()

  const passwordHash = await hashPassword(password)
  const userRecord = {
    uid,
    displayName: cleanName,
    email: cleanEmail,
    phone: String(phone || '').trim(),
    city: String(city || 'Karachi').trim(),
    role: isAdminEmail(cleanEmail) ? 'admin' : 'customer',
    status: 'active',
    passwordHash,
    createdAt: now,
    lastLoginAt: now,
  }

  await dbStore.upsertUser(userRecord)
  const safeUser = sanitizeUser(userRecord)
  const { accessToken } = issueAuthSession(res, safeUser)

  res.status(201).json({
    success: true,
    token: accessToken,
    accessToken,
    user: safeUser,
  })
})

export const login = asyncHandler(async (req, res) => {
  const { email = '', password = '' } = req.body || {}
  const cleanEmail = String(email).trim().toLowerCase()

  if (!cleanEmail || !password) {
    throw new AppError('Email and password are required.', 400, 'VALIDATION_ERROR')
  }

  let userRecord = dbStore.findUserByEmail(cleanEmail)
  let authenticated = false
  let needsBcryptUpgrade = false

  if (userRecord?.passwordHash) {
    authenticated = await verifyPassword(password, userRecord.passwordHash)
    if (authenticated && !userRecord.passwordHash.startsWith('$2')) {
      needsBcryptUpgrade = true
    }
  }

  // Fallback for accounts originally created directly in Firebase Auth
  if (!authenticated) {
    const fbUser = await verifyFirebasePassword(cleanEmail, password)
    if (fbUser) {
      authenticated = true
      needsBcryptUpgrade = true
      const now = new Date().toISOString()
      userRecord = {
        uid: userRecord?.uid || fbUser.uid,
        displayName: userRecord?.displayName || fbUser.displayName || cleanEmail.split('@')[0],
        email: cleanEmail,
        phone: userRecord?.phone || '',
        city: userRecord?.city || 'Karachi',
        role: isAdminEmail(cleanEmail) ? 'admin' : userRecord?.role || 'customer',
        status: userRecord?.status || 'active',
        createdAt: userRecord?.createdAt || now,
        lastLoginAt: now,
      }
    }
  }

  if (!authenticated || !userRecord) {
    throw new AppError('Invalid email or password. Please check your credentials.', 401, 'INVALID_CREDENTIALS')
  }

  if (userRecord.status === 'blocked') {
    throw new AppError(
      'This account has been suspended. Please contact TechGrid support.',
      403,
      'ACCOUNT_SUSPENDED'
    )
  }

  const nextHash = needsBcryptUpgrade ? await hashPassword(password) : userRecord.passwordHash
  const updated = await dbStore.upsertUser({
    ...userRecord,
    passwordHash: nextHash,
    role: isAdminEmail(cleanEmail) ? 'admin' : userRecord.role || 'customer',
    lastLoginAt: new Date().toISOString(),
  })

  const safeUser = sanitizeUser(updated)
  const { accessToken } = issueAuthSession(res, safeUser)

  res.json({
    success: true,
    token: accessToken,
    accessToken,
    user: safeUser,
  })
})

export const refreshSession = asyncHandler(async (req, res) => {
  const incomingToken = req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken
  if (!incomingToken) {
    return res.status(200).json({
      success: true,
      authenticated: false,
      token: null,
      accessToken: null,
      user: null,
    })
  }

  let decoded
  try {
    decoded = verifyRefreshToken(incomingToken)
  } catch {
    clearRefreshCookie(res)
    throw new AppError('Refresh token expired or invalid. Please sign in again.', 401, 'INVALID_REFRESH_TOKEN')
  }

  const stored = dbStore.findRefreshToken(decoded.jti)
  if (!stored) {
    clearRefreshCookie(res)
    throw new AppError('Session has been revoked. Please sign in again.', 401, 'TOKEN_REVOKED')
  }

  const userRecord = dbStore.findUserByUid(decoded.uid || decoded.sub)
  if (!userRecord || userRecord.status === 'blocked') {
    dbStore.revokeRefreshToken(decoded.jti)
    clearRefreshCookie(res)
    throw new AppError('Account unavailable. Please sign in again.', 403, 'ACCOUNT_UNAVAILABLE')
  }

  // Rotate refresh token (revoke old jti, issue fresh access + refresh pair)
  dbStore.revokeRefreshToken(decoded.jti)
  const role = isAdminEmail(userRecord.email) ? 'admin' : userRecord.role || 'customer'
  const safeUser = sanitizeUser({ ...userRecord, role })
  const { accessToken } = issueAuthSession(res, safeUser)

  res.json({
    success: true,
    token: accessToken,
    accessToken,
    user: safeUser,
  })
})

export const logout = asyncHandler(async (req, res) => {
  const incomingToken = req.cookies?.[REFRESH_COOKIE_NAME]
  if (incomingToken) {
    try {
      const decoded = verifyRefreshToken(incomingToken)
      if (decoded?.jti) dbStore.revokeRefreshToken(decoded.jti)
    } catch {
      // ignore invalid cookie on logout
    }
  }
  clearRefreshCookie(res)
  res.json({ success: true, ok: true, message: 'Signed out cleanly.' })
})

export const getMe = asyncHandler(async (req, res) => {
  res.json({ success: true, user: req.user })
})

export const updateProfile = asyncHandler(async (req, res) => {
  const { displayName, phone, city } = req.body || {}
  const current = dbStore.findUserByUid(req.user.uid)
  if (!current) throw new AppError('User account not found.', 404, 'USER_NOT_FOUND')

  const updated = await dbStore.upsertUser({
    ...current,
    displayName: displayName !== undefined ? String(displayName).trim() : current.displayName,
    phone: phone !== undefined ? String(phone).trim() : current.phone,
    city: city !== undefined ? String(city).trim() : current.city,
  })

  res.json({ success: true, user: sanitizeUser(updated) })
})

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword = '', newPassword = '' } = req.body || {}
  if (!currentPassword || !newPassword) {
    throw new AppError('Current password and new password are required.', 400, 'VALIDATION_ERROR')
  }
  if (String(newPassword).length < 6) {
    throw new AppError('New password must be at least 6 characters.', 400, 'VALIDATION_ERROR')
  }

  const current = dbStore.findUserByUid(req.user.uid)
  if (!current) throw new AppError('User not found.', 404, 'USER_NOT_FOUND')

  const valid = await verifyPassword(currentPassword, current.passwordHash)
  if (!valid) {
    throw new AppError('Current password is incorrect.', 401, 'INVALID_CREDENTIALS')
  }

  const passwordHash = await hashPassword(newPassword)
  const updated = await dbStore.upsertUser({ ...current, passwordHash })

  // Revoke all old refresh sessions and issue a fresh session
  dbStore.revokeAllUserRefreshTokens(current.uid)
  const safeUser = sanitizeUser(updated)
  const { accessToken } = issueAuthSession(res, safeUser)

  res.json({
    success: true,
    token: accessToken,
    accessToken,
    user: safeUser,
    message: 'Password updated successfully.',
  })
})
