export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'SERVER_ERROR') {
    super(message)
    this.statusCode = statusCode
    this.status = statusCode
    this.code = code
    this.isOperational = true
    Error.captureStackTrace?.(this, this.constructor)
  }
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next)
  }
}

export function notFoundHandler(req, _res, next) {
  next(new AppError(`API endpoint not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND'))
}

export function globalErrorHandler(err, _req, res, _next) {
  let statusCode = err.statusCode || err.status || 500
  let message = err.message || 'Internal server error'
  let code = err.code || 'INTERNAL_ERROR'

  if (err.name === 'JsonWebTokenError') {
    statusCode = 401
    message = 'Invalid authentication token. Please sign in again.'
    code = 'INVALID_TOKEN'
  } else if (err.name === 'TokenExpiredError') {
    statusCode = 401
    message = 'Your session token has expired. Refreshing session...'
    code = 'TOKEN_EXPIRED'
  }

  if (statusCode >= 500) {
    console.error('[TechGrid Express Error]', err)
  }

  res.status(statusCode).json({
    success: false,
    error: message,
    code,
  })
}
