import { cricketApiService, toRealMatchId } from '../services/cricketApiService.js';
import { realMatchSyncService } from '../services/realMatchSyncService.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { computeMatchScoreboard } from '../services/scoreService.js';
import { AppError } from '../utils/errors.js';

export const realMatchController = {
  async getStatus(_req, res) {
    return res.json({
      provider: 'CricketData.org (CricAPI v1)',
      ...cricketApiService.getStatus(),
      activeSyncs: realMatchSyncService.getActiveSyncs(),
    });
  },

  async listCurrentMatches(req, res) {
    const offset = Math.max(0, Number.parseInt(String(req.query.offset || '0'), 10) || 0);
    const bypassCache = req.query.refresh === 'true' && req.user?.role === 'admin';
    const result = await cricketApiService.getCurrentMatches({ offset, bypassCache });
    return res.json(result);
  },

  async getRealMatchInfo(req, res) {
    const externalId = String(req.params.externalId || '').trim();
    if (!externalId) {
      throw new AppError('External match ID is required', 400, 'INVALID_EXTERNAL_ID');
    }
    const result = await cricketApiService.getMatchInfo(externalId);
    return res.json(result);
  },

  async getRealMatchScorecard(req, res) {
    const externalId = String(req.params.externalId || '').trim();
    if (!externalId) {
      throw new AppError('External match ID is required', 400, 'INVALID_EXTERNAL_ID');
    }
    const result = await cricketApiService.getMatchScorecard(externalId);
    return res.json(result);
  },

  async getRealMatchBallByBall(req, res) {
    const externalId = String(req.params.externalId || '').trim();
    if (!externalId) {
      throw new AppError('External match ID is required', 400, 'INVALID_EXTERNAL_ID');
    }
    const result = await cricketApiService.getMatchBallByBall(externalId);
    return res.json(result);
  },

  async importRealMatch(req, res) {
    const externalId = String(req.params.externalId || '').trim();
    if (!externalId) {
      throw new AppError('External match ID is required', 400, 'INVALID_EXTERNAL_ID');
    }

    const syncResult = await realMatchSyncService.syncMatch(externalId, {
      bypassCache: false,
      includeBallByBall: true,
    });

    return res.status(201).json({
      ...syncResult,
      localMatchId: toRealMatchId(externalId),
    });
  },

  async syncRealMatch(req, res) {
    const externalId = String(req.params.externalId || '').trim();
    if (!externalId) {
      throw new AppError('External match ID is required', 400, 'INVALID_EXTERNAL_ID');
    }
    const bypassCache = Boolean(req.body?.force) && req.user?.role === 'admin';
    const syncResult = await realMatchSyncService.syncMatch(externalId, {
      bypassCache,
      includeBallByBall: true,
    });
    return res.json(syncResult);
  },

  async toggleAutoSync(req, res) {
    const externalId = String(req.params.externalId || '').trim();
    const action = req.body?.action === 'stop' ? 'stop' : 'start';
    const intervalMs = Number.parseInt(String(req.body?.intervalMs || ''), 10) || undefined;

    if (action === 'stop') {
      const stopped = realMatchSyncService.stopSync(externalId);
      return res.json({
        message: stopped ? 'Auto-sync stopped' : 'Auto-sync was not running',
        activeSyncs: realMatchSyncService.getActiveSyncs(),
      });
    }

    const started = realMatchSyncService.startSync(externalId, intervalMs);
    return res.json({
      message: started.alreadyRunning ? 'Auto-sync already active' : 'Auto-sync started',
      sync: started,
      activeSyncs: realMatchSyncService.getActiveSyncs(),
    });
  },

  async listStoredRealMatches(_req, res) {
    const rows = await matchRepository.findBySource('cricapi');
    const matches = await Promise.all(
      rows.map(async (row) => {
        const balls = await ballRepository.findByCycle(row.id, Number(row.match_cycle || 1));
        return computeMatchScoreboard(row, balls);
      })
    );
    return res.json({ matches });
  },
};
