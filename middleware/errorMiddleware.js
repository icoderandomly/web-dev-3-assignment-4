/**
 * Fallback 404 handler for unmatched routes (Express 5 safe).
 */
function notFoundHandler(req, res) {
  return res.status(404).json({ message: 'Route not found' });
}

/**
 * Centralized error-handling middleware.
 */
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ message: 'Invalid JSON payload' });
  }

  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({ message: messages.join(', ') });
  }

  if (err.name === 'CastError') {
    return res.status(400).json({ message: `Invalid ${err.path || 'identifier'}` });
  }

  if (err.code === 11000) {
    return res.status(409).json({ message: 'Duplicate value violates unique constraint' });
  }

  console.error('[error]', err);
  return res.status(500).json({ message: 'Internal server error' });
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
