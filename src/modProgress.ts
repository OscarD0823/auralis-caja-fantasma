import { DEFAULT_CHARACTER_ID, accountTrackingId, type ShinyModRecord } from "./model.ts";

export type ModProgressValue = number | "shiny";

export function modRecordCharacterId(record: ShinyModRecord) {
  return record.characterId ?? DEFAULT_CHARACTER_ID;
}

export function catalogModRecordId(characterId: string, catalogId: string) {
  return characterId === DEFAULT_CHARACTER_ID ? `mod:${catalogId}` : `character-mod:${characterId.length}:${characterId}:${catalogId}`;
}

export function updateCharacterMods(records: ShinyModRecord[], characterId: string, update: (records: ShinyModRecord[]) => ShinyModRecord[]) {
  const own = records.filter((record) => modRecordCharacterId(record) === characterId);
  const others = records.filter((record) => modRecordCharacterId(record) !== characterId);
  return [...others, ...update(own).map((record) => ({ ...record, characterId }))];
}

/** A collection belongs to the account, even if its original character is removed. */
export function modsForAccount(records: ShinyModRecord[], accountId: string) {
  return records.filter((record) => modRecordCharacterId(record) === accountTrackingId(accountId));
}

export function updateAccountMods(records: ShinyModRecord[], accountId: string, update: (records: ShinyModRecord[]) => ShinyModRecord[]) {
  return updateCharacterMods(records, accountTrackingId(accountId), update);
}

export function normalizeModLevel(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(17, Math.max(0, Math.floor(value))) : undefined;
}

export function modLevel(record?: Pick<ShinyModRecord, "level" | "isShiny">): number | undefined {
  if (!record) return 0;
  return record.isShiny ? 17 : normalizeModLevel(record.level);
}

export function setModProgress(record: ShinyModRecord, value: ModProgressValue, updatedAt = new Date().toISOString()): ShinyModRecord {
  const shiny = value === "shiny";
  return {
    ...record,
    level: shiny ? 17 : normalizeModLevel(value) ?? 0,
    isShiny: shiny,
    levelUpdatedAt: updatedAt,
    obtainedAt: shiny ? record.obtainedAt ?? updatedAt : undefined,
  };
}

export function adjustModAttempts(record: ShinyModRecord, change: -1 | 1, now = Date.now()): ShinyModRecord {
  const attempts = Math.min(100_000, Math.max(0, record.attempts + change));
  if (attempts === record.attempts) return record;
  const previous = Date.parse(record.attemptsUpdatedAt ?? "");
  const updatedAt = Math.max(now, (Number.isFinite(previous) ? previous : 0) + 1);
  return { ...record, attempts, attemptsUpdatedAt: new Date(updatedAt).toISOString() };
}

function progressTime(record: ShinyModRecord) {
  const date = record.levelUpdatedAt ?? (record.isShiny ? record.obtainedAt : undefined);
  return date && Number.isFinite(Date.parse(date)) ? Date.parse(date) : 0;
}

/** Newer explicit corrections win over stale copies, including a former Shiny mark. */
export function mergeModProgress(existing: ShinyModRecord, candidate: ShinyModRecord): ShinyModRecord {
  const difference = progressTime(candidate) - progressTime(existing);
  const rank = (record: ShinyModRecord) => record.isShiny ? 18 : normalizeModLevel(record.level) ?? -1;
  const winner = difference > 0 || (difference === 0 && rank(candidate) > rank(existing)) ? candidate : existing;
  const attemptDifference = (Date.parse(candidate.attemptsUpdatedAt ?? "") || 0) - (Date.parse(existing.attemptsUpdatedAt ?? "") || 0);
  const attempts = attemptDifference > 0 || (attemptDifference === 0 && candidate.attempts > existing.attempts) ? candidate : existing;
  return {
    ...existing,
    characterId: existing.characterId ?? candidate.characterId,
    attempts: attempts.attempts,
    attemptsUpdatedAt: attempts.attemptsUpdatedAt,
    isShiny: winner.isShiny,
    level: winner.level,
    levelUpdatedAt: winner.levelUpdatedAt,
    obtainedAt: winner.isShiny ? winner.obtainedAt ?? existing.obtainedAt ?? candidate.obtainedAt : undefined,
  };
}
