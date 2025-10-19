local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_size = tonumber(ARGV[2])
local max_requests = tonumber(ARGV[3])

local window_start = now - window_size

redis.call('ZREMRANGEBYSCORE', key, '-inf', window_start)
local current_count = redis.call('ZCARD', key)

if current_count < max_requests then
  redis.call('ZADD', key, now, now .. ':' .. redis.call('INCR', key .. ':counter'))
  redis.call('PEXPIRE', key, window_size)

  local remaining = max_requests - current_count - 1
  local reset_time = now + window_size

  return {1, remaining, reset_time}
else
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldest_timestamp = tonumber(oldest[2])
  local reset_time = oldest_timestamp + window_size

  return {0, 0, reset_time}
end
