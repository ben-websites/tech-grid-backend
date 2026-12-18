import { dbStore } from '../db/store.js'
import { AppError, asyncHandler } from '../middleware/errorHandler.js'

export const getCoupons = asyncHandler(async (_req, res) => {
  res.json({ success: true, coupons: dbStore.getCoupons() })
})

export const validateCoupon = asyncHandler(async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase()
  const subtotal = Math.max(0, Number(req.body?.subtotal) || 0)

  const found = dbStore
    .getCoupons()
    .find((c) => c.code.toUpperCase() === code && c.active)

  if (!found) {
    return res.json({ success: true, valid: false, message: 'Invalid or expired promo code.' })
  }
  if (found.minOrder && subtotal < found.minOrder) {
    return res.json({
      success: true,
      valid: false,
      message: `Minimum order of Rs. ${found.minOrder.toLocaleString()} required for ${found.code}.`,
    })
  }

  const discount =
    found.type === 'percent'
      ? Math.round((subtotal * found.value) / 100)
      : Math.min(subtotal, found.value)

  res.json({ success: true, valid: true, coupon: found, discount })
})

export const saveCoupon = asyncHandler(async (req, res) => {
  const data = req.body || {}
  const code = String(data.code || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
  if (!code) throw new AppError('Promo code is required.', 400, 'VALIDATION_ERROR')

  const value = Math.max(1, Number(data.value) || 10)
  const type = data.type === 'flat' ? 'flat' : 'percent'
  const clean = {
    id: code,
    code,
    type,
    value,
    minOrder: Math.max(0, Number(data.minOrder) || 0),
    active: data.active ?? true,
    usageCount: Number(data.usageCount) || 0,
    label:
      data.label?.trim() ||
      (type === 'flat' ? `Rs. ${value.toLocaleString()} OFF` : `${value}% OFF`),
  }

  const saved = await dbStore.saveCoupon(clean)
  const audit = await dbStore.addAuditLog({
    action: 'COUPON_SAVED',
    target: code,
    details: clean.label,
    actor: req.user.displayName || req.user.email,
  })

  res.status(201).json({ success: true, coupon: saved, audit })
})

export const deleteCoupon = asyncHandler(async (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase()
  await dbStore.deleteCoupon(code)
  const audit = await dbStore.addAuditLog({
    action: 'COUPON_DELETED',
    target: code,
    details: 'Removed promo code',
    actor: req.user.displayName || req.user.email,
  })
  res.json({ success: true, ok: true, code, audit })
})
