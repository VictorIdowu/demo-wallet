import { v4 as uuidv4 } from 'uuid';
import mongoose, { Types } from 'mongoose';
import User from '../models/User';
import Wallet from '../models/Wallet';
import Transaction, { TransactionType, TransactionStatus } from '../models/Transaction';
import { AppError } from '../types/errors';

export interface BalanceResult {
  balance: number;
}

export interface TransactionRecord {
  id: string;
  walletId: string;
  counterpartyWalletId: string | null;
  type: TransactionType;
  amount: number;
  reference: string;
  status: TransactionStatus;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

const toMoney = (n: number): number => parseFloat(parseFloat(String(n)).toFixed(2));

const makeRef = (prefix: string): string =>
  `${prefix}-${uuidv4().replace(/-/g, '').substring(0, 12).toUpperCase()}`;

export const getBalance = async (userId: string | Types.ObjectId): Promise<BalanceResult> => {
  const wallet = await Wallet.findOne({ userId });
  if (!wallet) throw new AppError('Wallet not found.', 404);
  return { balance: toMoney(wallet.balance) };
};

export const fund = async (
  userId: string | Types.ObjectId,
  amount: number
): Promise<BalanceResult> => {
  const parsed = toMoney(amount);
  if (!amount || parsed <= 0) throw new AppError('Amount must be a positive number.', 400);

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const wallet = await Wallet.findOne({ userId }).session(session);
    if (!wallet) throw new AppError('Wallet not found.', 404);

    wallet.balance = toMoney(wallet.balance + parsed);
    await wallet.save({ session });

    await Transaction.create(
      [
        {
          walletId: wallet._id,
          type: 'fund' as TransactionType,
          amount: parsed,
          reference: makeRef('FUND'),
          status: 'success' as TransactionStatus,
          description: `Wallet funded with ${parsed}`,
        },
      ],
      { session, ordered: true }
    );

    await session.commitTransaction();
    return { balance: wallet.balance };
  } catch (err) {
    await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
};

export const transfer = async (
  senderId: string | Types.ObjectId,
  recipientEmail: string,
  amount: number
): Promise<BalanceResult> => {
  const parsed = toMoney(amount);
  if (!amount || parsed <= 0) throw new AppError('Amount must be a positive number.', 400);
  if (!recipientEmail) throw new AppError('Recipient email is required.', 400);

  const recipient = await User.findOne({ email: recipientEmail });
  if (!recipient) throw new AppError('Recipient not found.', 404);
  if (recipient._id.toString() === senderId.toString())
    throw new AppError('Cannot transfer to your own account.', 400);

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const senderWallet = await Wallet.findOne({ userId: senderId }).session(session);
    const recipientWallet = await Wallet.findOne({ userId: recipient._id }).session(session);

    if (!senderWallet) throw new AppError('Sender wallet not found.', 404);
    if (!recipientWallet) throw new AppError('Recipient wallet not found.', 404);

    if (toMoney(senderWallet.balance) < parsed) throw new AppError('Insufficient funds.', 422);

    senderWallet.balance = toMoney(senderWallet.balance - parsed);
    recipientWallet.balance = toMoney(recipientWallet.balance + parsed);

    await senderWallet.save({ session });
    await recipientWallet.save({ session });

    const ref = makeRef('TRF');
    await Transaction.create(
      [
        {
          walletId: senderWallet._id,
          counterpartyWalletId: recipientWallet._id,
          type: 'transfer' as TransactionType,
          amount: parsed,
          reference: `${ref}-DR`,
          status: 'success' as TransactionStatus,
          description: `Transfer to ${recipientEmail}`,
        },
        {
          walletId: recipientWallet._id,
          counterpartyWalletId: senderWallet._id,
          type: 'transfer' as TransactionType,
          amount: parsed,
          reference: `${ref}-CR`,
          status: 'success' as TransactionStatus,
          description: 'Transfer received',
        },
      ],
      { session, ordered: true }
    );

    await session.commitTransaction();
    return { balance: senderWallet.balance };
  } catch (err) {
    await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
};

export const withdraw = async (
  userId: string | Types.ObjectId,
  amount: number
): Promise<BalanceResult> => {
  const parsed = toMoney(amount);
  if (!amount || parsed <= 0) throw new AppError('Amount must be a positive number.', 400);

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const wallet = await Wallet.findOne({ userId }).session(session);
    if (!wallet) throw new AppError('Wallet not found.', 404);

    if (toMoney(wallet.balance) < parsed) throw new AppError('Insufficient funds.', 422);

    wallet.balance = toMoney(wallet.balance - parsed);
    await wallet.save({ session });

    await Transaction.create(
      [
        {
          walletId: wallet._id,
          type: 'withdrawal' as TransactionType,
          amount: parsed,
          reference: makeRef('WTH'),
          status: 'success' as TransactionStatus,
          description: `Withdrawal of ${parsed}`,
        },
      ],
      { session, ordered: true }
    );

    await session.commitTransaction();
    return { balance: wallet.balance };
  } catch (err) {
    await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
};

export const getTransactions = async (
  userId: string | Types.ObjectId
): Promise<TransactionRecord[]> => {
  const wallet = await Wallet.findOne({ userId });
  if (!wallet) throw new AppError('Wallet not found.', 404);

  const transactions = await Transaction.find({ walletId: wallet._id }).sort({ createdAt: -1 });

  return transactions.map((t) => ({
    id: t._id.toString(),
    walletId: t.walletId.toString(),
    counterpartyWalletId: t.counterpartyWalletId ? t.counterpartyWalletId.toString() : null,
    type: t.type,
    amount: t.amount,
    reference: t.reference,
    status: t.status,
    description: t.description,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  }));
};
