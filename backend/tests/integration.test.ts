import request from 'supertest';
import { app, redisClient, rateLimiterService } from '../src/app';
import Redis from 'ioredis';

describe('Rate Limiter Integration Tests', () => {
  let redis: Redis;

  beforeAll(() => {
    redis = redisClient;
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
  });

  describe('Global rate limiting', () => {
    it('should allow requests under the limit', async () => {
      const response = await request(app).get('/api/data');

      expect(response.status).toBe(200);
      expect(response.headers['x-ratelimit-limit']).toBe('10');
      expect(response.headers['x-ratelimit-remaining']).toBe('9');
      expect(response.body.message).toContain('Success');
    });

    it('should reject requests over the limit', async () => {
      // Make 10 requests to hit the limit
      for (let i = 0; i < 10; i++) {
        await request(app).get('/api/data');
      }

      // 11th request should be rejected
      const response = await request(app).get('/api/data');

      expect(response.status).toBe(429);
      expect(response.headers['retry-after']).toBeDefined();
      expect(response.body.error).toBe('Too Many Requests');
    });

    it('should include rate limit headers', async () => {
      const response = await request(app).get('/api/data');

      expect(response.headers['x-ratelimit-limit']).toBeDefined();
      expect(response.headers['x-ratelimit-remaining']).toBeDefined();
      expect(response.headers['x-ratelimit-reset']).toBeDefined();
    });
  });

  describe('User-specific rate limiting', () => {
    it('should limit per user', async () => {
      // User 1: make 5 requests (limit)
      for (let i = 0; i < 5; i++) {
        await request(app).get('/api/user/user1/profile');
      }

      // User 1: should be rate limited
      const user1Response = await request(app).get('/api/user/user1/profile');
      expect(user1Response.status).toBe(429);

      // User 2: should still be allowed
      const user2Response = await request(app).get('/api/user/user2/profile');
      expect(user2Response.status).toBe(200);
    });
  });

  describe('Admin endpoints', () => {
    it('should get rate limit status', async () => {
      // Make some requests
      await request(app).get('/api/data');
      await request(app).get('/api/data');

      // Get status
      const response = await request(app).get('/admin/ratelimit/status/127.0.0.1');

      expect(response.status).toBe(200);
      expect(response.body.status).toBeDefined();
      expect(response.body.status.current).toBeGreaterThanOrEqual(0);
    });

    it('should reset rate limit', async () => {
      // Max out the limit
      for (let i = 0; i < 10; i++) {
        await request(app).get('/api/data');
      }

      // Verify rate limited
      const beforeReset = await request(app).get('/api/data');
      expect(beforeReset.status).toBe(429);

      // Reset
      await request(app).post('/admin/ratelimit/reset/127.0.0.1');

      // Should be allowed again
      const afterReset = await request(app).get('/api/data');
      expect(afterReset.status).toBe(200);
    });
  });

  describe('Health check', () => {
    it('should not be rate limited', async () => {
      // Make many requests to health check
      for (let i = 0; i < 20; i++) {
        const response = await request(app).get('/health');
        expect(response.status).toBe(200);
      }
    });
  });
});
