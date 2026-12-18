import { Router } from 'express'
import {
  getCoupons,
  validateCoupon,
  saveCoupon,
  deleteCoupon,
} from '../controllers/couponController.js'
import { protect, authorize } from '../middleware/authMiddleware.js'

const router = Router()

router.get('/', getCoupons)
router.post('/validate', validateCoupon)
router.post('/', protect, authorize('admin'), saveCoupon)
router.delete('/:code', protect, authorize('admin'), deleteCoupon)

export default router
