import { Router } from 'express'
import {
  getAdminBootstrap,
  getAdminUsers,
  updateAdminUser,
  getMessages,
  markMessageRead,
  getRestockAlerts,
  getAuditLogs,
  getEmailLogs,
} from '../controllers/adminController.js'
import { protect, authorize } from '../middleware/authMiddleware.js'

const router = Router()

router.use(protect, authorize('admin'))

router.get('/bootstrap', getAdminBootstrap)
router.get('/users', getAdminUsers)
router.patch('/users/:uid', updateAdminUser)
router.get('/messages', getMessages)
router.patch('/messages/:id/read', markMessageRead)
router.get('/restock-alerts', getRestockAlerts)
router.get('/audit-logs', getAuditLogs)
router.get('/email-logs', getEmailLogs)

export default router
