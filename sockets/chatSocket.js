const jwt = require('jsonwebtoken');
const { parseCookies } = require('../middleware/authMiddleware');
const { appEvents } = require('../events/appEvents');

function extractSocketToken(socket) {
  if (socket.handshake.auth && socket.handshake.auth.token) {
    return socket.handshake.auth.token;
  }

  const authHeader = socket.handshake.headers?.authorization;
  if (authHeader && typeof authHeader === 'string') {
    const parts = authHeader.trim().split(/\s+/);
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer' && parts[1]) {
      return parts[1];
    }
  }

  const cookies = parseCookies(socket.handshake.headers?.cookie);
  if (cookies.token) {
    return cookies.token;
  }

  if (socket.handshake.query && socket.handshake.query.token) {
    return String(socket.handshake.query.token);
  }

  return null;
}

/**
 * Initialize Socket.IO real-time chat handlers and optional/enforced JWT handshake auth.
 * @param {import('socket.io').Server} io
 */
function initChatSocket(io) {
  io.use((socket, next) => {
    const token = extractSocketToken(socket);

    if (!token) {
      if (process.env.SOCKET_REQUIRE_AUTH === 'true') {
        return next(new Error('No token provided'));
      }
      socket.user = null;
      return next();
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.user = decoded;
      return next();
    } catch {
      return next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`User connected: ${socket.id}`);

    const handleJoinRoom = (payload) => {
      const rawRoom = typeof payload === 'string' ? payload : payload?.room;
      const room = rawRoom && String(rawRoom).trim() ? String(rawRoom).trim() : 'general';
      const providedUsername = typeof payload === 'object' && payload?.username ? String(payload.username).trim() : null;

      socket.join(room);
      socket.data.room = room;
      if (providedUsername && !socket.user?.username) {
        socket.data.username = providedUsername;
      }

      const displayName = socket.user?.username || socket.data.username || socket.id;
      console.log(`${socket.id} joined room ${room}`);

      socket.emit('roomJoined', {
        room,
        socketId: socket.id,
      });

      socket.to(room).emit('systemMessage', {
        room,
        message: `${displayName} joined room ${room}`,
        timestamp: new Date().toISOString(),
      });

      appEvents.emit('chat:roomJoined', {
        socketId: socket.id,
        room,
        username: displayName,
      });
    };

    const handleLeaveRoom = (payload) => {
      const rawRoom = typeof payload === 'string' ? payload : payload?.room;
      const room = rawRoom && String(rawRoom).trim() ? String(rawRoom).trim() : socket.data.room;
      if (!room) return;

      socket.leave(room);
      if (socket.data.room === room) {
        socket.data.room = null;
      }

      const displayName = socket.user?.username || socket.data.username || socket.id;
      socket.to(room).emit('systemMessage', {
        room,
        message: `${displayName} left room ${room}`,
        timestamp: new Date().toISOString(),
      });
    };

    const handleChatMessage = (payload) => {
      const data = typeof payload === 'string' ? { message: payload } : payload || {};
      const room = data.room && String(data.room).trim()
        ? String(data.room).trim()
        : socket.data.room || 'general';
      const messageText = data.message !== undefined ? String(data.message).trim() : '';

      if (!messageText) return;

      const sender =
        socket.user?.username ||
        (data.username && String(data.username).trim()) ||
        socket.data.username ||
        'Anonymous';

      console.log(`[${room}] ${sender}: ${messageText}`);

      io.to(room).emit('chatMessage', {
        room,
        sender,
        message: messageText,
        socketId: socket.id,
        timestamp: new Date().toISOString(),
      });

      appEvents.emit('chat:message', {
        socketId: socket.id,
        room,
        sender,
        message: messageText,
      });
    };

    socket.on('joinRoom', handleJoinRoom);
    socket.on('join', handleJoinRoom);
    socket.on('leaveRoom', handleLeaveRoom);
    socket.on('chatMessage', handleChatMessage);
    socket.on('message', handleChatMessage);

    socket.on('typing', (payload) => {
      const data = payload || {};
      const room = data.room || socket.data.room || 'general';
      const username = socket.user?.username || data.username || socket.data.username || 'Someone';
      socket.to(room).emit('typing', { room, username });
    });

    socket.on('disconnect', () => {
      console.log(`User disconnected: ${socket.id}`);
      appEvents.emit('chat:userDisconnected', {
        socketId: socket.id,
        username: socket.user?.username || socket.data.username || null,
      });
    });
  });
}

module.exports = initChatSocket;
