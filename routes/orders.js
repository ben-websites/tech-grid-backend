import { Router } from 'express'
import {
  verifyOrder,
  trackOrder,
  getOrders,
  createOrder,
  updateOrderStatus,
} from '../controllers/orderController.js'
import { protect } from '../middleware/authMiddleware.js'

const router = Router()

router.post('/verify', verifyOrder)
router.get('/track/:query', trackOrder)

router.get('/', protect, getOrders)
router.post('/', protect, createOrder)
router.patch('/:id/status', protect, updateOrderStatus)

export default router
