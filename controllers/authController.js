const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { appEvents } = require('../events/appEvents');

const ALLOWED_ROLES = ['user', 'admin'];

/**
 * Register a new user with a bcrypt-hashed password.
 * POST /api/auth/signup
 */
async function signup(req, res, next) {
  try {
    const { username, email, password, role } = req.body || {};

    if (!username || !email || !password) {
      return res.status(400).json({ message: 'Username, email, and password are required' });
    }

    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const assignedRole = role !== undefined ? role : 'user';
    if (!ALLOWED_ROLES.includes(assignedRole)) {
      return res.status(400).json({ message: "Role must be either 'user' or 'admin'" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedUsername = String(username).trim();

    const existingUser = await User.findOne({
      $or: [{ email: normalizedEmail }, { username: normalizedUsername }],
    });

    if (existingUser) {
      return res.status(409).json({ message: 'User with this email or username already exists' });
    }

    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS) || 10;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    const user = await User.create({
      username: normalizedUsername,
      email: normalizedEmail,
      password: hashedPassword,
      role: assignedRole,
    });

    appEvents.emit('user:registered', {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      role: user.role,
    });

    return res.status(201).json({
      message: 'User registered',
      id: user._id.toString(),
      username: user.username,
      email: user.email,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Authenticate a user, issue a signed JWT, and set an httpOnly cookie.
 * POST /api/auth/login
 */
async function login(req, res, next) {
  try {
    const { email, username, password } = req.body || {};

    if ((!email && !username) || !password) {
      return res.status(400).json({ message: 'Email (or username) and password are required' });
    }

    const query = email
      ? { email: String(email).trim().toLowerCase() }
      : { username: String(username).trim() };

    const user = await User.findOne(query);
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const payload = {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      role: user.role,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '1h',
    });

    res.cookie('token', token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 1000,
    });

    appEvents.emit('user:loggedIn', {
      id: user._id.toString(),
      username: user.username,
      role: user.role,
    });

    return res.status(200).json({
      message: 'Login successful',
      token,
      user: payload,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Clear the JWT cookie.
 * POST /api/auth/logout
 */
function logout(req, res) {
  res.clearCookie('token');
  return res.status(200).json({ message: 'Logged out successfully' });
}

/**
 * Return the authenticated user's profile.
 * GET /api/auth/me
 */
async function getMe(req, res, next) {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.status(200).json({
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  signup,
  login,
  logout,
  getMe,
};
