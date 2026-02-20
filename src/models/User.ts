import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export interface IUser {
  name: string;
  email: string;
  password: string;
  token: string | null;
}

export interface IUserDocument extends IUser, Document {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUserDocument>(
  {
    name:     { type: String, required: true, trim: true },
    email:    { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    token:    { type: String, default: null },
  },
  { timestamps: true }
);

const User: Model<IUserDocument> = mongoose.model<IUserDocument>('User', userSchema);
export default User;
