import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';

let clientInstance = null;
let overrideGenerateFn = null;

export function isGeminiConfigured() {
  return Boolean(overrideGenerateFn || env.geminiApiKey);
}

/**
 * Allows tests to mock Gemini responses or simulate provider outages cleanly.
 */
export function setGeminiMock(fn) {
  overrideGenerateFn = fn;
}

function getClient() {
  if (!clientInstance && env.geminiApiKey) {
    clientInstance = new GoogleGenAI({ apiKey: env.geminiApiKey });
  }
  return clientInstance;
}

export async function generateText(prompt, options = {}) {
  const timeoutMs = options.timeoutMs || env.geminiTimeoutMs;
  const model = options.model || env.geminiModel;

  if (overrideGenerateFn) {
    return overrideGenerateFn(prompt, { model, ...options });
  }

  const client = getClient();
  if (!client) {
    return null;
  }

  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Gemini request timed out')), timeoutMs);
  });

  try {
    const response = await Promise.race([
      client.models.generateContent({
        model,
        contents: prompt,
      }),
      timeoutPromise,
    ]);
    const text = response?.text?.trim();
    return text || null;
  } finally {
    clearTimeout(timer);
  }
}
