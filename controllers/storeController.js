import { dbStore } from '../db/store.js'
import { AppError, asyncHandler } from '../middleware/errorHandler.js'
import { dispatchEmailNotification } from '../utils/helpers.js'

export const getSettings = asyncHandler(async (_req, res) => {
  res.json({ success: true, settings: dbStore.getSettings() })
})

export const updateSettings = asyncHandler(async (req, res) => {
  const updated = await dbStore.updateSettings(req.body || {})
  const audit = await dbStore.addAuditLog({
    action: 'SETTINGS_UPDATED',
    target: 'Store Settings',
    details: `Free ship ≥ Rs. ${Number(updated.freeShippingThreshold || 0).toLocaleString()}`,
    actor: req.user.displayName || req.user.email,
  })
  res.json({ success: true, settings: updated, audit })
})

export const createMessage = asyncHandler(async (req, res) => {
  const { name = '', email = '', phone = '', subject = 'General Inquiry', message = '' } =
    req.body || {}
  if (!String(name).trim() || !String(email).trim() || !String(message).trim()) {
    throw new AppError('Name, email, and message are required.', 400, 'VALIDATION_ERROR')
  }
  const payload = {
    id: `msg-${Date.now()}`,
    name: String(name).trim(),
    email: String(email).trim().toLowerCase(),
    phone: String(phone || '').trim(),
    subject: String(subject || 'General Inquiry').trim(),
    message: String(message).trim(),
    read: false,
    createdAt: new Date().toISOString(),
  }
  const saved = await dbStore.saveMessage(payload)
  res.status(201).json({ success: true, message: saved })
})

export const createRestockAlert = asyncHandler(async (req, res) => {
  const { productId, productName, email = '' } = req.body || {}
  const cleanEmail = String(email).trim().toLowerCase()
  if (!productId || !cleanEmail) {
    throw new AppError('Product and email are required.', 400, 'VALIDATION_ERROR')
  }
  const record = {
    id: `ra-${Date.now()}`,
    productId,
    productName: productName || dbStore.getProductById(productId)?.name || 'Product',
    email: cleanEmail,
    createdAt: new Date().toISOString(),
  }
  const saved = await dbStore.addRestockAlert(record)
  res.status(201).json({ success: true, restockAlert: saved })
})

export const sendNotification = asyncHandler(async (req, res) => {
  const { to, subject, html, text } = req.body || {}
  if (!to || !subject) throw new AppError('Missing recipient or subject.', 400, 'VALIDATION_ERROR')
  const result = await dispatchEmailNotification({ to, subject, html, text })
  res.json({ success: true, ...result })
})
