import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import morgan from 'morgan'

import { env } from './config/env.js'
import { getAdminDb } from './config/firebaseAdmin.js'
import { apiLimiter } from './middleware/rateLimiter.js'
import { notFoundHandler, globalErrorHandler } from './middleware/errorHandler.js'

import authRoutes from './routes/auth.js'
import productRoutes from './routes/products.js'
import cartRoutes from './routes/cart.js'
import orderRoutes from './routes/orders.js'
import couponRoutes from './routes/coupons.js'
import adminRoutes from './routes/admin.js'
import storeRoutes from './routes/store.js'
import mediaRoutes from './routes/media.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export function createApp() {
  const app = express()

  // Security headers, cookies, CORS, body parsing, logging
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }))
  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  )
  app.use(cookieParser())
  app.use(express.json({ limit: '20mb' }))
  app.use(express.urlencoded({ extended: true, limit: '20mb' }))
  if (env.nodeEnv !== 'test') {
    app.use(morgan('dev'))
  }

  // Rate limit API endpoints
  app.use('/api', apiLimiter)

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({
      success: true,
      status: 'ok',
      engine: 'express',
      authMode: 'jwt+refresh-cookie',
      cloudSync: Boolean(getAdminDb()),
      mediaReady: Boolean(env.cloudinaryCloudName),
      timestamp: new Date().toISOString(),
    })
  })

  // Mount MVC REST routes
  app.use('/api/auth', authRoutes)
  app.use('/api/products', productRoutes)
  app.use('/api/cart', cartRoutes)
  app.use('/api/orders', orderRoutes)
  app.use('/api/coupons', couponRoutes)
  app.use('/api/admin', adminRoutes)
  app.use('/api/cloudinary', mediaRoutes)
  app.use('/api', storeRoutes)

  // API 404 handler
  app.use('/api', notFoundHandler)

  // Optional production static frontend hosting
  const distDir = path.resolve(__dirname, '../tech-grid/dist')
  if (fs.existsSync(distDir) && env.serveClient) {
    app.use(express.static(distDir))
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'))
    })
  }

  // Global error handler
  app.use(globalErrorHandler)

  return app
}
