import { v2 as cloudinary } from 'cloudinary'
import { dbStore } from '../db/store.js'
import { env } from '../config/env.js'
import { AppError, asyncHandler } from '../middleware/errorHandler.js'
import {
  dispatchEmailNotification,
  extractCloudinaryPublicId,
  getEffectivePrice,
} from '../utils/helpers.js'

export const getProducts = asyncHandler(async (req, res) => {
  let list = [...dbStore.getProducts()]
  const { category, brand, search, sale, sort } = req.query

  if (category && category !== 'all') {
    list = list.filter((p) => p.category === category)
  }
  if (brand && brand !== 'all') {
    list = list.filter((p) => (p.brand || '').toLowerCase() === String(brand).toLowerCase())
  }
  if (sale === 'true') {
    list = list.filter((p) => p.onSale && Number(p.discountPercent) > 0)
  }
  if (search) {
    const q = String(search).toLowerCase()
    list = list.filter(
      (p) =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(q))
    )
  }
  if (sort === 'price-asc') {
    list.sort((a, b) => getEffectivePrice(a) - getEffectivePrice(b))
  } else if (sort === 'price-desc') {
    list.sort((a, b) => getEffectivePrice(b) - getEffectivePrice(a))
  } else if (sort === 'rating') {
    list.sort((a, b) => (b.rating || 0) - (a.rating || 0))
  }

  res.json({ success: true, products: list })
})

export const getProductById = asyncHandler(async (req, res) => {
  const product = dbStore.getProductById(req.params.id)
  if (!product) throw new AppError('Product not found.', 404, 'PRODUCT_NOT_FOUND')
  res.json({ success: true, product })
})

export const createProduct = asyncHandler(async (req, res) => {
  const data = req.body || {}
  if (!data.name || !data.brand) {
    throw new AppError('Product name and brand are required.', 400, 'VALIDATION_ERROR')
  }
  const id = data.id || `tg-${Date.now()}`
  const now = new Date().toISOString()
  const clean = {
    ...data,
    id,
    price: Math.max(0, Number(data.price) || 0),
    stock: Math.max(0, Math.round(Number(data.stock) || 0)),
    discountPercent: data.onSale ? Math.min(85, Math.max(0, Number(data.discountPercent) || 0)) : 0,
    onSale: Boolean(data.onSale && Number(data.discountPercent) > 0),
    createdAt: data.createdAt || now,
    updatedAt: now,
  }
  const saved = await dbStore.saveProduct(clean)
  const audit = await dbStore.addAuditLog({
    action: 'PRODUCT_CREATED',
    target: saved.name,
    details: `PKR ${saved.price.toLocaleString()} • Stock ${saved.stock}`,
    actor: req.user.displayName || req.user.email,
  })
  res.status(201).json({ success: true, product: saved, audit })
})

export const updateProduct = asyncHandler(async (req, res) => {
  const existing = dbStore.getProductById(req.params.id)
  const data = req.body || {}
  const now = new Date().toISOString()
  const clean = {
    ...(existing || {}),
    ...data,
    id: req.params.id,
    price: Math.max(0, Number(data.price ?? existing?.price) || 0),
    stock: Math.max(0, Math.round(Number(data.stock ?? existing?.stock) || 0)),
    discountPercent: data.onSale ? Math.min(85, Math.max(0, Number(data.discountPercent) || 0)) : 0,
    onSale: Boolean(data.onSale && Number(data.discountPercent) > 0),
    createdAt: existing?.createdAt || data.createdAt || now,
    updatedAt: now,
  }
  const saved = await dbStore.saveProduct(clean)
  const audit = await dbStore.addAuditLog({
    action: existing ? 'PRODUCT_UPDATED' : 'PRODUCT_CREATED',
    target: saved.name,
    details: `PKR ${saved.price.toLocaleString()} • Stock ${saved.stock}`,
    actor: req.user.displayName || req.user.email,
  })
  res.json({ success: true, product: saved, audit })
})

export const deleteProduct = asyncHandler(async (req, res) => {
  const deleted = await dbStore.deleteProduct(req.params.id)
  if (!deleted) throw new AppError('Product not found.', 404, 'PRODUCT_NOT_FOUND')

  const imgs = Array.from(new Set([deleted.image, ...(deleted.images || [])].filter(Boolean)))
  for (const imgUrl of imgs) {
    const publicId = extractCloudinaryPublicId(imgUrl)
    if (publicId && env.cloudinaryCloudName) {
      cloudinary.uploader.destroy(publicId).catch(() => {})
    }
  }

  const audit = await dbStore.addAuditLog({
    action: 'PRODUCT_DELETED',
    target: deleted.name,
    details: `SKU ${deleted.sku || deleted.id}`,
    actor: req.user.displayName || req.user.email,
  })

  res.json({ success: true, ok: true, id: req.params.id, audit })
})

export const updateProductStock = asyncHandler(async (req, res) => {
  const existing = dbStore.getProductById(req.params.id)
  if (!existing) throw new AppError('Product not found.', 404, 'PRODUCT_NOT_FOUND')

  const cleanStock = Math.max(0, Math.round(Number(req.body?.stock) || 0))
  const wasOut = (existing.stock ?? 0) <= 0
  const saved = await dbStore.saveProduct({
    ...existing,
    stock: cleanStock,
    updatedAt: new Date().toISOString(),
  })

  const audit = await dbStore.addAuditLog({
    action: 'STOCK_UPDATED',
    target: existing.name,
    details: `${existing.stock} → ${cleanStock} units`,
    actor: req.user.displayName || req.user.email,
  })

  const dispatchedEmails = []
  if (wasOut && cleanStock > 0) {
    const waiting = dbStore.getRestockAlerts().filter((a) => a.productId === req.params.id)
    for (const w of waiting) {
      const subject = `${existing.name} is Back in Stock at TechGrid!`
      const summary = `${cleanStock} units restocked — order now before stock runs out.`
      const mailRes = await dispatchEmailNotification({ to: w.email, subject, text: summary })
      const emailLog = await dbStore.addEmailLog({
        id: `em-${Date.now()}-${Math.floor(Math.random() * 999)}`,
        type: 'Restock Alert',
        to: w.email,
        subject,
        summary,
        status: mailRes.delivered ? 'Delivered' : 'Queued',
        timestamp: new Date().toISOString(),
      })
      dispatchedEmails.push(emailLog)
    }
  }

  res.json({ success: true, product: saved, audit, dispatchedEmails })
})

export const updateProductSale = asyncHandler(async (req, res) => {
  const existing = dbStore.getProductById(req.params.id)
  if (!existing) throw new AppError('Product not found.', 404, 'PRODUCT_NOT_FOUND')

  const onSale = Boolean(req.body?.onSale)
  const pct = onSale ? Math.min(85, Math.max(5, Number(req.body?.discountPercent) || 0)) : 0
  const saved = await dbStore.saveProduct({
    ...existing,
    onSale: Boolean(onSale && pct > 0),
    discountPercent: pct,
    updatedAt: new Date().toISOString(),
  })

  const audit = await dbStore.addAuditLog({
    action: onSale ? 'FLASH_SALE_ENABLED' : 'FLASH_SALE_CLEARED',
    target: existing.name,
    details: onSale ? `${pct}% OFF applied` : 'Restored regular price',
    actor: req.user.displayName || req.user.email,
  })

  res.json({ success: true, product: saved, audit })
})

export const applyBulkSale = asyncHandler(async (req, res) => {
  const { category = 'all', onSale = false, discountPercent = 0 } = req.body || {}
  const pct = onSale ? Math.min(85, Math.max(5, Number(discountPercent) || 0)) : 0
  const now = new Date().toISOString()

  const changed = await dbStore.updateProductsBulk((p) => {
    if (category === 'all' || p.category === category) {
      return {
        ...p,
        onSale: Boolean(onSale && pct > 0),
        discountPercent: pct,
        updatedAt: now,
      }
    }
    return p
  })

  const audit = await dbStore.addAuditLog({
    action: onSale ? 'BULK_SALE_APPLIED' : 'BULK_SALE_CLEARED',
    target: category === 'all' ? 'All Categories' : category,
    details: onSale ? `${pct}% OFF on ${changed.length} products` : `Cleared on ${changed.length} products`,
    actor: req.user.displayName || req.user.email,
  })

  res.json({ success: true, updatedCount: changed.length, products: dbStore.getProducts(), audit })
})

export const addProductReview = asyncHandler(async (req, res) => {
  const target = dbStore.getProductById(req.params.id)
  if (!target) throw new AppError('Product not found.', 404, 'PRODUCT_NOT_FOUND')

  const { userName, rating = 5, comment = '' } = req.body || {}
  if (!String(comment).trim()) {
    throw new AppError('Please enter a review comment.', 400, 'VALIDATION_ERROR')
  }

  const newReview = {
    id: `rev-${Date.now()}`,
    userName: String(userName || req.user.displayName || 'Verified Buyer').trim(),
    rating: Math.min(5, Math.max(1, Number(rating) || 5)),
    comment: String(comment).trim(),
    createdAt: new Date().toISOString(),
  }

  const nextReviews = [newReview, ...(target.reviews || [])]
  const avg = nextReviews.reduce((s, r) => s + r.rating, 0) / nextReviews.length
  const saved = await dbStore.saveProduct({
    ...target,
    reviews: nextReviews,
    reviewCount: (target.reviewCount || 0) + 1,
    rating: Number(avg.toFixed(1)),
    updatedAt: new Date().toISOString(),
  })

  res.status(201).json({ success: true, product: saved, review: newReview })
})
