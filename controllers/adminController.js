const mongoose = require('mongoose');
const User = require('../models/User');
const Note = require('../models/Note');
const { getRecentEvents } = require('../events/appEvents');

/**
 * List all registered users without password hashes (admin only).
 * GET /api/admin/users
 */
async function getAllUsers(req, res, next) {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    return res.status(200).json({ users });
  } catch (err) {
    return next(err);
  }
}

/**
 * List all notes across all users with owner details (admin only).
 * GET /api/admin/notes
 */
async function getAllNotes(req, res, next) {
  try {
    const notes = await Note.find()
      .populate('owner', 'username email role')
      .sort({ createdAt: -1 });
    return res.status(200).json({ notes });
  } catch (err) {
    return next(err);
  }
}

/**
 * Update a user's RBAC role (admin only).
 * PATCH /api/admin/users/:id/role
 */
async function updateUserRole(req, res, next) {
  try {
    const { id } = req.params;
    const { role } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid user id' });
    }

    if (!['user', 'admin'].includes(role)) {
      return res.status(400).json({ message: "Role must be either 'user' or 'admin'" });
    }

    const updatedUser = await User.findByIdAndUpdate(
      id,
      { role },
      { returnDocument: 'after', runValidators: true }
    ).select('-password');

    if (!updatedUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.status(200).json({
      message: 'User role updated',
      user: updatedUser,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * View recent EventEmitter activity events (admin only).
 * GET /api/admin/events
 */
function getEvents(req, res) {
  const limit = Number(req.query.limit) || 50;
  return res.status(200).json({ events: getRecentEvents(limit) });
}

module.exports = {
  getAllUsers,
  getAllNotes,
  updateUserRole,
  getEvents,
};
