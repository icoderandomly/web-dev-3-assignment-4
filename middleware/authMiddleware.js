const jwt = require('jsonwebtoken');

/**
 * Parse an HTTP Cookie header string into a key-value map without external packages.
 * @param {string | undefined} cookieHeader
 * @returns {Record<string, string>}
 */
function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return cookies;
  }

  for (const pair of cookieHeader.split(';')) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex === -1) continue;

    const key = pair.slice(0, eqIndex).trim();
    const rawValue = pair.slice(eqIndex + 1).trim();
    if (!key) continue;

    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }

  return cookies;
}

/**
 * Extract a JWT from Authorization: Bearer <token> or Cookie: token=<token>.
 * @param {import('express').Request} req
 * @returns {string | null}
 */
function extractTokenFromRequest(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && typeof authHeader === 'string') {
    const parts = authHeader.trim().split(/\s+/);
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer' && parts[1]) {
      return parts[1];
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  if (cookies.token) {
    return cookies.token;
  }

  return null;
}

/**
 * Verify JWT on protected routes and attach decoded claims to req.user.
 */
function verifyToken(req, res, next) {
  const token = extractTokenFromRequest(req);
  if (!token) {
    return res.status(403).json({ message: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    return next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}

/**
 * Enforce role-based access control (RBAC) for one or more allowed roles.
 * @param {...string} allowedRoles
 */
function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Access denied: insufficient permissions' });
    }
    return next();
  };
}

module.exports = {
  parseCookies,
  extractTokenFromRequest,
  verifyToken,
  authorizeRoles,
};
