import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

/**
 * Dedicated CricketData.org (CricAPI v1) client & normalizer.
 *
 * Official verified endpoints:
 * - GET /currentMatches?apikey=<KEY>&offset=0
 * - GET /match_info?apikey=<KEY>&id=<MATCH_ID>
 * - GET /match_scorecard?apikey=<KEY>&id=<MATCH_ID>
 * - GET /match_bbb?apikey=<KEY>&id=<MATCH_ID>  (plan/match dependent)
 *
 * Security & quota guarantees:
 * - CRICKET_API_KEY is read ONLY from backend env and NEVER returned to clients.
 * - Responses are cached in memory per key with CRICKET_CACHE_TTL_MS (default 60s).
 * - Quota metadata (`info.hitsToday`, `info.hitsLimit`, `creditsLeft`) is tracked.
 * - Provider failures, exhausted quotas, and unavailable endpoints throw clear AppErrors.
 */

export function toRealMatchId(externalId) {
  const clean = String(externalId || '').trim();
  // CricketData IDs are typically 36-char UUIDs; 'real_' prefix ensures zero collision with 'demo'
  return `real_${clean}`.slice(0, 64);
}

export function isRealMatchId(matchId) {
  return typeof matchId === 'string' && matchId.startsWith('real_');
}

export function parseOversToLegalBalls(oversValue) {
  if (oversValue === null || oversValue === undefined || oversValue === '') return 0;
  const num = Number(oversValue);
  if (!Number.isFinite(num) || num < 0) return 0;
  const whole = Math.floor(num);
  const frac = Math.round((num - whole) * 10);
  const validBalls = Math.min(5, Math.max(0, frac));
  return whole * 6 + validBalls;
}

export function inferTotalOvers(matchType) {
  const t = String(matchType || '').toLowerCase();
  if (t.includes('t10')) return 10;
  if (t.includes('odi') || t.includes('list a')) return 50;
  if (t.includes('test')) return 90;
  if (t.includes('hundred')) return 17; // 100 balls ≈ 16.4 overs
  return 20;
}

export function mapMatchStatus(rawMatch) {
  if (!rawMatch) return 'upcoming';
  if (rawMatch.matchEnded) return 'completed';
  if (rawMatch.matchStarted) return 'live';
  return 'upcoming';
}

function normalizeScoreEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  // CricketData v1 uses r/w/o in official score arrays (some docs show runs/wickets/overs)
  const runs = Number(entry.r ?? entry.runs ?? 0);
  const wickets = Number(entry.w ?? entry.wickets ?? 0);
  const overs = Number(entry.o ?? entry.overs ?? 0);
  return {
    inning: String(entry.inning || '').trim(),
    runs: Number.isFinite(runs) ? runs : 0,
    wickets: Number.isFinite(wickets) ? wickets : 0,
    overs: Number.isFinite(overs) ? overs : 0,
    legalBalls: parseOversToLegalBalls(overs),
  };
}

function parseBattingTeamFromInning(inningLabel, homeTeam, awayTeam) {
  if (!inningLabel) return { battingTeam: homeTeam, bowlingTeam: awayTeam };
  const lower = inningLabel.toLowerCase();
  if (awayTeam && lower.includes(awayTeam.toLowerCase())) {
    return { battingTeam: awayTeam, bowlingTeam: homeTeam };
  }
  if (homeTeam && lower.includes(homeTeam.toLowerCase())) {
    return { battingTeam: homeTeam, bowlingTeam: awayTeam };
  }
  return { battingTeam: homeTeam, bowlingTeam: awayTeam };
}

export function normalizeExternalMatchSummary(raw) {
  const teams = Array.isArray(raw.teams) ? raw.teams : [];
  const homeTeam = teams[0] || raw.teamInfo?.[0]?.name || 'Team A';
  const awayTeam = teams[1] || raw.teamInfo?.[1]?.name || 'Team B';
  const scores = Array.isArray(raw.score) ? raw.score.map(normalizeScoreEntry).filter(Boolean) : [];
  const latestScore = scores.length > 0 ? scores[scores.length - 1] : null;
  const currentInnings = scores.length >= 2 ? 2 : 1;
  const { battingTeam, bowlingTeam } = parseBattingTeamFromInning(latestScore?.inning, homeTeam, awayTeam);
  const legalBalls = latestScore?.legalBalls || 0;
  const totalRuns = latestScore?.runs || 0;
  const totalWickets = latestScore?.wickets || 0;
  const oversStr = latestScore ? String(latestScore.overs) : '0.0';
  const runRate = legalBalls > 0 ? Number((totalRuns / (legalBalls / 6)).toFixed(2)) : 0;

  return {
    id: toRealMatchId(raw.id),
    externalMatchId: String(raw.id),
    source: 'cricapi',
    title: raw.name || `${homeTeam} vs ${awayTeam}`,
    homeTeam,
    awayTeam,
    teamInfo: Array.isArray(raw.teamInfo)
      ? raw.teamInfo.map((t) => ({
          name: t.name,
          shortName: t.shortname || t.name,
          img: t.img || null,
        }))
      : [],
    venue: raw.venue || 'Venue TBA',
    format: String(raw.matchType || 'T20').toUpperCase(),
    totalOvers: inferTotalOvers(raw.matchType),
    status: mapMatchStatus(raw),
    externalStatus: raw.status || '',
    matchStarted: Boolean(raw.matchStarted),
    matchEnded: Boolean(raw.matchEnded),
    matchDate: raw.dateTimeGMT || raw.date || null,
    tossInfo: raw.tossWinner
      ? `${raw.tossWinner} won the toss${raw.tossChoice ? ` and chose to ${raw.tossChoice}` : ''}`
      : null,
    matchWinner: raw.matchWinner || null,
    bbbEnabled: Boolean(raw.bbbEnabled),
    fantasyEnabled: Boolean(raw.fantasyEnabled),
    hasSquad: Boolean(raw.hasSquad),
    currentInnings,
    battingTeam,
    bowlingTeam,
    totalRuns,
    totalWickets,
    overs: oversStr,
    legalBalls,
    runRate,
    scores,
  };
}

/**
 * Normalizes official CricketData.org `/match_scorecard` response into Krikbuzz's innings array structure.
 */
export function normalizeScorecard(rawData, homeTeam, awayTeam) {
  const rawScorecard = Array.isArray(rawData?.scorecard) ? rawData.scorecard : [];
  return rawScorecard.map((inn, idx) => {
    const inningLabel = String(inn.inning || `Inning ${idx + 1}`);
    const { battingTeam, bowlingTeam } = parseBattingTeamFromInning(inningLabel, homeTeam, awayTeam);

    const batters = (Array.isArray(inn.batting) ? inn.batting : []).map((b) => ({
      name: b.batsman?.name || 'Unknown Batter',
      runs: Number(b.r ?? b.runs ?? 0),
      balls: Number(b.b ?? b.balls ?? 0),
      fours: Number(b['4s'] ?? b.fours ?? 0),
      sixes: Number(b['6s'] ?? b.sixes ?? 0),
      strikeRate: Number(b.sr ?? 0),
      dismissal: b['dismissal-text'] || b.dismissal || 'not out',
      isOut: Boolean(b.dismissal && String(b.dismissal).toLowerCase() !== 'not out'),
    }));

    const bowlers = (Array.isArray(inn.bowling) ? inn.bowling : []).map((bw) => {
      const ovNum = Number(bw.o ?? bw.overs ?? 0);
      return {
        name: bw.bowler?.name || 'Unknown Bowler',
        overs: String(bw.o ?? bw.overs ?? '0'),
        legalBalls: parseOversToLegalBalls(ovNum),
        maidens: Number(bw.m ?? bw.maidens ?? 0),
        runs: Number(bw.r ?? bw.runs ?? 0),
        wickets: Number(bw.w ?? bw.wickets ?? 0),
        noBalls: Number(bw.nb ?? 0),
        wides: Number(bw.wd ?? 0),
        economy: Number(bw.eco ?? bw.economy ?? 0),
      };
    });

    const totals = inn.totals || {};
    const totalRuns = Number(totals.R ?? totals.r ?? batters.reduce((s, b) => s + b.runs, 0));
    const totalWickets = Number(totals.W ?? totals.w ?? batters.filter((b) => b.isOut).length);
    const oversRaw = totals.O ?? totals.o ?? 0;
    const legalBalls = parseOversToLegalBalls(oversRaw);

    const extrasRaw = inn.extras || {};
    const extras = {
      total: Number(extrasRaw.r ?? extrasRaw.total ?? 0),
      wides: Number(extrasRaw.wd ?? extrasRaw.wides ?? 0),
      noBalls: Number(extrasRaw.nb ?? extrasRaw.noBalls ?? 0),
      byes: Number(extrasRaw.b ?? extrasRaw.byes ?? 0),
      legByes: Number(extrasRaw.lb ?? extrasRaw.legByes ?? 0),
    };

    return {
      innings: idx + 1,
      label: inningLabel,
      battingTeam,
      bowlingTeam,
      totalRuns,
      totalWickets,
      legalBalls,
      overs: String(oversRaw || '0.0'),
      runRate: Number(totals.RR ?? (legalBalls > 0 ? (totalRuns / (legalBalls / 6)).toFixed(2) : 0)),
      extras,
      fours: batters.reduce((s, b) => s + b.fours, 0),
      sixes: batters.reduce((s, b) => s + b.sixes, 0),
      dotBalls: 0,
      currentBatsman: batters.find((b) => !b.isOut)?.name || batters[batters.length - 1]?.name || null,
      currentBowler: bowlers[bowlers.length - 1]?.name || null,
      activeBatters: batters.filter((b) => !b.isOut),
      batters,
      bowlers,
      overBreakdown: [],
      fallOfWickets: [],
    };
  });
}

/**
 * Normalizes CricketData.org ball-by-ball (`match_bbb`) payloads defensively.
 * Only parses real deliveries actually returned by the API — NEVER synthesizes fake balls.
 */
export function normalizeExternalBalls(rawData) {
  const bbbList = Array.isArray(rawData?.bbb)
    ? rawData.bbb
    : Array.isArray(rawData?.data?.bbb)
      ? rawData.data.bbb
      : [];

  if (bbbList.length === 0) {
    return [];
  }

  return bbbList
    .map((entry, idx) => {
      const innings = Number(entry.inning ?? entry.innings ?? 1);
      const rawOver = entry.over ?? 0;
      const overNum = Number(rawOver) >= 0 ? Math.floor(Number(rawOver)) + (entry.over === 0 ? 1 : 0) : 1;
      const ballNum = Number(entry.ball ?? ((idx % 6) + 1));
      const text = String(entry.text ?? entry.commentary ?? '').trim();
      const extraTypeRaw = String(entry.extraType ?? entry.extra_type ?? '').toLowerCase();
      const isWide = extraTypeRaw === 'wide' || /\bwide\b/i.test(text);
      const isNoBall = extraTypeRaw === 'noball' || /\bno[- ]?ball\b/i.test(text);
      const extraType = isWide ? 'wide' : isNoBall ? 'noball' : extraTypeRaw || null;
      const extraRuns = Number(entry.extras ?? entry.extraRuns ?? (isWide || isNoBall ? 1 : 0));
      const totalRuns = Number(entry.runs ?? entry.totalRuns ?? 0);
      const batterRuns = Number(entry.batterRuns ?? Math.max(0, totalRuns - extraRuns));
      const isWicket = Boolean(entry.isWicket ?? entry.wicket ?? /\b(out|wicket|bowled|caught|lbw|stumped)\b/i.test(entry.event || ''));
      const isLegal = entry.isLegal !== undefined ? Boolean(entry.isLegal) : !isWide && !isNoBall;
      const batsman = typeof entry.batsman === 'object' ? entry.batsman?.name : entry.batsman || entry.batter || 'Unknown Batter';
      const bowler = typeof entry.bowler === 'object' ? entry.bowler?.name : entry.bowler || 'Unknown Bowler';

      // Deterministic external key guarantees strict idempotent insertion in PostgreSQL
      const externalBallKey = String(
        entry.id || `inn${innings}_ov${rawOver}_b${ballNum}_${batsman}_${bowler}_${totalRuns}_${isWicket ? 'W' : 'N'}`
      ).slice(0, 180);

      return {
        externalBallKey,
        innings: Number.isFinite(innings) && innings >= 1 ? innings : 1,
        overNumber: Number.isFinite(overNum) && overNum >= 1 ? overNum : 1,
        ballNumber: Number.isFinite(ballNum) && ballNum >= 1 ? Math.min(6, ballNum) : 1,
        batsman: String(batsman),
        nonStriker: entry.nonStriker ? String(entry.nonStriker) : null,
        bowler: String(bowler),
        batterRuns: Number.isFinite(batterRuns) ? batterRuns : 0,
        extraRuns: Number.isFinite(extraRuns) ? extraRuns : 0,
        extraType,
        totalRuns: Number.isFinite(totalRuns) ? totalRuns : 0,
        isWicket,
        wicketType: entry.wicketType || (isWicket ? 'out' : null),
        dismissedBatsman: isWicket ? String(entry.dismissedBatsman || batsman) : null,
        isLegal,
        commentary: text || `${totalRuns} run${totalRuns === 1 ? '' : 's'}`,
        commentarySource: 'cricapi',
      };
    })
    .filter(Boolean);
}

class CricketApiService {
  constructor() {
    this.cache = new Map();
    this.fetchImpl = null;
    this.quota = {
      hitsToday: null,
      hitsLimit: null,
      creditsLeft: null,
      quotaExhausted: false,
      lastCheckedAt: null,
      lastError: null,
    };
  }

  /** Allows automated tests to inject a mock fetch implementation cleanly. */
  setFetchImplementation(fn) {
    this.fetchImpl = fn;
  }

  clearCache() {
    this.cache.clear();
  }

  isConfigured() {
    return Boolean(env.cricketApiKey);
  }

  getStatus() {
    return {
      configured: this.isConfigured(),
      baseUrl: env.cricketApiBaseUrl,
      cacheTtlMs: env.cricketCacheTtlMs,
      syncIntervalMs: env.cricketSyncIntervalMs,
      quota: { ...this.quota },
    };
  }

  #getCached(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return null;
    }
    return entry.value;
  }

  #setCached(key, value, ttlMs = env.cricketCacheTtlMs) {
    this.cache.set(key, { value, expiresAt: Date.now() + ttlMs });
    if (this.cache.size > 100) {
      const oldestKey = this.cache.keys().next().value;
      this.cache.delete(oldestKey);
    }
  }

  async #request(endpoint, params = {}, options = {}) {
    if (!this.isConfigured()) {
      throw new AppError(
        'CricketData.org API key is not configured. Set CRICKET_API_KEY in backend/.env to enable real-world matches.',
        503,
        'CRICKET_API_NOT_CONFIGURED'
      );
    }

    const cacheKey = `${endpoint}:${JSON.stringify(params)}`;
    if (!options.bypassCache) {
      const cached = this.#getCached(cacheKey);
      if (cached) {
        return { payload: cached, fromCache: true };
      }
    }

    const queryParams = new URLSearchParams({
      apikey: env.cricketApiKey,
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    });
    const url = `${env.cricketApiBaseUrl}/${endpoint}?${queryParams.toString()}`;
    const doFetch = this.fetchImpl || globalThis.fetch;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.cricketApiTimeoutMs);

    try {
      const response = await doFetch(url, { signal: controller.signal });
      if (!response.ok) {
        const msg =
          response.status === 429
            ? 'CricketData.org rate limit reached. Please wait before refreshing.'
            : `CricketData.org returned HTTP ${response.status}.`;
        this.quota.lastError = msg;
        if (response.status === 429) {
          this.quota.quotaExhausted = true;
        }
        throw new AppError(msg, response.status === 429 ? 429 : 502, response.status === 429 ? 'CRICKET_API_RATE_LIMIT' : 'CRICKET_API_ERROR');
      }

      const json = await response.json();

      // Track official CricketData.org quota metadata without ever storing/exposing apikey
      if (json?.info) {
        if (Number.isFinite(Number(json.info.hitsToday))) this.quota.hitsToday = Number(json.info.hitsToday);
        if (Number.isFinite(Number(json.info.hitsLimit))) this.quota.hitsLimit = Number(json.info.hitsLimit);
      }
      if (Number.isFinite(Number(json?.creditsLeft))) {
        this.quota.creditsLeft = Number(json.creditsLeft);
      }
      this.quota.lastCheckedAt = new Date().toISOString();

      if (json?.status === 'failure') {
        const reason = String(json.reason || json.info?.reason || 'CricketData.org request failed');
        const isQuota = /limit|blocked|quota|hits|credit/i.test(reason);
        this.quota.lastError = reason;
        this.quota.quotaExhausted = isQuota;
        throw new AppError(
          isQuota
            ? `CricketData.org quota exhausted or blocked: ${reason}`
            : `CricketData.org error: ${reason}`,
          isQuota ? 429 : 502,
          isQuota ? 'CRICKET_API_QUOTA_EXHAUSTED' : 'CRICKET_API_FAILURE'
        );
      }

      this.quota.quotaExhausted = false;
      this.quota.lastError = null;
      this.#setCached(cacheKey, json, options.ttlMs ?? env.cricketCacheTtlMs);
      return { payload: json, fromCache: false };
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err.name === 'AbortError') {
        this.quota.lastError = 'CricketData.org request timed out.';
        throw new AppError('CricketData.org request timed out. Data may be delayed.', 504, 'CRICKET_API_TIMEOUT');
      }
      this.quota.lastError = err.message;
      throw new AppError(`Unable to reach CricketData.org: ${err.message}`, 502, 'CRICKET_API_UNAVAILABLE');
    } finally {
      clearTimeout(timer);
    }
  }

  async getCurrentMatches({ offset = 0, bypassCache = false } = {}) {
    const { payload, fromCache } = await this.#request('currentMatches', { offset }, { bypassCache });
    const rawList = Array.isArray(payload?.data) ? payload.data : [];
    return {
      matches: rawList.map(normalizeExternalMatchSummary),
      fromCache,
      quota: { ...this.quota },
      totalRows: payload?.info?.totalRows ?? rawList.length,
    };
  }

  async getMatchInfo(externalMatchId, { bypassCache = false } = {}) {
    const { payload, fromCache } = await this.#request('match_info', { id: externalMatchId }, { bypassCache });
    if (!payload?.data) {
      throw new AppError('Real match not found on CricketData.org', 404, 'EXTERNAL_MATCH_NOT_FOUND');
    }
    return {
      match: normalizeExternalMatchSummary(payload.data),
      fromCache,
      quota: { ...this.quota },
    };
  }

  async getMatchScorecard(externalMatchId, { homeTeam = 'Team A', awayTeam = 'Team B', bypassCache = false } = {}) {
    const { payload, fromCache } = await this.#request('match_scorecard', { id: externalMatchId }, { bypassCache });
    const data = payload?.data || {};
    const teams = Array.isArray(data.teams) ? data.teams : [homeTeam, awayTeam];
    const resolvedHome = teams[0] || homeTeam;
    const resolvedAway = teams[1] || awayTeam;
    return {
      match: normalizeExternalMatchSummary({ ...data, id: data.id || externalMatchId, teams: [resolvedHome, resolvedAway] }),
      innings: normalizeScorecard(data, resolvedHome, resolvedAway),
      fromCache,
      quota: { ...this.quota },
    };
  }

  async getMatchBallByBall(externalMatchId, { bypassCache = false } = {}) {
    try {
      const { payload, fromCache } = await this.#request('match_bbb', { id: externalMatchId }, { bypassCache });
      const deliveries = normalizeExternalBalls(payload?.data || payload);
      return {
        supported: deliveries.length > 0,
        deliveries,
        fromCache,
        quota: { ...this.quota },
        message: deliveries.length > 0
          ? null
          : 'Ball-by-ball deliveries are not yet available for this match on your CricketData.org plan.',
      };
    } catch (err) {
      if (err instanceof AppError && (err.code === 'CRICKET_API_FAILURE' || err.code === 'CRICKET_API_ERROR')) {
        return {
          supported: false,
          deliveries: [],
          fromCache: false,
          quota: { ...this.quota },
          message: err.message,
        };
      }
      throw err;
    }
  }
}

export const cricketApiService = new CricketApiService();
