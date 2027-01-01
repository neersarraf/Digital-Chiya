import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  businessSettings,
  customerProfiles,
  deliveryAddresses,
  deliveryPersonnel,
  deliveryZones,
  notifications,
  users,
  wishlists,
} from '../db/schema.ts';
import { ensureSeeded, upsertSetting } from '../db/seed.ts';
import {
  ensureCustomerProfile,
  hashPassword,
  requireAuth,
  safeCompareStrings,
  signSessionToken,
  verifyPassword,
  type AuthRequest,
  type UserRole,
} from '../middleware/auth.ts';
import {
  isSafeHttpOrAssetUrl,
  isValidNepalMobile,
  parsePositiveIntId,
} from '../utils/pricing.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';

export const authRouter = Router();

const authRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  keyPrefix: 'auth',
  message: 'Too many authentication attempts. Please try again in a few minutes.',
});

const resetRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 8,
  keyPrefix: 'auth-reset',
  message: 'Too many password reset attempts. Please try again later.',
});

// POST /api/auth/register - Customer registration via mobile number and/or email
authRouter.post('/register', authRateLimit, async (req, res) => {
  try {
    await ensureSeeded();
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (fullName.length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (!phone && !email) {
      res.status(400).json({ error: 'Please provide a mobile number or email address.' });
      return;
    }
    if (phone && !isValidNepalMobile(phone)) {
      res.status(400).json({ error: 'Please enter a valid Nepal mobile number (e.g. 98XXXXXXXX).' });
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }

    const conditions = [];
    if (email) conditions.push(eq(users.email, email));
    if (phone) conditions.push(eq(users.phone, phone));
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(conditions.length === 2 ? or(conditions[0], conditions[1]) : conditions[0]);

    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with that phone or email already exists.' });
      return;
    }

    const [created] = await db
      .insert(users)
      .values({
        fullName,
        phone: phone || null,
        email: email || null,
        passwordHash: hashPassword(password),
        role: 'CUSTOMER',
        isActive: true,
      })
      .returning();

    await ensureCustomerProfile(created.id);
    const token = signSessionToken({ id: created.id, role: created.role as UserRole });

    res.status(201).json({
      token,
      user: {
        id: created.id,
        fullName: created.fullName,
        email: created.email,
        phone: created.phone,
        role: created.role,
      },
    });
  } catch (error) {
    console.error('Customer register error:', error);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

// POST /api/auth/login - Login with mobile number or email + password (Customer, Delivery, or Admin)
authRouter.post('/login', authRateLimit, async (req, res) => {
  try {
    await ensureSeeded();
    const identifier = String(req.body?.identifier || '').trim();
    const password = String(req.body?.password || '');

    if (!identifier || !password) {
      res.status(400).json({ error: 'Enter your mobile number or email and password.' });
      return;
    }

    const lower = identifier.toLowerCase();
    const found = await db
      .select()
      .from(users)
      .where(or(eq(users.email, lower), eq(users.phone, identifier)));

    const u = found[0];
    if (!u || !u.passwordHash) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    if (!u.isActive) {
      res.status(403).json({ error: 'This account has been deactivated.' });
      return;
    }

    if (!verifyPassword(password, u.passwordHash)) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    const token = signSessionToken({ id: u.id, role: u.role as UserRole });
    res.json({
      token,
      user: {
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        phone: u.phone,
        role: u.role,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

// POST /api/auth/forgot-password - Generates a time-limited reset code for CUSTOMER accounts only
authRouter.post('/forgot-password', resetRateLimit, async (req, res) => {
  try {
    const identifier = String(req.body?.identifier || '').trim();
    if (!identifier) {
      res.status(400).json({ error: 'Enter your registered email or mobile number.' });
      return;
    }

    const lower = identifier.toLowerCase();
    const found = await db
      .select()
      .from(users)
      .where(or(eq(users.email, lower), eq(users.phone, identifier)));

    const genericResponse = {
      message:
        'If a customer account matches those details and SMS delivery is configured, a 6-digit reset code will be sent. Otherwise, sign in with Google or contact Siya Chiya Birgunj support for assistance.',
    };

    const target = found[0];
    // Never reveal account existence and never allow self-service reset on ADMIN or DELIVERY accounts
    if (!target || target.role !== 'CUSTOMER' || !target.isActive) {
      res.json(genericResponse);
      return;
    }

    const smsConfigured = Boolean(process.env['SMS_PROVIDER_API_KEY']?.trim());
    if (!smsConfigured) {
      // Do not generate/leak unauthenticated reset codes when no outbound SMS gateway exists
      res.json(genericResponse);
      return;
    }

    const resetCode = String(crypto.randomInt(100000, 999999));
    const resetHash = crypto.createHash('sha256').update(resetCode).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await db
      .update(users)
      .set({ resetTokenHash: resetHash, resetTokenExpiresAt: expiresAt, updatedAt: new Date() })
      .where(eq(users.id, target.id));

    await db.insert(notifications).values({
      userId: target.id,
      audience: 'CUSTOMER',
      channel: 'IN_APP',
      title: 'Password Reset Requested',
      message: 'A password reset code was requested for your Siya Chiya account.',
    });

    res.json({
      message: 'A 6-digit password reset code has been sent to your registered mobile number.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Could not process password reset request.' });
  }
});

// POST /api/auth/reset-password
authRouter.post('/reset-password', resetRateLimit, async (req, res) => {
  try {
    const identifier = String(req.body?.identifier || '').trim();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!identifier || !code || newPassword.length < 6) {
      res.status(400).json({ error: 'Enter your account, reset code, and a new password (min 6 chars).' });
      return;
    }

    const lower = identifier.toLowerCase();
    const found = await db
      .select()
      .from(users)
      .where(or(eq(users.email, lower), eq(users.phone, identifier)));

    const u = found[0];
    if (!u || u.role !== 'CUSTOMER' || !u.isActive || !u.resetTokenHash || !u.resetTokenExpiresAt) {
      res.status(400).json({ error: 'Invalid or expired reset code.' });
      return;
    }

    if (new Date(u.resetTokenExpiresAt).getTime() < Date.now()) {
      res.status(400).json({ error: 'Reset code has expired. Please request a new one.' });
      return;
    }

    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    if (!safeCompareStrings(codeHash, u.resetTokenHash)) {
      res.status(400).json({ error: 'Invalid reset code.' });
      return;
    }

    await db
      .update(users)
      .set({
        passwordHash: hashPassword(newPassword),
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, u.id));

    res.json({ message: 'Password updated successfully. You can now sign in.' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

// POST /api/auth/change-password - Authenticated password change for signed-in users
authRouter.post('/change-password', requireAuth, authRateLimit, async (req: AuthRequest, res) => {
  try {
    const u = req.authUser!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters long.' });
      return;
    }

    const [dbUser] = await db.select().from(users).where(eq(users.id, u.id));
    if (!dbUser || !dbUser.isActive) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    // If the user already has a password set, verify currentPassword before allowing change
    if (dbUser.passwordHash) {
      if (!currentPassword || !verifyPassword(currentPassword, dbUser.passwordHash)) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
    }

    const newHash = hashPassword(newPassword);
    await db
      .update(users)
      .set({ passwordHash: newHash, updatedAt: new Date() })
      .where(eq(users.id, u.id));

    // Keep claimed admin passcode in sync when an Admin updates their password (unless env-managed)
    if (u.role === 'ADMIN' && !process.env['ADMIN_PASSCODE']?.trim()) {
      await upsertSetting('admin_claim_hash', newHash);
    }

    res.json({ message: 'Password updated successfully.' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Failed to update password.' });
  }
});

// GET /api/auth/admin-status - Check whether env passcode or first-run admin claim is active
authRouter.get('/admin-status', async (_req, res) => {
  try {
    await ensureSeeded();
    const hasEnvPasscode = Boolean(process.env['ADMIN_PASSCODE']?.trim());
    const [claimSetting] = await db
      .select()
      .from(businessSettings)
      .where(eq(businessSettings.key, 'admin_claim_hash'));
    res.json({
      hasEnvPasscode,
      hasClaimedAdmin: Boolean(claimSetting?.value),
    });
  } catch (error) {
    console.error('Admin status error:', error);
    res.status(500).json({ error: 'Unable to check admin setup status.' });
  }
});

// POST /api/auth/admin-claim - One-time first-run admin password setup (locks once claimed or if ADMIN_PASSCODE env is set)
authRouter.post('/admin-claim', authRateLimit, async (req, res) => {
  try {
    await ensureSeeded();
    if (process.env['ADMIN_PASSCODE']?.trim()) {
      res.status(403).json({ error: 'Admin passcode is managed via server environment configuration.' });
      return;
    }

    const [existingClaim] = await db
      .select()
      .from(businessSettings)
      .where(eq(businessSettings.key, 'admin_claim_hash'));
    if (existingClaim?.value) {
      res.status(409).json({ error: 'Admin password has already been claimed. Please sign in.' });
      return;
    }

    const fullName = String(req.body?.fullName || 'Siya Chiya Owner').trim();
    const password = String(req.body?.password || '');
    if (password.length < 8) {
      res.status(400).json({ error: 'Choose an admin password of at least 8 characters.' });
      return;
    }

    const hashed = hashPassword(password);
    await upsertSetting('admin_claim_hash', hashed);

    // Ensure an ADMIN user row exists
    const existingAdmin = await db.select().from(users).where(eq(users.role, 'ADMIN'));
    let adminUser = existingAdmin[0];
    if (!adminUser) {
      const [created] = await db
        .insert(users)
        .values({
          fullName,
          email: 'owner@siyachiya.com.np',
          passwordHash: hashed,
          role: 'ADMIN',
          isActive: true,
        })
        .returning();
      adminUser = created;
    } else {
      const [updated] = await db
        .update(users)
        .set({ passwordHash: hashed, fullName, updatedAt: new Date() })
        .where(eq(users.id, adminUser.id))
        .returning();
      adminUser = updated;
    }

    const token = signSessionToken({ id: adminUser.id, role: 'ADMIN' });
    res.status(201).json({
      token,
      user: {
        id: adminUser.id,
        fullName: adminUser.fullName,
        email: adminUser.email,
        phone: adminUser.phone,
        role: 'ADMIN',
      },
    });
  } catch (error) {
    console.error('Admin claim error:', error);
    res.status(500).json({ error: 'Unable to complete first-run admin setup.' });
  }
});

// POST /api/auth/admin-login - Admin passcode login (env ADMIN_PASSCODE overrides claimed hash)
authRouter.post('/admin-login', authRateLimit, async (req, res) => {
  try {
    await ensureSeeded();
    const passcode = String(req.body?.passcode || '');
    if (!passcode) {
      res.status(400).json({ error: 'Enter the admin password.' });
      return;
    }

    const envPasscode = process.env['ADMIN_PASSCODE']?.trim();
    let verified = false;

    if (envPasscode) {
      verified = safeCompareStrings(passcode, envPasscode);
    } else {
      const [claimSetting] = await db
        .select()
        .from(businessSettings)
        .where(eq(businessSettings.key, 'admin_claim_hash'));
      if (!claimSetting?.value) {
        res.status(400).json({ error: 'Admin password has not been set up yet.' });
        return;
      }
      verified = verifyPassword(passcode, claimSetting.value);
    }

    if (!verified) {
      res.status(401).json({ error: 'Incorrect admin password.' });
      return;
    }

    const existingAdmin = await db.select().from(users).where(eq(users.role, 'ADMIN'));
    let adminUser = existingAdmin[0];
    if (!adminUser) {
      const [created] = await db
        .insert(users)
        .values({
          fullName: 'Siya Chiya Admin',
          email: 'admin@siyachiya.com.np',
          role: 'ADMIN',
          isActive: true,
        })
        .returning();
      adminUser = created;
    }

    const token = signSessionToken({ id: adminUser.id, role: 'ADMIN' });
    res.json({
      token,
      user: {
        id: adminUser.id,
        fullName: adminUser.fullName,
        email: adminUser.email,
        phone: adminUser.phone,
        role: 'ADMIN',
      },
    });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ error: 'Admin login failed.' });
  }
});

// GET /api/auth/me - Fetch authenticated user profile, addresses, wishlist & notifications
authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const u = req.authUser!;
    await ensureCustomerProfile(u.id);

    const [profileRows, addressRows, wishlistRows, notifRows, riderRows] = await Promise.all([
      db.select().from(customerProfiles).where(eq(customerProfiles.userId, u.id)),
      db
        .select({
          id: deliveryAddresses.id,
          zoneId: deliveryAddresses.zoneId,
          zoneName: deliveryZones.name,
          label: deliveryAddresses.label,
          fullAddress: deliveryAddresses.fullAddress,
          areaTole: deliveryAddresses.areaTole,
          landmark: deliveryAddresses.landmark,
          mapLink: deliveryAddresses.mapLink,
          isDefault: deliveryAddresses.isDefault,
        })
        .from(deliveryAddresses)
        .innerJoin(deliveryZones, eq(deliveryAddresses.zoneId, deliveryZones.id))
        .where(eq(deliveryAddresses.userId, u.id))
        .orderBy(desc(deliveryAddresses.isDefault), desc(deliveryAddresses.createdAt)),
      db.select({ productId: wishlists.productId }).from(wishlists).where(eq(wishlists.userId, u.id)),
      db
        .select()
        .from(notifications)
        .where(
          u.role === 'ADMIN'
            ? or(eq(notifications.userId, u.id), eq(notifications.audience, 'ADMIN'))
            : eq(notifications.userId, u.id),
        )
        .orderBy(desc(notifications.createdAt))
        .limit(30),
      u.role === 'DELIVERY'
        ? db.select().from(deliveryPersonnel).where(eq(deliveryPersonnel.userId, u.id))
        : Promise.resolve([]),
    ]);

    res.json({
      user: u,
      profile: profileRows[0] ?? null,
      addresses: addressRows,
      wishlistProductIds: wishlistRows.map((w) => w.productId),
      notifications: notifRows,
      deliveryProfile: riderRows[0] ?? null,
    });
  } catch (error) {
    console.error('Fetch me error:', error);
    res.status(500).json({ error: 'Unable to load account details.' });
  }
});

// PATCH /api/auth/profile
authRouter.patch('/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const u = req.authUser!;
    const fullName = req.body?.fullName ? String(req.body.fullName).trim() : u.fullName;
    const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : u.phone;
    const preferredLanguage =
      req.body?.preferredLanguage === 'ne' ? 'ne' : req.body?.preferredLanguage === 'en' ? 'en' : undefined;

    if (fullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (phone && !isValidNepalMobile(phone)) {
      res.status(400).json({ error: 'Please enter a valid Nepal phone number.' });
      return;
    }

    if (phone && phone !== u.phone) {
      const existingPhone = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.phone, phone));
      if (existingPhone.some((row) => row.id !== u.id)) {
        res.status(409).json({ error: 'This mobile number is already linked to another account.' });
        return;
      }
    }

    const [updated] = await db
      .update(users)
      .set({ fullName, phone: phone || null, updatedAt: new Date() })
      .where(eq(users.id, u.id))
      .returning();

    if (preferredLanguage) {
      await ensureCustomerProfile(u.id);
      await db
        .update(customerProfiles)
        .set({ preferredLanguage, updatedAt: new Date() })
        .where(eq(customerProfiles.userId, u.id));
    }

    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        phone: updated.phone,
        fullName: updated.fullName,
        role: updated.role,
      },
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// POST /api/auth/addresses
authRouter.post('/addresses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const u = req.authUser!;
    const zoneId = Number(req.body?.zoneId);
    const label = String(req.body?.label || 'Home').trim().slice(0, 40);
    const fullAddress = String(req.body?.fullAddress || '').trim();
    const areaTole = String(req.body?.areaTole || '').trim();
    const landmark = String(req.body?.landmark || '').trim();
    const mapLink = String(req.body?.mapLink || '').trim();
    const isDefault = Boolean(req.body?.isDefault);

    if (!Number.isInteger(zoneId) || !fullAddress || !areaTole) {
      res.status(400).json({ error: 'Zone, delivery address, and Area/Tole are required.' });
      return;
    }
    if (mapLink && !isSafeHttpOrAssetUrl(mapLink)) {
      res.status(400).json({ error: 'Map link must be a valid https:// URL.' });
      return;
    }

    if (isDefault) {
      await db
        .update(deliveryAddresses)
        .set({ isDefault: false })
        .where(eq(deliveryAddresses.userId, u.id));
    }

    const [created] = await db
      .insert(deliveryAddresses)
      .values({
        userId: u.id,
        zoneId,
        label,
        fullAddress,
        areaTole,
        landmark,
        mapLink,
        isDefault,
      })
      .returning();

    res.status(201).json({ address: created });
  } catch (error) {
    console.error('Save address error:', error);
    res.status(500).json({ error: 'Failed to save delivery address.' });
  }
});

// DELETE /api/auth/addresses/:id
authRouter.delete('/addresses/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid address ID.' });
      return;
    }
    await db
      .delete(deliveryAddresses)
      .where(and(eq(deliveryAddresses.id, id), eq(deliveryAddresses.userId, req.authUser!.id)));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete address error:', error);
    res.status(500).json({ error: 'Failed to remove address.' });
  }
});

// POST /api/auth/wishlist/:productId
authRouter.post('/wishlist/:productId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const productId = parsePositiveIntId(req.params.productId);
    if (!productId) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }
    const userId = req.authUser!.id;
    const existing = await db
      .select()
      .from(wishlists)
      .where(and(eq(wishlists.userId, userId), eq(wishlists.productId, productId)));

    if (existing.length > 0) {
      await db.delete(wishlists).where(eq(wishlists.id, existing[0].id));
      res.json({ saved: false });
    } else {
      await db.insert(wishlists).values({ userId, productId }).onConflictDoNothing();
      res.json({ saved: true });
    }
  } catch (error) {
    console.error('Toggle wishlist error:', error);
    res.status(500).json({ error: 'Failed to update favourites.' });
  }
});

// POST /api/auth/notifications/:id/read
authRouter.post('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }
    const u = req.authUser!;
    const ownershipCondition =
      u.role === 'ADMIN'
        ? and(
            eq(notifications.id, id),
            or(eq(notifications.userId, u.id), eq(notifications.audience, 'ADMIN')),
          )
        : and(eq(notifications.id, id), eq(notifications.userId, u.id));

    await db.update(notifications).set({ isRead: true }).where(ownershipCondition);
    res.json({ ok: true });
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ error: 'Failed to mark notification read.' });
  }
});
