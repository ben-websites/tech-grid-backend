import crypto from 'node:crypto'
import { dbStore } from '../db/store.js'
import { AppError, asyncHandler } from '../middleware/errorHandler.js'
import {
  dispatchEmailNotification,
  generateOrderId,
  getEffectivePrice,
} from '../utils/helpers.js'

function verifyOrderTotals({
  items = [],
  couponCode = '',
  discountAmount = 0,
  shippingCost = 0,
  warrantyAddon = 0,
}) {
  let verifiedSubtotal = 0
  const verifiedItems = []

  for (const item of items) {
    const prod = item.productId ? dbStore.getProductById(item.productId) : null
    const qty = Math.max(1, Math.round(Number(item.quantity) || 1))
    const unitPrice = prod ? getEffectivePrice(prod) : Math.max(0, Number(item.price) || 0)
    verifiedSubtotal += unitPrice * qty
    verifiedItems.push({
      productId: item.productId,
      name: prod?.name || item.name || 'Tech Product',
      image: prod?.image || item.image || '',
      color: item.color || 'Standard',
      variant: item.variant || 'Standard',
      price: unitPrice,
      quantity: qty,
    })
  }

  let verifiedDiscount = Math.max(0, Number(discountAmount) || 0)
  if (couponCode) {
    const found = dbStore
      .getCoupons()
      .find((c) => c.code.toUpperCase() === String(couponCode).trim().toUpperCase() && c.active)
    if (found && (!found.minOrder || verifiedSubtotal >= found.minOrder)) {
      verifiedDiscount =
        found.type === 'percent'
          ? Math.round((verifiedSubtotal * found.value) / 100)
          : Math.min(verifiedSubtotal, found.value)
    } else {
      verifiedDiscount = 0
    }
  }

  const verifiedTotal = Math.max(
    0,
    verifiedSubtotal -
      verifiedDiscount +
      Math.max(0, Number(shippingCost) || 0) +
      Math.max(0, Number(warrantyAddon) || 0)
  )

  return {
    verifiedSubtotal,
    verifiedDiscount,
    verifiedTotal,
    verifiedItems,
    verificationToken: `TGV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
  }
}

export const verifyOrder = asyncHandler(async (req, res) => {
  const result = verifyOrderTotals(req.body || {})
  res.json({
    success: true,
    verified: true,
    verifiedSubtotal: result.verifiedSubtotal,
    verifiedDiscount: result.verifiedDiscount,
    verifiedTotal: result.verifiedTotal,
    verificationToken: result.verificationToken,
  })
})

export const trackOrder = asyncHandler(async (req, res) => {
  const q = String(req.params.query || '').trim().toLowerCase()
  if (!q) throw new AppError('Order ID or tracking number is required.', 400, 'VALIDATION_ERROR')

  const found = dbStore
    .getOrders()
    .find(
      (o) =>
        (o.id || '').toLowerCase() === q ||
        (o.trackingNumber || '').toLowerCase() === q
    )

  if (!found) {
    throw new AppError(
      'No order found matching that Order ID or Tracking Number.',
      404,
      'ORDER_NOT_FOUND'
    )
  }

  res.json({ success: true, order: found })
})

export const getOrders = asyncHandler(async (req, res) => {
  const all = dbStore.getOrders()
  if (req.user.role === 'admin') {
    return res.json({ success: true, orders: all })
  }
  const mine = all.filter(
    (o) =>
      o.userId === req.user.uid ||
      (o.customerEmail || '').toLowerCase() === (req.user.email || '').toLowerCase()
  )
  res.json({ success: true, orders: mine })
})

export const createOrder = asyncHandler(async (req, res) => {
  const {
    items = [],
    shipping = {},
    shippingMethod = 'Standard Delivery',
    payment = {},
    couponCode = '',
    discountAmount = 0,
    shippingCost = 0,
    warrantyAddon = 0,
  } = req.body || {}

  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError('Your cart is empty.', 400, 'EMPTY_CART')
  }

  const requestedMap = new Map()
  for (const item of items) {
    const qty = Math.max(1, Math.round(Number(item.quantity) || 1))
    requestedMap.set(item.productId, (requestedMap.get(item.productId) || 0) + qty)
  }

  for (const [pid, qty] of requestedMap.entries()) {
    const prod = dbStore.getProductById(pid)
    if (prod && (prod.stock ?? 0) < qty) {
      throw new AppError(
        `Only ${prod.stock ?? 0} unit(s) of "${prod.name}" available in stock.`,
        400,
        'INSUFFICIENT_STOCK'
      )
    }
  }

  const verified = verifyOrderTotals({
    items,
    couponCode,
    discountAmount,
    shippingCost,
    warrantyAddon,
  })

  const orderId = generateOrderId()
  const now = new Date().toISOString()

  const order = {
    id: orderId,
    userId: req.user.uid,
    customerName: shipping.fullName || req.user.displayName || 'Customer',
    customerEmail: shipping.email || req.user.email,
    customerPhone: shipping.phone || req.user.phone || '',
    items: verified.verifiedItems,
    shipping,
    shippingMethod,
    payment,
    couponCode: couponCode ? String(couponCode).trim().toUpperCase() : '',
    discountAmount: verified.verifiedDiscount,
    warrantyAddon: Math.max(0, Number(warrantyAddon) || 0),
    shippingCost: Math.max(0, Number(shippingCost) || 0),
    subtotal: verified.verifiedSubtotal,
    total: verified.verifiedTotal,
    verificationToken: verified.verificationToken,
    status: 'Order Placed',
    courier: shipping.country === 'Pakistan' ? 'TCS Express Pakistan' : 'DHL Worldwide Express',
    trackingNumber: `${shipping.country === 'Pakistan' ? 'TCS' : 'DHL'}-${Math.floor(
      10000000 + Math.random() * 90000000
    )}`,
    timeline: [
      {
        status: 'Order Placed',
        note: `Order received via ${
          payment.method === 'cod'
            ? 'Cash on Delivery (Pakistan)'
            : `Card Payment (${payment.cardBrand || 'Card'} •••• ${payment.last4 || '0000'})`
        }`,
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  }

  await dbStore.saveOrder(order)

  await dbStore.updateProductsBulk((p) => {
    if (!requestedMap.has(p.id)) return p
    return {
      ...p,
      stock: Math.max(0, (p.stock || 0) - requestedMap.get(p.id)),
      updatedAt: now,
    }
  })

  if (order.couponCode) {
    const foundCoupon = dbStore
      .getCoupons()
      .find((c) => c.code.toUpperCase() === order.couponCode)
    if (foundCoupon) {
      await dbStore.saveCoupon({
        ...foundCoupon,
        usageCount: (foundCoupon.usageCount || 0) + 1,
      })
    }
  }

  await dbStore.saveCart(req.user.uid, [])

  const subject = `TechGrid Order Confirmed — ${orderId}`
  const summary = `Total PKR ${order.total.toLocaleString()} • Courier: ${order.courier} (${order.trackingNumber})`
  const mailRes = await dispatchEmailNotification({
    to: order.customerEmail,
    subject,
    text: summary,
  })
  await dbStore.addEmailLog({
    id: `em-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    type: 'Order Confirmation',
    to: order.customerEmail,
    subject,
    summary,
    status: mailRes.delivered ? 'Delivered' : 'Queued',
    timestamp: now,
  })

  res.status(201).json({
    success: true,
    order,
    products: dbStore.getProducts(),
    coupons: dbStore.getCoupons(),
  })
})

export const updateOrderStatus = asyncHandler(async (req, res) => {
  const existing = dbStore.getOrderById(req.params.id)
  if (!existing) throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND')

  const { status: newStatus, note = '', trackingNumber = '', courier = '' } = req.body || {}
  if (!newStatus) throw new AppError('New status is required.', 400, 'VALIDATION_ERROR')

  const isAdmin = req.user.role === 'admin'
  const isOwner = existing.userId === req.user.uid

  if (!isAdmin) {
    const canCustomerCancel =
      isOwner &&
      newStatus === 'Cancelled' &&
      (existing.status === 'Order Placed' || existing.status === 'Confirmed')
    if (!canCustomerCancel) {
      throw new AppError('Not authorized to modify this order status.', 403, 'FORBIDDEN')
    }
  }

  const now = new Date().toISOString()
  const wasCancelledNow = newStatus === 'Cancelled' && existing.status !== 'Cancelled'

  const updatedOrder = {
    ...existing,
    status: newStatus,
    courier: courier || existing.courier,
    trackingNumber: trackingNumber || existing.trackingNumber,
    timeline: [
      ...(existing.timeline || []),
      {
        status: newStatus,
        note:
          note ||
          (isAdmin
            ? `Order status updated to ${newStatus} by TechGrid fulfillment team.`
            : 'Cancelled by customer.'),
        timestamp: now,
      },
    ],
    updatedAt: now,
  }

  await dbStore.saveOrder(updatedOrder)

  if (wasCancelledNow && updatedOrder.items?.length) {
    const restoreMap = new Map()
    updatedOrder.items.forEach((it) => {
      restoreMap.set(it.productId, (restoreMap.get(it.productId) || 0) + it.quantity)
    })
    await dbStore.updateProductsBulk((p) => {
      if (!restoreMap.has(p.id)) return p
      return {
        ...p,
        stock: (p.stock || 0) + restoreMap.get(p.id),
        updatedAt: now,
      }
    })
  }

  let audit = null
  if (isAdmin) {
    audit = await dbStore.addAuditLog({
      action: 'ORDER_STATUS_UPDATED',
      target: updatedOrder.id,
      details: `Status → ${newStatus} (${updatedOrder.trackingNumber})`,
      actor: req.user.displayName || req.user.email,
    })
  }

  if (newStatus === 'Shipped' || newStatus === 'Delivered') {
    const subject = `Your TechGrid Order ${updatedOrder.id} is ${newStatus}!`
    const summary = `Tracking: ${updatedOrder.trackingNumber} via ${updatedOrder.courier}`
    const mailRes = await dispatchEmailNotification({
      to: updatedOrder.customerEmail,
      subject,
      text: summary,
    })
    await dbStore.addEmailLog({
      id: `em-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      type: `Order ${newStatus}`,
      to: updatedOrder.customerEmail,
      subject,
      summary,
      status: mailRes.delivered ? 'Delivered' : 'Queued',
      timestamp: now,
    })
  }

  res.json({
    success: true,
    order: updatedOrder,
    products: wasCancelledNow ? dbStore.getProducts() : undefined,
    audit,
  })
})
