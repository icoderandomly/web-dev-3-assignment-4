# Secure Connect and Communication Platform (Lab 4)

A Node.js, Express, MongoDB, JWT, bcrypt, EventEmitter, and Socket.IO backend implementing user authentication, role-based access control (RBAC), a protected Notes CRUD API, event-driven activity logging, and real-time room chat.

## Tech Stack (Strictly Allowed Libraries Only)
- **Runtime:** Node.js
- **Framework:** Express (`express`)
- **Authentication:** JSON Web Tokens (`jsonwebtoken`) + Password Hashing (`bcrypt`)
- **Database:** MongoDB via Mongoose (`mongoose`)
- **Real-Time Communication:** Socket.IO (`socket.io`)
- **Environment Config:** `dotenv`
- **Event-Driven Layer:** Node.js built-in `events` (`EventEmitter`)

---

## Setup & Run

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (already seeded in `.env`, template in `.env.example`):
   ```env
   PORT=5000
   MONGO_URI=mongodb://127.0.0.1:27017/secure_connect_lab4
   JWT_SECRET=super_secret_lab4_jwt_key_change_in_production
   JWT_EXPIRES_IN=1h
   BCRYPT_SALT_ROUNDS=10
   SOCKET_REQUIRE_AUTH=false
   ```
3. Ensure MongoDB is running locally on `127.0.0.1:27017`.
4. Start the server:
   ```bash
   npm start
   ```
   Expected console output:
   ```text
   [server] listening on http://localhost:5000
   ```
5. Open `http://localhost:5000` in your browser for the built-in test client, or test via Postman.

---

## API Endpoints

### Health
- `GET /api/health` → `200 OK` `{ "status": "ok", "timestamp": "..." }`

### Authentication (`/api/auth`)
- **`POST /api/auth/signup`**
  - Request body:
    ```json
    {
      "username": "victor",
      "email": "victor@example.com",
      "password": "123456"
    }
    ```
    *(Optional `"role": "user" | "admin"`, defaults to `"user"`)*
  - Response `201 Created`:
    ```json
    {
      "message": "User registered",
      "id": "f7cbca9b1af2a98e4bf03131",
      "username": "victor",
      "email": "victor@example.com"
    }
    ```
- **`POST /api/auth/login`**
  - Request body: `{ "email": "victor@example.com", "password": "123456" }` (or `{ "username", "password" }`)
  - Sets `Set-Cookie: token=<jwt>; HttpOnly` and returns `200 OK` `{ "message": "Login successful", "token": "...", "user": { "id", "username", "email", "role" } }`
- **`POST /api/auth/logout`** → Clears the `token` cookie (`200 OK`)
- **`GET /api/auth/me`** *(Protected)* → Returns the authenticated user's profile (`200 OK`)

### Protected Notes API (`/api/notes`)
> Accepts JWT via `Authorization: Bearer <token>` header or `Cookie: token=<token>`. Missing token returns `403 Forbidden` `{ "message": "No token provided" }`; invalid/expired token returns `401 Unauthorized`.

- **`POST /api/notes`** → Creates a note owned by `req.user.id` (`201 Created`)
- **`GET /api/notes`** → Lists the authenticated user's notes (`200 OK`)
- **`GET /api/notes/:id`** → Gets a single note (owner or `admin` only)
- **`PUT /api/notes/:id`** → Updates `title` and/or `content` (owner or `admin` only)
- **`DELETE /api/notes/:id`** → Deletes a note (owner or `admin` only)

### Admin & RBAC (`/api/admin`)
> Requires valid JWT **and** `role === "admin"` (`403 Forbidden` otherwise).

- **`GET /api/admin/users`** → Lists all users (password hashes excluded)
- **`GET /api/admin/notes`** → Lists all notes with populated owner metadata
- **`PATCH /api/admin/users/:id/role`** → Updates a user's role (`"user"` or `"admin"`)
- **`GET /api/admin/events`** → Returns recent `EventEmitter` activity logs

---

## Real-Time Chat (Socket.IO)

- Handshake reads JWT from `socket.handshake.auth.token`, `Authorization` header, `Cookie` header, or query param (`SOCKET_REQUIRE_AUTH=true` enforces JWT on every connection).
- Events listened by server:
  - `joinRoom` (`"general"` or `{ "room": "general", "username": "Aditi" }`)
  - `leaveRoom`
  - `chatMessage` (`{ "room": "general", "message": "Hey team, backend is ready", "username": "Aditi" }`)
  - `typing`
- Events emitted by server:
  - `roomJoined`, `systemMessage`, `chatMessage`, `typing`
- Server console logs:
  ```text
  [server] listening on http://localhost:5000
  User connected: <socketId>
  <socketId> joined room general
  [general] Aditi: Hey team, backend is ready
  ```

---

## Automated Verification

Run the end-to-end verification suite (tests signup, bcrypt hashing, JWT cookies & Bearer headers, Notes CRUD, cross-user ownership, Admin RBAC, EventEmitter logs, and real-time Socket.IO multi-client chat, then cleans up test records):

```bash
npm run verify
```
