export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  SESSION_SIGNING_SECRET: string;
  ENCRYPTION_MASTER_KEY: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  FCM_SERVER_KEY?: string;
  ALLOWED_ORIGINS?: string;
  ENVIRONMENT?: string;
}

export interface AuthContext {
  userId: string;
  sessionId: string;
  email: string;
  timezone: string;
}

export interface AppVariables {
  requestId: string;
  auth?: AuthContext;
}
