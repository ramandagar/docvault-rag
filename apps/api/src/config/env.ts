import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgres://docvault:docvault_dev_password@localhost:5432/docvault'),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .default('dev-only-jwt-secret-change-in-production'),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  PARSER_SERVICE_URL: z.string().url().default('http://localhost:8001'),
  UPLOAD_DIR: z.string().min(1).default('./uploads'),
  OPENAI_API_KEY: z.string().default(''),
  OPENAI_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  EMBEDDING_MODEL: z.string().default('text-embedding-3-small'),
  CHAT_MODEL: z.string().default('gpt-4o-mini'),
  MIN_SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.28),
});

export const env = envSchema.parse(process.env);
