import { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import { isAppError } from '../types/errors';

const handleError = (err: unknown, res: Response): void => {
  const status = isAppError(err) ? err.status : 500;
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(status).json({ success: false, message });
};

export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, password } = req.body as { name: string; email: string; password: string };
    const data = await authService.register(name, email, password);
    res.status(201).json({ success: true, message: 'Account created successfully.', data });
  } catch (err) {
    handleError(err, res);
  }
};

export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body as { email: string; password: string };
    const data = await authService.login(email, password);
    res.status(200).json({ success: true, message: 'Login successful.', data });
  } catch (err) {
    handleError(err, res);
  }
};
