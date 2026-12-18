import { dbStore } from '../db/store.js'
import { asyncHandler } from '../middleware/errorHandler.js'

export const getCart = asyncHandler(async (req, res) => {
  const items = dbStore.getCart(req.user.uid)
  res.json({ success: true, items })
})

export const updateCart = asyncHandler(async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : []
  const saved = await dbStore.saveCart(req.user.uid, items)
  res.json({ success: true, items: saved })
})

export const clearCart = asyncHandler(async (req, res) => {
  await dbStore.saveCart(req.user.uid, [])
  res.json({ success: true, items: [] })
})
