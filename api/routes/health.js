import express from 'express';
import db from '../lib/db.js';
import { checkHealth as cdnHealth, cdnConfig } from '../lib/kroomboxCdn.js';

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const dbStart = Date.now();
    await db.query('SELECT 1');
    const dbMs = Date.now() - dbStart;

    // CDN health check (non-blocking — don't bring API down if CDN is slow)
    let cdnStatus = 'unknown', cdnDetail = null;
    try {
      cdnDetail = await Promise.race([
        cdnHealth(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))
      ]);
      cdnStatus = cdnDetail === 'ok' ? 'ok' : 'error';
    } catch {
      cdnStatus = 'unavailable';
      cdnDetail = 'timeout';
    }

    res.json({
      status: 'UP',
      api: 'ok',
      database: 'ok',
      databaseLatencyMs: dbMs,
      cdn: cdnStatus,
      cdnDetail,
      cdnConfigured: cdnConfig(),
      timestamp: new Date().toISOString(),
      version: '1.1.0'
    });
  } catch {
    res.status(503).json({ status: 'DOWN', api: 'error', database: 'DOWN' });
  }
});

export default router;
