import { Request, Response, NextFunction } from 'express';
import { RateLimiterService, RateLimitConfig } from './rate-limiter.service';
import { logger } from '../common/logger';

export interface RateLimiterOptions {
  service: RateLimiterService;
  config: RateLimitConfig;
  keyGenerator?: (req: Request) => string;
  onRateLimitExceeded?: (req: Request, res: Response) => void;
}

const defaultKeyGenerator = (req: Request): string => {
  return req.ip || req.socket.remoteAddress || 'unknown';
};

const defaultRateLimitHandler = (_req: Request, res: Response): void => {
  res.status(429).json({
    error: 'Too Many Requests',
    message: 'Rate limit exceeded. Please try again later.',
  });
};

export function createRateLimiter(options: RateLimiterOptions) {
  const {
    service,
    config,
    keyGenerator = defaultKeyGenerator,
    onRateLimitExceeded = defaultRateLimitHandler,
  } = options;

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const identifier = keyGenerator(req);
      const result = await service.checkRateLimit(identifier, config);

      res.setHeader('X-RateLimit-Limit', config.maxRequests);
      res.setHeader('X-RateLimit-Remaining', result.remaining);
      res.setHeader('X-RateLimit-Reset', result.resetTime);

      if (!result.allowed) {
        const retryAfterSeconds = Math.ceil((result.retryAfterMs || 0) / 1000);
        res.setHeader('Retry-After', retryAfterSeconds);

        logger.warn('Rate limit exceeded', {
          identifier,
          path: req.path,
          retryAfterSeconds,
        });

        return onRateLimitExceeded(req, res);
      }

      next();
    } catch (error) {
      logger.error('Rate limiter middleware error:', error);
      next();
    }
  };
}
