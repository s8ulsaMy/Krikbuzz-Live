local t = redis.call('TIME')
local nowMs = (tonumber(t[1]) * 1000) + math.floor(tonumber(t[2]) / 1000)
local windowMs = tonumber(ARGV[1])
local maxReq = tonumber(ARGV[2])
local cutoff = nowMs - windowMs

redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', cutoff)
local count = redis.call('ZCARD', KEYS[1])

if count >= maxReq then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  local retryAfterMs = windowMs
  if #oldest >= 2 then
    retryAfterMs = math.max(1, (tonumber(oldest[2]) + windowMs) - nowMs)
  end
  return { 0, 0, retryAfterMs }
end

redis.call('ZADD', KEYS[1], nowMs, ARGV[3])
redis.call('PEXPIRE', KEYS[1], windowMs)
local remaining = maxReq - (count + 1)
return { 1, remaining, 0 }
