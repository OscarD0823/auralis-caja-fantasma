import { DEFAULT_CHARACTER_ID, accountTrackingId, type ModConversionEvent, type ShinyModRecord } from "./model.ts";

export type ModProgressValue = number | "shiny";
export type AccountModCollection = { records: ShinyModRecord[]; conversionEvents: ModConversionEvent[] };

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
    accountLevel: true,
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

function modRank(record: ShinyModRecord) {
  return record.isShiny ? 18 : normalizeModLevel(record.level) ?? -1;
}

function latestModLevel(existing: ShinyModRecord, candidate: ShinyModRecord) {
  if (existing.accountLevel !== candidate.accountLevel) return candidate.accountLevel ? candidate : existing;
  const difference = progressTime(candidate) - progressTime(existing);
  return difference > 0 || (difference === 0 && modRank(candidate) > modRank(existing)) ? candidate : existing;
}

export function collectionModLevel(records: readonly ShinyModRecord[]) {
  return records.reduce<ShinyModRecord | undefined>((best, candidate) => {
    if (!best) return candidate;
    const difference = modRank(candidate) - modRank(best);
    // Different legacy copies of one variant may have different levels.
    if (!best.accountLevel && !candidate.accountLevel && difference) return difference > 0 ? candidate : best;
    return latestModLevel(best, candidate);
  }, undefined);
}

/** Newer explicit corrections win over stale copies of the same record. */
export function mergeModProgress(existing: ShinyModRecord, candidate: ShinyModRecord): ShinyModRecord {
  const winner = latestModLevel(existing, candidate);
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
    accountLevel: winner.accountLevel,
    source: existing.source ?? candidate.source,
    obtainedAt: winner.isShiny ? winner.obtainedAt ?? existing.obtainedAt ?? candidate.obtainedAt : undefined,
  };
}
