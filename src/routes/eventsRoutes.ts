import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { deliveryPersonnel, orders } from '../db/schema.ts';
import { optionalAuth, type AuthRequest } from '../middleware/auth.ts';
import { subscribeSseClient } from '../lib/realtime.ts';

export const eventsRouter = Router();

// GET /api/events/stream?channel=storefront|admin|delivery|order&orderNumber=...&phone=...
eventsRouter.get('/stream', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const channelParam = String(req.query.channel || 'storefront').trim().toLowerCase();

    if (channelParam === 'storefront') {
      subscribeSseClient('storefront', res);
      return;
    }

    if (channelParam === 'admin') {
      if (!req.authUser || req.authUser.role !== 'ADMIN') {
        res.status(403).json({ error: 'Admin authorization required for live kitchen stream.' });
        return;
      }
      subscribeSseClient('admin', res);
      return;
    }

    if (channelParam === 'delivery') {
      if (!req.authUser || !['DELIVERY', 'ADMIN'].includes(req.authUser.role)) {
        res.status(403).json({ error: 'Delivery partner authorization required.' });
        return;
      }
      if (req.authUser.role === 'ADMIN') {
        subscribeSseClient('delivery:all', res);
        return;
      }
      const [rider] = await db
        .select({ id: deliveryPersonnel.id })
        .from(deliveryPersonnel)
        .where(eq(deliveryPersonnel.userId, req.authUser.id));
      if (!rider) {
        res.status(404).json({ error: 'Delivery rider profile not found.' });
        return;
      }
      subscribeSseClient(`delivery:${rider.id}`, res);
      return;
    }

    if (channelParam === 'order') {
      const orderNumber = String(req.query.orderNumber || '').trim().toUpperCase();
      const phone = String(req.query.phone || '').trim();
      if (!orderNumber) {
        res.status(400).json({ error: 'Order number is required for live order tracking.' });
        return;
      }

      const [order] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber));
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const isPrivileged =
        req.authUser &&
        (req.authUser.role === 'ADMIN' ||
          req.authUser.role === 'DELIVERY' ||
          order.userId === req.authUser.id);
      if (!isPrivileged) {
        const cleanOrderPhone = order.customerPhone.replace(/\D/g, '');
        const cleanInputPhone = phone.replace(/\D/g, '');
        if (
          !cleanInputPhone ||
          !(cleanOrderPhone === cleanInputPhone || cleanOrderPhone.endsWith(cleanInputPhone.slice(-4)))
        ) {
          res.status(403).json({ error: 'Phone verification required for live order stream.' });
          return;
        }
      }

      subscribeSseClient(`order:${order.orderNumber}`, res);
      return;
    }

    res.status(400).json({ error: 'Unsupported live event channel.' });
  } catch (error) {
    console.error('SSE stream error:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Unable to open live update stream.' });
    }
  }
});
