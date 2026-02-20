import { Request, Response, NextFunction } from 'express';
import { getUserByToken } from '../services/auth.service';

const authenticate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      message: 'Authentication required. Provide a valid Bearer token.',
    });
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const user = await getUserByToken(token);
    if (!user) {
      res.status(401).json({ success: false, message: 'Invalid or expired token.' });
      return;
    }
    req.user = user;
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ success: false, message: 'Authentication error.' });
  }
};

export default authenticate;
