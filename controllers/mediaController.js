import { v2 as cloudinary } from 'cloudinary'
import { AppError, asyncHandler } from '../middleware/errorHandler.js'

export const uploadImage = asyncHandler(async (req, res) => {
  const { image, folder = 'techgrid/products' } = req.body || {}
  if (!image) throw new AppError('Missing image payload.', 400, 'VALIDATION_ERROR')

  const result = await cloudinary.uploader.upload(image, {
    folder,
    resource_type: 'image',
    transformation: [{ quality: 'auto', fetch_format: 'auto' }],
  })

  res.json({
    success: true,
    url: result.secure_url,
    publicId: result.public_id,
    width: result.width,
    height: result.height,
  })
})

export const deleteImage = asyncHandler(async (req, res) => {
  const { publicId } = req.body || {}
  if (!publicId) throw new AppError('Missing publicId.', 400, 'VALIDATION_ERROR')
  const result = await cloudinary.uploader.destroy(publicId)
  res.json({ success: true, ok: true, result })
})
