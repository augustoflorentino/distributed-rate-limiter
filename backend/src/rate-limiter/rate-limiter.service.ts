import Redis from 'ioredis';
import { readFileSync } from 'fs';
import { join } from 'path';
import { logger } from '../common/logger';

export interface RateLimitConfig {
  maxRequests: number;
  windowSizeMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetTime: number;
  retryAfterMs?: number;
}

export class RateLimiterService {
  private redis: Redis;
  private luaScript: string;
  private luaScriptSha?: string;

  constructor(redisClient: Redis) {
    this.redis = redisClient;
    const scriptPath = join(__dirname, '../../scripts/sliding-window.lua');
    this.luaScript = readFileSync(scriptPath, 'utf-8');
    this.loadScript();
  }

  private async loadScript(): Promise<void> {
    try {
      this.luaScriptSha = await this.redis.script('LOAD', this.luaScript) as string;
      logger.info(`Lua script loaded with SHA: ${this.luaScriptSha}`);
    } catch (error) {
      logger.error('Failed to load Lua script:', error);
    }
  }

  async checkRateLimit(identifier: string, config: RateLimitConfig): Promise<RateLimitResult> {
    const key = `ratelimit:${identifier}`;
    const now = Date.now();

    try {
      const result = await this.executeScript(key, now, config.windowSizeMs, config.maxRequests);
      const [allowed, remaining, resetTime] = result as number[];

      const rateLimitResult: RateLimitResult = {
        allowed: allowed === 1,
        remaining,
        resetTime,
      };

      if (!rateLimitResult.allowed) {
        rateLimitResult.retryAfterMs = Math.max(0, resetTime - now);
      }

      return rateLimitResult;
    } catch (error) {
      logger.error('Rate limit check failed:', error);
      return {
        allowed: true,
        remaining: config.maxRequests,
        resetTime: now + config.windowSizeMs,
      };
    }
  }

  private async executeScript(
    key: string,
    now: number,
    windowSizeMs: number,
    maxRequests: number
  ): Promise<unknown> {
    try {
      if (this.luaScriptSha) {
        return await this.redis.evalsha(
          this.luaScriptSha,
          1,
          key,
          now.toString(),
          windowSizeMs.toString(),
          maxRequests.toString()
        );
      }
    } catch (error: any) {
      if (error.message.includes('NOSCRIPT')) {
        await this.loadScript();
      }
    }

    return await this.redis.eval(
      this.luaScript,
      1,
      key,
      now.toString(),
      windowSizeMs.toString(),
      maxRequests.toString()
    );
  }

  async resetRateLimit(identifier: string): Promise<void> {
    const key = `ratelimit:${identifier}`;
    await this.redis.del(key, `${key}:counter`);
  }

  async getRateLimitStatus(
    identifier: string,
    config: RateLimitConfig
  ): Promise<{ current: number; limit: number; windowSizeMs: number }> {
    const key = `ratelimit:${identifier}`;
    const now = Date.now();
    const windowStart = now - config.windowSizeMs;

    await this.redis.zremrangebyscore(key, '-inf', windowStart);
    const current = await this.redis.zcard(key);

    return {
      current,
      limit: config.maxRequests,
      windowSizeMs: config.windowSizeMs,
    };
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}
