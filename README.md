# R.L. Traders — Backend (JWT + Role-Based Auth)

Express + MongoDB backend that handles authentication for the three roles:

- **admin** — email + password
- **counter** — 6-digit PIN
- **delivery** — 6-digit PIN

All credentials are stored as **bcrypt hashes**. On successful login the API returns a **JWT** (`{ userId, role }`) which the frontend stores and sends as `Authorization: Bearer <token>` on protected requests.

## Setup

```bash
cd backend
npm install
cp .env.example .env        # then edit .env
# make sure MongoDB is running locally, or point MONGODB_URI to Atlas
npm run seed                # creates default admin / counter / delivery users
npm run dev                 # starts on http://localhost:5000
```

## Default seeded credentials (from `.env`)

| Role     | Login                                     |
|----------|-------------------------------------------|
| admin    | `admin@rltraders.local` / `Admin@12345`   |
| counter  | PIN `123456`                              |
| delivery | PIN `654321`                              |

Change these in `.env` before running `npm run seed`.

## Endpoints

| Method | Path                    | Auth         | Body                              | Returns                     |
|--------|-------------------------|--------------|-----------------------------------|-----------------------------|
| GET    | `/api/health`           | —            | —                                 | `{ ok: true }`              |
| POST   | `/api/auth/admin/login` | —            | `{ email, password }`             | `{ token, user }`           |
| POST   | `/api/auth/pin/login`   | —            | `{ pin, role? }`                  | `{ token, user }`           |
| GET    | `/api/auth/me`          | Bearer JWT   | —                                 | `{ user }`                  |
| GET    | `/api/admin/ping`       | admin        | —                                 | role-protected example      |
| GET    | `/api/counter/ping`     | counter/admin| —                                 | role-protected example      |
| GET    | `/api/delivery/ping`    | delivery/admin| —                                | role-protected example      |

`role` field on `pin/login` is optional — if provided, it scopes the search to either `delivery` or `counter` (faster + safer when two roles share a PIN namespace).

## JWT payload

```json
{ "userId": "...", "role": "admin" | "counter" | "delivery" }
```

Use it in the React app:

```
Authorization: Bearer <token>
```

## Security notes

- Passwords / PINs are stored as bcrypt hashes (cost 10).
- Login endpoints are rate-limited to 10 requests / 5 min per IP.
- CORS is restricted to `CORS_ORIGIN` (comma-separated list).
- Always set a strong `JWT_SECRET` in production.
