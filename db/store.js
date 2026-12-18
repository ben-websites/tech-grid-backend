import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { INITIAL_PRODUCTS } from '../data/pakistanProducts.js'
import { getAdminDb } from '../config/firebaseAdmin.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.resolve(__dirname, '../data')
const DB_FILE = path.join(DATA_DIR, 'db.json')

export const DEFAULT_COUPONS = [
  {
    id: 'TECH10',
    code: 'TECH10',
    type: 'percent',
    value: 10,
    minOrder: 10000,
    active: true,
    usageCount: 0,
    label: '10% OFF on orders over Rs. 10,000',
  },
  {
    id: 'WELCOME15',
    code: 'WELCOME15',
    type: 'percent',
    value: 15,
    minOrder: 25000,
    active: true,
    usageCount: 0,
    label: '15% OFF Welcome Promo (Min Rs. 25,000)',
  },
  {
    id: 'PAK500',
    code: 'PAK500',
    type: 'flat',
    value: 500,
    minOrder: 5000,
    active: true,
    usageCount: 0,
    label: 'Rs. 500 Flat Instant Discount',
  },
]

export const DEFAULT_SETTINGS = {
  announcement:
    'Free shipping across Pakistan on orders over Rs. 15,000 | Worldwide DHL Express Available',
  freeShippingThreshold: 15000,
  lowStockThreshold: 5,
  usdRate: 278,
  flashSaleBannerActive: true,
  flashSaleBannerText: 'TechGrid Mega Flash Sale — Up to 70% OFF on Selected Tech Gear!',
  flashSaleHours: 18,
}

function mergeCatalogWithDefaults(existingList) {
  if (!Array.isArray(existingList) || existingList.length === 0) {
    return INITIAL_PRODUCTS.map((p) => ({ ...p }))
  }
  const byId = new Map(existingList.map((p) => [p.id, p]))
  const merged = [...existingList]
  INITIAL_PRODUCTS.forEach((seed) => {
    if (!byId.has(seed.id)) {
      merged.push({ ...seed })
    } else if (seed.pcPartType && !byId.get(seed.id).pcPartType) {
      const idx = merged.findIndex((x) => x.id === seed.id)
      if (idx >= 0) {
        merged[idx] = {
          ...merged[idx],
          pcPartType: seed.pcPartType,
          socket: seed.socket || merged[idx].socket,
          ramType: seed.ramType || merged[idx].ramType,
          tdpWatts: seed.tdpWatts || merged[idx].tdpWatts,
          psuWatts: seed.psuWatts || merged[idx].psuWatts,
        }
      }
    }
  })
  return merged
}

let state = {
  products: [],
  orders: [],
  users: [],
  carts: {},
  coupons: [],
  messages: [],
  restockAlerts: [],
  auditLogs: [],
  emailLogs: [],
  refreshTokens: [],
  settings: { ...DEFAULT_SETTINGS },
}

function writeDisk() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true })
  }
  const tmpFile = `${DB_FILE}.tmp`
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8')
  fs.renameSync(tmpFile, DB_FILE)
}

async function mirrorDoc(collectionName, docId, payload) {
  const db = getAdminDb()
  if (!db || !docId) return
  try {
    await db.collection(collectionName).doc(String(docId)).set(payload, { merge: true })
  } catch (err) {
    console.warn(`[TechGrid Express] Firestore mirror write (${collectionName}/${docId}) failed:`, err.message)
  }
}

async function mirrorDelete(collectionName, docId) {
  const db = getAdminDb()
  if (!db || !docId) return
  try {
    await db.collection(collectionName).doc(String(docId)).delete()
  } catch (err) {
    console.warn(`[TechGrid Express] Firestore mirror delete (${collectionName}/${docId}) failed:`, err.message)
  }
}

export async function initStore() {
  if (fs.existsSync(DB_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
      state = {
        products: mergeCatalogWithDefaults(parsed.products),
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        users: Array.isArray(parsed.users) ? parsed.users : [],
        carts: parsed.carts && typeof parsed.carts === 'object' ? parsed.carts : {},
        coupons: Array.isArray(parsed.coupons) && parsed.coupons.length ? parsed.coupons : [...DEFAULT_COUPONS],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        restockAlerts: Array.isArray(parsed.restockAlerts) ? parsed.restockAlerts : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        emailLogs: Array.isArray(parsed.emailLogs) ? parsed.emailLogs : [],
        refreshTokens: Array.isArray(parsed.refreshTokens) ? parsed.refreshTokens : [],
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      }
    } catch {
      state.products = INITIAL_PRODUCTS.map((p) => ({ ...p }))
      state.coupons = [...DEFAULT_COUPONS]
      state.settings = { ...DEFAULT_SETTINGS }
    }
  } else {
    state.products = INITIAL_PRODUCTS.map((p) => ({ ...p }))
    state.coupons = [...DEFAULT_COUPONS]
    state.settings = { ...DEFAULT_SETTINGS }
  }

  // Hydrate from Firestore if Firebase Admin SDK is configured
  const db = getAdminDb()
  if (db) {
    try {
      const [prodSnap, ordSnap, userSnap, coupSnap, msgSnap, setSnap] = await Promise.all([
        db.collection('products').get(),
        db.collection('orders').get(),
        db.collection('users').get(),
        db.collection('coupons').get(),
        db.collection('messages').get(),
        db.collection('settings').doc('store').get(),
      ])
      if (!prodSnap.empty) {
        state.products = mergeCatalogWithDefaults(
          prodSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
        )
      }
      if (!ordSnap.empty) {
        state.orders = ordSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      }
      if (!userSnap.empty) {
        const byUid = new Map(state.users.map((u) => [u.uid, u]))
        userSnap.docs.forEach((d) => {
          const prev = byUid.get(d.id) || {}
          byUid.set(d.id, { ...prev, uid: d.id, ...d.data() })
        })
        state.users = Array.from(byUid.values())
      }
      if (!coupSnap.empty) {
        state.coupons = coupSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      }
      if (!msgSnap.empty) {
        state.messages = msgSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      }
      if (setSnap.exists) {
        state.settings = { ...DEFAULT_SETTINGS, ...setSnap.data() }
      }
    } catch (err) {
      console.warn('[TechGrid Express] Firestore initial hydration skipped:', err.message)
    }
  }

  writeDisk()
  console.log(
    `[TechGrid Express] Store ready (${state.products.length} products, ${state.users.length} users, ${state.orders.length} orders)`
  )
}

export const dbStore = {
  // Products
  getProducts: () => state.products,
  getProductById: (id) => state.products.find((p) => p.id === id) || null,
  saveProduct: async (product) => {
    const idx = state.products.findIndex((p) => p.id === product.id)
    if (idx >= 0) {
      state.products[idx] = product
    } else {
      state.products.unshift(product)
    }
    writeDisk()
    await mirrorDoc('products', product.id, product)
    return product
  },
  deleteProduct: async (id) => {
    const target = state.products.find((p) => p.id === id) || null
    state.products = state.products.filter((p) => p.id !== id)
    writeDisk()
    await mirrorDelete('products', id)
    return target
  },
  updateProductsBulk: async (updater) => {
    const changed = []
    state.products = state.products.map((p) => {
      const next = updater(p)
      if (next !== p) changed.push(next)
      return next
    })
    writeDisk()
    for (const item of changed) {
      await mirrorDoc('products', item.id, item)
    }
    return changed
  },

  // Users
  getUsers: () => state.users,
  findUserByEmail: (email) =>
    state.users.find((u) => (u.email || '').toLowerCase() === String(email || '').trim().toLowerCase()) || null,
  findUserByUid: (uid) => state.users.find((u) => u.uid === uid) || null,
  upsertUser: async (userRecord) => {
    const idx = state.users.findIndex(
      (u) =>
        u.uid === userRecord.uid ||
        (userRecord.email && (u.email || '').toLowerCase() === userRecord.email.toLowerCase())
    )
    let saved
    if (idx >= 0) {
      saved = { ...state.users[idx], ...userRecord }
      state.users[idx] = saved
    } else {
      saved = userRecord
      state.users.unshift(saved)
    }
    writeDisk()
    const { passwordHash: _pw, ...cloudSafe } = saved
    await mirrorDoc('users', saved.uid, cloudSafe)
    return saved
  },

  // Carts
  getCart: (uid) => (uid && Array.isArray(state.carts[uid]) ? state.carts[uid] : []),
  saveCart: async (uid, items) => {
    if (!uid) return []
    state.carts[uid] = Array.isArray(items) ? items : []
    writeDisk()
    await mirrorDoc('carts', uid, { items: state.carts[uid], updatedAt: new Date().toISOString() })
    return state.carts[uid]
  },

  // Orders
  getOrders: () => state.orders,
  getOrderById: (id) => state.orders.find((o) => o.id === id) || null,
  saveOrder: async (order) => {
    const idx = state.orders.findIndex((o) => o.id === order.id)
    if (idx >= 0) {
      state.orders[idx] = order
    } else {
      state.orders.unshift(order)
    }
    writeDisk()
    await mirrorDoc('orders', order.id, order)
    return order
  },

  // Coupons
  getCoupons: () => state.coupons,
  saveCoupon: async (coupon) => {
    const idx = state.coupons.findIndex((c) => c.id === coupon.id || c.code === coupon.code)
    if (idx >= 0) {
      state.coupons[idx] = coupon
    } else {
      state.coupons.unshift(coupon)
    }
    writeDisk()
    await mirrorDoc('coupons', coupon.id, coupon)
    return coupon
  },
  deleteCoupon: async (codeId) => {
    state.coupons = state.coupons.filter((c) => c.id !== codeId && c.code !== codeId)
    writeDisk()
    await mirrorDelete('coupons', codeId)
  },

  // Messages
  getMessages: () => state.messages,
  saveMessage: async (msg) => {
    const idx = state.messages.findIndex((m) => m.id === msg.id)
    if (idx >= 0) {
      state.messages[idx] = msg
    } else {
      state.messages.unshift(msg)
    }
    writeDisk()
    await mirrorDoc('messages', msg.id, msg)
    return msg
  },

  // Restock Alerts
  getRestockAlerts: () => state.restockAlerts,
  addRestockAlert: async (alert) => {
    state.restockAlerts.unshift(alert)
    writeDisk()
    await mirrorDoc('restockAlerts', alert.id, alert)
    return alert
  },

  // Audit Logs
  getAuditLogs: () => state.auditLogs,
  addAuditLog: async ({ action, target, details = '', actor = 'Admin' }) => {
    const entry = {
      id: `aud-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      action,
      target,
      details,
      actor,
      timestamp: new Date().toISOString(),
    }
    state.auditLogs = [entry, ...state.auditLogs].slice(0, 200)
    writeDisk()
    await mirrorDoc('auditLogs', entry.id, entry)
    return entry
  },

  // Email Logs
  getEmailLogs: () => state.emailLogs,
  addEmailLog: async (record) => {
    state.emailLogs = [record, ...state.emailLogs].slice(0, 200)
    writeDisk()
    await mirrorDoc('emailLogs', record.id, record)
    return record
  },

  // Refresh Tokens (JWT session store for rotation & revocation)
  saveRefreshToken: (entry) => {
    state.refreshTokens = [
      entry,
      ...state.refreshTokens.filter((t) => t.jti !== entry.jti),
    ].slice(0, 500)
    writeDisk()
    return entry
  },
  findRefreshToken: (jti) => state.refreshTokens.find((t) => t.jti === jti) || null,
  revokeRefreshToken: (jti) => {
    if (!jti) return
    state.refreshTokens = state.refreshTokens.filter((t) => t.jti !== jti)
    writeDisk()
  },
  revokeAllUserRefreshTokens: (uid) => {
    if (!uid) return
    state.refreshTokens = state.refreshTokens.filter((t) => t.uid !== uid)
    writeDisk()
  },

  // Settings
  getSettings: () => state.settings,
  updateSettings: async (updates) => {
    state.settings = { ...state.settings, ...updates }
    writeDisk()
    await mirrorDoc('settings', 'store', state.settings)
    return state.settings
  },
}
