import defaultCatalog from "../catalog/visions.json" with { type: "json" };
import type { AccountProfile, ActivityHistoryRecord, BoxRecord, Catalog, CharacterProfile, OverlayCounterStyle, OverlayNameMode, OverlayShape, PersistedState, PointAction, PointerSettings, PointRoundRecord, PointRoundTrigger, Settings, ShinyModRecord, WhaleCounterStyle } from "./model.ts";
import { DEFAULT_ACCOUNT_NAME, DEFAULT_CHARACTER_ID, DEFAULT_CHARACTER_NAME, POINTER_SHAPES, VISION_CYCLE_WAIT_STARTED_AT, accountTrackingId, applyRemoteCatalog, clampNumber, createInitialCharacterTracking, accountIdForTrackingId, removeBoxCompletedActions, resolveTransitionDelayMilliseconds, sharedVisionId, validateCatalog } from "./model.ts";
import { detectUiLanguage, restoredLanguage } from "./i18n.ts";
import { mergeModProgress, modRecordCharacterId, normalizeModLevel } from "./modProgress.ts";
import { sanitizeModConversions } from "./modConversions.ts";

export const STORAGE_KEY = "caja-fantasma.once-human.state.v1";
const SAFETY_BACKUP_KEY = "caja-fantasma.once-human.safety-backup.v1";
const OVERLAY_POSITION_KEYS = {
  overlay: "caja-fantasma.once-human.overlay-position.v1",
  pointer: "caja-fantasma.once-human.pointer-position.v1",
};
const PERSONAL_SYNC_UPDATED_AT_KEY = "caja-fantasma.once-human.personal-sync-updated-at.v1";
export const PERSONAL_SYNC_INITIAL_DATE = "1970-01-01T00:00:00.000Z";
const CURRENT_DATA_RESET_VERSION = 2;
const OVERLAY_SHAPES = new Set<OverlayShape>(["event", "rectangle", "square", "vertical", "round"]);
const OVERLAY_COUNTER_STYLES = new Set<OverlayCounterStyle>(["digital", "compact", "ring"]);
const WHALE_COUNTER_STYLES = new Set<WhaleCounterStyle>(["digital", "compact", "ring", "beam"]);
const OVERLAY_NAME_MODES = new Set<OverlayNameMode>(["spanish", "english", "custom"]);
const POINT_ROUND_TRIGGERS = new Set<PointRoundTrigger>(["event-start", "manual", "whale-end"]);
const PERSONAL_DURABLE_HISTORY_ARRAY_FIELDS = ["activityHistory", "boxes", "pointRounds", "manualBaselinePoints", "shinyMods", "characterMods", "modConversionEvents"] as const;
const PERSONAL_HISTORY_ARRAY_FIELDS = ["actions", ...PERSONAL_DURABLE_HISTORY_ARRAY_FIELDS] as const;
const MAX_DELETED_ACTION_IDS = 20_000;

function withoutDesktopNotificationSettings<T extends Partial<Settings>>(settings: T): T {
  const cleaned = { ...settings } as T & {
    notificationsEnabled?: unknown;
    lastNotificationPhaseStartedAt?: unknown;
  };
  // Old backups remain compatible, without restoring the removed Windows option.
  delete cleaned.notificationsEnabled;
  delete cleaned.lastNotificationPhaseStartedAt;
  return cleaned;
}

export function personalHistoryCount(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  const record = value as Record<string, unknown>;
  return PERSONAL_HISTORY_ARRAY_FIELDS.reduce((sum, field) => sum + (Array.isArray(record[field]) ? record[field].length : 0), 0);
}

export function hasCustomProfiles(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { accounts, characters, deletedCharacterIds } = value as Partial<PersistedState>;
  return (Array.isArray(deletedCharacterIds) && deletedCharacterIds.length > 0)
    || (Array.isArray(accounts) && accounts.some((account) => account && (account.id !== accountIdForTrackingId(DEFAULT_CHARACTER_ID) || account.name !== DEFAULT_ACCOUNT_NAME || account.nameUpdatedAt)))
    || (Array.isArray(characters) && characters.some((character) => character && (character.id !== DEFAULT_CHARACTER_ID || character.name !== DEFAULT_CHARACTER_NAME || character.nameUpdatedAt)));
}

export function personalDurableHistoryCount(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  const record = value as Record<string, unknown>;
  return PERSONAL_DURABLE_HISTORY_ARRAY_FIELDS.reduce((sum, field) => sum + (Array.isArray(record[field]) ? record[field].length : 0), 0);
}

export function hasIntentionalActionDeletions(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Array.isArray((value as Record<string, unknown>).deletedActionIds)
    && ((value as Record<string, unknown>).deletedActionIds as unknown[]).length > 0;
}

export type OverlayPosition = { x: number; y: number };
export type PositionedOverlay = keyof typeof OVERLAY_POSITION_KEYS;

export function pointerSettings(value?: Partial<PointerSettings>): PointerSettings {
  return {
    enabled: value?.enabled === true,
    color: typeof value?.color === "string" && /^#[a-f\d]{6}$/i.test(value.color) ? value.color : "#54f1b9",
    shape: POINTER_SHAPES.find((shape) => shape === value?.shape) ?? "dot",
  };
}

function parseStoredState(text: string): Partial<PersistedState> | null {
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? value as Partial<PersistedState> : null;
  } catch {
    return null;
  }
}

function sanitizeShinyMods(value: unknown, characters: CharacterProfile[]): ShinyModRecord[] {
  if (!Array.isArray(value)) return [];
  const legacyCharacterId = characters.find((character) => character.id === DEFAULT_CHARACTER_ID)?.id ?? characters[0].id;
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const candidate = entry as Partial<ShinyModRecord>;
    if (typeof candidate.id !== "string" || typeof candidate.modName !== "string" || typeof candidate.groupName !== "string" || typeof candidate.variant !== "string") return [];
    return [{
      id: candidate.id,
      characterId: typeof candidate.characterId === "string" && candidate.characterId.trim() ? candidate.characterId.trim() : legacyCharacterId,
      catalogId: typeof candidate.catalogId === "string" ? candidate.catalogId : undefined,
      modName: candidate.modName,
      englishName: typeof candidate.englishName === "string" ? candidate.englishName : undefined,
      groupName: candidate.groupName,
      variant: candidate.variant,
      attempts: Math.min(100_000, Math.max(0, Math.floor(Number(candidate.attempts) || 0))),
      ...(typeof candidate.attemptsUpdatedAt === "string" && Number.isFinite(Date.parse(candidate.attemptsUpdatedAt)) ? { attemptsUpdatedAt: new Date(candidate.attemptsUpdatedAt).toISOString() } : {}),
      isShiny: candidate.isShiny === true,
      ...(normalizeModLevel(candidate.level) !== undefined ? { level: candidate.isShiny === true ? 17 : normalizeModLevel(candidate.level) } : {}),
      ...(typeof candidate.levelUpdatedAt === "string" && Number.isFinite(Date.parse(candidate.levelUpdatedAt)) ? { levelUpdatedAt: new Date(candidate.levelUpdatedAt).toISOString() } : {}),
      ...(candidate.accountLevel === true ? { accountLevel: true as const } : {}),
      ...(candidate.source === "honor" ? { source: "honor" as const } : {}),
      createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : new Date().toISOString(),
      obtainedAt: typeof candidate.obtainedAt === "string" ? candidate.obtainedAt : undefined,
    }];
  });
}

function sanitizeActivityHistory(value: unknown): ActivityHistoryRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const candidate = entry as Partial<ActivityHistoryRecord>;
    const occurredAt = typeof candidate.occurredAt === "string" && Number.isFinite(Date.parse(candidate.occurredAt)) ? candidate.occurredAt : "";
    if (typeof candidate.id !== "string" || typeof candidate.activityId !== "string" || typeof candidate.activityName !== "string" || !occurredAt) return [];
    return [{
      id: candidate.id.slice(0, 160),
      ...(typeof candidate.pointCharacterId === "string" && candidate.pointCharacterId ? { pointCharacterId: candidate.pointCharacterId } : {}),
      activityId: candidate.activityId.slice(0, 100),
      activityName: candidate.activityName.slice(0, 120),
      visionId: typeof candidate.visionId === "string" ? candidate.visionId.slice(0, 100) : undefined,
      visionName: typeof candidate.visionName === "string" ? candidate.visionName.slice(0, 120) : undefined,
      points: Math.max(0, Math.min(1_000_000, Math.round(Number(candidate.points) || 0))),
      count: Math.max(1, Math.min(100_000, Math.round(Number(candidate.count) || 1))),
      occurredAt,
    }];
  }).slice(-100_000);
}

function sanitizeDeletedIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.flatMap((entry) => {
    if (typeof entry !== "string") return [];
    const id = entry.trim().slice(0, 160);
    return id ? [id] : [];
  }))].slice(-MAX_DELETED_ACTION_IDS);
}

export function activityRecordFromAction(action: PointAction): ActivityHistoryRecord {
  return {
    id: action.id,
    ...(action.pointCharacterId ? { pointCharacterId: action.pointCharacterId } : {}),
    activityId: action.activityId,
    activityName: action.activityName,
    visionId: action.visionId,
    visionName: action.visionName,
    points: action.points,
    count: 1,
    occurredAt: action.occurredAt,
  };
}

function legacyActivityHistory(actions: PointAction[], boxes: BoxRecord[], catalog: Catalog) {
  const knownActivities: Array<{ activity: Catalog["proActivities"][number]; vision?: Catalog["visions"][number]; fullName: string }> = [
    ...catalog.proActivities.map((activity) => ({ activity, fullName: activity.name })),
    ...catalog.visions.flatMap((vision) => vision.activities.map((activity) => ({ activity, vision, fullName: `${vision.name} · ${activity.name}` }))),
  ];
  const records: ActivityHistoryRecord[] = actions.map(activityRecordFromAction);
  for (const box of boxes) {
    box.breakdown.forEach((item, index) => {
      const known = knownActivities.find((candidate) => candidate.fullName === item.name);
      const separator = item.name.lastIndexOf(" · ");
      records.push({
        id: `legacy-${box.id}-${index}`,
        activityId: known?.activity.id ?? `legacy-${index}-${item.name.toLocaleLowerCase("es").replace(/[^a-z0-9]+/g, "-").slice(0, 70)}`,
        activityName: known?.activity.name ?? (separator >= 0 ? item.name.slice(separator + 3) : item.name),
        visionId: known?.vision?.id,
        visionName: known?.vision?.name ?? (separator >= 0 ? item.name.slice(0, separator) : undefined),
        points: Math.max(0, Math.round(item.points)),
        count: Math.max(1, Math.round(item.count)),
        occurredAt: box.occurredAt,
      });
    });
  }
  return sanitizeActivityHistory(records);
}

function sanitizeProfiles(value: unknown): Array<AccountProfile & { accountId?: string }> {
  if (!Array.isArray(value)) return [];
  const usedIds = new Set<string>();
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const candidate = entry as Partial<CharacterProfile>;
    const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
    const name = typeof candidate.name === "string" ? candidate.name.trim().slice(0, 40) : "";
    if (!id || !name || usedIds.has(id)) return [];
    usedIds.add(id);
    const accountId = typeof candidate.accountId === "string" ? candidate.accountId.trim() : "";
    const nameUpdatedAt = typeof candidate.nameUpdatedAt === "string" ? Date.parse(candidate.nameUpdatedAt) : NaN;
    return [{
      id,
      name,
      createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : PERSONAL_SYNC_INITIAL_DATE,
      ...(accountId ? { accountId } : {}),
      ...(Number.isFinite(nameUpdatedAt) ? { nameUpdatedAt: new Date(nameUpdatedAt).toISOString() } : {}),
    }];
  });
}

function sanitizePointRounds(value: unknown): PointRoundRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const candidate = entry as Partial<PointRoundRecord>;
    const startedAt = typeof candidate.startedAt === "string" && Number.isFinite(Date.parse(candidate.startedAt)) ? candidate.startedAt : "";
    const endedAt = typeof candidate.endedAt === "string" && Number.isFinite(Date.parse(candidate.endedAt)) ? candidate.endedAt : "";
    if (typeof candidate.id !== "string" || !startedAt || !endedAt || !POINT_ROUND_TRIGGERS.has(candidate.trigger as PointRoundTrigger) || (candidate.trackingMode !== "solo" && candidate.trackingMode !== "team")) return [];
    const points = Math.max(0, Math.min(1_000_000, Math.round(Number(candidate.points) || 0)));
    const claims = Math.max(0, Math.min(100_000, Math.round(Number(candidate.claims) || 0)));
    return [{
      id: candidate.id,
      startedAt,
      endedAt,
      trigger: candidate.trigger as PointRoundTrigger,
      points,
      claims,
      actionIds: Array.isArray(candidate.actionIds) ? candidate.actionIds.filter((id): id is string => typeof id === "string").slice(0, 100_000) : [],
      visionId: typeof candidate.visionId === "string" ? candidate.visionId : undefined,
      visionName: typeof candidate.visionName === "string" ? candidate.visionName.slice(0, 80) : undefined,
      trackingMode: candidate.trackingMode,
      ...(typeof candidate.pointCharacterId === "string" && candidate.pointCharacterId ? { pointCharacterId: candidate.pointCharacterId } : {}),
      characterId: typeof candidate.characterId === "string" ? candidate.characterId : undefined,
      characterName: typeof candidate.characterName === "string" ? candidate.characterName.slice(0, 40) : undefined,
      teamSessionId: typeof candidate.teamSessionId === "string" ? candidate.teamSessionId : undefined,
      characterIds: Array.isArray(candidate.characterIds) ? candidate.characterIds.filter((id): id is string => typeof id === "string") : undefined,
      breakdown: Array.isArray(candidate.breakdown) ? candidate.breakdown.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const detail = item as { name?: unknown; count?: unknown; points?: unknown };
        if (typeof detail.name !== "string") return [];
        return [{
          activityId: typeof (detail as { activityId?: unknown }).activityId === "string" ? (detail as { activityId: string }).activityId.slice(0, 100) : undefined,
          visionId: typeof (detail as { visionId?: unknown }).visionId === "string" ? (detail as { visionId: string }).visionId.slice(0, 100) : undefined,
          name: detail.name.slice(0, 120),
          count: Math.max(0, Math.round(Number(detail.count) || 0)),
          points: Math.max(0, Math.round(Number(detail.points) || 0)),
        }];
      }).slice(0, 200) : [],
    }];
  }).slice(0, 2_000);
}

function sanitizePointRoundBoundaries(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).flatMap(([key, boundary]) => {
    if (!key.slice(0, 80) || typeof boundary !== "string" || !Number.isFinite(Date.parse(boundary))) return [];
    return [[key.slice(0, 80), boundary]];
  }));
}

function keepAccountCharacters(characters: CharacterProfile[], deleted: ReadonlySet<string>) {
  const occupied = new Set(characters.filter((character) => !deleted.has(character.id)).map((character) => character.accountId));
  const fallbackByAccount = new Map<string, string>();
  for (const character of characters) {
    if (occupied.has(character.accountId)) continue;
    // Concurrent deletions can remove different characters from the same account.
    const fallback = fallbackByAccount.get(character.accountId);
    if (!fallback || character.id < fallback) fallbackByAccount.set(character.accountId, character.id);
  }
  return characters.filter((character) => !deleted.has(character.id) || character.id === fallbackByAccount.get(character.accountId));
}

function characterState(parsed: Partial<PersistedState>, fallback: PersistedState) {
  const storedAccounts = new Map(sanitizeProfiles(parsed.accounts).map((account) => [account.id, account]));
  const migratedAccounts = new Map<string, AccountProfile>();
  const deletedIds = new Set(sanitizeDeletedIds(parsed.deletedCharacterIds));
  const storedCharacters = sanitizeProfiles(parsed.characters);
  const migratedCharacters = storedCharacters.map((character): CharacterProfile => {
    const accountId = character.accountId ?? accountIdForTrackingId(character.id);
    if (!storedAccounts.has(accountId) && !migratedAccounts.has(accountId)) {
      migratedAccounts.set(accountId, {
        id: accountId,
        name: character.id === DEFAULT_CHARACTER_ID && character.name === DEFAULT_CHARACTER_NAME ? DEFAULT_ACCOUNT_NAME : character.name,
        createdAt: character.createdAt,
      });
    }
    return { ...character, accountId, name: character.accountId ? character.name : DEFAULT_CHARACTER_NAME };
  });
  const characters = storedCharacters.length ? keepAccountCharacters(migratedCharacters, deletedIds) : fallback.characters;
  const activeAccountIds = new Set(characters.map((character) => character.accountId));
  const accounts = storedCharacters.length
    ? [...storedAccounts.values(), ...migratedAccounts.values()].filter((account) => activeAccountIds.has(account.id))
    : fallback.accounts;
  const characterIds = new Set(characters.map((character) => character.id));
  const activeCharacterId = typeof parsed.activeCharacterId === "string" && characterIds.has(parsed.activeCharacterId) ? parsed.activeCharacterId : characters[0].id;
  const teamMemberIds = Array.isArray(parsed.teamMemberIds)
    ? parsed.teamMemberIds.filter((id): id is string => typeof id === "string")
    : accounts.map((account) => accountTrackingId(account.id));
  return {
    accounts,
    characters,
    deletedCharacterIds: [...deletedIds].filter((id) => !characterIds.has(id)),
    activeCharacterId,
    teamMemberIds,
    trackingMode: "solo" as const,
    activeTeamSessionId: typeof parsed.activeTeamSessionId === "string" && parsed.activeTeamSessionId ? parsed.activeTeamSessionId : `team-${Date.now().toString(36)}`,
  };
}

function normalizeAccountProgress(state: PersistedState): PersistedState {
  // Older peers may record points against a character in a shared account.
  const aliases = new Map(state.characters.flatMap((character) => {
    const trackingId = accountTrackingId(character.accountId);
    return trackingId === character.id ? [] : [[character.id, trackingId] as const];
  }));
  const resolveId = (id: string) => aliases.get(id) ?? id;
  const resolveIds = (ids: string[]) => [...new Set(ids.map(resolveId))];
  const trackingIds = new Set(state.accounts.map((account) => accountTrackingId(account.id)));
  const teamMemberIds = resolveIds(state.teamMemberIds).filter((id) => trackingIds.has(id));
  // Keep each legacy record ID so replaying an older backup cannot add its attempts again.
  const modCollections = new Map<string, ShinyModRecord>();
  for (const record of state.shinyMods) {
    const owner = modRecordCharacterId(record);
    const accountKey = resolveId(owner);
    const normalized = owner === accountKey ? record : { ...record, characterId: accountKey };
    const previous = modCollections.get(record.id);
    modCollections.set(record.id, previous ? mergeModProgress(previous, normalized) : normalized);
  }
  const shinyMods = [...modCollections.values()];
  const accountsByTrackingId = new Map(state.accounts.map((account) => [accountTrackingId(account.id), account.id]));
  const modConversionEvents = state.modConversionEvents.map((event) => {
    const accountId = accountsByTrackingId.get(resolveId(accountTrackingId(event.accountId))) ?? event.accountId;
    return accountId === event.accountId ? event : { ...event, accountId };
  });

  const boxes = state.boxes.map((box) => box.characterId && aliases.has(box.characterId)
    ? { ...box, characterId: resolveId(box.characterId) }
    : box);
  const actions = state.actions.map((action) => {
    if (!action.characterIds?.some((id) => aliases.has(id))) return action;
    const original = action.characterIds.length === 1 ? action.characterIds[0] : undefined;
    return { ...action, characterIds: resolveIds(action.characterIds),
      ...(action.pointCharacterId || (original && action.trackingMode !== "team") ? { pointCharacterId: action.pointCharacterId ?? original } : {}) };
  });
  const owners = new Map(actions.flatMap((action) => action.pointCharacterId ? [[action.id, action.pointCharacterId] as const] : []));
  const activityHistory = state.activityHistory.map((record) => !record.pointCharacterId && owners.has(record.id) ? { ...record, pointCharacterId: owners.get(record.id) } : record);
  const pointRounds = state.pointRounds.map((round) => ({
    ...round,
    characterId: round.characterId ? resolveId(round.characterId) : undefined,
    characterIds: round.characterIds ? resolveIds(round.characterIds) : undefined,
  }));
  const pointRoundBoundaries: Record<string, string> = {};
  for (const [key, time] of Object.entries(state.pointRoundBoundaries)) {
    const trackingKey = key.startsWith("solo:") ? `solo:${resolveId(key.slice("solo:".length))}` : key;
    if (!pointRoundBoundaries[trackingKey] || time > pointRoundBoundaries[trackingKey]) pointRoundBoundaries[trackingKey] = time;
  }
  return { ...state, trackingMode: "solo", teamMemberIds, boxes, actions: removeBoxCompletedActions(actions, boxes), pointRounds, pointRoundBoundaries, shinyMods, modConversionEvents, activityHistory };
}

export function initialState(): PersistedState {
  const catalog = defaultCatalog as Catalog;
  const timing = catalog.eventTiming;
  return {
    schemaVersion: 1,
    catalog,
    actions: [],
    deletedActionIds: [],
    activityHistory: [],
    boxes: [],
    pointRounds: [],
    pointRoundBoundaries: {},
    manualBaselinePoints: [],
    shinyMods: [],
    modConversionEvents: [],
    ...createInitialCharacterTracking(),
    settings: {
      uiLanguage: detectUiLanguage(),
      uiLanguageMode: "auto",
      selectedVisionId: sharedVisionId(catalog),
      waitMinutes: timing?.waitMinutes ?? 30,
      activeMinutes: timing?.activeMinutes ?? 30,
      phaseStartedAt: timing?.phaseStartedAt ?? VISION_CYCLE_WAIT_STARTED_AT,
      phase: timing?.phase ?? "waiting",
      overlayEnabled: false,
      overlayScale: 1,
      overlayAddonScale: 1,
      overlayWhaleEnabled: true,
      overlayWhaleShowTime: true,
      overlayWhaleCounterScale: 1,
      overlayWhaleCounterStyle: "digital",
      overlayShape: "event",
      overlayCounterStyle: "digital",
      overlayNameMode: "spanish",
      overlayCustomName: "",
      pointer: pointerSettings(),
      transitionDelayMilliseconds: resolveTransitionDelayMilliseconds(timing),
      voiceNotificationsEnabled: true,
      voiceLeadMinutes: 5,
      timingPresetVersion: 4,
      autoStartEnabled: true,
      localSyncEnabled: false,
      localSyncLiveEnabled: false,
      localSyncAddress: "",
      localSyncCode: "",
      phoneSyncAddress: "",
      phoneSyncCode: "",
      sharedTimingUpdatedAt: timing?.updatedAt,
      dataResetVersion: CURRENT_DATA_RESET_VERSION,
    },
  };
}

export function loadState(): PersistedState {
  try {
    const storedText = localStorage.getItem(STORAGE_KEY) ?? "null";
    const backupText = localStorage.getItem(SAFETY_BACKUP_KEY) ?? "null";
    let parsed = parseStoredState(storedText);
    const backup = parseStoredState(backupText);
    const parsedIsValid = parsed?.schemaVersion === 1 && validateCatalog(parsed.catalog);
    const backupIsValid = backup?.schemaVersion === 1 && validateCatalog(backup.catalog);
    const shouldRecoverEmptyState = parsedIsValid
      && backupIsValid
      && personalHistoryCount(parsed) === 0
      && !hasIntentionalActionDeletions(parsed)
      && personalHistoryCount(backup) > 0;
    if ((!parsedIsValid || shouldRecoverEmptyState) && backupIsValid) {
      parsed = backup;
      localStorage.setItem(STORAGE_KEY, backupText);
    }
    if (!parsed || parsed.schemaVersion !== 1 || !validateCatalog(parsed.catalog)) return initialState();
    const fresh = initialState();
    const settings = withoutDesktopNotificationSettings({ ...fresh.settings, ...(parsed.settings ?? {}) });
    Object.assign(settings, restoredLanguage(parsed.settings));
    if ((parsed.settings?.timingPresetVersion ?? 0) < 4) {
      const timing = fresh.catalog.eventTiming;
      settings.selectedVisionId = timing?.selectedVisionId ?? "gravity";
      settings.waitMinutes = timing?.waitMinutes ?? 30;
      settings.activeMinutes = timing?.activeMinutes ?? 30;
      settings.phase = timing?.phase ?? "waiting";
      settings.phaseStartedAt = timing?.phaseStartedAt ?? VISION_CYCLE_WAIT_STARTED_AT;
      settings.lastVoiceAlertPhaseStartedAt = undefined;
      settings.sharedTimingUpdatedAt = timing?.updatedAt;
      settings.timingPresetVersion = 4;
    }
    const previousResetVersion = parsed.settings?.dataResetVersion ?? 0;
    const mustClearPreviousRecords = previousResetVersion < 1;
    const mustClearBoxHistory = previousResetVersion < CURRENT_DATA_RESET_VERSION;
    settings.dataResetVersion = CURRENT_DATA_RESET_VERSION;
    const catalog = parsed.catalog.catalogVersion >= fresh.catalog.catalogVersion ? parsed.catalog : fresh.catalog;
    settings.selectedVisionId = sharedVisionId(catalog, settings.selectedVisionId);
    settings.overlayScale = clampNumber(Number(settings.overlayScale) || 1, .2, 1.5);
    settings.overlayAddonScale = clampNumber(Number(settings.overlayAddonScale) || 1, .2, 1);
    settings.overlayWhaleEnabled = settings.overlayWhaleEnabled !== false;
    settings.overlayWhaleShowTime = settings.overlayWhaleShowTime !== false;
    settings.overlayWhaleCounterScale = clampNumber(Number(settings.overlayWhaleCounterScale) || 1, .2, 1.5);
    settings.overlayWhaleCounterStyle = WHALE_COUNTER_STYLES.has(settings.overlayWhaleCounterStyle) ? settings.overlayWhaleCounterStyle : "digital";
    settings.overlayShape = OVERLAY_SHAPES.has(settings.overlayShape) ? settings.overlayShape : "event";
    settings.overlayCounterStyle = OVERLAY_COUNTER_STYLES.has(settings.overlayCounterStyle) ? settings.overlayCounterStyle : "digital";
    settings.overlayNameMode = OVERLAY_NAME_MODES.has(settings.overlayNameMode) ? settings.overlayNameMode : "spanish";
    settings.overlayCustomName = typeof settings.overlayCustomName === "string" ? settings.overlayCustomName.trim().slice(0, 40) : "";
    settings.pointer = pointerSettings(parsed.settings?.pointer);
    settings.localSyncEnabled = settings.localSyncEnabled === true;
    settings.localSyncLiveEnabled = settings.localSyncLiveEnabled === true;
    settings.localSyncAddress = typeof settings.localSyncAddress === "string" ? settings.localSyncAddress.trim().slice(0, 80) : "";
    settings.localSyncCode = typeof settings.localSyncCode === "string" && /^\d{6}$/.test(settings.localSyncCode) ? settings.localSyncCode : "";
    settings.phoneSyncAddress = typeof settings.phoneSyncAddress === "string" ? settings.phoneSyncAddress.trim().slice(0, 80) : "";
    settings.phoneSyncCode = typeof settings.phoneSyncCode === "string" && /^\d{6}$/.test(settings.phoneSyncCode) ? settings.phoneSyncCode : "";
    settings.transitionDelayMilliseconds = resolveTransitionDelayMilliseconds(parsed.settings, fresh.settings.transitionDelayMilliseconds);
    const characters = characterState(parsed, fresh);
    const deletedActionIds = mustClearPreviousRecords ? [] : sanitizeDeletedIds(parsed.deletedActionIds);
    const deletedActionIdSet = new Set(deletedActionIds);
    const actions = (mustClearPreviousRecords ? [] : Array.isArray(parsed.actions) ? parsed.actions : [])
      .filter((action) => !deletedActionIdSet.has(action.id));
    const boxes = mustClearBoxHistory ? [] : Array.isArray(parsed.boxes) ? parsed.boxes : [];
    const loadedState: PersistedState = {
      ...fresh,
      ...parsed,
      catalog: parsed.catalog,
      actions,
      deletedActionIds,
      activityHistory: (mustClearPreviousRecords ? [] : Array.isArray(parsed.activityHistory) ? sanitizeActivityHistory(parsed.activityHistory) : legacyActivityHistory(actions, boxes, catalog))
        .filter((record) => !deletedActionIdSet.has(record.id)),
      boxes,
      pointRounds: mustClearPreviousRecords ? [] : sanitizePointRounds(parsed.pointRounds),
      pointRoundBoundaries: mustClearPreviousRecords ? {} : sanitizePointRoundBoundaries(parsed.pointRoundBoundaries),
      manualBaselinePoints: mustClearPreviousRecords ? [] : Array.isArray(parsed.manualBaselinePoints)
        ? parsed.manualBaselinePoints.filter((value) => Number.isFinite(value) && value > 0 && value <= 10_000).map(Math.round).slice(0, 500)
        : [],
      shinyMods: mustClearPreviousRecords ? [] : sanitizeShinyMods(parsed.shinyMods, characters.characters),
      modConversionEvents: sanitizeModConversions(parsed.modConversionEvents),
      ...characters,
      settings,
    };
    return applyRemoteCatalog(normalizeAccountProgress(loadedState), catalog);
  } catch {
    return initialState();
  }
}

export function saveState(state: PersistedState) {
  const nextText = JSON.stringify(state);
  try {
    const previousText = localStorage.getItem(STORAGE_KEY);
    const backupText = localStorage.getItem(SAFETY_BACKUP_KEY);
    const previous = previousText ? JSON.parse(previousText) as unknown : null;
    const backup = backupText ? JSON.parse(backupText) as unknown : null;
    const previousCount = personalDurableHistoryCount(previous);
    const nextCount = personalDurableHistoryCount(state);
    const backupCount = personalDurableHistoryCount(backup);
    if (previousText && previousCount > nextCount && previousCount >= backupCount) {
      localStorage.setItem(SAFETY_BACKUP_KEY, previousText);
    } else if ((nextCount > 0 || hasCustomProfiles(state)) && nextCount >= backupCount) {
      localStorage.setItem(SAFETY_BACKUP_KEY, nextText);
    }
  } catch {
    // Un respaldo anterior dañado nunca debe impedir que se guarde el estado actual.
  }
  try {
    localStorage.setItem(STORAGE_KEY, nextText);
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== "QuotaExceededError") throw error;
    const backup = localStorage.getItem(SAFETY_BACKUP_KEY);
    const previous = localStorage.getItem(STORAGE_KEY);
    // A redundant copy must not prevent a large collection from fitting in local storage.
    if (!backup || (backup !== previous && backup !== nextText)) throw error;
    localStorage.removeItem(SAFETY_BACKUP_KEY);
    localStorage.setItem(STORAGE_KEY, nextText);
  }
  window.dispatchEvent(new CustomEvent("caja-fantasma-state", { detail: state }));
}

export function loadOverlayPosition(overlay: PositionedOverlay = "overlay"): OverlayPosition | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(OVERLAY_POSITION_KEYS[overlay]) ?? "null") as Partial<OverlayPosition> | null;
    if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return undefined;
    if (Math.abs(value.x!) > 100_000 || Math.abs(value.y!) > 100_000) return undefined;
    return { x: Math.round(value.x!), y: Math.round(value.y!) };
  } catch {
    return undefined;
  }
}

export function saveOverlayPosition(position: OverlayPosition, overlay: PositionedOverlay = "overlay") {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return;
  localStorage.setItem(OVERLAY_POSITION_KEYS[overlay], JSON.stringify({ x: Math.round(position.x), y: Math.round(position.y) }));
}

export function exportState(state: PersistedState) {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `caja-fantasma-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function importState(text: string): PersistedState {
  const parsed = JSON.parse(text) as Partial<PersistedState>;
  if (parsed.schemaVersion !== 1 || !validateCatalog(parsed.catalog) || !Array.isArray(parsed.actions) || !Array.isArray(parsed.boxes)) {
    throw new Error("El archivo no es un respaldo válido de Caja Fantasma.");
  }
  const fresh = initialState();
  const characters = characterState(parsed, fresh);
  const catalog = parsed.catalog as Catalog;
  const deletedActionIds = sanitizeDeletedIds(parsed.deletedActionIds);
  const deletedActionIdSet = new Set(deletedActionIds);
  const actions = parsed.actions.filter((action) => !deletedActionIdSet.has(action.id));
  return normalizeAccountProgress({
    ...fresh,
    ...parsed,
    actions,
    deletedActionIds,
    activityHistory: (Array.isArray(parsed.activityHistory) ? sanitizeActivityHistory(parsed.activityHistory) : legacyActivityHistory(parsed.actions, parsed.boxes, catalog))
      .filter((record) => !deletedActionIdSet.has(record.id)),
    boxes: parsed.boxes,
    pointRounds: sanitizePointRounds(parsed.pointRounds),
    pointRoundBoundaries: sanitizePointRoundBoundaries(parsed.pointRoundBoundaries),
    manualBaselinePoints: Array.isArray(parsed.manualBaselinePoints)
      ? parsed.manualBaselinePoints.filter((value) => Number.isFinite(value) && value > 0 && value <= 10_000).map(Math.round).slice(0, 500)
      : [],
    shinyMods: sanitizeShinyMods(parsed.shinyMods, characters.characters),
    modConversionEvents: sanitizeModConversions(parsed.modConversionEvents),
    ...characters,
    settings: {
      ...fresh.settings,
      ...withoutDesktopNotificationSettings(parsed.settings ?? {}),
      ...restoredLanguage(parsed.settings),
      selectedVisionId: sharedVisionId(catalog),
      overlayScale: clampNumber(Number(parsed.settings?.overlayScale) || 1, .2, 1.5),
      overlayAddonScale: clampNumber(Number(parsed.settings?.overlayAddonScale) || 1, .2, 1),
      overlayWhaleEnabled: parsed.settings?.overlayWhaleEnabled !== false,
      overlayWhaleShowTime: parsed.settings?.overlayWhaleShowTime !== false,
      overlayWhaleCounterScale: clampNumber(Number(parsed.settings?.overlayWhaleCounterScale) || 1, .2, 1.5),
      overlayWhaleCounterStyle: WHALE_COUNTER_STYLES.has(parsed.settings?.overlayWhaleCounterStyle as WhaleCounterStyle) ? parsed.settings!.overlayWhaleCounterStyle! : "digital",
      overlayShape: OVERLAY_SHAPES.has(parsed.settings?.overlayShape as OverlayShape) ? parsed.settings!.overlayShape! : "event",
      overlayCounterStyle: OVERLAY_COUNTER_STYLES.has(parsed.settings?.overlayCounterStyle as OverlayCounterStyle) ? parsed.settings!.overlayCounterStyle! : "digital",
      overlayNameMode: OVERLAY_NAME_MODES.has(parsed.settings?.overlayNameMode as OverlayNameMode) ? parsed.settings!.overlayNameMode! : "spanish",
      overlayCustomName: typeof parsed.settings?.overlayCustomName === "string" ? parsed.settings.overlayCustomName.trim().slice(0, 40) : "",
      pointer: pointerSettings(parsed.settings?.pointer),
      localSyncEnabled: parsed.settings?.localSyncEnabled === true,
      localSyncLiveEnabled: parsed.settings?.localSyncLiveEnabled === true,
      localSyncAddress: typeof parsed.settings?.localSyncAddress === "string" ? parsed.settings.localSyncAddress.trim().slice(0, 80) : "",
      localSyncCode: typeof parsed.settings?.localSyncCode === "string" && /^\d{6}$/.test(parsed.settings.localSyncCode) ? parsed.settings.localSyncCode : "",
      phoneSyncAddress: typeof parsed.settings?.phoneSyncAddress === "string" ? parsed.settings.phoneSyncAddress.trim().slice(0, 80) : "",
      phoneSyncCode: typeof parsed.settings?.phoneSyncCode === "string" && /^\d{6}$/.test(parsed.settings.phoneSyncCode) ? parsed.settings.phoneSyncCode : "",
      transitionDelayMilliseconds: resolveTransitionDelayMilliseconds(parsed.settings, fresh.settings.transitionDelayMilliseconds),
      dataResetVersion: CURRENT_DATA_RESET_VERSION,
    },
  });
}

type PersonalState = Pick<PersistedState,
  | "actions"
  | "deletedActionIds"
  | "activityHistory"
  | "boxes"
  | "pointRounds"
  | "pointRoundBoundaries"
  | "manualBaselinePoints"
  | "shinyMods"
  | "modConversionEvents"
  | "accounts"
  | "characters"
  | "deletedCharacterIds"
  | "activeCharacterId"
  | "trackingMode"
  | "teamMemberIds"
  | "activeTeamSessionId"
>;

// Keep the main collection readable by existing peers. Those versions ignore the alternate collections.
export type PersonalSyncPayload = PersonalState & { characterMods?: ShinyModRecord[] };

function personalState(state: PersistedState): PersonalState {
  return {
    actions: state.actions,
    deletedActionIds: state.deletedActionIds,
    activityHistory: state.activityHistory,
    boxes: state.boxes,
    pointRounds: state.pointRounds,
    pointRoundBoundaries: state.pointRoundBoundaries,
    manualBaselinePoints: state.manualBaselinePoints,
    shinyMods: state.shinyMods,
    modConversionEvents: state.modConversionEvents,
    accounts: state.accounts,
    characters: state.characters,
    deletedCharacterIds: state.deletedCharacterIds,
    activeCharacterId: state.activeCharacterId,
    trackingMode: state.trackingMode,
    teamMemberIds: state.teamMemberIds,
    activeTeamSessionId: state.activeTeamSessionId,
  };
}

export function personalSyncPayload(state: PersistedState): PersonalSyncPayload {
  const personal = personalState(state);
  const shinyMods: ShinyModRecord[] = [];
  const characterMods: ShinyModRecord[] = [];
  for (const record of personal.shinyMods) {
    const collection = modRecordCharacterId(record) === DEFAULT_CHARACTER_ID ? shinyMods : characterMods;
    collection.push(record);
  }
  return { ...personal, shinyMods, characterMods };
}

export function applyPersonalSyncPayload(current: PersistedState, value: unknown): PersistedState {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("El PC devolvió datos personales inválidos.");
  const { shinyMods, characterMods, ...personal } = { ...personalSyncPayload(current), ...(value as Partial<PersonalSyncPayload>) };
  const accounts = new Map(mergeRecordsById(current.accounts, sanitizeProfiles(personal.accounts), mergeAccountNames).map((account) => [account.id, account]));
  const knownCharacters = new Map(current.characters.map((character) => [character.id, character]));
  const characters = sanitizeProfiles(personal.characters).map((received) => {
    const known = knownCharacters.get(received.id);
    if (received.accountId) return known ? mergeCharacterProfiles(known, { ...received, accountId: received.accountId }) : received;
    if (!known) return received;
    // Older devices may send the same ID without its account. Keep the current grouping.
    const account = accounts.get(known.accountId);
    if (known.id === DEFAULT_CHARACTER_ID && account?.id === accountIdForTrackingId(known.id) && received.name !== DEFAULT_CHARACTER_NAME) {
      accounts.set(account.id, mergeAccountNames(account, { ...account, name: received.name, nameUpdatedAt: undefined }));
    }
    return known;
  });
  const imported = importState(JSON.stringify({
    ...current,
    ...personal,
    accounts: [...accounts.values()],
    characters,
    shinyMods: [...(Array.isArray(characterMods) ? characterMods : []), ...(Array.isArray(shinyMods) ? shinyMods : [])],
    schemaVersion: 1,
    catalog: current.catalog,
    settings: current.settings,
  }));
  return {
    ...current,
    ...personalState(imported),
  };
}

function profileNameIsNewer(existing: AccountProfile, candidate: AccountProfile) {
  return (candidate.nameUpdatedAt ?? "") > (existing.nameUpdatedAt ?? "");
}

function mergeAccountNames(existing: AccountProfile, candidate: AccountProfile) {
  if (!existing.nameUpdatedAt && !candidate.nameUpdatedAt && existing.id === accountIdForTrackingId(DEFAULT_CHARACTER_ID)) {
    return existing.name === DEFAULT_ACCOUNT_NAME ? candidate : existing;
  }
  return profileNameIsNewer(existing, candidate) ? candidate : existing;
}

function mergeCharacterProfiles(existing: CharacterProfile, candidate: CharacterProfile) {
  if (existing.accountId !== candidate.accountId) {
    // A device that never received the grouping may have migrated this ID on its own.
    return existing.accountId === accountIdForTrackingId(existing.id) ? candidate : existing;
  }
  return profileNameIsNewer(existing, candidate) ? candidate : existing;
}

function mergeRecordsById<T extends { id: string }>(current: T[], incoming: T[], merge?: (existing: T, candidate: T) => T) {
  const records = current.map((record) => ({ ...record }));
  const indexes = new Map(records.map((record, index) => [record.id, index]));
  for (const candidate of incoming) {
    const index = indexes.get(candidate.id);
    if (index === undefined) {
      indexes.set(candidate.id, records.length);
      records.push({ ...candidate });
    } else if (merge) {
      records[index] = merge(records[index], candidate);
    }
  }
  return records;
}

function durableRecordIds(value: PersonalSyncPayload) {
  const ids = new Set<string>();
  for (const [field, records] of [
    ["activityHistory", value.activityHistory],
    ["boxes", value.boxes],
    ["pointRounds", value.pointRounds],
  ] as const) {
    records.forEach((record, index) => ids.add(`${field}:${record.id || `index-${index}:${JSON.stringify(record)}`}`));
  }
  return ids;
}

function isSubset(left: ReadonlySet<string>, right: ReadonlySet<string>) {
  for (const value of left) if (!right.has(value)) return false;
  return true;
}

export function mergePersonalSyncPayload(current: PersistedState, value: unknown, preferIncomingOnEqual = false): PersistedState {
  const imported = applyPersonalSyncPayload(current, value);
  const currentPayload = personalState(current);
  const incomingPayload = personalState(imported);
  const currentDurableIds = durableRecordIds(currentPayload);
  const incomingDurableIds = durableRecordIds(incomingPayload);
  const currentContainsIncoming = isSubset(incomingDurableIds, currentDurableIds);
  const incomingContainsCurrent = isSubset(currentDurableIds, incomingDurableIds);
  const currentDominates = currentContainsIncoming && !incomingContainsCurrent;
  const incomingDominates = incomingContainsCurrent && !currentContainsIncoming;
  const useIncomingContext = incomingDominates || (!currentDominates && !incomingDominates && preferIncomingOnEqual);
  const deletedActionIds = sanitizeDeletedIds([
    ...currentPayload.deletedActionIds,
    ...incomingPayload.deletedActionIds,
  ]);
  const deletedActionIdSet = new Set(deletedActionIds);
  const candidateActions = currentDominates
    || (personalHistoryCount(value) === 0 && !hasIntentionalActionDeletions(value))
    ? currentPayload.actions
    : incomingDominates || (currentContainsIncoming && preferIncomingOnEqual)
      ? incomingPayload.actions
      : mergeRecordsById(currentPayload.actions, incomingPayload.actions);
  const boxes = mergeRecordsById(currentPayload.boxes, incomingPayload.boxes, (existing, candidate) => {
    if (!Array.isArray(existing.actionIds) && !Array.isArray(candidate.actionIds)) return existing;
    const existingIds = Array.isArray(existing.actionIds) ? existing.actionIds : [];
    const candidateIds = Array.isArray(candidate.actionIds) ? candidate.actionIds : [];
    return { ...existing, actionIds: [...new Set([...existingIds, ...candidateIds].filter((id) => typeof id === "string"))] };
  });
  const deletedCharacters = new Set(sanitizeDeletedIds([...currentPayload.deletedCharacterIds, ...incomingPayload.deletedCharacterIds]));
  const mergedCharacters = mergeRecordsById(currentPayload.characters, incomingPayload.characters, mergeCharacterProfiles);
  const characters = keepAccountCharacters(mergedCharacters, deletedCharacters);
  const activeCharacterIds = new Set(characters.map((character) => character.id));
  const activeCharacterId = useIncomingContext ? incomingPayload.activeCharacterId : currentPayload.activeCharacterId;
  const actions = candidateActions.filter((action) => !deletedActionIdSet.has(action.id));
  const boundaries = { ...currentPayload.pointRoundBoundaries };
  for (const [key, candidate] of Object.entries(incomingPayload.pointRoundBoundaries)) {
    if (!boundaries[key] || candidate > boundaries[key]) boundaries[key] = candidate;
  }
  const accountIds = new Set(characters.map((character) => character.accountId));
  return normalizeAccountProgress({
    ...current,
    actions,
    deletedActionIds,
    activityHistory: mergeRecordsById(currentPayload.activityHistory, incomingPayload.activityHistory)
      .filter((record) => !deletedActionIdSet.has(record.id)),
    boxes,
    pointRounds: mergeRecordsById(currentPayload.pointRounds, incomingPayload.pointRounds),
    pointRoundBoundaries: boundaries,
    manualBaselinePoints: incomingPayload.manualBaselinePoints.length > currentPayload.manualBaselinePoints.length
      ? incomingPayload.manualBaselinePoints
      : currentPayload.manualBaselinePoints,
    shinyMods: [...currentPayload.shinyMods, ...incomingPayload.shinyMods],
    modConversionEvents: mergeRecordsById(currentPayload.modConversionEvents, incomingPayload.modConversionEvents),
    accounts: mergeRecordsById(currentPayload.accounts, incomingPayload.accounts, mergeAccountNames).filter((account) => accountIds.has(account.id)),
    characters,
    deletedCharacterIds: [...deletedCharacters].filter((id) => !activeCharacterIds.has(id)),
    activeCharacterId: activeCharacterIds.has(activeCharacterId) ? activeCharacterId : characters[0].id,
    trackingMode: useIncomingContext ? incomingPayload.trackingMode : currentPayload.trackingMode,
    teamMemberIds: [...new Set([...currentPayload.teamMemberIds, ...incomingPayload.teamMemberIds])],
    activeTeamSessionId: useIncomingContext ? incomingPayload.activeTeamSessionId : currentPayload.activeTeamSessionId,
  });
}

export function loadPersonalSyncUpdatedAt() {
  const saved = localStorage.getItem(PERSONAL_SYNC_UPDATED_AT_KEY) ?? "";
  if (Number.isFinite(Date.parse(saved))) return saved;
  return PERSONAL_SYNC_INITIAL_DATE;
}

/** Reconcile IDs and deletion markers even when both copies have the same size. */
export function recoverPersonalBackup(current: PersistedState, value: unknown): PersistedState {
  const imported = applyPersonalSyncPayload(current, value);
  // The durable save wins an equal-history tie, including legacy boxes without action IDs.
  const recovered = mergePersonalSyncPayload(current, personalSyncPayload(imported), true);
  const deletedIds = new Set(recovered.deletedActionIds);
  const savedRoundIds = new Set(imported.pointRounds.map((record) => record.id));
  return {
    ...recovered,
    // A stale startup may have automatically archived an already-deleted action.
    // Keep manual snapshots, but do not retain automatic rounds made only of deletions.
    pointRounds: recovered.pointRounds.filter((record) => savedRoundIds.has(record.id)
      || record.trigger === "manual"
      || record.actionIds.length === 0
      || !record.actionIds.every((id) => deletedIds.has(id))),
  };
}

export function savePersonalSyncUpdatedAt(updatedAt: string) {
  if (!Number.isFinite(Date.parse(updatedAt))) return;
  localStorage.setItem(PERSONAL_SYNC_UPDATED_AT_KEY, updatedAt);
}
