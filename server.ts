import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicRouter } from './src/routes/publicRoutes.ts';
import { authRouter } from './src/routes/authRoutes.ts';
import { orderRouter } from './src/routes/orderRoutes.ts';
import { deliveryRouter } from './src/routes/deliveryRoutes.ts';
import { adminRouter } from './src/routes/adminRoutes.ts';
import { eventsRouter } from './src/routes/eventsRoutes.ts';
import { subscriptionRouter } from './src/routes/subscriptionRoutes.ts';
import { payrollRouter } from './src/routes/payrollRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
    next();
  });
  app.use(express.json({ limit: '4mb' }));

  // Mount API routes
  app.use('/api', publicRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/orders', orderRouter);
  app.use('/api/delivery', deliveryRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/admin/payroll', payrollRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api/subscriptions', subscriptionRouter);

  // Health check (does not eagerly probe DB on startup)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'siya-chiya', timezone: 'Asia/Kathmandu' });
  });

  // Return clean JSON 404 for unknown API paths instead of SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env['NODE_ENV'] !== 'production') {
    // HMR is disabled in the preview runtime; serve a clean no-WebSocket Vite client shim
    // so /@vite/client never opens a failing ws://...:24678 connection in the browser.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'sw.js' || base === 'manifest.webmanifest' || base === 'index.html') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env['PORT'] || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Siya Chiya server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Siya Chiya server:', err);
  process.exit(1);
});
