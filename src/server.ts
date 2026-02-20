import 'dotenv/config';
import app from './app';
import { connect } from './config/database';

const PORT = process.env.PORT ?? 3000;

connect()
  .then(() => {
    app.listen(PORT, () => {
      console.log(
        `Demo Wallet API running on port ${PORT} [${process.env.NODE_ENV ?? 'development'}]`
      );
    });
  })
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Failed to connect to MongoDB:', message);
    process.exit(1);
  });
