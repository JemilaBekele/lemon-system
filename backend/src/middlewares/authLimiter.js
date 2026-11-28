// Login brute-force limit. Every login attempt uses one point:
//   - 10 per email + IP address in 15 minutes
//   - 100 per IP address in an hour (many accounts tried from one place)
// Kept in memory, so the counts reset when the server restarts.
const { RateLimiterMemory } = require('rate-limiter-flexible');
const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');

const perAccount = new RateLimiterMemory({
  points: Number(process.env.LOGIN_ATTEMPTS_PER_ACCOUNT) || 10,
  duration: 15 * 60,
});
const perIp = new RateLimiterMemory({
  points: Number(process.env.LOGIN_ATTEMPTS_PER_IP) || 100,
  duration: 60 * 60,
});

const authLimiter = async (req, res, next) => {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const email = String(req.body?.email || '')
    .trim()
    .toLowerCase();
  try {
    await Promise.all([
      perIp.consume(ip),
      perAccount.consume(`${email}_${ip}`),
    ]);
    next();
  } catch (rejection) {
    if (rejection instanceof Error) {
      next(rejection);
      return;
    }
    const seconds = Math.ceil((rejection?.msBeforeNext || 60000) / 1000);
    res.set('Retry-After', String(seconds));
    next(
      new ApiError(
        httpStatus.TOO_MANY_REQUESTS,
        `Too many login attempts. Try again in ${Math.ceil(
          seconds / 60,
        )} minute(s).`,
      ),
    );
  }
};

module.exports = { authLimiter };
