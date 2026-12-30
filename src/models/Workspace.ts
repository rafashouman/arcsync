import mongoose, { Schema, models } from 'mongoose';

const WorkspaceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    ownerId: { type: String, required: true },
    postingQueue: {
      type: new Schema({
        timeZone: { type: String, required: true },
        slots: { type: [new Schema({ time: String, days: [Number] }, { _id: false })], default: [] },
      }, { _id: false }),
      default: undefined,
    },
    captionGuide: { type: String, maxlength: 3000, default: '' },
  },
  { timestamps: true },
);

WorkspaceSchema.index({ ownerId: 1 }, { unique: true });

export const Workspace =
  models.Workspace || mongoose.model('Workspace', WorkspaceSchema);
