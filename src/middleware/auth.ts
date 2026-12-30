import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { customerProfiles, users } from '../db/schema.ts';

const OWNER_ADMIN_EMAIL = 'neersarraf@gmail.com';

// Ephemeral in-memory fallback secret when SESSION_SECRET env var is not configured
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env['SESSION_SECRET'] || EPHEMERAL_SESSION_SECRET;
}

export type UserRole = 'CUSTOMER' | 'DELIVERY' | 'ADMIN';

export interface AuthenticatedUser {
  id: number;
  uid: string | null;
  email: string | null;
  phone: string | null;
  fullName: string;
  role: UserRole;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signSessionToken(user: { id: number; role: UserRole }): string {
  const payload = {
    sub: user.id,
    role: user.role,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return `sc.${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): { sub: number; role: UserRole } | null {
  if (!token.startsWith('sc.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  if (!safeCompareStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (typeof parsed.sub !== 'number' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return { sub: parsed.sub, role: parsed.role as UserRole };
  } catch {
    return null;
  }
}

export async function ensureCustomerProfile(userId: number): Promise<void> {
  const existing = await db
    .select({ id: customerProfiles.id })
    .from(customerProfiles)
    .where(eq(customerProfiles.userId, userId));
  if (existing.length === 0) {
    const refCode = `SIYA${String(userId).padStart(4, '0')}`;
    await db
      .insert(customerProfiles)
      .values({ userId, preferredLanguage: 'en', loyaltyPoints: 0, referralCode: refCode })
      .onConflictDoNothing();
  }
}

export async function getOrCreateFirebaseUser(decoded: {
  uid: string;
  email?: string;
  name?: string;
}): Promise<AuthenticatedUser> {
  const email = decoded.email?.toLowerCase() ?? null;
  const fullName = decoded.name || email?.split('@')[0] || 'Siya Customer';
  const defaultRole: UserRole = email === OWNER_ADMIN_EMAIL ? 'ADMIN' : 'CUSTOMER';

  const existing = await db.select().from(users).where(eq(users.uid, decoded.uid));
  if (existing.length > 0) {
    const u = existing[0];
    // Promote owner email to ADMIN if needed
    if (email === OWNER_ADMIN_EMAIL && u.role !== 'ADMIN') {
      const [updated] = await db
        .update(users)
        .set({ role: 'ADMIN', email, updatedAt: new Date() })
        .where(eq(users.id, u.id))
        .returning();
      return {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        phone: updated.phone,
        fullName: updated.fullName,
        role: updated.role as UserRole,
        isActive: updated.isActive,
      };
    }
    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      phone: u.phone,
      fullName: u.fullName,
      role: u.role as UserRole,
      isActive: u.isActive,
    };
  }

  const [created] = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      email,
      fullName,
      role: defaultRole,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email, updatedAt: new Date() },
    })
    .returning();

  await ensureCustomerProfile(created.id);

  return {
    id: created.id,
    uid: created.uid,
    email: created.email,
    phone: created.phone,
    fullName: created.fullName,
    role: created.role as UserRole,
    isActive: created.isActive,
  };
}

async function resolveBearerUser(req: Request): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  // 1. Check custom HMAC session token
  if (token.startsWith('sc.')) {
    const verified = verifySessionToken(token);
    if (!verified) return null;
    const rows = await db.select().from(users).where(eq(users.id, verified.sub));
    if (rows.length === 0 || !rows[0].isActive) return null;
    const u = rows[0];
    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      phone: u.phone,
      fullName: u.fullName,
      role: u.role as UserRole,
      isActive: u.isActive,
    };
  }

  // 2. Otherwise verify Firebase ID Token via firebase-admin
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const user = await getOrCreateFirebaseUser({
      uid: decoded.uid,
      email: decoded.email,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
    });
    if (!user.isActive) return null;
    return user;
  } catch {
    return null;
  }
}

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const user = await resolveBearerUser(req);
    if (user) req.authUser = user;
  } catch (err) {
    console.error('Optional auth resolution error:', err);
  }
  next();
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const user = await resolveBearerUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(401).json({ error: 'Invalid or expired session.' });
  }
};

export const requireRole = (roles: UserRole[]) => {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await resolveBearerUser(req);
      if (!user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!roles.includes(user.role)) {
        res.status(403).json({ error: 'Access denied for your account role.' });
        return;
      }
      req.authUser = user;
      next();
    } catch (err) {
      console.error('Role authorization error:', err);
      res.status(401).json({ error: 'Invalid or expired session.' });
    }
  };
};
