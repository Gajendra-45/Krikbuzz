import { Router } from 'express';
import { authController } from '../controllers/authController.js';
import { matchController } from '../controllers/matchController.js';
import { realMatchController } from '../controllers/realMatchController.js';
import { requireAuth, requireRole, optionalAuth } from '../middleware/auth.js';
import {
  signupSchema,
  loginSchema,
  predictionSchema,
  chatSchema,
  askSchema,
  simulateSchema,
  validateBody,
} from '../validators/schemas.js';
import { asyncHandler } from '../utils/errors.js';

export const apiRouter = Router();

// Health check (exact contract)
apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Authentication (M1)
apiRouter.post('/auth/signup', validateBody(signupSchema), asyncHandler(authController.signup));
apiRouter.post('/auth/login', validateBody(loginSchema), asyncHandler(authController.login));
apiRouter.get('/auth/me', requireAuth, asyncHandler(authController.me));
apiRouter.post('/ws-ticket', requireAuth, asyncHandler(authController.issueWsTicket));

// Matches & live data (M2)
apiRouter.get('/matches', asyncHandler(matchController.listMatches));
apiRouter.get('/matches/:id', asyncHandler(matchController.getMatchById));
apiRouter.get('/matches/:id/balls', asyncHandler(matchController.getMatchBalls));

// Predictions & leaderboard (M4)
apiRouter.get('/matches/:id/leaderboard', asyncHandler(matchController.getLeaderboard));
apiRouter.post(
  '/matches/:id/predictions',
  requireAuth,
  validateBody(predictionSchema),
  asyncHandler(matchController.submitPrediction)
);
apiRouter.get(
  '/matches/:id/predictions/me',
  requireAuth,
  asyncHandler(matchController.getMyPredictions)
);

// Fan chat & moderation (M5)
apiRouter.get('/matches/:id/chat', asyncHandler(matchController.getChatMessages));
apiRouter.post(
  '/matches/:id/chat',
  requireAuth,
  validateBody(chatSchema),
  asyncHandler(matchController.postChatMessage)
);

// Ask the Match grounded AI (M6b)
apiRouter.post(
  '/matches/:id/ask',
  validateBody(askSchema),
  asyncHandler(matchController.askMatch)
);

// Admin-only simulation endpoint
apiRouter.post(
  '/matches/:id/simulate',
  requireAuth,
  requireRole('admin'),
  validateBody(simulateSchema),
  asyncHandler(matchController.simulate)
);

// Admin dashboard overview
apiRouter.get(
  '/admin/overview',
  requireAuth,
  requireRole('admin'),
  asyncHandler(matchController.adminOverview)
);

// Real-world matches via CricketData.org (CricAPI v1) — API key stays strictly server-side
apiRouter.get('/real/status', asyncHandler(realMatchController.getStatus));
apiRouter.get('/real/stored', asyncHandler(realMatchController.listStoredRealMatches));
apiRouter.get('/real/matches', optionalAuth, asyncHandler(realMatchController.listCurrentMatches));
apiRouter.get('/real/matches/:externalId', asyncHandler(realMatchController.getRealMatchInfo));
apiRouter.get('/real/matches/:externalId/scorecard', asyncHandler(realMatchController.getRealMatchScorecard));
apiRouter.get('/real/matches/:externalId/bbb', asyncHandler(realMatchController.getRealMatchBallByBall));
apiRouter.post('/real/matches/:externalId/import', asyncHandler(realMatchController.importRealMatch));
apiRouter.post('/real/matches/:externalId/sync', optionalAuth, asyncHandler(realMatchController.syncRealMatch));
apiRouter.post(
  '/real/matches/:externalId/auto-sync',
  requireAuth,
  requireRole('admin'),
  asyncHandler(realMatchController.toggleAutoSync)
);
