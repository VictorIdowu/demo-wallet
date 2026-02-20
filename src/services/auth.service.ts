import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import mongoose from 'mongoose';
import User, { IUserDocument } from '../models/User';
import Wallet from '../models/Wallet';
import { AppError } from '../types/errors';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface RegisterResult {
  id: string;
  name: string;
  email: string;
  token: string;
  wallet: { id: string; balance: number };
}

export interface LoginResult {
  id: string;
  name: string;
  email: string;
  token: string;
}

export const register = async (
  name: string,
  email: string,
  password: string
): Promise<RegisterResult> => {
  if (!name || !email || !password) {
    throw new AppError('Name, email, and password are required.', 400);
  }
  if (!EMAIL_RE.test(email)) {
    throw new AppError('Invalid email format.', 400);
  }
  if (password.length < 6) {
    throw new AppError('Password must be at least 6 characters.', 400);
  }

  const existing = await User.findOne({ email });
  if (existing) throw new AppError('Email already in use.', 409);

  const hashedPassword = await bcrypt.hash(password, 10);
  const token = uuidv4();

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const [user] = await User.create([{ name, email, password: hashedPassword, token }], { session });
    const [wallet] = await Wallet.create([{ userId: user._id, balance: 0 }], { session });

    await session.commitTransaction();

    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      token,
      wallet: { id: wallet._id.toString(), balance: 0 },
    };
  } catch (err) {
    await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
};

export const login = async (email: string, password: string): Promise<LoginResult> => {
  if (!email || !password) throw new AppError('Email and password are required.', 400);

  const user = await User.findOne({ email });
  if (!user) throw new AppError('Invalid credentials.', 401);

  const match = await bcrypt.compare(password, user.password);
  if (!match) throw new AppError('Invalid credentials.', 401);

  const newToken = uuidv4();
  user.token = newToken;
  await user.save();

  return { id: user._id.toString(), name: user.name, email: user.email, token: newToken };
};

export const getUserByToken = async (token: string): Promise<IUserDocument | null> => {
  if (!token) return null;
  return User.findOne({ token });
};
