import { Router } from 'express'
import {
  getSettings,
  updateSettings,
  createMessage,
  createRestockAlert,
  sendNotification,
} from '../controllers/storeController.js'
import { protect, authorize } from '../middleware/authMiddleware.js'

const router = Router()

router.get('/settings', getSettings)
router.put('/settings', protect, authorize('admin'), updateSettings)
router.post('/messages', createMessage)
router.post('/restock-alerts', createRestockAlert)
router.post('/notifications/send', sendNotification)

export default router
