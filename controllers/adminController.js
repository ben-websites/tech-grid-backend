import { dbStore } from '../db/store.js'
import { AppError, asyncHandler } from '../middleware/errorHandler.js'
import { isAdminEmail, sanitizeUser } from '../utils/helpers.js'

export const getAdminBootstrap = asyncHandler(async (_req, res) => {
  const users = dbStore
    .getUsers()
    .map((u) => sanitizeUser(u))
    .sort(
      (a, b) => new Date(b.lastLoginAt || b.createdAt || 0) - new Date(a.lastLoginAt || a.createdAt || 0)
    )

  res.json({
    success: true,
    users,
    orders: dbStore.getOrders(),
    messages: dbStore.getMessages(),
    restockAlerts: dbStore.getRestockAlerts(),
    auditLogs: dbStore.getAuditLogs(),
    emailLogs: dbStore.getEmailLogs(),
  })
})

export const getAdminUsers = asyncHandler(async (_req, res) => {
  const users = dbStore
    .getUsers()
    .map((u) => sanitizeUser(u))
    .sort(
      (a, b) => new Date(b.lastLoginAt || b.createdAt || 0) - new Date(a.lastLoginAt || a.createdAt || 0)
    )
  res.json({ success: true, users })
})

export const updateAdminUser = asyncHandler(async (req, res) => {
  const target = dbStore.findUserByUid(req.params.uid)
  if (!target) throw new AppError('Customer not found.', 404, 'USER_NOT_FOUND')

  const { status, role, displayName, phone, city } = req.body || {}
  const nextRole = isAdminEmail(target.email) ? 'admin' : role || target.role

  const updated = await dbStore.upsertUser({
    ...target,
    status: status || target.status,
    role: nextRole,
    displayName: displayName !== undefined ? displayName : target.displayName,
    phone: phone !== undefined ? phone : target.phone,
    city: city !== undefined ? city : target.city,
  })

  if (updated.status === 'blocked') {
    dbStore.revokeAllUserRefreshTokens(updated.uid)
  }

  const audit = await dbStore.addAuditLog({
    action: 'CUSTOMER_UPDATED',
    target: updated.displayName || updated.email,
    details: `Status: ${updated.status}`,
    actor: req.user.displayName || req.user.email,
  })

  res.json({ success: true, user: sanitizeUser(updated), audit })
})

export const getMessages = asyncHandler(async (_req, res) => {
  res.json({ success: true, messages: dbStore.getMessages() })
})

export const markMessageRead = asyncHandler(async (req, res) => {
  const existing = dbStore.getMessages().find((m) => m.id === req.params.id)
  if (!existing) throw new AppError('Message not found.', 404, 'MESSAGE_NOT_FOUND')
  const saved = await dbStore.saveMessage({ ...existing, read: true })
  res.json({ success: true, message: saved })
})

export const getRestockAlerts = asyncHandler(async (_req, res) => {
  res.json({ success: true, restockAlerts: dbStore.getRestockAlerts() })
})

export const getAuditLogs = asyncHandler(async (_req, res) => {
  res.json({ success: true, auditLogs: dbStore.getAuditLogs() })
})

export const getEmailLogs = asyncHandler(async (_req, res) => {
  res.json({ success: true, emailLogs: dbStore.getEmailLogs() })
})
