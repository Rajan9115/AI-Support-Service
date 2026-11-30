import { Schema, model, type Document, type Types } from "mongoose";

export type TicketStatus = "open" | "in_progress" | "resolved" | "closed";
export type TicketPriority = "low" | "medium" | "high" | "urgent";

export interface TicketDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  conversationId: Types.ObjectId;
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignedUserId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const ticketSchema = new Schema<TicketDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    title: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ["open", "in_progress", "resolved", "closed"],
      default: "open",
      required: true,
    },
    priority: {
      type: String,
      enum: ["low", "medium", "high", "urgent"],
      default: "medium",
      required: true,
    },
    assignedUserId: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

ticketSchema.index({ organizationId: 1, projectId: 1, status: 1, priority: 1, updatedAt: -1 });

export const TicketModel = model<TicketDocument>("Ticket", ticketSchema);
