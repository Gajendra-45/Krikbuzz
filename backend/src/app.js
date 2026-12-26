import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { apiRouter } from './routes/apiRoutes.js';
import { AppError } from './utils/errors.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  // Security headers
  app.use(helmet());

  // CORS configuration
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (env.corsOrigins.includes('*') || env.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );

  // Body parsing with strict size limit
  app.use(express.json({ limit: '100kb' }));

  // Global API rate limit (disabled during automated tests to prevent flakiness)
  if (!env.isTest) {
    app.use(
      '/api',
      rateLimit({
        windowMs: env.apiRateLimitWindowMs,
        max: env.apiRateLimitMax,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: 'Too many requests, please try again shortly.' },
      })
    );
  }

  app.use('/api', apiRouter);

  // Root info endpoint
  app.get('/', (_req, res) => {
    res.json({
      service: 'Krikbuzz Live API',
      health: '/api/health',
      ws: '/ws?matchId=demo&since=0',
    });
  });

  // 404 handler
  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      });
    }

    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body' });
    }

    console.error('[API Error]', err);
    return res.status(500).json({
      error: env.isProd ? 'Internal server error' : err.message || 'Internal server error',
    });
  });

  return app;
}
