import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { and, asc, desc, eq, notInArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  coupons,
  deliveryZones,
  orderItems,
  orders,
  productCategories,
  productCustomizations,
  products,
  productVariants,
  reviews,
} from '../db/schema.ts';
import { ensureSeeded, getSettingsMap } from '../db/seed.ts';
import { getPaymentGatewayAvailability } from '../lib/payments.ts';
import { calculateCouponDiscount } from '../utils/pricing.ts';
import { compareSemver, isSafeUpdateDownloadUrl, normalizeVersionString } from '../utils/appUpdate.ts';
import { optionalAuth, requireAuth, type AuthRequest } from '../middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_BOOT_BUILD_ID = Date.now().toString(36);
const DEFAULT_ANDROID_APK_URL =
  'https://github.com/neersarraf/Digital-Chiya/releases/latest/download/siya-chiya.apk';

function getPackageVersion(): string {
  try {
    const pkgPath = path.resolve(__dirname, '../../package.json');
    const raw = fs.readFileSync(pkgPath, 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    return normalizeVersionString(parsed.version || '1.0.0');
  } catch {
    return '1.0.0';
  }
}

export const publicRouter = Router();

// GET /api/app-version - Live in-app update manifest (never cached)
publicRouter.get('/app-version', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    await ensureSeeded();
    const settings = await getSettingsMap();
    const pkgVersion = getPackageVersion();
    const configuredVersion = settings['app_latest_version']
      ? normalizeVersionString(settings['app_latest_version'])
      : pkgVersion;
    const effectiveVersion = compareSemver(configuredVersion, pkgVersion) >= 0 ? configuredVersion : pkgVersion;
    const rawApkUrl = String(settings['android_apk_url'] || DEFAULT_ANDROID_APK_URL).trim();
    const androidApkUrl = isSafeUpdateDownloadUrl(rawApkUrl) ? rawApkUrl : DEFAULT_ANDROID_APK_URL;

    res.json({
      version: effectiveVersion,
      packageVersion: pkgVersion,
      buildId: `${effectiveVersion}-${SERVER_BOOT_BUILD_ID}`,
      releaseNotes:
        String(settings['app_release_notes'] || '').trim() ||
        'Latest Siya Chiya Birgunj menu, live tracking, and performance improvements.',
      androidApkUrl,
      forceUpdate: settings['app_force_update'] === 'true',
      inAppInstallSupported: true,
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('App version check error:', error);
    const pkgVersion = getPackageVersion();
    res.json({
      version: pkgVersion,
      packageVersion: pkgVersion,
      buildId: `${pkgVersion}-${SERVER_BOOT_BUILD_ID}`,
      releaseNotes: '',
      androidApkUrl: DEFAULT_ANDROID_APK_URL,
      forceUpdate: false,
      inAppInstallSupported: true,
      checkedAt: new Date().toISOString(),
    });
  }
});

// GET /api/download-app - Direct 1-click redirect to the latest Android APK download link
publicRouter.get('/download-app', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    await ensureSeeded();
    const settings = await getSettingsMap();
    const rawApkUrl = String(settings['android_apk_url'] || DEFAULT_ANDROID_APK_URL).trim();
    const targetUrl = rawApkUrl && isSafeUpdateDownloadUrl(rawApkUrl) ? rawApkUrl : DEFAULT_ANDROID_APK_URL;
    res.redirect(302, targetUrl);
  } catch (error) {
    console.error('Download app redirect error:', error);
    res.redirect(302, DEFAULT_ANDROID_APK_URL);
  }
});

// GET /api/storefront - Complete public catalog, customizations, Birgunj zones, settings & reviews
publicRouter.get('/storefront', async (_req, res) => {
  try {
    await ensureSeeded();
    const [categoriesRows, productsRows, variantsRows, customizationsRows, zonesRows, couponsRows, reviewsRows, settings] =
      await Promise.all([
        db.select().from(productCategories).where(eq(productCategories.isActive, true)).orderBy(asc(productCategories.sortOrder)),
        db.select().from(products).orderBy(asc(products.sortOrder), desc(products.createdAt)),
        db.select().from(productVariants).orderBy(asc(productVariants.id)),
        db.select().from(productCustomizations).where(eq(productCustomizations.isAvailable, true)).orderBy(asc(productCustomizations.sortOrder)),
        db.select().from(deliveryZones).where(eq(deliveryZones.isActive, true)).orderBy(asc(deliveryZones.deliveryChargeNpr)),
        db.select().from(coupons).where(eq(coupons.isActive, true)),
        db.select().from(reviews).where(eq(reviews.isApproved, true)).orderBy(desc(reviews.createdAt)),
        getSettingsMap(),
      ]);

    const variantsByProduct = new Map<number, typeof variantsRows>();
    for (const v of variantsRows) {
      const list = variantsByProduct.get(v.productId) ?? [];
      list.push(v);
      variantsByProduct.set(v.productId, list);
    }

    const reviewsByProduct = new Map<number, typeof reviewsRows>();
    for (const r of reviewsRows) {
      const list = reviewsByProduct.get(r.productId) ?? [];
      list.push(r);
      reviewsByProduct.set(r.productId, list);
    }

    const catById = new Map(categoriesRows.map((c) => [c.id, c]));

    const enrichedProducts = productsRows.map((p) => {
      const prodReviews = reviewsByProduct.get(p.id) ?? [];
      const avgRating =
        prodReviews.length > 0
          ? Number((prodReviews.reduce((s, r) => s + r.rating, 0) / prodReviews.length).toFixed(1))
          : null;
      return {
        ...p,
        categoryName: catById.get(p.categoryId)?.name ?? 'Tea',
        categoryNameNe: catById.get(p.categoryId)?.nameNe ?? 'चिया',
        categorySlug: catById.get(p.categoryId)?.slug ?? 'tea',
        variants: variantsByProduct.get(p.id) ?? [],
        reviewCount: prodReviews.length,
        avgRating,
      };
    });

    // Exclude internal/sensitive settings if any
    const publicSettings = { ...settings };
    delete publicSettings['admin_claim_hash'];

    res.json({
      categories: categoriesRows,
      products: enrichedProducts,
      customizations: customizationsRows,
      deliveryZones: zonesRows,
      activeCoupons: couponsRows.map((c) => ({
        code: c.code,
        description: c.description,
        discountType: c.discountType,
        discountValue: c.discountValue,
        minOrderNpr: c.minOrderNpr,
        maxDiscountNpr: c.maxDiscountNpr,
        firstOrderOnly: c.firstOrderOnly,
      })),
      reviews: reviewsRows.slice(0, 24),
      settings: publicSettings,
      paymentGateways: getPaymentGatewayAvailability(settings),
    });
  } catch (error) {
    console.error('Storefront load failed:', error);
    res.status(500).json({ error: 'Unable to load menu and store information right now.' });
  }
});

// POST /api/coupons/validate - Validate promo code server-side
publicRouter.post('/coupons/validate', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const code = String(req.body?.code || '').trim().toUpperCase();
    const subtotalNpr = Number(req.body?.subtotalNpr || 0);
    const customerPhone = String(req.body?.customerPhone || '').trim();
    if (!code) {
      res.status(400).json({ error: 'Please enter a coupon code.' });
      return;
    }

    const found = await db.select().from(coupons).where(eq(coupons.code, code));
    if (found.length === 0) {
      res.status(404).json({ error: 'Coupon code not found.' });
      return;
    }

    const c = found[0];
    let isFirstOrder: boolean | undefined = undefined;
    if (c.firstOrderOnly && (req.authUser || customerPhone)) {
      const prior = await db
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            req.authUser
              ? eq(orders.userId, req.authUser.id)
              : eq(orders.customerPhone, customerPhone),
            notInArray(orders.status, ['CANCELLED', 'REJECTED']),
          ),
        )
        .limit(1);
      isFirstOrder = prior.length === 0;
    }

    const evalResult = calculateCouponDiscount(
      subtotalNpr,
      {
        code: c.code,
        discountType: c.discountType as 'PERCENTAGE' | 'FIXED',
        discountValue: c.discountValue,
        minOrderNpr: c.minOrderNpr,
        maxDiscountNpr: c.maxDiscountNpr,
        firstOrderOnly: c.firstOrderOnly,
        expiresAt: c.expiresAt,
        usageLimit: c.usageLimit,
        usedCount: c.usedCount,
        isActive: c.isActive,
      },
      { isFirstOrder },
    );

    if (!evalResult.valid) {
      res.status(400).json({ error: evalResult.reason || 'Coupon cannot be applied.' });
      return;
    }

    res.json({
      valid: true,
      code: c.code,
      description: c.description,
      discountNpr: evalResult.discountNpr,
      discountType: c.discountType,
      discountValue: c.discountValue,
      minOrderNpr: c.minOrderNpr,
      maxDiscountNpr: c.maxDiscountNpr,
      firstOrderOnly: c.firstOrderOnly,
    });
  } catch (error) {
    console.error('Coupon validation error:', error);
    res.status(500).json({ error: 'Failed to validate coupon.' });
  }
});

// POST /api/reviews - Submit a genuine customer product review (requires auth)
publicRouter.post('/reviews', requireAuth, async (req: AuthRequest, res) => {
  try {
    const productId = Number(req.body?.productId);
    const rating = Number(req.body?.rating);
    const comment = String(req.body?.comment || '').trim();

    if (!Number.isInteger(productId) || productId <= 0) {
      res.status(400).json({ error: 'Invalid product.' });
      return;
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Rating must be between 1 and 5 stars.' });
      return;
    }
    if (comment.length < 4 || comment.length > 600) {
      res.status(400).json({ error: 'Please write a short review (4 to 600 characters).' });
      return;
    }

    const [prod] = await db.select({ id: products.id }).from(products).where(eq(products.id, productId));
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const purchasedRows = await db
      .select({ id: orderItems.id })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(
        and(
          eq(orders.userId, req.authUser!.id),
          eq(orderItems.productId, productId),
          notInArray(orders.status, ['CANCELLED', 'REJECTED']),
        ),
      )
      .limit(1);

    const [created] = await db
      .insert(reviews)
      .values({
        productId,
        userId: req.authUser!.id,
        customerName: req.authUser!.fullName,
        rating,
        comment,
        isVerifiedPurchase: purchasedRows.length > 0,
        isApproved: true,
      })
      .returning();

    res.status(201).json({ review: created });
  } catch (error) {
    console.error('Create review failed:', error);
    res.status(500).json({ error: 'Failed to submit your review.' });
  }
});
