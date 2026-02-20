import { Router } from 'express';
import authenticate from '../middlewares/authenticate';
import { getBalance, fund, transfer, withdraw, getTransactions } from '../controllers/wallet.controller';

const router = Router();

router.use(authenticate);

router.get('/balance', getBalance);
router.post('/fund', fund);
router.post('/transfer', transfer);
router.post('/withdraw', withdraw);
router.get('/transactions', getTransactions);

export default router;
