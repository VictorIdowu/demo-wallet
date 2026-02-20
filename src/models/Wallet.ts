import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export interface IWallet {
  userId: Types.ObjectId;
  balance: number;
}

export interface IWalletDocument extends IWallet, Document {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const walletSchema = new Schema<IWalletDocument>(
  {
    userId:  { type: Schema.Types.ObjectId, ref: 'User', required: true },
    balance: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const Wallet: Model<IWalletDocument> = mongoose.model<IWalletDocument>('Wallet', walletSchema);
export default Wallet;
