import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env';

const BASE_UPLOAD_DIR = path.resolve(env.UPLOAD_DIR);

export function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'document';
}

export function resolveSafeUserFilePath(userId: string, storedName: string): string {
  const safeUserId = userId.replace(/[^a-zA-Z0-9-]/g, '');
  if (!safeUserId) {
    throw new Error('Invalid userId for storage path');
  }
  const userDir = path.resolve(BASE_UPLOAD_DIR, safeUserId);
  const fullPath = path.resolve(userDir, path.basename(storedName));
  if (!fullPath.startsWith(userDir + path.sep)) {
    throw new Error('Path traversal detected');
  }
  return fullPath;
}

export async function saveUserFile(
  userId: string,
  originalFilename: string,
  buffer: Buffer
): Promise<{ storagePath: string; contentHash: string }> {
  const safeName = `${crypto.randomUUID()}-${sanitizeFilename(originalFilename)}`;
  const fullPath = resolveSafeUserFilePath(userId, safeName);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);
  const contentHash = crypto.createHash('sha256').update(buffer).digest('hex');
  return { storagePath: fullPath, contentHash };
}

export async function deleteStoredFile(storagePath: string): Promise<boolean> {
  const resolved = path.resolve(storagePath);
  if (!resolved.startsWith(BASE_UPLOAD_DIR + path.sep)) {
    throw new Error('Refusing to delete file outside upload directory');
  }
  try {
    await fs.unlink(resolved);
    return true;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}
