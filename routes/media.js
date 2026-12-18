import { Router } from 'express'
import { uploadImage, deleteImage } from '../controllers/mediaController.js'
import { protect, authorize } from '../middleware/authMiddleware.js'

const router = Router()

router.post('/upload', protect, authorize('admin'), uploadImage)
router.post('/delete', protect, authorize('admin'), deleteImage)

export default router
