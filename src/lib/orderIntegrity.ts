import { and, eq, sql } from 'drizzle-orm';
import {
  coupons,
  customerProfiles,
  inventory,
  notifications,
  stockTransactions,
} from '../db/schema.ts';
import type { db as DbInstance } from '../db/index.ts';

type DbLike = typeof DbInstance | Parameters<Parameters<typeof DbInstance.transaction>[0]>[0];

/**
 * Consumes beverage & kulhad inventory for an order and logs stock transactions + low-stock alerts.
 */
export async function consumeInventoryForOrder(
  executor: DbLike,
  params: {
    orderId: number;
    orderNumber: string;
    totalBeverageCups: number;
    totalKulhads: number;
  },
): Promise<void> {
  if (params.totalBeverageCups <= 0 && params.totalKulhads <= 0) return;

  const invRows = await executor.select().from(inventory);
  for (const item of invRows) {
    let consumed = 0;
    if (item.appliesToAllBeverages && item.consumptionPerCup > 0 && params.totalBeverageCups > 0) {
      consumed = item.consumptionPerCup * params.totalBeverageCups;
    } else if (item.name.toLowerCase().includes('kulhad') && params.totalKulhads > 0) {
      consumed = params.totalKulhads;
    }

    if (consumed > 0) {
      const newStock = Math.max(0, Number((item.currentStock - consumed).toFixed(2)));
      await executor
        .update(inventory)
        .set({ currentStock: newStock, updatedAt: new Date() })
        .where(eq(inventory.id, item.id));

      await executor.insert(stockTransactions).values({
        inventoryId: item.id,
        orderId: params.orderId,
        changeAmount: -consumed,
        transactionType: 'ORDER_CONSUMPTION',
        notes: `Consumed for order ${params.orderNumber}`,
      });

      if (newStock <= item.lowStockThreshold) {
        await executor.insert(notifications).values({
          audience: 'ADMIN',
          orderId: params.orderId,
          channel: 'IN_APP',
          title: `Low Stock Alert: ${item.name}`,
          message: `${item.name} dropped to ${newStock} ${item.unit} (threshold: ${item.lowStockThreshold} ${item.unit}).`,
        });
      }
    }
  }
}

/**
 * Idempotently restores inventory stock, refunds/reverses loyalty points, and decrements coupon usage
 * when an order transitions to CANCELLED or REJECTED.
 * Must be called ONLY after an atomic status transition from a non-cancelled/non-rejected status.
 */
export async function restoreOrderResourcesOnCancel(
  executor: DbLike,
  order: {
    id: number;
    orderNumber: string;
    userId: number | null;
    grandTotalNpr: number;
    loyaltyPointsRedeemed: number;
    couponCode: string | null;
  },
): Promise<void> {
  // 1. Restore consumed inventory stock (skip if already restored for this order)
  const existingTx = await executor
    .select()
    .from(stockTransactions)
    .where(eq(stockTransactions.orderId, order.id));

  const alreadyRestored = existingTx.some(
    (tx) => tx.transactionType === 'RESTOCK' && tx.changeAmount > 0,
  );

  if (!alreadyRestored) {
    for (const tx of existingTx) {
      if (tx.transactionType === 'ORDER_CONSUMPTION' && tx.changeAmount < 0) {
        const restoreQty = Math.abs(tx.changeAmount);
        await executor
          .update(inventory)
          .set({
            currentStock: sql`${inventory.currentStock} + ${restoreQty}`,
            updatedAt: new Date(),
          })
          .where(eq(inventory.id, tx.inventoryId));

        await executor.insert(stockTransactions).values({
          inventoryId: tx.inventoryId,
          orderId: order.id,
          changeAmount: restoreQty,
          transactionType: 'RESTOCK',
          notes: `Restored from cancelled order ${order.orderNumber}`,
        });
      }
    }
  }

  // 2. Refund redeemed loyalty points and reverse earned points safely
  if (order.userId) {
    const earnedPoints = Math.floor(order.grandTotalNpr / 20);
    const netDelta = (order.loyaltyPointsRedeemed || 0) - earnedPoints;
    if (netDelta !== 0) {
      await executor
        .update(customerProfiles)
        .set({
          loyaltyPoints: sql`GREATEST(0, ${customerProfiles.loyaltyPoints} + ${netDelta})`,
          updatedAt: new Date(),
        })
        .where(eq(customerProfiles.userId, order.userId));
    }
  }

  // 3. Decrement coupon usage counter if a coupon was applied
  if (order.couponCode) {
    await executor
      .update(coupons)
      .set({
        usedCount: sql`GREATEST(0, ${coupons.usedCount} - 1)`,
      })
      .where(and(eq(coupons.code, order.couponCode)));
  }
}
