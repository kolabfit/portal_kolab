import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { requireSession } from '../lib/session.js';
import { requestTelemetry } from '../lib/requestTelemetry.js';

const router = express.Router();
const services = ['portal_kolab', 'presencekolab', 'socialcreditkolab'];
const capacity = 2000;
const windowMs = 60 * 60 * 1000;
const events = new Map(services.map(service => [service, []]));
const tracePattern = /^(?!0{32})[a-f0-9]{32}$/;
const spanPattern = /^(?!0{16})[a-f0-9]{16}$/;
const digest = value => createHash('sha256').update(value).digest();

function record(service, entry) {
  const buffer = events.get(service);
  buffer.push({ ...entry, service, timestamp: Date.now() });
  if (buffer.length > capacity) buffer.shift();
}

const observePortal = requestTelemetry(entry => record('portal_kolab', entry));

export function observeApplicationRequests(req, res, next) {
  if (/^\/api\/observability(?:\/|$)/i.test(req.path)) return next();
  observePortal(req, res, next);
}

router.post('/ingest/:service', (req, res, next) => {
  const { service } = req.params;
  const keys = {
    presencekolab: process.env.OBSERVABILITY_PRESENCE_KEY,
    socialcreditkolab: process.env.OBSERVABILITY_SOCIAL_CREDIT_KEY,
  };
  const expected = Object.hasOwn(keys, service) && keys[service];
  const supplied = req.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!expected || !supplied || !timingSafeEqual(digest(expected), digest(supplied))) {
    return res.sendStatus(401);
  }
  next();
}, express.json({ limit: '2kb' }), (req, res) => {
  const { traceId, spanId, parentSpanId, route, method, status, durationMs } = req.body ?? {};
  if (typeof traceId !== 'string' || !tracePattern.test(traceId)
    || typeof spanId !== 'string' || !spanPattern.test(spanId)
    || (parentSpanId !== null && (typeof parentSpanId !== 'string' || !spanPattern.test(parentSpanId)))
    || typeof route !== 'string' || route.length > 180 || !/^(?:\(unmatched\)|\/[a-zA-Z0-9_/.{}:?*\-]*)$/.test(route)
    || typeof method !== 'string' || !/^[A-Z]{3,20}$/.test(method)
    || !Number.isInteger(status) || status < 100 || status > 599
    || !Number.isInteger(durationMs) || durationMs < 0 || durationMs > 86_400_000) {
    return res.sendStatus(400);
  }
  record(req.params.service, { traceId, spanId, parentSpanId, route, method, status, durationMs });
  return res.sendStatus(204);
});

router.use(requireSession, (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  next();
});

router.get('/', (req, res) => {
  const cutoff = Date.now() - windowMs;
  const recent = services.flatMap(service => events.get(service).filter(item => item.timestamp >= cutoff));
  const metrics = services.map(service => {
    const rows = recent.filter(item => item.service === service);
    const durations = rows.map(item => item.durationMs).sort((a, b) => a - b);
    return {
      service,
      requests: rows.length,
      errors: rows.filter(item => item.status >= 500).length,
      p95Ms: durations[Math.ceil(durations.length * 0.95) - 1] ?? null,
      lastSeen: rows.at(-1)?.timestamp ?? null,
      sampleLimitReached: rows.length === capacity,
    };
  });
  const service = req.query.service;
  const level = req.query.level;
  const logs = recent
    .filter(item => (!services.includes(service) || item.service === service)
      && (level !== 'error' || item.status >= 500)
      && (level !== 'warn' || (item.status >= 400 && item.status < 500)))
    .sort((a, b) => b.timestamp - a.timestamp).slice(0, 100);
  res.json({ metrics, logs });
});

router.get('/traces/:traceId', (req, res) => {
  const { traceId } = req.params;
  if (!tracePattern.test(traceId)) return res.sendStatus(400);
  const cutoff = Date.now() - windowMs;
  const spans = services.flatMap(service => events.get(service)
    .filter(item => item.timestamp >= cutoff && item.traceId === traceId));
  spans.sort((a, b) => (a.timestamp - a.durationMs) - (b.timestamp - b.durationMs));
  res.json({ spans });
});

export default router;
