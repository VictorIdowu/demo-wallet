import mongoose from 'mongoose';

export const connect = async (): Promise<void> => {
  const uri = process.env.MONGO_URI ?? 'mongodb://localhost:27017/demo_wallet';
  await mongoose.connect(uri);
  console.log('MongoDB connected');
};
