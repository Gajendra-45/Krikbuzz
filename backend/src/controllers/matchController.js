import { matchRepository } from '../repositories/matchRepository.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { chatRepository } from '../repositories/chatRepository.js';
import { userRepository } from '../repositories/userRepository.js';
import { computeMatchScoreboard, serializeBall } from '../services/scoreService.js';
import { predictionService } from '../services/predictionService.js';
import { moderateChatMessage } from '../ai/moderationService.js';
import { answerMatchQuestion } from '../ai/askService.js';
import { chatRateLimiter } from '../utils/rateLimiter.js';
import { simulatorManager } from '../simulator/matchSimulator.js';
import { eventBus } from '../websocket/redisBus.js';
import { wsHub } from '../websocket/wsServer.js';
import { commentaryWorker } from '../workers/commentaryWorker.js';
import { AppError } from '../utils/errors.js';

export const matchController = {
  async listMatches(_req, res) {
    const rows = await matchRepository.findAll();
    const matches = await Promise.all(
      rows.map(async (row) => {
        const cycleBalls = await ballRepository.findByCycle(row.id, Number(row.match_cycle || 1));
        return computeMatchScoreboard(row, cycleBalls);
      })
    );
    return res.json({ matches });
  },

  async getMatchById(req, res) {
    const matchId = req.params.id;
    const row = await matchRepository.findById(matchId);
    if (!row) {
      throw new AppError('Match not found', 404, 'MATCH_NOT_FOUND');
    }
    const cycleBalls = await ballRepository.findByCycle(matchId, Number(row.match_cycle || 1));
    const scoreboard = computeMatchScoreboard(row, cycleBalls);
    return res.json({
      match: scoreboard,
      simulator: simulatorManager.getStatus(matchId),
    });
  },

  async getMatchBalls(req, res) {
    const matchId = req.params.id;
    const match = await matchRepository.findById(matchId);
    if (!match) {
      throw new AppError('Match not found', 404, 'MATCH_NOT_FOUND');
    }

    const rawSince = req.query.since;
    let sinceSeq = 0;
    if (rawSince !== undefined && rawSince !== '') {
      sinceSeq = Number.parseInt(String(rawSince), 10);
      if (!Number.isFinite(sinceSeq) || sinceSeq < 0) {
        throw new AppError('Query parameter "since" must be a non-negative integer', 400, 'INVALID_SINCE');
      }
    }

    const rows = await ballRepository.findSince(matchId, sinceSeq, 500);
    return res.json({
      balls: rows.map(serializeBall),
    });
  },

  async getLeaderboard(req, res) {
    const matchId = req.params.id;
    const leaderboard = await predictionService.getLeaderboard(matchId);
    return res.json({ leaderboard });
  },

  async submitPrediction(req, res) {
    const matchId = req.params.id;
    const { innings, over, bucket } = req.validatedBody;
    const prediction = await predictionService.submitPrediction({
      userId: req.user.id,
      matchId,
      innings,
      over,
      bucket,
    });
    return res.status(201).json({ prediction });
  },

  async getMyPredictions(req, res) {
    const matchId = req.params.id;
    const predictions = await predictionService.getUserPredictions(req.user.id, matchId);
    return res.json({ predictions });
  },

  async getChatMessages(req, res) {
    const matchId = req.params.id;
    const match = await matchRepository.findById(matchId);
    if (!match) {
      throw new AppError('Match not found', 404, 'MATCH_NOT_FOUND');
    }
    const rows = await chatRepository.findApprovedByMatch(matchId, 100);
    return res.json({
      messages: rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        matchId: row.match_id,
        username: row.username,
        text: row.message,
        createdAt: row.created_at,
      })),
    });
  },

  async postChatMessage(req, res) {
    const matchId = req.params.id;
    const match = await matchRepository.findById(matchId);
    if (!match) {
      throw new AppError('Match not found', 404, 'MATCH_NOT_FOUND');
    }

    // Server-side sliding-window rate limit: max 5 messages per 10 seconds per user
    const rateCheck = chatRateLimiter.check(req.user.id);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        error: 'Rate limit exceeded. Please wait before sending another message.',
        retryAfterMs: rateCheck.retryAfterMs,
      });
    }

    const { text } = req.validatedBody;
    const moderation = await moderateChatMessage(text);

    if (!moderation.allowed) {
      // Persist blocked record strictly as 'blocked' for admin audit; NEVER broadcast or show in public chat.
      try {
        await chatRepository.create({
          userId: req.user.id,
          matchId,
          username: req.user.name,
          message: text,
          moderationStatus: 'blocked',
          moderationReason: moderation.reason || 'Content policy violation',
        });
      } catch {
        // do not fail the 422 response if audit logging fails
      }

      return res.status(422).json({
        error: moderation.reason || 'Message blocked by moderation policy.',
        blocked: true,
        source: moderation.source,
      });
    }

    const saved = await chatRepository.create({
      userId: req.user.id,
      matchId,
      username: req.user.name,
      message: text,
      moderationStatus: 'approved',
    });

    const formatted = {
      id: saved.id,
      userId: saved.user_id,
      matchId: saved.match_id,
      username: saved.username,
      text: saved.message,
      createdAt: saved.created_at,
    };

    eventBus.publish(matchId, {
      type: 'chat',
      message: formatted,
    });

    return res.status(201).json({
      message: formatted,
    });
  },

  async askMatch(req, res) {
    const matchId = req.params.id;
    const match = await matchRepository.findById(matchId);
    if (!match) {
      throw new AppError('Match not found', 404, 'MATCH_NOT_FOUND');
    }

    const { question } = req.validatedBody;
    const cycleBalls = await ballRepository.findByCycle(matchId, Number(match.match_cycle || 1));
    const result = await answerMatchQuestion(match, cycleBalls, question);
    return res.json(result);
  },

  async simulate(req, res) {
    const matchId = req.params.id;
    const match = await matchRepository.findById(matchId);
    if (!match) {
      throw new AppError('Match not found', 404, 'MATCH_NOT_FOUND');
    }
    if (match.source === 'cricapi') {
      throw new AppError('Simulation is disabled for real-world matches. Use CricketData.org sync instead.', 400, 'REAL_MATCH_NO_SIMULATION');
    }

    const { action = 'step', intervalMs } = req.validatedBody || {};

    if (action === 'status') {
      return res.json({ status: simulatorManager.getStatus(matchId) });
    }
    if (action === 'start') {
      const status = simulatorManager.start(matchId, intervalMs);
      return res.json({ message: 'Simulator started', status });
    }
    if (action === 'stop') {
      const status = simulatorManager.stop(matchId);
      return res.json({ message: 'Simulator stopped', status });
    }
    if (action === 'restart') {
      const status = simulatorManager.restart(matchId, intervalMs);
      return res.json({ message: 'Simulator restarted', status });
    }

    // Default: generate a single delivery immediately
    const result = await simulatorManager.generateNextBall(matchId);
    return res.json({
      message: result ? 'Delivery simulated' : 'Delivery already in flight',
      ball: result?.ball || null,
      status: simulatorManager.getStatus(matchId),
    });
  },

  async adminOverview(_req, res) {
    const [matches, users, recentChat, userCount] = await Promise.all([
      matchRepository.findAll(),
      userRepository.listAll(),
      chatRepository.findRecentForAdmin(null, 50),
      userRepository.count(),
    ]);

    const matchSummaries = await Promise.all(
      matches.map(async (m) => ({
        id: m.id,
        title: m.title,
        status: m.status,
        matchCycle: Number(m.match_cycle || 1),
        currentInnings: Number(m.current_innings || 1),
        totalRuns: Number(m.total_runs || 0),
        totalWickets: Number(m.total_wickets || 0),
        currentOver: String(m.current_over || 0),
        lastSeq: Number(m.last_seq || 0),
        totalBallsPersisted: await ballRepository.countByMatch(m.id),
        simulator: simulatorManager.getStatus(m.id),
      }))
    );

    return res.json({
      stats: {
        totalUsers: userCount,
        totalMatches: matches.length,
        wsClients: wsHub.getStats(),
        commentaryQueue: commentaryWorker.getStats(),
        redisEnabled: eventBus.enabled,
      },
      matches: matchSummaries,
      users,
      recentChat: recentChat.map((c) => ({
        id: c.id,
        matchId: c.match_id,
        username: c.username,
        text: c.message,
        moderationStatus: c.moderation_status,
        moderationReason: c.moderation_reason,
        createdAt: c.created_at,
      })),
    });
  },
};
