export function jsonParseErrorHandler(err, _req, res, next) {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body' });
  }
  next(err);
}

export function notFoundHandler(_req, res) {
  res.status(404).json({ error: 'API endpoint not found' });
}

export function globalErrorHandler(err, _req, res, _next) {
  const status = err.statusCode || 500;
  console.error('[Unhandled error]', err.message);
  res.status(status).json({ error: status === 500 ? 'Internal server error' : err.message });
}
