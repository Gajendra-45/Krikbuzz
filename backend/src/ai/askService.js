import { generateText, isGeminiConfigured } from './geminiClient.js';
import { computeMatchScoreboard } from '../services/scoreService.js';

export const REFUSAL_MESSAGE = "I don't have enough match data to answer that question.";

/**
 * Classifies a natural-language question into a safe, controlled intent.
 * Never allows the LLM to generate or execute SQL.
 */
export function classifyQuestion(question) {
  const q = question.toLowerCase().trim();

  if (/\b(weather|rain|pitch report|ticket|price|stadium capacity|owner|umpire|salary|contract|world cup 1983|who will win tomorrow|predict the winner|crypto|stock|recipe)\b/.test(q)) {
    return { intent: 'unsupported' };
  }

  if (/\b(top scorer|highest scorer|most runs|leading run|best batter|best batsman|orange cap)\b/.test(q)) {
    return { intent: 'top_scorer' };
  }

  if (/\b(most wickets|top bowler|leading wicket|best bowler|highest wicket|purple cap)\b/.test(q)) {
    return { intent: 'top_bowler' };
  }

  if (/\b(how many wickets|wickets fallen|wickets down|wickets lost|total wickets)\b/.test(q)) {
    return { intent: 'wickets' };
  }

  if (/\b(run rate|crr|scoring rate|runs per over)\b/.test(q)) {
    return { intent: 'run_rate' };
  }

  if (/\b(how many sixes|total sixes|sixes hit|number of sixes|sixes)\b/.test(q)) {
    return { intent: 'sixes' };
  }

  if (/\b(how many fours|total fours|fours hit|boundaries|number of fours)\b/.test(q)) {
    return { intent: 'fours' };
  }

  if (/\b(last over|previous over|what happened in over|over \d+)\b/.test(q)) {
    const overMatch = q.match(/over\s+(\d+)/);
    return {
      intent: overMatch ? 'specific_over' : 'last_over',
      overNumber: overMatch ? Number.parseInt(overMatch[1], 10) : null,
    };
  }

  if (/\b(current score|score|what is the score|total runs|match status|match summary|innings|overs)\b/.test(q)) {
    return { intent: 'score' };
  }

  if (/\b(how many runs|runs has|score of|batting stats|stats for|did .* score)\b/.test(q)) {
    return { intent: 'player_runs', rawQuery: q };
  }

  return { intent: 'unsupported' };
}

function collectNumbers(value, set = new Set()) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    set.add(String(value));
    if (!Number.isInteger(value)) {
      set.add(value.toFixed(1));
      set.add(value.toFixed(2));
    }
  } else if (typeof value === 'string') {
    const matches = value.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) set.add(m);
    }
  } else if (Array.isArray(value)) {
    for (const item of value) collectNumbers(item, set);
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectNumbers(v, set);
  }
  return set;
}

/**
 * Ensures every numeric token in an LLM-generated answer actually appears in retrieved facts.
 */
export function validateNumericGrounding(answerText, facts) {
  if (!answerText) return false;
  const allowedNumbers = collectNumbers(facts);
  const foundNumbers = answerText.match(/\d+(?:\.\d+)?/g) || [];
  for (const num of foundNumbers) {
    if (!allowedNumbers.has(num)) {
      return false;
    }
  }
  return true;
}

function extractFactsAndFallback(intentObj, scoreboard, allCycleBalls) {
  const allBatters = scoreboard.innings.flatMap((inn) =>
    inn.batters.map((b) => ({ ...b, innings: inn.innings, team: inn.battingTeam }))
  );
  const allBowlers = scoreboard.innings.flatMap((inn) =>
    inn.bowlers.map((bw) => ({ ...bw, innings: inn.innings, team: inn.bowlingTeam }))
  );
  const currentInnings = scoreboard.innings[scoreboard.innings.length - 1] || scoreboard.innings[0];

  const hasScorecardData = scoreboard.innings.some((inn) => inn.batters?.length > 0 || inn.totalRuns > 0 || inn.legalBalls > 0);
  if ((!allCycleBalls || allCycleBalls.length === 0) && !hasScorecardData) {
    return {
      supported: false,
      facts: null,
      fallback: REFUSAL_MESSAGE,
    };
  }

  switch (intentObj.intent) {
    case 'top_scorer': {
      if (allBatters.length === 0) {
        return { supported: false, facts: null, fallback: REFUSAL_MESSAGE };
      }
      const top = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
      return {
        supported: true,
        facts: {
          topScorer: top.name,
          runs: top.runs,
          balls: top.balls,
          fours: top.fours,
          sixes: top.sixes,
          strikeRate: top.strikeRate,
          team: top.team,
        },
        fallback: `${top.name} (${top.team}) is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes).`,
      };
    }

    case 'top_bowler': {
      if (allBowlers.length === 0) {
        return { supported: false, facts: null, fallback: REFUSAL_MESSAGE };
      }
      const top = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
      return {
        supported: true,
        facts: {
          topBowler: top.name,
          wickets: top.wickets,
          runsConceded: top.runs,
          overs: top.overs,
          economy: top.economy,
          team: top.team,
        },
        fallback: `${top.name} (${top.team}) leads the bowling with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runs} runs in ${top.overs} overs.`,
      };
    }

    case 'wickets': {
      const totalAllInningsWickets = scoreboard.innings.reduce((sum, i) => sum + i.totalWickets, 0);
      return {
        supported: true,
        facts: {
          battingTeam: scoreboard.battingTeam,
          currentInningsWickets: scoreboard.totalWickets,
          currentInnings: scoreboard.currentInnings,
          totalMatchWickets: totalAllInningsWickets,
          overs: scoreboard.overs,
        },
        fallback: `${scoreboard.battingTeam} have lost ${scoreboard.totalWickets} wicket${scoreboard.totalWickets === 1 ? '' : 's'} in innings ${scoreboard.currentInnings} (${scoreboard.overs} overs). Total match wickets: ${totalAllInningsWickets}.`,
      };
    }

    case 'run_rate': {
      return {
        supported: true,
        facts: {
          battingTeam: scoreboard.battingTeam,
          totalRuns: scoreboard.totalRuns,
          overs: scoreboard.overs,
          currentRunRate: scoreboard.runRate,
        },
        fallback: `The current run rate for ${scoreboard.battingTeam} is ${scoreboard.runRate} (${scoreboard.totalRuns}/${scoreboard.totalWickets} in ${scoreboard.overs} overs).`,
      };
    }

    case 'sixes': {
      const totalSixes = scoreboard.innings.reduce((sum, i) => sum + i.sixes, 0);
      const currentSixes = currentInnings ? currentInnings.sixes : 0;
      return {
        supported: true,
        facts: {
          totalSixes,
          currentInningsSixes: currentSixes,
          currentInnings: scoreboard.currentInnings,
        },
        fallback: `${totalSixes} six${totalSixes === 1 ? '' : 'es'} have been hit in the match so far (${currentSixes} in the current innings).`,
      };
    }

    case 'fours': {
      const totalFours = scoreboard.innings.reduce((sum, i) => sum + i.fours, 0);
      const currentFours = currentInnings ? currentInnings.fours : 0;
      return {
        supported: true,
        facts: {
          totalFours,
          currentInningsFours: currentFours,
          currentInnings: scoreboard.currentInnings,
        },
        fallback: `${totalFours} four${totalFours === 1 ? '' : 's'} have been hit in the match so far (${currentFours} in the current innings).`,
      };
    }

    case 'last_over':
    case 'specific_over': {
      const breakdown = currentInnings?.overBreakdown || [];
      if (breakdown.length === 0) {
        return { supported: false, facts: null, fallback: REFUSAL_MESSAGE };
      }
      let targetOver = null;
      if (intentObj.intent === 'specific_over' && intentObj.overNumber) {
        targetOver = breakdown.find((o) => o.over === intentObj.overNumber);
      } else {
        const completed = breakdown.filter((o) => o.completed);
        targetOver = completed.length > 0 ? completed[completed.length - 1] : breakdown[breakdown.length - 1];
      }
      if (!targetOver) {
        return { supported: false, facts: null, fallback: REFUSAL_MESSAGE };
      }
      return {
        supported: true,
        facts: {
          innings: currentInnings.innings,
          over: targetOver.over,
          bowler: targetOver.bowler,
          runs: targetOver.runs,
          wickets: targetOver.wickets,
          events: targetOver.events,
          bucket: targetOver.bucket,
        },
        fallback: `In over ${targetOver.over} (innings ${currentInnings.innings}), ${targetOver.bowler} conceded ${targetOver.runs} run${targetOver.runs === 1 ? '' : 's'} and took ${targetOver.wickets} wicket${targetOver.wickets === 1 ? '' : 's'}. Ball sequence: ${targetOver.events.join(', ')}.`,
      };
    }

    case 'score': {
      return {
        supported: true,
        facts: {
          battingTeam: scoreboard.battingTeam,
          bowlingTeam: scoreboard.bowlingTeam,
          innings: scoreboard.currentInnings,
          runs: scoreboard.totalRuns,
          wickets: scoreboard.totalWickets,
          overs: scoreboard.overs,
          runRate: scoreboard.runRate,
          status: scoreboard.status,
          target: scoreboard.target,
        },
        fallback: `${scoreboard.battingTeam} are ${scoreboard.totalRuns}/${scoreboard.totalWickets} in ${scoreboard.overs} overs (CRR ${scoreboard.runRate}) against ${scoreboard.bowlingTeam}.`,
      };
    }

    case 'player_runs': {
      const qLower = intentObj.rawQuery;
      const matched = allBatters.find((b) => {
        const nameLower = b.name.toLowerCase();
        const parts = nameLower.split(' ');
        return qLower.includes(nameLower) || parts.some((p) => p.length >= 4 && qLower.includes(p));
      });
      if (!matched) {
        return { supported: false, facts: null, fallback: REFUSAL_MESSAGE };
      }
      return {
        supported: true,
        facts: {
          player: matched.name,
          team: matched.team,
          runs: matched.runs,
          balls: matched.balls,
          fours: matched.fours,
          sixes: matched.sixes,
          strikeRate: matched.strikeRate,
          dismissal: matched.dismissal,
        },
        fallback: `${matched.name} (${matched.team}) has scored ${matched.runs} runs off ${matched.balls} balls (${matched.fours} fours, ${matched.sixes} sixes, SR ${matched.strikeRate}, ${matched.dismissal}).`,
      };
    }

    default:
      return { supported: false, facts: null, fallback: REFUSAL_MESSAGE };
  }
}

export async function answerMatchQuestion(matchRow, cycleBalls, question) {
  const scoreboard = computeMatchScoreboard(matchRow, cycleBalls);
  const intentObj = classifyQuestion(question);

  // Also check if user directly mentioned a player name even without phrasing match
  if (intentObj.intent === 'unsupported') {
    const qLower = question.toLowerCase();
    const allBatters = scoreboard.innings.flatMap((i) => i.batters);
    const mentionedBatter = allBatters.find((b) => {
      const parts = b.name.toLowerCase().split(' ');
      return qLower.includes(b.name.toLowerCase()) || parts.some((p) => p.length >= 4 && qLower.includes(p));
    });
    if (mentionedBatter) {
      intentObj.intent = 'player_runs';
      intentObj.rawQuery = qLower;
    }
  }

  const { supported, facts, fallback } = extractFactsAndFallback(intentObj, scoreboard, cycleBalls);

  if (!supported || !facts) {
    return {
      answer: REFUSAL_MESSAGE,
      grounded: true,
      source: 'refusal',
      facts: null,
    };
  }

  // Prefer deterministic exact answers for purely factual numeric lookups or when Gemini is unset
  if (!isGeminiConfigured()) {
    return {
      answer: fallback,
      grounded: true,
      source: 'deterministic',
      facts,
    };
  }

  const prompt = [
    'You are the Ask the Match assistant for Krikbuzz Live.',
    'Answer the user question concisely (1-2 sentences) using ONLY the JSON facts provided.',
    'Do NOT invent any numbers, names, records, or context not present in the facts.',
    `If the facts cannot answer the question, respond strictly with: ${REFUSAL_MESSAGE}`,
    `Facts: ${JSON.stringify(facts)}`,
    `Question: ${JSON.stringify(question)}`,
  ].join('\n');

  try {
    const aiText = await generateText(prompt);
    if (!aiText) {
      return { answer: fallback, grounded: true, source: 'deterministic', facts };
    }
    const clean = aiText.replace(/\s+/g, ' ').trim();
    if (clean.includes(REFUSAL_MESSAGE)) {
      return { answer: REFUSAL_MESSAGE, grounded: true, source: 'refusal', facts: null };
    }
    // Validate every numeric claim in Gemini output against retrieved DB facts
    if (!validateNumericGrounding(clean, facts)) {
      return { answer: fallback, grounded: true, source: 'deterministic_validated', facts };
    }
    return {
      answer: clean,
      grounded: true,
      source: 'gemini',
      facts,
    };
  } catch {
    return { answer: fallback, grounded: true, source: 'deterministic', facts };
  }
}
