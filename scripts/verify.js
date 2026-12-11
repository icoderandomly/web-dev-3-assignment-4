require('dotenv').config({ quiet: true });

const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const mongoose = require('mongoose');
const User = require('../models/User');
const Note = require('../models/Note');

const BASE_URL = `http://localhost:${Number(process.env.PORT) || 5000}`;
const WS_URL = `ws://localhost:${Number(process.env.PORT) || 5000}/socket.io/?EIO=4&transport=websocket`;

const runId = Date.now();
const testUsers = {
  victor: {
    username: `victor_${runId}`,
    email: `victor_${runId}@example.com`,
    password: '123456',
  },
  other: {
    username: `rohan_${runId}`,
    email: `rohan_${runId}@example.com`,
    password: 'password123',
  },
  admin: {
    username: `aditi_admin_${runId}`,
    email: `aditi_admin_${runId}@example.com`,
    password: 'adminpassword',
    role: 'admin',
  },
};

function startServerProcess() {
  const serverPath = path.join(__dirname, '..', 'server.js');
  const child = spawn(process.execPath, [serverPath], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';

  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  return {
    child,
    getStdout: () => stdout,
    getStderr: () => stderr,
  };
}

async function waitForServerReady(proc, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  const expectedLine = `[server] listening on ${BASE_URL}`;

  while (Date.now() < deadline) {
    if (proc.child.exitCode !== null) {
      throw new Error(`Server exited early with code ${proc.child.exitCode}: ${proc.getStderr()}`);
    }
    if (proc.getStdout().includes(expectedLine)) {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  throw new Error(`Timed out waiting for server startup. Stdout:\n${proc.getStdout()}\nStderr:\n${proc.getStderr()}`);
}

async function jsonRequest(urlPath, options = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, options);
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, headers: res.headers, data };
}

function connectSocketIO(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const events = [];
    const waiters = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        ws.close();
        reject(new Error('Socket.IO handshake timed out'));
      }
    }, 5000);

    function notifyWaiters(eventName, payload) {
      for (let i = waiters.length - 1; i >= 0; i--) {
        const w = waiters[i];
        if (w.eventName === eventName && (!w.predicate || w.predicate(payload))) {
          waiters.splice(i, 1);
          clearTimeout(w.timeout);
          w.resolve(payload);
        }
      }
    }

    ws.addEventListener('message', (msg) => {
      const raw = String(msg.data);

      if (raw === '2') {
        ws.send('3');
        return;
      }

      if (raw.startsWith('0')) {
        const authPayload = token ? JSON.stringify({ token }) : '';
        ws.send(`40${authPayload}`);
        return;
      }

      if (raw.startsWith('40')) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          const connectData = raw.length > 2 ? JSON.parse(raw.slice(2)) : {};
          resolve({
            sid: connectData.sid,
            emit(eventName, payload) {
              ws.send(`42${JSON.stringify([eventName, payload])}`);
            },
            waitForEvent(eventName, predicate, timeoutMs = 4000) {
              const existing = events.find(
                (e) => e.eventName === eventName && (!predicate || predicate(e.payload))
              );
              if (existing) {
                return Promise.resolve(existing.payload);
              }
              return new Promise((res, rej) => {
                const timeout = setTimeout(() => {
                  rej(new Error(`Timed out waiting for event '${eventName}'`));
                }, timeoutMs);
                waiters.push({ eventName, predicate, resolve: res, reject: rej, timeout });
              });
            },
            close() {
              ws.close();
            },
          });
        }
        return;
      }

      if (raw.startsWith('44')) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          const errData = raw.length > 2 ? JSON.parse(raw.slice(2)) : { message: 'Connect error' };
          ws.close();
          reject(new Error(errData.message || 'Connect error'));
        }
        return;
      }

      if (raw.startsWith('42')) {
        const [eventName, payload] = JSON.parse(raw.slice(2));
        events.push({ eventName, payload });
        notifyWaiters(eventName, payload);
      }
    });

    ws.addEventListener('error', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('WebSocket error'));
      }
    });
  });
}

async function cleanupDatabase() {
  const emails = Object.values(testUsers).map((u) => u.email.toLowerCase());
  await mongoose.connect(process.env.MONGO_URI);
  const users = await User.find({ email: { $in: emails } });
  const userIds = users.map((u) => u._id);
  await Note.deleteMany({ owner: { $in: userIds } });
  await User.deleteMany({ _id: { $in: userIds } });
  await mongoose.disconnect();
}

async function run() {
  const proc = startServerProcess();
  let socketA = null;
  let socketB = null;

  try {
    console.log('1. Waiting for server startup...');
    await waitForServerReady(proc);
    assert(proc.getStdout().includes(`[server] listening on ${BASE_URL}`), 'Missing startup log line');

    console.log('2. Testing unauthenticated & invalid-token blocking on /api/notes...');
    const noTokenRes = await jsonRequest('/api/notes');
    assert.strictEqual(noTokenRes.status, 403);
    assert.deepStrictEqual(noTokenRes.data, { message: 'No token provided' });

    const badTokenRes = await jsonRequest('/api/notes', {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.strictEqual(badTokenRes.status, 401);

    console.log('3. Testing signup, duplicate check, and bcrypt password hashing...');
    const signupRes = await jsonRequest('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(testUsers.victor),
    });
    assert.strictEqual(signupRes.status, 201);
    assert.strictEqual(signupRes.data.message, 'User registered');
    assert.strictEqual(signupRes.data.username, testUsers.victor.username);
    assert.strictEqual(signupRes.data.email, testUsers.victor.email);
    assert.ok(signupRes.data.id, 'Signup must return id');

    const dupSignupRes = await jsonRequest('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(testUsers.victor),
    });
    assert.strictEqual(dupSignupRes.status, 409);

    await mongoose.connect(process.env.MONGO_URI);
    const dbUser = await User.findById(signupRes.data.id);
    assert.ok(dbUser, 'User should exist in MongoDB');
    assert.notStrictEqual(dbUser.password, testUsers.victor.password);
    assert.ok(/^\$2[aby]\$/.test(dbUser.password), 'Password must be bcrypt-hashed');
    await mongoose.disconnect();

    console.log('4. Testing login, JWT cookie, and /api/auth/me...');
    const loginRes = await jsonRequest('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testUsers.victor.email,
        password: testUsers.victor.password,
      }),
    });
    assert.strictEqual(loginRes.status, 200);
    assert.ok(loginRes.data.token, 'Login must return JWT token');
    const setCookieHeader = loginRes.headers.get('set-cookie') || '';
    assert.ok(setCookieHeader.includes('token='), 'Login must set token cookie');
    const cookiePair = setCookieHeader.split(';')[0];

    const meRes = await jsonRequest('/api/auth/me', {
      headers: { Cookie: cookiePair },
    });
    assert.strictEqual(meRes.status, 200);
    assert.strictEqual(meRes.data.username, testUsers.victor.username);
    assert.strictEqual(meRes.data.password, undefined);

    console.log('5. Testing Notes CRUD with Cookie and Bearer JWT...');
    const note1Res = await jsonRequest('/api/notes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
      },
      body: JSON.stringify({
        title: 'My First Note',
        content: 'This is my first note of web dev -III',
      }),
    });
    assert.strictEqual(note1Res.status, 201);
    assert.deepStrictEqual(
      Object.keys(note1Res.data).sort(),
      ['_id', 'content', 'createdAt', 'owner', 'title', 'updatedAt']
    );
    assert.strictEqual(note1Res.data.owner, signupRes.data.id);

    const note2Res = await jsonRequest('/api/notes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginRes.data.token}`,
      },
      body: JSON.stringify({
        title: 'My Second Note',
        content: 'This is my second note of web dev -III',
      }),
    });
    assert.strictEqual(note2Res.status, 201);

    const listRes = await jsonRequest('/api/notes', {
      headers: { Cookie: cookiePair },
    });
    assert.strictEqual(listRes.status, 200);
    assert.ok(Array.isArray(listRes.data) && listRes.data.length === 2);
    assert.strictEqual(listRes.data[0].title, 'My First Note');
    assert.strictEqual(listRes.data[1].title, 'My Second Note');

    const getOneRes = await jsonRequest(`/api/notes/${note1Res.data._id}`, {
      headers: { Authorization: `Bearer ${loginRes.data.token}` },
    });
    assert.strictEqual(getOneRes.status, 200);

    const updateRes = await jsonRequest(`/api/notes/${note1Res.data._id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginRes.data.token}`,
      },
      body: JSON.stringify({ title: 'Updated First Note' }),
    });
    assert.strictEqual(updateRes.status, 200);
    assert.strictEqual(updateRes.data.title, 'Updated First Note');

    console.log('6. Testing cross-user isolation and RBAC...');
    await jsonRequest('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(testUsers.other),
    });
    const otherLogin = await jsonRequest('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testUsers.other.email,
        password: testUsers.other.password,
      }),
    });
    const otherToken = otherLogin.data.token;

    const forbiddenNoteRead = await jsonRequest(`/api/notes/${note1Res.data._id}`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    assert.strictEqual(forbiddenNoteRead.status, 403);

    const forbiddenNoteDelete = await jsonRequest(`/api/notes/${note1Res.data._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    assert.strictEqual(forbiddenNoteDelete.status, 403);

    const userAdminBlocked = await jsonRequest('/api/admin/users', {
      headers: { Authorization: `Bearer ${loginRes.data.token}` },
    });
    assert.strictEqual(userAdminBlocked.status, 403);

    await jsonRequest('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(testUsers.admin),
    });
    const adminLogin = await jsonRequest('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testUsers.admin.email,
        password: testUsers.admin.password,
      }),
    });
    const adminToken = adminLogin.data.token;

    const adminUsersRes = await jsonRequest('/api/admin/users', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(adminUsersRes.status, 200);
    assert.ok(Array.isArray(adminUsersRes.data.users));

    const adminNotesRes = await jsonRequest('/api/admin/notes', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(adminNotesRes.status, 200);
    assert.ok(Array.isArray(adminNotesRes.data.notes));

    const deleteRes = await jsonRequest(`/api/notes/${note2Res.data._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${loginRes.data.token}` },
    });
    assert.strictEqual(deleteRes.status, 200);

    const adminEventsRes = await jsonRequest('/api/admin/events', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(adminEventsRes.status, 200);
    const eventNames = adminEventsRes.data.events.map((e) => e.event);
    assert.ok(eventNames.includes('user:registered'), 'EventEmitter should log user:registered');
    assert.ok(eventNames.includes('user:loggedIn'), 'EventEmitter should log user:loggedIn');
    assert.ok(eventNames.includes('note:created'), 'EventEmitter should log note:created');
    assert.ok(eventNames.includes('note:updated'), 'EventEmitter should log note:updated');
    assert.ok(eventNames.includes('note:deleted'), 'EventEmitter should log note:deleted');

    console.log('7. Testing Socket.IO real-time chat & JWT handshake verification...');
    let invalidSocketRejected = false;
    try {
      await connectSocketIO('invalid.jwt.token');
    } catch (err) {
      invalidSocketRejected = true;
      assert.ok(err.message.includes('Invalid'), `Unexpected error: ${err.message}`);
    }
    assert.ok(invalidSocketRejected, 'Invalid JWT on Socket.IO handshake must be rejected');

    socketA = await connectSocketIO(adminToken);
    socketB = await connectSocketIO(otherToken);

    socketA.emit('joinRoom', { room: 'general' });
    socketB.emit('joinRoom', { room: 'general' });

    await socketA.waitForEvent('roomJoined');
    await socketB.waitForEvent('roomJoined');

    socketA.emit('chatMessage', {
      room: 'general',
      message: 'Hey team, backend is ready',
    });

    const msgForB = await socketB.waitForEvent(
      'chatMessage',
      (p) => p.message === 'Hey team, backend is ready'
    );
    assert.strictEqual(msgForB.sender, testUsers.admin.username);

    socketB.emit('chatMessage', {
      room: 'general',
      message: 'Testing chat now...',
    });

    const msgForA = await socketA.waitForEvent(
      'chatMessage',
      (p) => p.message === 'Testing chat now...'
    );
    assert.strictEqual(msgForA.sender, testUsers.other.username);

    // Give stdout a brief moment to flush
    await new Promise((r) => setTimeout(r, 150));
    const serverLogs = proc.getStdout();
    assert.ok(serverLogs.includes(`User connected: ${socketA.sid}`), 'Missing User connected log');
    assert.ok(serverLogs.includes(`${socketA.sid} joined room general`), 'Missing joined room log');
    assert.ok(
      serverLogs.includes(`[general] ${testUsers.admin.username}: Hey team, backend is ready`),
      'Missing chatMessage console log for client A'
    );
    assert.ok(
      serverLogs.includes(`[general] ${testUsers.other.username}: Testing chat now...`),
      'Missing chatMessage console log for client B'
    );

    console.log('All verification checks passed successfully!');
  } finally {
    if (socketA) socketA.close();
    if (socketB) socketB.close();
    proc.child.kill();
    await cleanupDatabase().catch((err) => {
      console.error('Cleanup error:', err.message);
    });
  }
}

run().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
