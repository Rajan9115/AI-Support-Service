import { Schema, model, type Document, type Types } from "mongoose";

export interface ProjectKnowledgeBaseDocument extends Document<Types.ObjectId> {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  knowledgeBaseId: Types.ObjectId;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const projectKnowledgeBaseSchema = new Schema<ProjectKnowledgeBaseDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    knowledgeBaseId: { type: Schema.Types.ObjectId, ref: "KnowledgeBase", required: true },
    enabled: { type: Boolean, default: true, required: true },
  },
  { timestamps: true },
);

projectKnowledgeBaseSchema.index({ projectId: 1, knowledgeBaseId: 1 }, { unique: true });
projectKnowledgeBaseSchema.index({ organizationId: 1, projectId: 1, enabled: 1 });

export const ProjectKnowledgeBaseModel = model<ProjectKnowledgeBaseDocument>(
  "ProjectKnowledgeBase",
  projectKnowledgeBaseSchema,
);
