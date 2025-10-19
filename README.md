# Distributed Rate Limiter

Testing out rate limiting with Redis + Lua scripts across multiple backend instances.

## What is this?

A simple POC to see if I could implement a distributed rate limiter that works correctly when you have multiple backend servers sharing the same Redis instance.

The main idea: use Redis sorted sets + Lua scripts to make everything atomic. This way it doesn't matter which backend instance handles the request - the rate limit is consistent.

## Why Lua?

Redis Lua scripts run atomically, so there's no race conditions when multiple servers are checking/updating limits at the same time. Without this, you'd get weird edge cases where the limit doesn't work properly.

I'm using the sliding window algorithm instead of fixed windows because it's more accurate and doesn't have the "burst at the edge" problem.

## Stack

- Node.js + TypeScript + Express
- Redis for shared state
- ioredis client
- Nginx for load balancing
- Docker for running everything

## How to run

```bash
docker-compose up -d
```

This starts:
- 3 backend instances (ports 3001, 3002, 3003)
- Redis (port 6380)
- Nginx load balancer (port 8080)

Test it:

```bash
# Make some requests
curl http://localhost:8080/api/data

# Spam it to hit the limit (default: 10 req/min)
for i in {1..12}; do curl http://localhost:8080/api/data; done
```

You'll see the first 10 succeed, then 429 Too Many Requests.

Check the response headers - they show limit/remaining/reset time.

## Endpoints

- `GET /health` - no rate limit
- `GET /api/data` - global rate limit (10/min per IP)
- `GET /api/user/:userId/profile` - per-user limit (5/30sec)
- `POST /api/expensive` - same global limit
- `GET /admin/ratelimit/status/:id` - check current status
- `POST /admin/ratelimit/reset/:id` - reset a limit

## Structure

```
backend/
├── src/
│   ├── rate-limiter/
│   │   ├── rate-limiter.service.ts    # Main logic
│   │   └── rate-limiter.middleware.ts # Express middleware
│   ├── common/
│   │   ├── redis.ts
│   │   └── logger.ts
│   ├── app.ts
│   └── main.ts
├── scripts/
│   └── sliding-window.lua             # The actual rate limit logic
└── tests/
```

The Lua script is pretty simple - it:
1. Removes old entries outside the time window
2. Counts current requests
3. Either adds the new request or rejects it
4. Returns `{allowed, remaining, reset_time}`

## Testing

```bash
cd backend
npm test
```

Has some basic unit + integration tests to make sure it actually works.

## Notes

- If Redis goes down, requests are allowed (fail-open). Could change this to fail-closed if you need stricter security.
- Uses EVALSHA to cache the Lua script for better performance
- Each request adds an entry to a Redis sorted set with timestamp as score
- Entries expire automatically so memory doesn't leak

## Things I learned

- Lua scripts in Redis are actually pretty simple to use
- The sliding window algorithm is way better than fixed windows
- Load balancing with docker-compose + nginx is straightforward
- Testing distributed systems is annoying but doable

## TODO

- [ ] Add Redis cluster support
- [ ] Try token bucket algorithm for comparison
- [ ] Benchmark to see actual performance numbers

---

**Author:** [Augusto Florentino](https://augustoflorentino.com)
