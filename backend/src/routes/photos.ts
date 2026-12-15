import { Hono } from 'hono';
import type { AppVariables, Env } from '../types/env';
import { requireAuth } from '../middleware/auth';
import { AppError } from '../utils/errors';
import { generateUuid } from '../utils/crypto';
import { getLocalDateString, nowUtcIso } from '../utils/time';

const photoRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

photoRoutes.use('*', requireAuth);

const ALLOWED_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

photoRoutes.post('/', async (c) => {
  const auth = c.get('auth')!;
  const contentType = c.req.header('Content-Type') ?? '';

  let fileBytes: ArrayBuffer;
  let mimeType = 'image/jpeg';
  let photoType: 'avatar' | 'morning_selfie' = 'morning_selfie';
  let localDate = getLocalDateString(auth.timezone);

  if (contentType.includes('multipart/form-data')) {
    const form = await c.req.formData();
    const file = form.get('file');
    const typeField = form.get('photoType');
    const dateField = form.get('localDate');

    if (!file || typeof file === 'string') {
      throw new AppError(400, 'MISSING_FILE', 'Image file is required.');
    }
    const uploadedFile = file as File;
    mimeType = uploadedFile.type;
    if (typeField === 'avatar' || typeField === 'morning_selfie') {
      photoType = typeField;
    }
    if (typeof dateField === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateField)) {
      localDate = dateField;
    }
    fileBytes = await uploadedFile.arrayBuffer();
  } else {
    throw new AppError(400, 'INVALID_CONTENT_TYPE', 'Use multipart/form-data to upload photos.');
  }

  const ext = ALLOWED_MIME_TYPES[mimeType];
  if (!ext) {
    throw new AppError(400, 'UNSUPPORTED_MEDIA_TYPE', 'Only JPEG, PNG, and WebP images are supported.');
  }
  if (fileBytes.byteLength === 0 || fileBytes.byteLength > MAX_PHOTO_BYTES) {
    throw new AppError(400, 'INVALID_FILE_SIZE', 'Photo must be between 1 byte and 5 MB.');
  }

  const photoId = generateUuid();
  const r2Key = `users/${auth.userId}/${photoType}/${photoId}.${ext}`;
  const now = nowUtcIso();

  await c.env.PHOTOS.put(r2Key, fileBytes, {
    httpMetadata: { contentType: mimeType },
    customMetadata: { userId: auth.userId, photoType, localDate },
  });

  await c.env.DB.prepare(
    `INSERT INTO photo_metadata (id, user_id, photo_type, r2_key, mime_type, size_bytes, local_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(photoId, auth.userId, photoType, r2Key, mimeType, fileBytes.byteLength, localDate, now)
    .run();

  if (photoType === 'avatar') {
    await c.env.DB.prepare('UPDATE user_profiles SET avatar_photo_id = ?, updated_at = ? WHERE user_id = ?')
      .bind(photoId, now, auth.userId)
      .run();
  }

  return c.json(
    {
      photo: {
        id: photoId,
        photoType,
        mimeType,
        sizeBytes: fileBytes.byteLength,
        localDate,
        createdAt: now,
      },
    },
    201
  );
});

photoRoutes.get('/:id', async (c) => {
  const auth = c.get('auth')!;
  const photoId = c.req.param('id');

  const meta = await c.env.DB.prepare(
    'SELECT id, user_id, r2_key, mime_type FROM photo_metadata WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(photoId, auth.userId)
    .first<{ id: string; user_id: string; r2_key: string; mime_type: string }>();

  if (!meta) {
    throw new AppError(404, 'PHOTO_NOT_FOUND', 'Photo not found or access denied.');
  }

  const obj = await c.env.PHOTOS.get(meta.r2_key);
  if (!obj) {
    throw new AppError(404, 'PHOTO_OBJECT_MISSING', 'Photo binary not found in storage.');
  }

  return new Response(obj.body, {
    headers: {
      'Content-Type': meta.mime_type,
      'Cache-Control': 'private, max-age=3600',
    },
  });
});

photoRoutes.delete('/:id', async (c) => {
  const auth = c.get('auth')!;
  const photoId = c.req.param('id');
  const now = nowUtcIso();

  const meta = await c.env.DB.prepare(
    'SELECT id, r2_key FROM photo_metadata WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(photoId, auth.userId)
    .first<{ id: string; r2_key: string }>();

  if (!meta) {
    throw new AppError(404, 'PHOTO_NOT_FOUND', 'Photo not found.');
  }

  await c.env.PHOTOS.delete(meta.r2_key);
  await c.env.DB.prepare('UPDATE photo_metadata SET deleted_at = ? WHERE id = ? AND user_id = ?')
    .bind(now, photoId, auth.userId)
    .run();

  return c.json({ ok: true });
});

export default photoRoutes;
