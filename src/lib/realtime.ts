import type { Response } from 'express';

export interface RealtimeEventPayload {
  type:
    | 'connected'
    | 'order:created'
    | 'order:updated'
    | 'delivery:assigned'
    | 'storefront:updated'
    | 'subscription:updated'
    | 'cod:settled'
    | 'payroll:updated'
    | 'app:update-available';
  orderNumber?: string;
  orderId?: number;
  payoutId?: number;
  status?: string;
  customerName?: string;
  grandTotalNpr?: number;
  zoneName?: string;
  shopStatus?: string;
  timestamp: string;
}

interface SseClient {
  id: string;
  channel: string;
  res: Response;
  heartbeat: NodeJS.Timeout;
}

const channelClients = new Map<string, Set<SseClient>>();
let clientSeq = 0;

function writeSseFrame(res: Response, eventName: string, data: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // Client disconnected mid-write; cleanup runs on close
  }
}

export function subscribeSseClient(channel: string, res: Response): () => void {
  const id = `sse_${Date.now()}_${++clientSeq}`;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const heartbeat = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }
  }, 25_000);

  const client: SseClient = { id, channel, res, heartbeat };
  const set = channelClients.get(channel) ?? new Set<SseClient>();
  set.add(client);
  channelClients.set(channel, set);

  writeSseFrame(res, 'connected', {
    type: 'connected',
    channel,
    timestamp: new Date().toISOString(),
  });

  const cleanup = () => {
    clearInterval(heartbeat);
    const existing = channelClients.get(channel);
    if (existing) {
      existing.delete(client);
      if (existing.size === 0) channelClients.delete(channel);
    }
  };

  res.on('close', cleanup);
  res.on('error', cleanup);
  return cleanup;
}

export function emitRealtimeEvent(
  channels: string | string[],
  payload: Omit<RealtimeEventPayload, 'timestamp'>,
): void {
  const list = Array.isArray(channels) ? channels : [channels];
  const fullPayload: RealtimeEventPayload = {
    ...payload,
    timestamp: new Date().toISOString(),
  };

  for (const channel of list) {
    const clients = channelClients.get(channel);
    if (!clients || clients.size === 0) continue;
    for (const client of clients) {
      writeSseFrame(client.res, payload.type, fullPayload);
    }
  }
}
