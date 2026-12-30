import mongoose, { Schema, models } from 'mongoose';

/** The customer's own AI account. Each workspace has at most one. */
const AiConnectionSchema = new Schema(
  {
    workspaceId: { type: String, required: true },
    provider: { type: String, enum: ['openrouter', 'anthropic'], required: true },
    encryptedKey: { type: String, required: true, select: false },
    keyHint: { type: String, required: true },
    model: { type: String, required: true },
    connectedBy: { type: String, required: true },
  },
  { timestamps: true },
);

AiConnectionSchema.index({ workspaceId: 1 }, { unique: true });

export const AiConnection =
  models.AiConnection || mongoose.model('AiConnection', AiConnectionSchema);
