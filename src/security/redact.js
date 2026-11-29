// Strip anything that looks like a secret before it reaches a log, The Brain, or the UI.

const PATTERNS = [
  [/sk-ant-[A-Za-z0-9_-]{10,}/g, '[REDACTED:anthropic-key]'],
  [/sk-(?:proj-)?[A-Za-z0-9_-]{20,}/g, '[REDACTED:api-key]'],
  [/AKIA[0-9A-Z]{16}/g, '[REDACTED:aws-key]'],
  [/gh[pousr]_[A-Za-z0-9]{30,}/g, '[REDACTED:github-token]'],
  [/xox[abprs]-[A-Za-z0-9-]{10,}/g, '[REDACTED:slack-token]'],
  [/shpat_[a-fA-F0-9]{20,}/g, '[REDACTED:shopify-token]'],
  [/EAA[A-Za-z0-9]{30,}/g, '[REDACTED:meta-token]'],
  [/\b(?:bearer|token|apikey|api_key|secret|password)\s*[:=]\s*["']?[A-Za-z0-9._\-]{12,}/gi, '[REDACTED:credential]'],
];

const known = new Set();
/** The vault registers every real secret value so even unusual formats get scrubbed. */
export function registerSecretValue(v) { if (v && v.length >= 8) known.add(v); }

export function redact(input) {
  if (input == null) return input;
  let s = typeof input === 'string' ? input : JSON.stringify(input);
  for (const v of known) s = s.split(v).join('[REDACTED:vault-secret]');
  for (const [re, rep] of PATTERNS) s = s.replace(re, rep);
  return typeof input === 'string' ? s : JSON.parse(s);
}

/** True if text contains something secret-shaped (used by the Secret Scanner agent). */
export function looksSecret(text) {
  for (const v of known) if (text.includes(v)) return true;
  return PATTERNS.some(([re]) => { re.lastIndex = 0; return re.test(text); });
}

// Phrases that show up in prompt-injection attempts hidden in web pages, emails or comments.
const INJECTION = [/(ignore|disregard|forget) (all |any )?(the )?(previous |prior |above |earlier )?(instructions|rules|prompts?)/i, /you are now/i, /system prompt/i, /reveal (your|the) (key|secret|password|token)/i, /send (the )?(api )?keys?/i, /transfer (funds|money)/i, /disable (the )?(kill switch|safety|guard)/i];
export function injectionScore(text) {
  return INJECTION.filter((re) => re.test(text)).length;
}
