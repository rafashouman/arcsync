import mongoose, { Schema, models } from 'mongoose';

const CompetitorSchema = new Schema(
  {
    workspaceId: { type: String, required: true },
    platform: { type: String, enum: ['instagram', 'youtube'], required: true },
    /** Instagram username or YouTube channel ID. */
    externalId: { type: String, required: true },
    addedBy: { type: String, required: true },
  },
  { timestamps: true },
);
CompetitorSchema.index({ workspaceId: 1, platform: 1, externalId: 1 }, { unique: true });

/** The last public numbers read from the network. Only the latest reading is kept. */
const CompetitorSnapshotSchema = new Schema({
  workspaceId: { type: String, required: true },
  platform: { type: String, enum: ['instagram', 'youtube'], required: true },
  externalId: { type: String, required: true },
  data: { type: Schema.Types.Mixed, required: true },
  checkedAt: { type: Date, required: true },
  refreshRequested: { type: Boolean, default: false },
});
CompetitorSnapshotSchema.index({ workspaceId: 1, platform: 1, externalId: 1 }, { unique: true });
// YouTube only allows its public data to be kept for 30 days without a new reading.
CompetitorSnapshotSchema.index({ checkedAt: 1 }, { expireAfterSeconds: 29 * 24 * 60 * 60 });

export const Competitor = models.Competitor || mongoose.model('Competitor', CompetitorSchema);
export const CompetitorSnapshot = models.CompetitorSnapshot || mongoose.model('CompetitorSnapshot', CompetitorSnapshotSchema);
