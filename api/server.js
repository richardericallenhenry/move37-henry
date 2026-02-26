'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const PORT = parseInt(process.env.API_PORT, 10) || 9102;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || `http://localhost:${parseInt(process.env.FRONTEND_PORT, 10) || 9101}`;
const NODE_ENV = process.env.NODE_ENV || 'development';

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();

// ---------------------------------------------------------------------------
// Middleware – order matters
// ---------------------------------------------------------------------------

// Security headers
app.use(helmet());

// CORS – only allow the frontend origin (plus any extras in env)
const allowedOrigins = [FRONTEND_ORIGIN];
if (process.env.CORS_ORIGINS) {
  process.env.CORS_ORIGINS.split(',').forEach((o) => allowedOrigins.push(o.trim()));
}
app.use(
  cors({
    origin(origin, cb) {
      // Allow requests with no origin (curl, server-to-server)
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
      cb(new Error(`CORS: origin ${origin} not allowed`));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    credentials: true,
  }),
);

// Body parsing
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Logging
app.use(
  morgan(NODE_ENV === 'production' ? 'combined' : 'dev', {
    stream: { write: (msg) => process.stdout.write(msg) },
  }),
);

// Rate limiting
const limiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, slow down.' },
});
app.use(limiter);

// ---------------------------------------------------------------------------
// Health / status endpoint  (top-level – nginx proxies /h/api/status here)
// ---------------------------------------------------------------------------
app.get('/status', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'move37-api',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    env: NODE_ENV,
  });
});

// ---------------------------------------------------------------------------
// API routes – mounted at /api so nginx can proxy /h/api/* -> :9102/api/*
// ---------------------------------------------------------------------------
const apiRouter = express.Router();

apiRouter.get('/hello', (_req, res) => {
  res.json({ message: 'Hello from move37 API', timestamp: new Date().toISOString() });
});

// Echo endpoint – useful for debugging
apiRouter.post('/echo', (req, res) => {
  res.json({ echo: req.body, headers: req.headers, timestamp: new Date().toISOString() });
});

// Catch-all for unknown API routes
apiRouter.all('*', (req, res) => {
  res.status(404).json({ error: 'Not found', path: req.originalUrl });
});

app.use('/api', apiRouter);

// ---------------------------------------------------------------------------
// Global 404 / error handlers
// ---------------------------------------------------------------------------
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  const message = NODE_ENV === 'production' ? 'Internal server error' : err.message;
  if (status >= 500) {
    console.error('[API ERROR]', err);
  }
  res.status(status).json({ error: message });
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
const server = app.listen(PORT, () => {
  console.log(`[move37-api] listening on port ${PORT} (env=${NODE_ENV})`);
});

// Graceful shutdown
function shutdown(signal) {
  console.log(`[move37-api] ${signal} received – shutting down`);
  server.close(() => {
    console.log('[move37-api] closed');
    process.exit(0);
  });
  setTimeout(() => {
    console.error('[move37-api] forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
