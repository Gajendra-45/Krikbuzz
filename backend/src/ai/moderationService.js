import { generateText, isGeminiConfigured } from './geminiClient.js';

const BLOCKED_PATTERNS = [
  /\b(kill yourself|kys|i will kill you|murder you|die in a fire)\b/i,
  /\b(fuck(ing|er|ed|s)?|motherfucker|bitch|asshole|bastard|cunt|slut|whore)\b/i,
  /\b(idiot|moron|stupid piece of|dumbass|scumbag|loser)\b/i,
  /\b(nigger|faggot|retard(ed)?|chink|kike)\b/i,
  /(.)\1{9,}/, // excessive character spam
  /(https?:\/\/\S+.*){3,}/i, // link spam
];

const SEVERE_KEYWORDS = [
  'bomb threat',
  'shoot up',
  'rape',
  'terrorist scum',
  'go back to your country',
  'hate all',
];

export function prefilterMessage(text) {
  const normalized = text.trim();
  if (!normalized) {
    return { allowed: false, reason: 'Message cannot be empty', source: 'rule' };
  }

  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        reason: 'Message blocked for abusive language, harassment, or spam.',
        source: 'rule',
      };
    }
  }

  const lower = normalized.toLowerCase();
  for (const keyword of SEVERE_KEYWORDS) {
    if (lower.includes(keyword)) {
      return {
        allowed: false,
        reason: 'Message blocked for hateful, violent, or threatening content.',
        source: 'rule',
      };
    }
  }

  // Flag excessive all-caps shouting spam if long
  const letters = normalized.replace(/[^a-zA-Z]/g, '');
  if (letters.length >= 18) {
    const upperCount = (letters.match(/[A-Z]/g) || []).length;
    if (upperCount / letters.length > 0.9) {
      return {
        allowed: false,
        reason: 'Message blocked as spam (excessive capitalization).',
        source: 'rule',
      };
    }
  }

  return { allowed: true, reason: null, source: 'rule' };
}

/**
 * Multi-layer moderation:
 * 1. Lightweight deterministic rule prefilter
 * 2. Gemini contextual moderation (when configured)
 * 3. Safe fallback policy if Gemini is unavailable or errors
 */
export async function moderateChatMessage(text) {
  const preCheck = prefilterMessage(text);
  if (!preCheck.allowed) {
    return preCheck;
  }

  if (!isGeminiConfigured()) {
    return { allowed: true, reason: null, source: 'fallback' };
  }

  const prompt = [
    'You are a strict sports fan-chat moderator for Krikbuzz Live.',
    'Classify whether the following chat message should be ALLOWED or BLOCKED.',
    'Block abuse, harassment, hate speech, threats, profanity, offensive slurs, or spam.',
    'Friendly cricket banter, cheering, and normal disagreement are ALLOWED.',
    'Respond ONLY with a valid JSON object: {"allowed": true|false, "reason": "short reason or empty"}',
    `Message: ${JSON.stringify(text)}`,
  ].join('\n');

  try {
    const raw = await generateText(prompt);
    if (!raw) {
      return { allowed: true, reason: null, source: 'fallback' };
    }
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { allowed: true, reason: null, source: 'fallback' };
    }
    const parsed = JSON.parse(jsonMatch[0]);
    if (typeof parsed.allowed === 'boolean') {
      return {
        allowed: parsed.allowed,
        reason: parsed.allowed ? null : parsed.reason || 'Message flagged by AI moderation.',
        source: 'gemini',
      };
    }
    return { allowed: true, reason: null, source: 'fallback' };
  } catch {
    // Rule prefilter already blocked obvious abuse; safe fallback allows benign cricket chat
    return { allowed: true, reason: null, source: 'fallback' };
  }
}
