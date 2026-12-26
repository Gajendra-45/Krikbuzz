import { generateText, isGeminiConfigured } from './geminiClient.js';

/**
 * Deterministic fallback commentary generator based strictly on the delivery object.
 */
export function buildFallbackCommentary(ball) {
  const overLabel = `${ball.over - 1}.${ball.ball}`;
  const batsman = ball.batsman;
  const bowler = ball.bowler;

  if (ball.isWicket) {
    const wType = ball.wicketType || 'out';
    return `WICKET at ${overLabel}! ${bowler} strikes — ${ball.dismissedBatsman || batsman} is dismissed (${wType}).`;
  }
  if (ball.extraType === 'wide') {
    return `${overLabel}: Wide ball from ${bowler}. ${ball.totalRuns} extra run${ball.totalRuns === 1 ? '' : 's'} added to the total.`;
  }
  if (ball.extraType === 'noball') {
    return ball.batterRuns > 0
      ? `${overLabel}: No-ball from ${bowler}! ${batsman} scores ${ball.batterRuns} off it for ${ball.totalRuns} total runs.`
      : `${overLabel}: No-ball from ${bowler}! Extra run awarded and the free ball follows.`;
  }
  if (ball.extraType === 'bye') {
    return `${overLabel}: Bye taken! ${ball.extraRuns} extra run${ball.extraRuns === 1 ? '' : 's'} added.`;
  }
  if (ball.extraType === 'legbye') {
    return `${overLabel}: Leg-bye! ${batsman} and partner pick up ${ball.extraRuns} extra run${ball.extraRuns === 1 ? '' : 's'}.`;
  }
  if (ball.batterRuns === 6) {
    return `${overLabel}: SIX! ${batsman} launches ${bowler} cleanly over the ropes for 6 runs!`;
  }
  if (ball.batterRuns === 4) {
    return `${overLabel}: FOUR! Crisp timing from ${batsman} off ${bowler} for a boundary.`;
  }
  if (ball.batterRuns === 3) {
    return `${overLabel}: Well-placed shot by ${batsman} off ${bowler}, they run three.`;
  }
  if (ball.batterRuns === 2) {
    return `${overLabel}: ${batsman} works ${bowler} into the gap and takes two runs.`;
  }
  if (ball.batterRuns === 1) {
    return `${overLabel}: Single taken by ${batsman} off ${bowler} to keep the strike ticking.`;
  }
  return `${overLabel}: Dot ball. Tight delivery from ${bowler} to ${batsman}.`;
}

/**
 * Generates strictly one line of commentary grounded only in this delivery.
 */
export async function generateBallCommentary(ball) {
  const fallback = buildFallbackCommentary(ball);
  if (!isGeminiConfigured()) {
    return { commentary: fallback, source: 'fallback' };
  }

  const prompt = [
    'Write exactly ONE energetic cricket commentary sentence (max 24 words) for the following delivery.',
    'Use ONLY the facts below. Do NOT invent field positions, player emotions, speeds, stadium details, or statistics.',
    JSON.stringify({
      over: `${ball.over - 1}.${ball.ball}`,
      batsman: ball.batsman,
      bowler: ball.bowler,
      batterRuns: ball.batterRuns,
      extraRuns: ball.extraRuns,
      extraType: ball.extraType,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      isLegal: ball.isLegal,
    }),
  ].join('\n');

  try {
    const raw = await generateText(prompt);
    if (!raw) {
      return { commentary: fallback, source: 'fallback' };
    }
    const oneLine = raw.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
    if (!oneLine || oneLine.length > 260) {
      return { commentary: fallback, source: 'fallback' };
    }
    return { commentary: oneLine, source: 'gemini' };
  } catch {
    return { commentary: fallback, source: 'fallback' };
  }
}
