import { dbStore } from '../db/store.js'
import { verifyAccessToken } from '../utils/jwt.js'
import { isAdminEmail, sanitizeUser } from '../utils/helpers.js'
import { AppError } from './errorHandler.js'

function extractBearerToken(req) {
  const header = req.headers.authorization || ''
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim()
  }
  return null
}

export function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req)
  if (!token) return next()
  try {
    const decoded = verifyAccessToken(token)
    const found = dbStore.findUserByUid(decoded.uid || decoded.sub)
    if (found && found.status !== 'blocked') {
      const role = isAdminEmail(found.email) ? 'admin' : found.role || 'customer'
      req.user = sanitizeUser({ ...found, role })
    }
  } catch {
    // Ignore invalid/expired tokens on optional routes
  }
  next()
}

export function protect(req, _res, next) {
  const token = extractBearerToken(req)
  if (!token) {
    return next(new AppError('Authentication required. Please sign in.', 401, 'AUTH_REQUIRED'))
  }

  let decoded
  try {
    decoded = verifyAccessToken(token)
  } catch (err) {
    return next(err)
  }

  if (decoded.type && decoded.type !== 'access') {
    return next(new AppError('Invalid token type.', 401, 'INVALID_TOKEN'))
  }

  const found = dbStore.findUserByUid(decoded.uid || decoded.sub)
  if (!found) {
    return next(new AppError('Account no longer exists. Please sign in again.', 401, 'USER_NOT_FOUND'))
  }
  if (found.status === 'blocked') {
    return next(
      new AppError('This account has been suspended. Please contact TechGrid support.', 403, 'ACCOUNT_SUSPENDED')
    )
  }

  const role = isAdminEmail(found.email) ? 'admin' : found.role || 'customer'
  req.user = sanitizeUser({ ...found, role })
  next()
}

export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'AUTH_REQUIRED'))
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('Insufficient permissions for this action.', 403, 'FORBIDDEN'))
    }
    next()
  }
}

export const requireAuth = protect
export const requireAdmin = [protect, authorize('admin')]
