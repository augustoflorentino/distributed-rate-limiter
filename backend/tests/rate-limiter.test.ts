import { RateLimiterService } from '../src/rate-limiter/rate-limiter.service';
import Redis from 'ioredis';

describe('RateLimiterService', () => {
  let redis: Redis;
  let rateLimiter: RateLimiterService;

  beforeAll(() => {
    redis = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379'),
    });
    rateLimiter = new RateLimiterService(redis);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
  });

  describe('checkRateLimit', () => {
    it('should allow requests under the limit', async () => {
      const identifier = 'test-user-1';
      const config = { maxRequests: 5, windowSizeMs: 10000 };

      // First request should be allowed
      const result1 = await rateLimiter.checkRateLimit(identifier, config);
      expect(result1.allowed).toBe(true);
      expect(result1.remaining).toBe(4);

      // Second request should be allowed
      const result2 = await rateLimiter.checkRateLimit(identifier, config);
      expect(result2.allowed).toBe(true);
      expect(result2.remaining).toBe(3);
    });

    it('should reject requests over the limit', async () => {
      const identifier = 'test-user-2';
      const config = { maxRequests: 3, windowSizeMs: 10000 };

      // Make 3 requests (up to the limit)
      await rateLimiter.checkRateLimit(identifier, config);
      await rateLimiter.checkRateLimit(identifier, config);
      await rateLimiter.checkRateLimit(identifier, config);

      // 4th request should be rejected
      const result = await rateLimiter.checkRateLimit(identifier, config);
      expect(result.allowed).toBe(false);
      expect(result.remaining).toBe(0);
      expect(result.retryAfterMs).toBeGreaterThan(0);
    });

    it('should implement sliding window correctly', async () => {
      const identifier = 'test-user-3';
      const config = { maxRequests: 2, windowSizeMs: 1000 };

      // Make 2 requests
      await rateLimiter.checkRateLimit(identifier, config);
      await rateLimiter.checkRateLimit(identifier, config);

      // Should be rate limited
      const rejectedResult = await rateLimiter.checkRateLimit(identifier, config);
      expect(rejectedResult.allowed).toBe(false);

      // Wait for window to pass
      await new Promise((resolve) => setTimeout(resolve, 1100));

      // Should be allowed again (sliding window cleared)
      const allowedResult = await rateLimiter.checkRateLimit(identifier, config);
      expect(allowedResult.allowed).toBe(true);
    });

    it('should handle different identifiers independently', async () => {
      const config = { maxRequests: 2, windowSizeMs: 10000 };

      // User 1 makes 2 requests
      await rateLimiter.checkRateLimit('user-1', config);
      await rateLimiter.checkRateLimit('user-1', config);

      // User 1 should be rate limited
      const user1Result = await rateLimiter.checkRateLimit('user-1', config);
      expect(user1Result.allowed).toBe(false);

      // User 2 should still be allowed
      const user2Result = await rateLimiter.checkRateLimit('user-2', config);
      expect(user2Result.allowed).toBe(true);
    });
  });

  describe('resetRateLimit', () => {
    it('should reset rate limit for identifier', async () => {
      const identifier = 'test-user-4';
      const config = { maxRequests: 2, windowSizeMs: 10000 };

      // Max out the rate limit
      await rateLimiter.checkRateLimit(identifier, config);
      await rateLimiter.checkRateLimit(identifier, config);

      // Verify rate limited
      const beforeReset = await rateLimiter.checkRateLimit(identifier, config);
      expect(beforeReset.allowed).toBe(false);

      // Reset
      await rateLimiter.resetRateLimit(identifier);

      // Should be allowed again
      const afterReset = await rateLimiter.checkRateLimit(identifier, config);
      expect(afterReset.allowed).toBe(true);
    });
  });

  describe('getRateLimitStatus', () => {
    it('should return current status', async () => {
      const identifier = 'test-user-5';
      const config = { maxRequests: 5, windowSizeMs: 10000 };

      // Make 2 requests
      await rateLimiter.checkRateLimit(identifier, config);
      await rateLimiter.checkRateLimit(identifier, config);

      // Check status
      const status = await rateLimiter.getRateLimitStatus(identifier, config);
      expect(status.current).toBe(2);
      expect(status.limit).toBe(5);
      expect(status.windowSizeMs).toBe(10000);
    });
  });
});
