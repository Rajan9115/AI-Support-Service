import { Schema, model, type Document, type Types } from "mongoose";

export type UsageMetricType =
  | "runtime_message"
  | "ai_input_tokens"
  | "ai_output_tokens"
  | "ingestion_chunks"
  | "tool_execution";

export interface UsageRecordDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId?: Types.ObjectId;
  metricType: UsageMetricType;
  quantity: number;
  idempotencyKey: string;
  createdAt: Date;
}

const usageRecordSchema = new Schema<UsageRecordDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: false },
    metricType: {
      type: String,
      enum: [
        "runtime_message",
        "ai_input_tokens",
        "ai_output_tokens",
        "ingestion_chunks",
        "tool_execution",
      ],
      required: true,
    },
    quantity: { type: Number, required: true, min: 0 },
    idempotencyKey: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

usageRecordSchema.index({ organizationId: 1, createdAt: -1 });
usageRecordSchema.index({ organizationId: 1, metricType: 1, createdAt: -1 });
usageRecordSchema.index({ organizationId: 1, metricType: 1, idempotencyKey: 1 }, { unique: true });

export const UsageRecordModel = model<UsageRecordDocument>("UsageRecord", usageRecordSchema);
