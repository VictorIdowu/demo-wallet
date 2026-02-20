# Demo Wallet — Technical Design Document

## 1. System Overview

A RESTful API for a digital wallet system. Users can create accounts, fund their
wallets, transfer funds to other users, and withdraw funds from their wallets.
All financial operations are atomic and protected against race conditions via
MongoDB multi-document sessions and transactions.

---

## 2. Technology Stack

| Layer            | Choice                                        |
|------------------|-----------------------------------------------|
| Runtime          | Node.js                                       |
| Language         | TypeScript (strict mode)                      |
| Framework        | Express.js                                    |
| ODM              | Mongoose                                      |
| Database (dev)   | MongoDB (single-node replica set via Docker)  |
| Database (test)  | mongodb-memory-server (in-memory replica set) |
| Auth             | Faux token-based (UUID stored in DB)          |
| Password hashing | bcryptjs                                      |
| Testing          | Jest + Supertest + ts-jest                    |

### Why Mongoose + MongoDB?

The original requirements listed both **KnexJS** and **MongoDB**. These are
incompatible: KnexJS is a SQL-focused query builder (MySQL, PostgreSQL, SQLite,
MSSQL) — it has no MongoDB support. To use MongoDB the correct pairing is
**Mongoose** (ODM) or the native `mongodb` driver.

**Decision:** The implementation now uses MongoDB with Mongoose, honouring the
MongoDB requirement from the spec. KnexJS and all SQL migrations have been
removed.

### Why a replica set?

MongoDB multi-document sessions (transactions) only work on **replica sets**,
not standalone instances. This matters because the transfer flow must atomically
debit one wallet and credit another — if the credit step fails the debit must
roll back.

- **Development/Production:** Docker runs MongoDB as a single-node replica set
  (`--replSet rs0`).
- **Testing:** `mongodb-memory-server` spins up an in-memory replica set,
  requiring no external process.

---

## 3. Architecture

```
Client (HTTP)
     │
     ▼
Express Router  (/api/auth, /api/wallet)
     │
     ▼
Auth Middleware  (validates Bearer token → attaches req.user)
     │
     ▼
Controller Layer  (parses request, formats response)
     │
     ▼
Service Layer  (all business logic lives here)
     │
     ▼
Mongoose  (schema validation, queries, session management)
     │
     ▼
MongoDB  (replica set)
```

### Layer responsibilities

| Layer       | Responsibility                                                        |
|-------------|-----------------------------------------------------------------------|
| Router      | Maps HTTP verbs + paths to controller functions                       |
| Middleware  | Validates Bearer token via DB lookup; attaches user to `req.user`     |
| Controller  | Extracts request data, calls service, returns JSON response           |
| Service     | Input validation, balance checks, Mongoose session orchestration      |
| Mongoose    | Schema enforcement, query execution, multi-document transaction management |
| Types       | `AppError` class + `isAppError` guard (`src/types/errors.ts`); Express `Request` augmentation for `req.user` (`src/types/express.d.ts`) |

---

## 4. Data Models

Three Mongoose collections with ObjectId references:

```
users ──< wallets ──< transactions
```

### `users`

| Field        | Type     | Constraints                        |
|--------------|----------|------------------------------------|
| `_id`        | ObjectId | Auto-generated primary key         |
| `name`       | String   | Required                           |
| `email`      | String   | Required, unique, lowercased       |
| `password`   | String   | Required (bcrypt hash, 10 rounds)  |
| `token`      | String   | Nullable — faux auth token (UUID)  |
| `createdAt`  | Date     | Auto-managed (`timestamps: true`)  |
| `updatedAt`  | Date     | Auto-managed (`timestamps: true`)  |

### `wallets`

| Field        | Type     | Constraints                        |
|--------------|----------|------------------------------------|
| `_id`        | ObjectId | Auto-generated primary key         |
| `userId`     | ObjectId | Required, ref → `User`             |
| `balance`    | Number   | Default `0`, rounded to 2 d.p.     |
| `createdAt`  | Date     | Auto-managed                       |
| `updatedAt`  | Date     | Auto-managed                       |

### `transactions`

| Field                  | Type     | Constraints                               |
|------------------------|----------|-------------------------------------------|
| `_id`                  | ObjectId | Auto-generated primary key                |
| `walletId`             | ObjectId | Required, ref → `Wallet`                  |
| `counterpartyWalletId` | ObjectId | Nullable, ref → `Wallet`                  |
| `type`                 | String   | enum: `fund` · `transfer` · `withdrawal`  |
| `amount`               | Number   | Required                                  |
| `reference`            | String   | Required, unique                          |
| `status`               | String   | enum: `pending` · `success` · `failed`    |
| `description`          | String   | Optional                                  |
| `createdAt`            | Date     | Auto-managed                              |
| `updatedAt`            | Date     | Auto-managed                              |

For transfers, **two documents** are written per operation — one debit
(`TRF-XXXX-DR`) for the sender and one credit (`TRF-XXXX-CR`) for the
recipient, sharing a common base reference.

---

## 5. API Endpoints

### Authentication

| Method | Endpoint              | Description              | Auth |
|--------|-----------------------|--------------------------|------|
| POST   | `/api/auth/register`  | Create account + wallet  | No   |
| POST   | `/api/auth/login`     | Login and receive token  | No   |

### Wallet

| Method | Endpoint                   | Description              | Auth |
|--------|----------------------------|--------------------------|------|
| GET    | `/api/wallet/balance`      | Get current balance      | Yes  |
| POST   | `/api/wallet/fund`         | Add funds to wallet      | Yes  |
| POST   | `/api/wallet/transfer`     | Transfer to another user | Yes  |
| POST   | `/api/wallet/withdraw`     | Withdraw from wallet     | Yes  |
| GET    | `/api/wallet/transactions` | Get transaction history  | Yes  |

### Request / Response Shapes

**POST /api/auth/register**
```json
// Request
{ "name": "Alice", "email": "alice@example.com", "password": "secret123" }

// Response 201
{
  "success": true,
  "message": "Account created successfully.",
  "data": { "id": "<ObjectId>", "name": "Alice", "email": "alice@example.com",
            "token": "<uuid>", "wallet": { "id": "<ObjectId>", "balance": 0 } }
}
```

**POST /api/wallet/fund**
```json
// Request  { "amount": 5000 }
// Response 200
{ "success": true, "message": "Wallet funded successfully.", "data": { "balance": 5000 } }
```

**POST /api/wallet/transfer**
```json
// Request  { "recipient_email": "bob@example.com", "amount": 1000 }
// Response 200
{ "success": true, "message": "Transfer successful.", "data": { "balance": 4000 } }
```

**POST /api/wallet/withdraw**
```json
// Request  { "amount": 500 }
// Response 200
{ "success": true, "message": "Withdrawal successful.", "data": { "balance": 3500 } }
```

---

## 6. Authentication

The system uses a simplified faux token-based flow (no JWTs, no expiry):

1. On **register** — a random UUID token is generated and stored in `users.token`.
2. On **login** — a new UUID token is generated, replacing (invalidating) the old one.
3. Protected routes require `Authorization: Bearer <token>` header.
4. The `authenticate` middleware calls `User.findOne({ token })`; returns `401` if
   not found.

---

## 7. Transaction Flows

All flows open a Mongoose session (`startSession → startTransaction`). Any
thrown error triggers `abortTransaction`, rolling back every write in the
session atomically.

### Fund Wallet
1. Validate `amount > 0`.
2. Open Mongoose session.
3. Fetch wallet within session.
4. `wallet.balance += amount` → save.
5. Insert a `fund` transaction document.
6. Commit session.

### Transfer Funds
1. Validate `amount > 0`, `recipient_email` present.
2. Look up recipient user outside session; `404` if not found.
3. Guard against self-transfer; `400` if sender == recipient.
4. Open Mongoose session.
5. Fetch both wallets within session.
6. Check `senderWallet.balance >= amount`; `422` if not.
7. `senderWallet.balance -= amount` → save.
8. `recipientWallet.balance += amount` → save.
9. Insert two `transfer` documents (debit `-DR` and credit `-CR`).
10. Commit session (auto-rollback on any error).

> The balance check is intentionally **inside** the session. If it were
> outside, two concurrent transfer requests could both read a sufficient
> balance and both proceed to deduct, producing a negative balance.

### Withdraw Funds
1. Validate `amount > 0`.
2. Open Mongoose session.
3. Fetch wallet within session.
4. Check `wallet.balance >= amount`; `422` if not.
5. `wallet.balance -= amount` → save.
6. Insert a `withdrawal` transaction document.
7. Commit session.

---

## 8. Error Handling

All error responses follow a consistent shape:
```json
{ "success": false, "message": "Human-readable description." }
```

| HTTP Status | Meaning                                   |
|-------------|-------------------------------------------|
| `400`       | Validation error (missing / bad input)    |
| `401`       | Missing or invalid auth token             |
| `404`       | Resource not found                        |
| `409`       | Conflict (e.g. email already registered)  |
| `422`       | Business rule violation (e.g. NSF)        |
| `500`       | Unexpected server error                   |

Service methods throw `AppError` instances — a custom class extending `Error`
with a `readonly status: number` property (`src/types/errors.ts`).
Controllers use the `isAppError()` type guard to safely extract the status
code, falling back to `500` for any unexpected error type.

---

## 9. Testing Strategy

- **Framework:** Jest + Supertest (full HTTP integration tests — no mocking).
- **Database:** `mongodb-memory-server` spins up an in-memory MongoDB replica
  set. No external database is required to run the tests.
- **Isolation:**
  - `beforeAll` — starts the replica set, connects Mongoose (60 s timeout to
    allow replica set election).
  - `beforeEach` — clears every collection so each test starts with an empty DB.
  - `afterAll` — disconnects Mongoose and stops the in-memory server.
- **Coverage areas:** Registration, login, token rotation, fund, transfer
  (including atomic debit + credit verification), withdraw, transaction history,
  and all edge cases (insufficient funds, duplicate email, invalid token,
  self-transfer, zero/negative amounts).
