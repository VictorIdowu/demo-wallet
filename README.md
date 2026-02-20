# Demo Wallet API

A RESTful digital wallet API built with **Node.js**, **TypeScript**, **Express**, and **Mongoose**.
Users can create accounts, fund wallets, transfer money to other users, and withdraw funds — all backed by atomic MongoDB sessions and transactions.

---

## Table of Contents

1. [Tech Stack & Key Decisions](#1-tech-stack--key-decisions)
2. [Architecture](#2-architecture)
3. [Data Models](#3-data-models)
4. [API Reference](#4-api-reference)
5. [Authentication](#5-authentication)
6. [Transaction Flows](#6-transaction-flows)
7. [Error Handling](#7-error-handling)
8. [Getting Started](#8-getting-started)
9. [Testing](#9-testing)

---

## 1. Tech Stack & Key Decisions

| Layer           | Choice                          |
|-----------------|---------------------------------|
| Runtime         | Node.js                         |
| Language        | TypeScript (strict mode)        |
| Framework       | Express.js                      |
| ODM             | Mongoose                        |
| Database (dev)  | MongoDB (replica set via Docker)|
| Database (test) | mongodb-memory-server (in-memory replica set) |
| Auth            | Faux token-based (UUID)         |
| Password hashing| bcryptjs                        |
| Testing         | Jest + Supertest + ts-jest      |

### Why Mongoose + MongoDB? (and why not KnexJS)

The original requirements listed **KnexJS** and **MongoDB** together. These are incompatible — KnexJS is a SQL-focused query builder that supports MySQL, PostgreSQL, SQLite, and MSSQL. It has no MongoDB support whatsoever. Using KnexJS with MongoDB is not possible.

The correct pairing for MongoDB is either **Mongoose** (an ODM) or the native `mongodb` driver. This implementation uses Mongoose, which provides schema validation, middleware hooks, and a clean model abstraction over MongoDB's document store.

**Transactions require a replica set.** MongoDB multi-document sessions (used for the atomic debit + credit in transfers) only work on replica sets, not standalone instances. The Docker setup runs MongoDB as a single-node replica set (`--replSet rs0`) to enable this. `mongodb-memory-server` also spins up an in-memory replica set for tests.

---

## 2. Architecture

```
Client → Express Router → Auth Middleware → Controller → Service → Mongoose → MongoDB
```

| Layer      | Responsibility                                                    |
|------------|-------------------------------------------------------------------|
| Router     | Maps HTTP verbs + paths to controllers                            |
| Middleware | Validates Bearer token, attaches `req.user`                       |
| Controller | Parses request, calls service, formats JSON response              |
| Service    | All business logic — validation, balance checks, Mongoose sessions|
| Mongoose   | Schema validation, queries, and session/transaction management    |

---

## 3. Data Models

Three Mongoose collections with embedded references:

```
users ──< wallets ──< transactions
```

### `users`
| Field      | Type     | Constraints                   |
|------------|----------|-------------------------------|
| `_id`      | ObjectId | Auto-generated primary key    |
| `name`     | String   | Required                      |
| `email`    | String   | Required, unique, lowercase   |
| `password` | String   | Required (bcrypt hash)        |
| `token`    | String   | Nullable (faux auth token)    |
| `createdAt` / `updatedAt` | Date | Auto-managed (timestamps) |

### `wallets`
| Field      | Type     | Constraints                        |
|------------|----------|------------------------------------|
| `_id`      | ObjectId | Auto-generated primary key         |
| `userId`   | ObjectId | Required, ref → `User`             |
| `balance`  | Number   | Default 0, rounded to 2 dp         |
| `createdAt` / `updatedAt` | Date | Auto-managed           |

### `transactions`
| Field                  | Type     | Constraints                              |
|------------------------|----------|------------------------------------------|
| `_id`                  | ObjectId | Auto-generated primary key               |
| `walletId`             | ObjectId | Required, ref → `Wallet`                 |
| `counterpartyWalletId` | ObjectId | Nullable, ref → `Wallet`                 |
| `type`                 | String   | enum: `fund` · `transfer` · `withdrawal` |
| `amount`               | Number   | Required                                 |
| `reference`            | String   | Required, unique                         |
| `status`               | String   | enum: `pending` · `success` · `failed`   |
| `description`          | String   | Optional                                 |
| `createdAt` / `updatedAt` | Date | Auto-managed                            |

For transfers, **two rows** are written per operation — one debit (`TRF-XXXX-DR`) for the sender and one credit (`TRF-XXXX-CR`) for the recipient, sharing a common base reference.

---

## 4. API Reference

All wallet endpoints require `Authorization: Bearer <token>`.

### Auth

| Method | Endpoint             | Auth | Description               |
|--------|----------------------|------|---------------------------|
| POST   | `/api/auth/register` | No   | Create account + wallet   |
| POST   | `/api/auth/login`    | No   | Login, receive token      |

### Wallet

| Method | Endpoint                   | Auth | Description              |
|--------|----------------------------|------|--------------------------|
| GET    | `/api/wallet/balance`      | Yes  | Get current balance      |
| POST   | `/api/wallet/fund`         | Yes  | Add funds                |
| POST   | `/api/wallet/transfer`     | Yes  | Send to another user     |
| POST   | `/api/wallet/withdraw`     | Yes  | Withdraw funds           |
| GET    | `/api/wallet/transactions` | Yes  | Transaction history      |

### Request / Response shapes

**Register — `POST /api/auth/register`**
```json
// Request
{ "name": "Alice", "email": "alice@example.com", "password": "secret123" }

// 201 Created
{ "success": true, "data": { "id": "...", "name": "Alice", "email": "...", "token": "uuid", "wallet": { "id": "...", "balance": 0 } } }
```

**Fund — `POST /api/wallet/fund`**
```json
// Request
{ "amount": 5000 }
// 200 OK
{ "success": true, "data": { "balance": 5000 } }
```

**Transfer — `POST /api/wallet/transfer`**
```json
// Request
{ "recipient_email": "bob@example.com", "amount": 1500 }
// 200 OK
{ "success": true, "data": { "balance": 3500 } }
```

**Withdraw — `POST /api/wallet/withdraw`**
```json
// Request
{ "amount": 1000 }
// 200 OK
{ "success": true, "data": { "balance": 2500 } }
```

---

## 5. Authentication

A simplified faux token-based flow — no JWTs, no expiry:

1. On **register**, a random UUID token is generated and stored in `users.token`.
2. On **login**, a **new** token is generated, invalidating the previous one.
3. Protected routes read `Authorization: Bearer <token>` and query the DB for a matching user.
4. A `401` is returned if the token is absent or unrecognised.

---

## 6. Transaction Flows

All flows use a **Mongoose session** (`startSession → startTransaction → commitTransaction`). Any thrown error calls `abortTransaction`, automatically rolling back all changes in the session.

**Fund:** validate amount → update `wallet.balance += amount` → insert `fund` transaction doc → commit.

**Transfer:**
1. Validate amount and resolve recipient (outside session).
2. Inside session: read sender balance → guard insufficient funds (`422`) → `senderWallet.balance -= amount` → `recipientWallet.balance += amount` → insert debit + credit transaction docs → commit.

> The balance check happens **inside** the session to prevent a race condition where two concurrent requests both read a sufficient balance and both proceed to deduct.

**Withdraw:** validate amount → inside session: read balance → guard insufficient funds → `wallet.balance -= amount` → insert `withdrawal` transaction doc → commit.

---

## 7. Error Handling

All errors return a consistent envelope:
```json
{ "success": false, "message": "Description of the error." }
```

| Status | Meaning                                          |
|--------|--------------------------------------------------|
| `400`  | Validation error (missing field, zero/negative amount, self-transfer) |
| `401`  | Missing or invalid auth token                    |
| `404`  | Resource not found (e.g. recipient email)        |
| `409`  | Conflict (email already registered)              |
| `422`  | Business rule violation (insufficient funds)     |
| `500`  | Unexpected server error                          |

Service methods throw `AppError` instances (a custom class extending `Error` with a `status: number` property). Controllers use the `isAppError()` type guard to extract the status, falling back to `500` for unexpected errors.

---

## 8. Getting Started

### Prerequisites
- Node.js >= 18
- Docker (for MongoDB)

### Setup

```bash
npm install
```

**Start MongoDB** (single-node replica set required for transactions):
```bash
docker compose up -d

# One-time replica set initialisation (run after first `docker compose up`)
docker exec demo-wallet-mongo mongosh --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'localhost:27017'}]})"
```

**Start the server:**
```bash
npm run dev      # development (nodemon + tsx, no compile step)
npm run build    # compile TypeScript → dist/
npm start        # production (runs compiled dist/server.js)
```

### Environment variables

| Variable    | Default                                               | Description       |
|-------------|-------------------------------------------------------|-------------------|
| `PORT`      | `3000`                                                | HTTP server port  |
| `NODE_ENV`  | `development`                                         | Runtime environment |
| `MONGO_URI` | `mongodb://localhost:27017/demo_wallet?replicaSet=rs0`| MongoDB connection string |

> Tests use `mongodb-memory-server` (in-memory replica set) — no external database needed to run `npm test`.

---

## 9. Testing

```bash
npm test
```

Tests use **`mongodb-memory-server`** (in-memory MongoDB replica set) via Jest + Supertest — no external database required.

**Isolation strategy:**
- `beforeAll` — spins up an in-memory MongoDB replica set and connects Mongoose to it.
- `beforeEach` — clears all collections so every test starts with a clean database.
- `afterAll` — disconnects Mongoose and stops the in-memory server.

**Coverage (34 tests across 2 suites):**

| Area         | Scenarios covered                                                         |
|--------------|---------------------------------------------------------------------------|
| Register     | Happy path, duplicate email, missing fields, invalid email, short password |
| Login        | Happy path, token rotation, wrong password, unknown email, missing fields  |
| Auth guard   | No token, invalid token                                                   |
| Fund         | Happy path, balance accumulation, zero/negative/missing amount            |
| Transfer     | Happy path (debit + credit verified), insufficient funds, balance unchanged on failure, recipient not found, self-transfer, negative/missing fields |
| Withdraw     | Happy path, full balance, insufficient funds, zero/negative amount        |
| Transactions | Empty list, fund recorded, withdrawal recorded, transfer recorded for both parties |
