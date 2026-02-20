import request from 'supertest';
import app from '../src/app';

// setup.ts is loaded automatically via jest.config.js → setupFilesAfterEnv

// ── helpers ──────────────────────────────────────────────────────────────────

interface UserData {
  id: string;
  name: string;
  email: string;
  token: string;
  wallet: { id: string; balance: number };
}

const createUser = async (
  name: string,
  email: string,
  password = 'password123'
): Promise<UserData> => {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name, email, password });
  return res.body.data as UserData;
};

const authHeaders = (token: string): { Authorization: string } => ({
  Authorization: `Bearer ${token}`,
});

// ─────────────────────────────────────────────────────────────────────────────

describe('Wallet API', () => {
  let alice: UserData;
  let bob: UserData;

  beforeEach(async () => {
    alice = await createUser('Alice', 'alice@example.com');
    bob = await createUser('Bob', 'bob@example.com');
  });

  // ── Auth guard ─────────────────────────────────────────────────────────────
  describe('Auth guard', () => {
    it('returns 401 with no token', async () => {
      const res = await request(app).get('/api/wallet/balance');
      expect(res.status).toBe(401);
    });

    it('returns 401 with an invalid token', async () => {
      const res = await request(app)
        .get('/api/wallet/balance')
        .set('Authorization', 'Bearer totally-fake-token');
      expect(res.status).toBe(401);
    });
  });

  // ── GET /balance ───────────────────────────────────────────────────────────
  describe('GET /api/wallet/balance', () => {
    it('returns 0 for a newly created account', async () => {
      const res = await request(app)
        .get('/api/wallet/balance')
        .set(authHeaders(alice.token));

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.balance).toBe(0);
    });
  });

  // ── POST /fund ─────────────────────────────────────────────────────────────
  describe('POST /api/wallet/fund', () => {
    it('funds the wallet and returns the new balance', async () => {
      const res = await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({ amount: 5000 });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.balance).toBe(5000);
    });

    it('accumulates balance across multiple fundings', async () => {
      await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({ amount: 3000 });

      const res = await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({ amount: 2000 });

      expect(res.body.data.balance).toBe(5000);
    });

    it('returns 400 for an amount of zero', async () => {
      const res = await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({ amount: 0 });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('returns 400 for a negative amount', async () => {
      const res = await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({ amount: -100 });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('returns 400 when amount is missing', async () => {
      const res = await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  // ── POST /transfer ─────────────────────────────────────────────────────────
  describe('POST /api/wallet/transfer', () => {
    beforeEach(async () => {
      // Give Alice some money to work with
      await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({ amount: 10000 });
    });

    it('debits sender and credits recipient', async () => {
      const res = await request(app)
        .post('/api/wallet/transfer')
        .set(authHeaders(alice.token))
        .send({ recipient_email: 'bob@example.com', amount: 3000 });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.balance).toBe(7000); // Alice: 10000 - 3000

      const bobBalance = await request(app)
        .get('/api/wallet/balance')
        .set(authHeaders(bob.token));

      expect(bobBalance.body.data.balance).toBe(3000); // Bob: 0 + 3000
    });

    it('returns 422 when sender has insufficient funds', async () => {
      const res = await request(app)
        .post('/api/wallet/transfer')
        .set(authHeaders(alice.token))
        .send({ recipient_email: 'bob@example.com', amount: 50000 });

      expect(res.status).toBe(422);
      expect(res.body.message).toMatch(/insufficient funds/i);
    });

    it('does not alter sender balance on a failed transfer', async () => {
      await request(app)
        .post('/api/wallet/transfer')
        .set(authHeaders(alice.token))
        .send({ recipient_email: 'nobody@example.com', amount: 1000 });

      const balRes = await request(app)
        .get('/api/wallet/balance')
        .set(authHeaders(alice.token));

      expect(balRes.body.data.balance).toBe(10000); // unchanged
    });

    it('returns 404 when recipient does not exist', async () => {
      const res = await request(app)
        .post('/api/wallet/transfer')
        .set(authHeaders(alice.token))
        .send({ recipient_email: 'ghost@example.com', amount: 500 });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });

    it('returns 400 when transferring to own account', async () => {
      const res = await request(app)
        .post('/api/wallet/transfer')
        .set(authHeaders(alice.token))
        .send({ recipient_email: 'alice@example.com', amount: 500 });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('returns 400 for a negative transfer amount', async () => {
      const res = await request(app)
        .post('/api/wallet/transfer')
        .set(authHeaders(alice.token))
        .send({ recipient_email: 'bob@example.com', amount: -100 });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('returns 400 when recipient_email is missing', async () => {
      const res = await request(app)
        .post('/api/wallet/transfer')
        .set(authHeaders(alice.token))
        .send({ amount: 500 });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  // ── POST /withdraw ─────────────────────────────────────────────────────────
  describe('POST /api/wallet/withdraw', () => {
    beforeEach(async () => {
      await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({ amount: 5000 });
    });

    it('withdraws funds and returns the updated balance', async () => {
      const res = await request(app)
        .post('/api/wallet/withdraw')
        .set(authHeaders(alice.token))
        .send({ amount: 2000 });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.balance).toBe(3000);
    });

    it('allows withdrawing the entire balance', async () => {
      const res = await request(app)
        .post('/api/wallet/withdraw')
        .set(authHeaders(alice.token))
        .send({ amount: 5000 });

      expect(res.status).toBe(200);
      expect(res.body.data.balance).toBe(0);
    });

    it('returns 422 for insufficient funds', async () => {
      const res = await request(app)
        .post('/api/wallet/withdraw')
        .set(authHeaders(alice.token))
        .send({ amount: 99999 });

      expect(res.status).toBe(422);
      expect(res.body.message).toMatch(/insufficient funds/i);
    });

    it('returns 400 for a zero amount', async () => {
      const res = await request(app)
        .post('/api/wallet/withdraw')
        .set(authHeaders(alice.token))
        .send({ amount: 0 });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('returns 400 for a negative amount', async () => {
      const res = await request(app)
        .post('/api/wallet/withdraw')
        .set(authHeaders(alice.token))
        .send({ amount: -500 });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  // ── GET /transactions ──────────────────────────────────────────────────────
  describe('GET /api/wallet/transactions', () => {
    it('returns an empty array for a new account', async () => {
      const res = await request(app)
        .get('/api/wallet/transactions')
        .set(authHeaders(alice.token));

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data).toHaveLength(0);
    });

    it('records a fund transaction', async () => {
      await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({ amount: 5000 });

      const res = await request(app)
        .get('/api/wallet/transactions')
        .set(authHeaders(alice.token));

      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].type).toBe('fund');
      expect(res.body.data[0].amount).toBe(5000);
    });

    it('records a withdrawal transaction', async () => {
      await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({ amount: 5000 });

      await request(app)
        .post('/api/wallet/withdraw')
        .set(authHeaders(alice.token))
        .send({ amount: 1000 });

      const res = await request(app)
        .get('/api/wallet/transactions')
        .set(authHeaders(alice.token));

      expect(res.body.data).toHaveLength(2);
      const types = res.body.data.map((t: { type: string }) => t.type);
      expect(types).toContain('fund');
      expect(types).toContain('withdrawal');
    });

    it('records a transfer transaction for both sender and recipient', async () => {
      await request(app)
        .post('/api/wallet/fund')
        .set(authHeaders(alice.token))
        .send({ amount: 5000 });

      await request(app)
        .post('/api/wallet/transfer')
        .set(authHeaders(alice.token))
        .send({ recipient_email: 'bob@example.com', amount: 2000 });

      const aliceTx = await request(app)
        .get('/api/wallet/transactions')
        .set(authHeaders(alice.token));

      const bobTx = await request(app)
        .get('/api/wallet/transactions')
        .set(authHeaders(bob.token));

      expect(aliceTx.body.data.some((t: { type: string }) => t.type === 'transfer')).toBe(true);
      expect(bobTx.body.data.some((t: { type: string }) => t.type === 'transfer')).toBe(true);
    });
  });
});
