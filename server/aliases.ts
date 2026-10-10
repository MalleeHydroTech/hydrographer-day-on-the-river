const ADJECTIVES = ["Amber", "Brisk", "Calm", "Clever", "Copper", "Dappled", "Gentle", "Golden", "Keen", "Mallee", "River", "Silver"] as const;
const ANIMALS = ["Bilby", "Cockatoo", "Echidna", "Emu", "Kangaroo", "Koala", "Kookaburra", "Platypus", "Quokka", "Wallaby", "Wombat"] as const;

export const SAFE_NICKNAMES = ADJECTIVES.flatMap((adjective) => ANIMALS.map((animal) => `${adjective} ${animal}`));
const SAFE_BY_FOLD = new Map(SAFE_NICKNAMES.map((name) => [name.toLowerCase(), name]));

export class NameError extends Error {}

export const MAX_NAME_CHARACTERS = 40;
// Match whole words or a whole deliberately separated word, never substrings of names.
const BLOCKED_WORD = /^(?:fuck(?:s|ed|er|ers|ing|head|face|off|you)?|motherfucker|shit(?:s|ty|head|ting)?|bullshit|cunts?|niggers?|niggas?|faggots?|assholes?|bitch(?:es)?|porn(?:hub|ography|ographic)?|nazis?)$/;

/** Accepted names are public immediately. This bounded filter is not a complete abuse classifier. */
export function normaliseName(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 240) throw new NameError("Enter a name from 1 to 40 characters.");
  // Pasted whitespace becomes a single space. Other controls and hidden direction changes are rejected.
  if (/[\p{Cc}\p{Cf}\p{Cs}]/u.test(raw.replace(/[\t\r\n]/g, ""))) throw new NameError("Name cannot contain control or invisible characters.");
  const name = raw.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (Array.from(name).length < 1 || Array.from(name).length > MAX_NAME_CHARACTERS) throw new NameError("Enter a name from 1 to 40 characters.");
  if (!/^[\p{L}\p{M}\p{N} '\-\u2018\u2019\u2010\u2011]+$/u.test(name) || !/[\p{L}\p{N}]/u.test(name)
    || /\b(?:https?|www|dot com|dot net|dot org)\b/i.test(name)) {
    throw new NameError("Name can contain letters, numbers, spaces, apostrophes or hyphens. Links are not allowed.");
  }
  const folded = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const words = folded.replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t").match(/[a-z]+/g) ?? [];
  if (words.some(word => BLOCKED_WORD.test(word)) || BLOCKED_WORD.test(words.join(""))) throw new NameError("Enter a different name.");
  if (/(.)\1{4,}/u.test(folded) || /(?:^| )(\S+)(?: \1){2,}(?: |$)/u.test(folded)) throw new NameError("Name cannot contain repeated spam text.");
  return name;
}

/** Compatibility for already-open clients. Preserve the old suggested-name casing and request hash. */
export function normaliseAlias(raw: unknown): { alias: string; approved: true } {
  const name = normaliseName(raw);
  return { alias: SAFE_BY_FOLD.get(name.toLowerCase()) ?? name, approved: true };
}

export function fallbackNickname(runId: string): string {
  let value = 2166136261;
  for (const character of runId) value = Math.imul(value ^ character.charCodeAt(0), 16777619);
  return SAFE_NICKNAMES[(value >>> 0) % SAFE_NICKNAMES.length];
}
