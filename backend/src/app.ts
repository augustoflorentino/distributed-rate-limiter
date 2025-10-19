import express, { Request, Response } from 'express';
import { RateLimiterService } from './rate-limiter/rate-limiter.service';
import { createRateLimiter } from './rate-limiter/rate-limiter.middleware';
import { createRedisClient } from './common/redis';
import { logger } from './common/logger';

const app = express();
app.use(express.json());

const redisClient = createRedisClient();
const rateLimiterService = new RateLimiterService(redisClient);

const globalRateLimiter = createRateLimiter({
  service: rateLimiterService,
  config: {
    maxRequests: parseInt(process.env.DEFAULT_MAX_REQUESTS || '10'),
    windowSizeMs: parseInt(process.env.DEFAULT_WINDOW_SIZE_MS || '60000'),
  },
});

app.use((req, res, next) => {
  if (req.path === '/health') {
    return next();
  }
  return globalRateLimiter(req, res, next);
});

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

app.get('/api/data', (_req: Request, res: Response) => {
  res.json({
    message: 'Success! Request allowed by rate limiter.',
    timestamp: Date.now(),
    instanceId: process.env.INSTANCE_ID || 'default',
  });
});

app.post('/api/expensive', (_req: Request, res: Response) => {
  res.json({
    message: 'Expensive operation completed.',
    timestamp: Date.now(),
    instanceId: process.env.INSTANCE_ID || 'default',
  });
});

app.get('/api/user/:userId/profile', async (req: Request, res: Response) => {
  const userId = req.params.userId;
  const identifier = `user:${userId}`;

  const result = await rateLimiterService.checkRateLimit(identifier, {
    maxRequests: 5,
    windowSizeMs: 30000,
  });

  res.setHeader('X-RateLimit-Limit', 5);
  res.setHeader('X-RateLimit-Remaining', result.remaining);
  res.setHeader('X-RateLimit-Reset', result.resetTime);

  if (!result.allowed) {
    const retryAfterSeconds = Math.ceil((result.retryAfterMs || 0) / 1000);
    res.setHeader('Retry-After', retryAfterSeconds);

    return res.status(429).json({
      error: 'Too Many Requests',
      message: `User ${userId} rate limit exceeded.`,
    });
  }

  return res.json({
    userId,
    message: 'User profile data',
    timestamp: Date.now(),
  });
});

app.get('/admin/ratelimit/status/:identifier', async (req: Request, res: Response) => {
  try {
    const identifier = req.params.identifier;
    const status = await rateLimiterService.getRateLimitStatus(identifier, {
      maxRequests: 10,
      windowSizeMs: 60000,
    });

    res.json({ identifier, status });
  } catch (error) {
    logger.error('Failed to get rate limit status:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/admin/ratelimit/reset/:identifier', async (req: Request, res: Response) => {
  try {
    const identifier = req.params.identifier;
    await rateLimiterService.resetRateLimit(identifier);
    res.json({ message: `Rate limit reset for ${identifier}` });
  } catch (error) {
    logger.error('Failed to reset rate limit:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.use((err: Error, _req: Request, res: Response, _next: any) => {
  logger.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

export { app, rateLimiterService, redisClient };
