import { Router } from 'express';
import { checkDbHealth } from '../config/db.js';
import { isRedisConfigured, isRedisReady } from '../config/redis.js';

const router = Router();

router.get('/', async (_req, res) => {
  const db = await checkDbHealth();
  res.json({
    status: 'ok',
    db,
    redis: { configured: isRedisConfigured(), ready: isRedisReady() },
  });
});

export default router;
