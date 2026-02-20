import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export type TransactionType = 'fund' | 'transfer' | 'withdrawal';
export type TransactionStatus = 'pending' | 'success' | 'failed';

export interface ITransaction {
  walletId: Types.ObjectId;
  counterpartyWalletId: Types.ObjectId | null;
  type: TransactionType;
  amount: number;
  reference: string;
  status: TransactionStatus;
  description: string;
}

export interface ITransactionDocument extends ITransaction, Document {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const transactionSchema = new Schema<ITransactionDocument>(
  {
    walletId:             { type: Schema.Types.ObjectId, ref: 'Wallet', required: true },
    counterpartyWalletId: { type: Schema.Types.ObjectId, ref: 'Wallet', default: null },
    type:                 { type: String, enum: ['fund', 'transfer', 'withdrawal'], required: true },
    amount:               { type: Number, required: true },
    reference:            { type: String, required: true, unique: true },
    status:               { type: String, enum: ['pending', 'success', 'failed'], default: 'success' },
    description:          { type: String, default: '' },
  },
  { timestamps: true }
);

const Transaction: Model<ITransactionDocument> = mongoose.model<ITransactionDocument>('Transaction', transactionSchema);
export default Transaction;
