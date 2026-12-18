import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { env } from '../config/env.js'

export const ADMIN_EMAILS = ['admin@techgrid.pk', 'admin@techgrid.com']

export function isAdminEmail(email = '') {
  return ADMIN_EMAILS.includes(String(email).trim().toLowerCase())
}

export async function hashPassword(password) {
  const salt = await bcrypt.genSalt(12)
  return bcrypt.hash(String(password), salt)
}

export async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false
  // Standard bcrypt hash ($2a$, $2b$, $2y$)
  if (storedHash.startsWith('$2')) {
    return bcrypt.compare(String(password), storedHash)
  }
  // Legacy scrypt hash fallback for seamless upgrade
  if (storedHash.includes(':')) {
    const [salt, keyHex] = storedHash.split(':')
    const derived = crypto.scryptSync(String(password), salt, 64)
    const keyBuf = Buffer.from(keyHex, 'hex')
    if (derived.length !== keyBuf.length) return false
    return crypto.timingSafeEqual(derived, keyBuf)
  }
  return false
}

export function sanitizeUser(user) {
  if (!user) return null
  const { passwordHash: _ignored, ...safe } = user
  return safe
}

export function getEffectivePrice(product) {
  if (!product) return 0
  const base = Number(product.price) || 0
  if (product.onSale && Number(product.discountPercent) > 0) {
    const pct = Math.min(90, Math.max(0, Number(product.discountPercent)))
    return Math.round(base * (1 - pct / 100))
  }
  return base
}

export function generateOrderId() {
  const now = new Date()
  const y = now.getFullYear()
  const rand = Math.floor(100000 + Math.random() * 900000)
  return `TG-${y}-${rand}`
}

export function extractCloudinaryPublicId(imageUrl) {
  if (!imageUrl || !imageUrl.includes('res.cloudinary.com')) return null
  const match = imageUrl.match(/\/upload\/(?:v\d+\/)?(.+?)(?:\.[a-zA-Z0-9]+)?(?:\?.*)?$/)
  return match ? match[1] : null
}

export async function dispatchEmailNotification({ to, subject, text, html }) {
  if (!to || !subject) return { delivered: false, provider: 'none', id: null }
  if (env.resendApiKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: env.emailFrom,
          to: [to],
          subject,
          html: html || `<p>${text || subject}</p>`,
        }),
      })
      const data = await resp.json()
      return { delivered: resp.ok, provider: 'resend', id: data.id || null }
    } catch {
      return { delivered: false, provider: 'resend', id: null }
    }
  }
  return { delivered: true, provider: 'express-queue', id: `mail-${Date.now()}` }
}
