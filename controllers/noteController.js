const mongoose = require('mongoose');
const Note = require('../models/Note');
const { appEvents } = require('../events/appEvents');

function canAccessNote(note, user) {
  return note.owner.toString() === user.id || user.role === 'admin';
}

/**
 * Create a new note owned by the authenticated user.
 * POST /api/notes
 */
async function createNote(req, res, next) {
  try {
    const { title, content } = req.body || {};

    if (!title || !String(title).trim() || !content || !String(content).trim()) {
      return res.status(400).json({ message: 'Title and content are required' });
    }

    const note = await Note.create({
      title: String(title).trim(),
      content: String(content),
      owner: req.user.id,
    });

    appEvents.emit('note:created', {
      noteId: note._id.toString(),
      ownerId: req.user.id,
      title: note.title,
    });

    return res.status(201).json(note);
  } catch (err) {
    return next(err);
  }
}

/**
 * List all notes belonging to the authenticated user.
 * GET /api/notes
 */
async function getNotes(req, res, next) {
  try {
    const notes = await Note.find({ owner: req.user.id }).sort({ createdAt: 1 });
    return res.status(200).json(notes);
  } catch (err) {
    return next(err);
  }
}

/**
 * Get a single note by ID (owner or admin only).
 * GET /api/notes/:id
 */
async function getNoteById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid note id' });
    }

    const note = await Note.findById(id);
    if (!note) {
      return res.status(404).json({ message: 'Note not found' });
    }

    if (!canAccessNote(note, req.user)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    return res.status(200).json(note);
  } catch (err) {
    return next(err);
  }
}

/**
 * Update a note by ID (owner or admin only).
 * PUT /api/notes/:id
 */
async function updateNote(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid note id' });
    }

    const note = await Note.findById(id);
    if (!note) {
      return res.status(404).json({ message: 'Note not found' });
    }

    if (!canAccessNote(note, req.user)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const { title, content } = req.body || {};
    const updates = {};

    if (title !== undefined) {
      if (!String(title).trim()) {
        return res.status(400).json({ message: 'Title cannot be empty' });
      }
      updates.title = String(title).trim();
    }

    if (content !== undefined) {
      if (!String(content).trim()) {
        return res.status(400).json({ message: 'Content cannot be empty' });
      }
      updates.content = String(content);
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'Provide title or content to update' });
    }

    const updatedNote = await Note.findByIdAndUpdate(id, updates, {
      returnDocument: 'after',
      runValidators: true,
    });

    appEvents.emit('note:updated', {
      noteId: updatedNote._id.toString(),
      ownerId: req.user.id,
      title: updatedNote.title,
    });

    return res.status(200).json(updatedNote);
  } catch (err) {
    return next(err);
  }
}

/**
 * Delete a note by ID (owner or admin only).
 * DELETE /api/notes/:id
 */
async function deleteNote(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid note id' });
    }

    const note = await Note.findById(id);
    if (!note) {
      return res.status(404).json({ message: 'Note not found' });
    }

    if (!canAccessNote(note, req.user)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    await Note.findByIdAndDelete(id);

    appEvents.emit('note:deleted', {
      noteId: note._id.toString(),
      ownerId: req.user.id,
    });

    return res.status(200).json({
      message: 'Note deleted',
      id: note._id.toString(),
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createNote,
  getNotes,
  getNoteById,
  updateNote,
  deleteNote,
};
