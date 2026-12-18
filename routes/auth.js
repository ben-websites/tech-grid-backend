import { Router } from 'express'
import {
  register,
  login,
  refreshSession,
  logout,
  getMe,
  updateProfile,
  changePassword,
} from '../controllers/authController.js'
import { protect } from '../middleware/authMiddleware.js'
import { authLimiter } from '../middleware/rateLimiter.js'

const router = Router()

router.post('/register', authLimiter, register)
router.post('/login', authLimiter, login)
router.post('/refresh', refreshSession)
router.post('/logout', logout)

router.get('/me', protect, getMe)
router.patch('/profile', protect, updateProfile)
router.patch('/change-password', protect, changePassword)

export default router
