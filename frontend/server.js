'use strict';

const path = require('path');
const express = require('express');
const morgan = require('morgan');
const helmet = require('helmet');
const compression = require('compression');
const { createProxyMiddleware } = require('http-proxy-middleware');

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const PORT = parseInt(process.env.FRONTEND_PORT, 10) || 9101;
const API_PORT = parseInt(process.env.API_PORT, 10) || 9102;
const API_URL = process.env.API_URL || `http://127.0.0.1:${API_PORT}`;
const NODE_ENV = process.env.NODE_ENV || 'development';

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

// Security headers – relax CSP enough for inline styles in dev
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'", API_URL],
      },
    },
  }),
);

app.use(compression());
app.use(
  morgan(NODE_ENV === 'production' ? 'combined' : 'dev', {
    stream: { write: (msg) => process.stdout.write(msg) },
  }),
);

// ---------------------------------------------------------------------------
// Proxy /h/api/* -> API server  (only used in dev / direct-access mode)
// In production nginx handles this, but having it here makes the app
// self-contained and runnable without nginx.
// ---------------------------------------------------------------------------
app.use(
  '/h/api',
  createProxyMiddleware({
    target: API_URL,
    changeOrigin: true,
    pathRewrite: { '^/h/api': '/api' },
    logLevel: NODE_ENV === 'production' ? 'warn' : 'debug',
    onError(err, _req, res) {
      console.error('[proxy error]', err.message);
      res.status(502).json({ error: 'API unavailable' });
    },
  }),
);

// ---------------------------------------------------------------------------
// Static files served under /h/
// ---------------------------------------------------------------------------
app.use('/h', express.static(path.join(__dirname, 'public', 'h'), {
  etag: true,
  lastModified: true,
  maxAge: NODE_ENV === 'production' ? '1d' : 0,
}));

// ---------------------------------------------------------------------------
// HTML routes – everything under /h/*
// ---------------------------------------------------------------------------

// Main page
app.get('/h', (_req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'index.html'));
});

app.get('/h/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'index.html'));
});

// Dashboard sub-page
app.get('/h/dashboard', (_req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'dashboard.html'));
});

// SPA catch-all – any /h/* route falls back to index.html
// (useful if you add client-side routing later)
app.get('/h/*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'index.html'));
});

// ---------------------------------------------------------------------------
// Block top-level routes – hard requirement
// ---------------------------------------------------------------------------
app.all('/', (_req, res) => {
  res.redirect(301, '/h/');
});

app.all('*', (req, res) => {
  // Anything that isn't /h/* is a 404
  res.status(404).send('Not found. All routes live under /h/');
});

// ---------------------------------------------------------------------------
// Error handler
// ---------------------------------------------------------------------------
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error('[FRONTEND ERROR]', err);
  res.status(500).send('Internal server error');
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
const server = app.listen(PORT, () => {
  console.log(`[move37-frontend] listening on port ${PORT} (env=${NODE_ENV})`);
});

// Graceful shutdown
function shutdown(signal) {
  console.log(`[move37-frontend] ${signal} received – shutting down`);
  server.close(() => {
    console.log('[move37-frontend] closed');
    process.exit(0);
  });
  setTimeout(() => {
    console.error('[move37-frontend] forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
