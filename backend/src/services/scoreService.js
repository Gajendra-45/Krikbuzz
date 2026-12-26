/**
 * Pure, reusable cricket scoreboard and statistics engine.
 * Stored database `balls` rows are the single source of truth.
 */

export function formatOvers(legalBalls) {
  const completedOvers = Math.floor(legalBalls / 6);
  const remainingBalls = legalBalls % 6;
  return `${completedOvers}.${remainingBalls}`;
}

export function oversAsNumber(legalBalls) {
  return Number(formatOvers(legalBalls));
}

export function calculateRunRate(totalRuns, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((totalRuns / (legalBalls / 6))).toFixed(2));
}

export function getBucketForRuns(totalRuns) {
  if (totalRuns <= 5) return '0-5';
  if (totalRuns <= 10) return '6-10';
  return '11+';
}

export function scorePredictionBucket(predictedBucket, actualBucket) {
  const order = ['0-5', '6-10', '11+'];
  const pIdx = order.indexOf(predictedBucket);
  const aIdx = order.indexOf(actualBucket);
  if (pIdx === -1 || aIdx === -1) return 0;
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function serializeBall(row) {
  return {
    id: row.id,
    matchId: row.match_id,
    matchCycle: Number(row.match_cycle ?? 1),
    seq: Number(row.seq),
    innings: Number(row.innings),
    over: Number(row.over_number),
    ball: Number(row.ball_number),
    batsman: row.batsman,
    nonStriker: row.non_striker || null,
    bowler: row.bowler,
    batterRuns: Number(row.batter_runs),
    extraRuns: Number(row.extra_runs),
    extraType: row.extra_type || null,
    totalRuns: Number(row.total_runs),
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type || null,
    dismissedBatsman: row.dismissed_batsman || null,
    isLegal: Boolean(row.is_legal),
    commentary: row.commentary || '',
    commentarySource: row.commentary_source || 'fallback',
    createdAt: row.created_at,
  };
}

export function computeInningsSummary(balls, battingTeam = '', bowlingTeam = '', innings = 1) {
  const inningsBalls = balls.filter((b) => Number(b.innings) === Number(innings));
  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;
  let extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
  let fours = 0;
  let sixes = 0;
  let dotBalls = 0;

  const battersMap = new Map();
  const bowlersMap = new Map();
  const oversMap = new Map();
  const fallOfWickets = [];

  for (const ball of inningsBalls) {
    const batterRuns = Number(ball.batter_runs ?? ball.batterRuns ?? 0);
    const extraRuns = Number(ball.extra_runs ?? ball.extraRuns ?? 0);
    const extraType = ball.extra_type ?? ball.extraType ?? null;
    const ballTotal = Number(ball.total_runs ?? ball.totalRuns ?? batterRuns + extraRuns);
    const isLegal = Boolean(ball.is_legal ?? ball.isLegal);
    const isWicket = Boolean(ball.is_wicket ?? ball.isWicket);
    const overNum = Number(ball.over_number ?? ball.over);
    const batsmanName = ball.batsman;
    const bowlerName = ball.bowler;
    const dismissedName = ball.dismissed_batsman ?? ball.dismissedBatsman ?? batsmanName;
    const wicketType = ball.wicket_type ?? ball.wicketType ?? 'out';

    totalRuns += ballTotal;
    extras.total += extraRuns;
    if (extraType === 'wide') extras.wides += extraRuns;
    if (extraType === 'noball') extras.noBalls += extraRuns;
    if (extraType === 'bye') extras.byes += extraRuns;
    if (extraType === 'legbye') extras.legByes += extraRuns;

    if (isLegal) {
      legalBalls += 1;
    }
    if (batterRuns === 4) fours += 1;
    if (batterRuns === 6) sixes += 1;
    if (isLegal && ballTotal === 0 && !isWicket) dotBalls += 1;

    // Batter stats (wides do not count as balls faced)
    if (!battersMap.has(batsmanName)) {
      battersMap.set(batsmanName, {
        name: batsmanName,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissal: 'not out',
      });
    }
    const bStat = battersMap.get(batsmanName);
    bStat.runs += batterRuns;
    if (extraType !== 'wide') {
      bStat.balls += 1;
    }
    if (batterRuns === 4) bStat.fours += 1;
    if (batterRuns === 6) bStat.sixes += 1;

    if (isWicket) {
      totalWickets += 1;
      if (!battersMap.has(dismissedName)) {
        battersMap.set(dismissedName, {
          name: dismissedName,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          isOut: true,
          dismissal: wicketType,
        });
      } else {
        const dStat = battersMap.get(dismissedName);
        dStat.isOut = true;
        dStat.dismissal = wicketType === 'run out' ? 'run out' : `${wicketType} b ${bowlerName}`;
      }
      fallOfWickets.push({
        wicket: totalWickets,
        runs: totalRuns,
        over: formatOvers(legalBalls),
        batsman: dismissedName,
      });
    }

    // Bowler stats (byes/leg-byes don't count against bowler runs)
    if (!bowlersMap.has(bowlerName)) {
      bowlersMap.set(bowlerName, {
        name: bowlerName,
        legalBalls: 0,
        runs: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
      });
    }
    const bwStat = bowlersMap.get(bowlerName);
    if (isLegal) bwStat.legalBalls += 1;
    if (extraType !== 'bye' && extraType !== 'legbye') {
      bwStat.runs += ballTotal;
    }
    if (extraType === 'wide') bwStat.wides += extraRuns;
    if (extraType === 'noball') bwStat.noBalls += extraRuns;
    if (isWicket && wicketType !== 'run out') {
      bwStat.wickets += 1;
    }

    // Per-over rollup
    if (!oversMap.has(overNum)) {
      oversMap.set(overNum, {
        over: overNum,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        events: [],
        bowler: bowlerName,
      });
    }
    const oStat = oversMap.get(overNum);
    oStat.runs += ballTotal;
    if (isWicket) oStat.wickets += 1;
    if (isLegal) oStat.legalBalls += 1;
    oStat.events.push(formatBallBadge({ batterRuns, extraType, extraRuns, totalRuns: ballTotal, isWicket }));
  }

  const batters = Array.from(battersMap.values()).map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0,
  }));

  const bowlers = Array.from(bowlersMap.values()).map((bw) => ({
    name: bw.name,
    overs: formatOvers(bw.legalBalls),
    legalBalls: bw.legalBalls,
    runs: bw.runs,
    wickets: bw.wickets,
    wides: bw.wides,
    noBalls: bw.noBalls,
    economy: bw.legalBalls > 0 ? Number((bw.runs / (bw.legalBalls / 6)).toFixed(2)) : 0,
  }));

  const overs = Array.from(oversMap.values())
    .sort((a, b) => a.over - b.over)
    .map((o) => ({
      ...o,
      bucket: getBucketForRuns(o.runs),
      completed: o.legalBalls >= 6,
    }));

  const lastBall = inningsBalls.length > 0 ? inningsBalls[inningsBalls.length - 1] : null;
  const activeBatters = batters.filter((b) => !b.isOut);

  return {
    innings: Number(innings),
    battingTeam,
    bowlingTeam,
    totalRuns,
    totalWickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    extras,
    fours,
    sixes,
    dotBalls,
    currentBatsman: lastBall ? lastBall.batsman : null,
    currentBowler: lastBall ? lastBall.bowler : null,
    activeBatters,
    batters,
    bowlers,
    overBreakdown: overs,
    fallOfWickets,
  };
}

export function formatBallBadge({ batterRuns = 0, extraType = null, extraRuns = 0, totalRuns = 0, isWicket = false }) {
  if (isWicket) return 'W';
  if (extraType === 'wide') return extraRuns > 1 ? `${extraRuns}Wd` : 'Wd';
  if (extraType === 'noball') return batterRuns > 0 ? `${batterRuns}Nb` : 'Nb';
  if (extraType === 'bye') return `${extraRuns}B`;
  if (extraType === 'legbye') return `${extraRuns}Lb`;
  return String(batterRuns ?? totalRuns ?? 0);
}

export function computeMatchScoreboard(matchRow, cycleBalls) {
  const source = matchRow.source || 'demo';
  const isReal = source !== 'demo';
  const hasBalls = Array.isArray(cycleBalls) && cycleBalls.length > 0;

  // For real-world matches without ball-by-ball rows (plan-dependent), use persisted API scorecard/totals
  let parsedScorecard = null;
  if (isReal && matchRow.scorecard_json) {
    try {
      parsedScorecard = JSON.parse(matchRow.scorecard_json);
    } catch {
      parsedScorecard = null;
    }
  }

  const innings1 = computeInningsSummary(cycleBalls, matchRow.home_team, matchRow.away_team, 1);
  const innings2 = computeInningsSummary(cycleBalls, matchRow.away_team, matchRow.home_team, 2);
  const currentInningsNum = Number(matchRow.current_innings || 1);
  const current = currentInningsNum === 2 ? innings2 : innings1;
  const recentBalls = cycleBalls.slice(-12).reverse().map(serializeBall);

  const useExternalSnapshot = isReal && !hasBalls;
  const displayInnings = useExternalSnapshot && Array.isArray(parsedScorecard) && parsedScorecard.length > 0
    ? parsedScorecard
    : [innings1, innings2].filter((inn, idx) => idx === 0 || inn.legalBalls > 0 || inn.totalRuns > 0 || currentInningsNum === 2);

  const latestExternalInnings = useExternalSnapshot && displayInnings.length > 0
    ? displayInnings[displayInnings.length - 1]
    : null;

  const totalRuns = useExternalSnapshot ? Number(matchRow.total_runs || latestExternalInnings?.totalRuns || 0) : current.totalRuns;
  const totalWickets = useExternalSnapshot ? Number(matchRow.total_wickets || latestExternalInnings?.totalWickets || 0) : current.totalWickets;
  const legalBalls = useExternalSnapshot ? Number(matchRow.legal_balls || latestExternalInnings?.legalBalls || 0) : current.legalBalls;
  const overs = useExternalSnapshot
    ? String(matchRow.current_over ?? latestExternalInnings?.overs ?? formatOvers(legalBalls))
    : current.overs;
  const runRate = useExternalSnapshot
    ? (latestExternalInnings?.runRate || calculateRunRate(totalRuns, legalBalls))
    : current.runRate;

  const target = matchRow.target != null ? Number(matchRow.target) : currentInningsNum === 2 && !useExternalSnapshot ? innings1.totalRuns + 1 : null;
  const ballsRemaining = Math.max(0, Number(matchRow.total_overs) * 6 - legalBalls);
  const runsNeeded = target != null ? Math.max(0, target - totalRuns) : null;
  const requiredRunRate =
    target != null && runsNeeded > 0 && ballsRemaining > 0
      ? Number((runsNeeded / (ballsRemaining / 6)).toFixed(2))
      : null;

  return {
    id: matchRow.id,
    source,
    externalMatchId: matchRow.external_match_id || null,
    externalStatus: matchRow.external_status || null,
    tossInfo: matchRow.toss_info || null,
    matchDate: matchRow.match_date || null,
    bbbEnabled: Boolean(matchRow.bbb_enabled),
    ballByBallAvailable: !isReal || hasBalls || Boolean(matchRow.bbb_enabled),
    lastSyncedAt: matchRow.last_synced_at || null,
    syncError: matchRow.sync_error || null,
    title: matchRow.title,
    homeTeam: matchRow.home_team,
    awayTeam: matchRow.away_team,
    venue: matchRow.venue,
    format: matchRow.format,
    totalOvers: Number(matchRow.total_overs),
    status: matchRow.status,
    matchCycle: Number(matchRow.match_cycle || 1),
    currentInnings: currentInningsNum,
    battingTeam: useExternalSnapshot ? (matchRow.batting_team || matchRow.home_team) : current.battingTeam,
    bowlingTeam: useExternalSnapshot ? (matchRow.bowling_team || matchRow.away_team) : current.bowlingTeam,
    totalRuns,
    totalWickets,
    legalBalls,
    overs,
    runRate,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    resultText: matchRow.result_text || (isReal && matchRow.status === 'completed' ? matchRow.external_status : null) || null,
    lastSeq: Number(matchRow.last_seq || 0),
    currentBatsman: useExternalSnapshot ? (latestExternalInnings?.currentBatsman || null) : current.currentBatsman,
    currentBowler: useExternalSnapshot ? (latestExternalInnings?.currentBowler || null) : current.currentBowler,
    nextPredictionOver: legalBalls % 6 === 0 && legalBalls > 0
      ? Math.floor(legalBalls / 6) + 1
      : legalBalls === 0
        ? 1
        : Math.floor(legalBalls / 6) + 2,
    innings: displayInnings,
    recentBalls,
    updatedAt: matchRow.updated_at,
  };
}
