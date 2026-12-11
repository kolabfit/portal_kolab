import { randomBytes } from 'node:crypto';

export function requestTelemetry(record) {
  return (req, res, next) => {
    const start = performance.now();
    const incoming = req.get('traceparent')?.match(/^00-(?!0{32})([a-f0-9]{32})-(?!0{16})([a-f0-9]{16})-[a-f0-9]{2}$/);
    const traceId = incoming?.[1] ?? randomBytes(16).toString('hex');
    const spanId = randomBytes(8).toString('hex');
    req.traceparent = `00-${traceId}-${spanId}-01`;
    const complete = () => {
      const route = typeof req.route?.path === 'string' && !req.route.path.includes('*')
        ? (req.baseUrl + req.route.path).replace(/\/$/, '') || '/'
        : '(unmatched)';
      record({
        traceId, spanId, parentSpanId: incoming?.[2] ?? null, route,
        method: req.method, status: res.writableFinished ? res.statusCode : 499,
        durationMs: Math.round(performance.now() - start),
      });
    };
    res.once('close', complete);
    next();
  };
}
