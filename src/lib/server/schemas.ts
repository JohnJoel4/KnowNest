import "server-only";
import { z } from "zod";

const password = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(200, "Password is too long.")
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), "Include at least one letter and one number.");

export const registerSchema = z.object({
  email: z.email("Enter a valid email address.").max(254),
  password,
  displayName: z.string().trim().min(1, "Enter your name.").max(80),
});

export const loginSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
});

export const profileSchema = z
  .object({ displayName: z.string().trim().min(1).max(80).optional(), theme: z.enum(["system", "light", "dark"]).optional() })
  .strict();

export const passwordChangeSchema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: password });

export const deleteAccountSchema = z.object({ confirm: z.literal("DELETE") });

export const apiKeySchema = z.object({
  apiKey: z
    .string()
    .trim()
    .min(10, "That key looks too short.")
    .max(512, "That key looks too long.")
    .regex(/^[\x21-\x7e]+$/, "API keys cannot contain spaces or special characters."),
});

const modelId = z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9._:\-/]+$/, "Invalid model id.");
const name = (max: number) => z.string().trim().min(1, "This field is required.").max(max);

export const workspaceSchema = z.object({
  name: name(80),
  description: z.string().trim().max(500).default(""),
  category: z.string().trim().min(1).max(40),
});

export const workspacePatchSchema = z
  .object({
    name: name(80).optional(),
    description: z.string().trim().max(500).optional(),
    category: z.string().trim().min(1).max(40).optional(),
    instructions: z.string().trim().max(4000).optional(),
    defaultProvider: z.string().max(32).nullable().optional(),
    defaultModel: modelId.nullable().optional(),
  })
  .strict();

export const roleSchema = z.enum(["owner", "admin", "editor", "viewer"]);
export const memberAddSchema = z.object({ email: z.email("Enter a valid email address.").max(254), role: roleSchema.default("editor") });
export const memberPatchSchema = z.object({ role: roleSchema });

export const kbSchema = z.object({
  name: name(80),
  description: z.string().trim().max(500).default(""),
  embeddingProvider: z.string().max(32).nullable().default(null),
});

export const kbPatchSchema = z
  .object({
    name: name(80).optional(),
    description: z.string().trim().max(500).optional(),
    embeddingProvider: z.string().max(32).nullable().optional(),
  })
  .strict();

export const collectionSchema = z.object({ name: name(60) });

export const manualDocSchema = z.object({
  kbId: z.uuid(),
  collectionId: z.uuid().nullable().optional(),
  title: name(200),
  content: z.string().trim().min(1, "Add some content.").max(500_000, "Content is too long (500,000 characters max)."),
});

export const documentPatchSchema = z
  .object({
    title: name(200).optional(),
    collectionId: z.uuid().nullable().optional(),
    content: z.string().trim().min(1).max(500_000).optional(),
  })
  .strict();

export const statusQuerySchema = z.object({ ids: z.array(z.uuid()).max(100) });

export const scopeSchema = z
  .object({
    documentIds: z.array(z.uuid()).max(20).optional(),
    collectionId: z.uuid().optional(),
  })
  .strict();

export const chatSchema = z.object({
  conversationId: z.uuid().optional(),
  kbId: z.uuid().optional(),
  scope: scopeSchema.optional(),
  provider: z.string().min(1).max(32),
  model: modelId,
  mode: z.enum(["send", "regenerate", "edit"]).default("send"),
  intent: z.enum(["ask", "summarize"]).default("ask"),
  content: z.string().max(8000, "Questions can be up to 8,000 characters.").optional(),
  messageId: z.uuid().optional(),
});

export const conversationPatchSchema = z
  .object({ title: z.string().trim().min(1).max(120).optional(), archived: z.boolean().optional() })
  .strict();

export const uuidParam = z.uuid();
