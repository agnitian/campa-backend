const { verifyToken } = require('../utils/jwt');
const { User } = require('../models/User');

/** Verifies the JWT and attaches the user to req. */
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ message: 'Missing token' });

    const decoded = verifyToken(token);
    const user = await User.findById(decoded.userId);
    if (!user || !user.active) {
      return res.status(401).json({ message: 'Invalid token' });
    }

    req.user = user;
    req.auth = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}

/** Restricts a route to specific roles. Usage: requireRole('admin') */
function requireRole(...allowed) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: 'Unauthenticated' });
    if (!allowed.includes(req.user.role)) {
      return res.status(403).json({ message: 'Forbidden — insufficient role' });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
