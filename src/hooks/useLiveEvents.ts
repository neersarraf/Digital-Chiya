import { useEffect, useRef } from 'react';
import { resolveBearerToken } from '../lib/api';

export interface LiveEventMessage {
  event: string;
  data: Record<string, unknown>;
}

interface UseLiveEventsOptions {
  channel: 'storefront' | 'admin' | 'delivery' | 'order';
  orderNumber?: string;
  phone?: string;
  enabled?: boolean;
  onEvent: (msg: LiveEventMessage) => void;
}

/**
 * Authenticated Server-Sent Events hook using fetch() + ReadableStream.
 * Passes Bearer token via Authorization header (never in URL query string)
 * and automatically reconnects with exponential backoff on network drop.
 */
export function useLiveEvents({
  channel,
  orderNumber,
  phone,
  enabled = true,
  onEvent,
}: UseLiveEventsOptions): void {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    if (channel === 'order' && !orderNumber) return;

    let cancelled = false;
    let controller: AbortController | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = async () => {
      if (cancelled) return;
      controller = new AbortController();

      try {
        const params = new URLSearchParams({ channel });
        if (orderNumber) params.set('orderNumber', orderNumber);
        if (phone) params.set('phone', phone);

        const headers: Record<string, string> = { Accept: 'text/event-stream' };
        const token = await resolveBearerToken();
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const res = await fetch(`/api/events/stream?${params.toString()}`, {
          method: 'GET',
          headers,
          signal: controller.signal,
          cache: 'no-store',
        });

        if (!res.ok || !res.body) {
          // Non-retryable auth errors should stop retrying aggressively
          if (res.status === 401 || res.status === 403) {
            return;
          }
          throw new Error(`SSE HTTP ${res.status}`);
        }

        attempt = 0;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() || '';

          for (const block of blocks) {
            if (!block.trim() || block.startsWith(':')) continue;
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length === 0) continue;
            try {
              const parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
              if (eventName !== 'connected') {
                onEventRef.current({ event: eventName, data: parsed });
              }
            } catch {
              // ignore malformed event data
            }
          }
        }
      } catch {
        // connection dropped or aborted
      }

      if (!cancelled) {
        attempt += 1;
        const delayMs = Math.min(10000, 2000 * Math.pow(1.5, Math.min(attempt - 1, 4)));
        reconnectTimer = setTimeout(connect, delayMs);
      }
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (controller) controller.abort();
    };
  }, [channel, orderNumber, phone, enabled]);
}

/**
 * Gentle two-tone brass bell chime for new kitchen orders (Web Audio API, zero external assets).
 */
export function playKitchenChime(): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };

    playTone(880, now, 0.35);
    playTone(1174.66, now + 0.16, 0.45);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Audio playback blocked before user gesture
  }
}

/**
 * Louder shop-counter ring bell (3-tone brass bell pattern) so busy tea makers never miss an incoming online order.
 */
export function playOrderRingAlarm(): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const ringNote = (freq: number, start: number, duration: number, peak = 0.32) => {
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      overtone.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      overtone.frequency.setValueAtTime(freq * 2, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      overtone.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      overtone.start(start);
      osc.stop(start + duration);
      overtone.stop(start + duration);
    };

    ringNote(1046.5, now, 0.28, 0.34);
    ringNote(1318.5, now + 0.18, 0.28, 0.34);
    ringNote(1567.98, now + 0.36, 0.55, 0.38);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1100);
  } catch {
    // Audio playback blocked before user gesture
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function showBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
    });
  } catch {
    // ignore if browser suppresses notifications
  }
}
