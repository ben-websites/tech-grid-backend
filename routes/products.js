import { Router } from 'express'
import {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  updateProductStock,
  updateProductSale,
  applyBulkSale,
  addProductReview,
} from '../controllers/productController.js'
import { protect, authorize } from '../middleware/authMiddleware.js'

const router = Router()

router.get('/', getProducts)
router.get('/:id', getProductById)

router.post('/bulk-sale', protect, authorize('admin'), applyBulkSale)
router.post('/', protect, authorize('admin'), createProduct)
router.put('/:id', protect, authorize('admin'), updateProduct)
router.delete('/:id', protect, authorize('admin'), deleteProduct)
router.patch('/:id/stock', protect, authorize('admin'), updateProductStock)
router.patch('/:id/sale', protect, authorize('admin'), updateProductSale)

router.post('/:id/reviews', protect, addProductReview)

export default router
