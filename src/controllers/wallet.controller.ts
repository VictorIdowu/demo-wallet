import { Request, Response } from 'express';
import * as walletService from '../services/wallet.service';
import { isAppError } from '../types/errors';

const handleError = (err: unknown, res: Response): void => {
  const status = isAppError(err) ? err.status : 500;
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(status).json({ success: false, message });
};

export const getBalance = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = await walletService.getBalance(req.user.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    handleError(err, res);
  }
};

export const fund = async (req: Request, res: Response): Promise<void> => {
  try {
    const { amount } = req.body as { amount: number };
    const data = await walletService.fund(req.user.id, amount);
    res.status(200).json({ success: true, message: 'Wallet funded successfully.', data });
  } catch (err) {
    handleError(err, res);
  }
};

export const transfer = async (req: Request, res: Response): Promise<void> => {
  try {
    const { recipient_email, amount } = req.body as { recipient_email: string; amount: number };
    const data = await walletService.transfer(req.user.id, recipient_email, amount);
    res.status(200).json({ success: true, message: 'Transfer successful.', data });
  } catch (err) {
    handleError(err, res);
  }
};

export const withdraw = async (req: Request, res: Response): Promise<void> => {
  try {
    const { amount } = req.body as { amount: number };
    const data = await walletService.withdraw(req.user.id, amount);
    res.status(200).json({ success: true, message: 'Withdrawal successful.', data });
  } catch (err) {
    handleError(err, res);
  }
};

export const getTransactions = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = await walletService.getTransactions(req.user.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    handleError(err, res);
  }
};
