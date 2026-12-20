import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { authRouter } from './routes/auth.js';
import { discoveryRouter } from './routes/discovery.js';
import { buyersRouter } from './routes/buyers.js';
import { campaignsRouter } from './routes/campaigns.js';
import { settingsRouter } from './routes/settings.js';
import { getDb } from './db/index.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '5mb' }));

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 500,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api/', apiLimiter);

  app.get('/api/health', async (_req, res) => {
    const dbHealth = await getDb().healthCheck();
    res.json({
      ok: dbHealth.ok,
      service: 'ExportPilot API',
      database: dbHealth.dialect,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/discovery', discoveryRouter);
  app.use('/api/buyers', buyersRouter);
  app.use('/api/campaigns', campaignsRouter);
  app.use('/api/settings', settingsRouter);

  // Centralized error handler
  app.use(
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('[API Error]', err.message);
      res.status(500).json({
        error:
          config.nodeEnv === 'production'
            ? 'Internal server error'
            : err.message || 'Internal server error',
      });
    }
  );

  return app;
}
