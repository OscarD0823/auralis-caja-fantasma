import assert from "node:assert/strict";
import catalog from "../catalog/visions.json" with { type: "json" };
import { activitiesByMap, activityMapId, isPrimeWarCrate, PRIME_WAR_CRATES, PRIME_WAR_DIFFICULTIES, primeWarCrateId } from "../src/activityMaps.ts";
import { activityMapName, localizedActivityRecord, primeWarDifficultyName } from "../src/gameNames.ts";
import { activityHistorySummary, activityHistorySummaryForGameDay, characterActivityHistory, gameDayKey, activityRewardPoints, actionsForCharacter, applyRemoteCatalog, buildPointRoundBreakdown, createRewardActions, MAX_REWARD_QUANTITY, readRewardQuantity, REWARD_PHASES, type Activity, type Catalog } from "../src/model.ts";
import { activityRecordFromAction, applyPersonalSyncPayload, initialState, personalSyncPayload } from "../src/storage.ts";

const groups = activitiesByMap(catalog.proActivities as Activity[]);
assert.deepEqual(groups.find((map) => map.id === "general")!.activities.map((activity) => activity.id), ["pro-monolith-boss", "pro-silo"]);
assert.deepEqual(groups.find((map) => map.id === "abyss")!.activities.map((activity) => activity.id), ["calamity-tower", "calamity-owl", "calamity-zone", "sunken-lord"]);
const winter = groups.find((map) => map.id === "winter")!.activities;
assert.deepEqual(winter.map((activity) => activity.id), ["winter-chaosweaver"]);
assert.equal(activityRewardPoints(winter[0]), 1);
const prism = groups.find((map) => map.id === "prism")!.activities;
assert.deepEqual(prism.map((activity) => activity.id), ["prism-crisis-event"]);
assert.equal(activityRewardPoints(prism[0]), 1);
assert.equal(activityMapName("prism", "es"), "Choque con el Prismaverso");
assert.equal(activityMapName("prism", "en"), "Prismverse's Clash");
for (const [id, mapId] of [["manibus-lea", "manibus"], ["sunken-lord", "abyss"]]) {
  const boss = groups.find((map) => map.id === mapId)!.activities.find((activity) => activity.id === id)!;
  assert.equal(boss.phaseCount, 3);
  assert.deepEqual(REWARD_PHASES.map((phase) => activityRewardPoints(boss, phase)), [1, 2, 3]);
  assert.equal(activityRewardPoints(boss), 0, "A phase must be selected.");
  assert.equal(activityRewardPoints({ ...boss, enabled: false }, 3), 0);
}
const manibus = groups.find((map) => map.id === "manibus")!.activities;
assert.ok(!manibus.some((activity) => activity.id === "pro-war"), "The old aggregate counter must be replaced.");
const warCrates = manibus.filter((activity) => isPrimeWarCrate(activity.id));
assert.equal(warCrates.length, 12);
assert.equal(primeWarDifficultyName("nightmare-apocalypse", "es"), "Pesadilla / Apocalipsis");
for (const difficulty of PRIME_WAR_DIFFICULTIES) {
  const crates = PRIME_WAR_CRATES.map((number) => warCrates.find((crate) => crate.id === primeWarCrateId(difficulty, number))!);
  assert.deepEqual(crates.map((crate) => activityRewardPoints(crate)), [1, 1, 1]);
  assert.ok(crates.every((crate) => !crate.phaseCount), "Box numbers must not be treated as cumulative boss phases.");
}
assert.equal(groups.flatMap((map) => map.activities).length, catalog.proActivities.length);
assert.equal(new Set(groups.flatMap((map) => map.activities.map((activity) => activity.id))).size, catalog.proActivities.length, "Every reward must have exactly one counter.");
for (const id of ["manibus-event", "manibus-war", "dream-manibus-nightmare"]) {
  const activity = catalog.proActivities.find((activity) => activity.id === id)!;
  assert.equal(activity.points, 1);
  assert.equal(activity.enabled, true);
}
assert.equal(groups.find((map) => map.id === "dream")!.activities.length, 6);
// Catalogs already saved by older clients have no map metadata.
for (const activity of catalog.proActivities) {
  const { mapId: _mapId, ...legacy } = activity;
  assert.equal(activityMapId(legacy), activityMapId(activity));
}
const custom: Activity = { id: "custom-reward", name: "Nueva recompensa", points: 1, enabled: true };
assert.equal(activityMapId(custom), "general", "Unclassified rewards must remain reachable.");
assert.equal(activityMapId({ ...custom, mapId: "abyss" }), "abyss", "An editor-selected map must be honored.");
assert.equal(activityMapId({ ...custom, mapId: "future-map" as Activity["mapId"] }), "general");

const previous = initialState();
previous.catalog = structuredClone(catalog) as Catalog;
previous.catalog.catalogVersion--;
previous.catalog.proActivities = previous.catalog.proActivities.filter((activity) => !isPrimeWarCrate(activity.id) && activity.id !== "prism-crisis-event");
previous.catalog.proActivities.push({ id: "pro-war", name: "Guerra Pro", points: 2, enabled: true, mapId: "manibus" });
previous.actions = [{ id: "old-war", activityId: "pro-war", activityName: "Guerra Pro", points: 2, occurredAt: "2026-10-27T12:00:00.000Z" }];
previous.activityHistory = previous.actions.map((action) => ({ ...action, count: 1 }));
const personalFields = ["actions", "activityHistory", "boxes", "pointRounds", "shinyMods", "characters"] as const;
const updated = applyRemoteCatalog(previous, catalog as Catalog);
for (const field of personalFields) assert.strictEqual(updated[field], previous[field], `Grouping must not rewrite ${field}.`);
assert.equal(updated.actions[0].points, 2, "Previously claimed points retain their saved value.");
assert.equal(localizedActivityRecord(updated.actions[0], updated.catalog, "es").activityName, "Guerra Pro");
assert.deepEqual(updated.catalog.eventTiming, previous.catalog.eventTiming, "Map selection must not change the public wheel schedule.");
assert.notEqual(catalog.proActivities.find((activity) => activity.id === "manibus-war")!.id, previous.actions[0].activityId);

const player = { trackingMode: "solo" as const, characterIds: [updated.activeCharacterId] };
const silo = updated.catalog.proActivities.find((activity) => activity.id === "pro-silo")!;
const rewards = createRewardActions(silo, player, { count: 100 });
for (const [input, result] of [[undefined, undefined], ["", undefined], ["  ", undefined], ["0", 0], [" 100 ", 100], ["-1", null], ["1e2", null], ["0.5", null], ["1001", null]] as const) {
  assert.equal(readRewardQuantity(input), result);
}
assert.equal(rewards.length, 100);
assert.equal(new Set(rewards.map((reward) => reward.id)).size, 100);
assert(rewards[0].batchId && rewards.every((reward) => reward.batchId === rewards[0].batchId));
assert.equal(createRewardActions(silo, player)[0].batchId, undefined);
for (const count of [0, -1, 1.5, NaN, Infinity, MAX_REWARD_QUANTITY + 1]) {
  assert.deepEqual(createRewardActions(silo, player, { count }), []);
}
const lea = updated.catalog.proActivities.find((activity) => activity.id === "manibus-lea")!;
assert.deepEqual(createRewardActions(lea, player, { count: 4 }), []);
const team = { trackingMode: "team" as const, teamSessionId: "qa-team", characterIds: [...player.characterIds, "alt"] };
const phases = createRewardActions(lea, team, { count: 4, phase: 3 });
assert.equal(actionsForCharacter(phases, "alt").reduce((sum, action) => sum + action.points, 0), 12);
assert.equal(buildPointRoundBreakdown(phases)[0].count, 4);
const stateWithBatch = { ...updated, actions: rewards, activityHistory: rewards.map(activityRecordFromAction) };
const restored = applyPersonalSyncPayload(initialState(), personalSyncPayload(stateWithBatch));
assert.equal(restored.actions.length, 100);
assert.equal(restored.actions[0].batchId, rewards[0].batchId);
assert.equal(activityHistorySummary(restored.activityHistory).totalPoints, 100);
assert.equal(activityHistorySummary(restored.activityHistory).totalCount, 100);
console.log("Mapas y cantidades OK: puntos por recompensa, fases, equipo, historial y respaldo.");

// The full log keeps ownerless rewards visible after the crate attempt is cleared.
const previousGameDay = "2026-12-16T12:59:59.000Z";
const newGameDay = "2026-12-16T13:00:00.000Z";
const historyBase = { activityId: "fixture", activityName: "Fixture", count: 1 };
const migrationHistory = [
  { ...historyBase, id: "closed-legacy", points: 3, occurredAt: previousGameDay },
  { ...historyBase, id: "open-legacy", points: 2, occurredAt: previousGameDay },
  { ...historyBase, id: "sibling-reward", pointCharacterId: "sibling", points: 1, occurredAt: newGameDay },
];
const beforeClose = characterActivityHistory(migrationHistory, "main", new Set(["open-legacy"]));
const afterClose = characterActivityHistory(migrationHistory, "main", new Set());
assert.equal(activityHistorySummary(beforeClose).totalPoints, 2);
assert.equal(activityHistorySummary(afterClose).totalPoints, 0);
assert.equal(activityHistorySummary(characterActivityHistory(migrationHistory, "sibling", new Set())).totalPoints, 1);
assert.equal(activityHistorySummary(migrationHistory).totalPoints, 6);
assert.equal(activityHistorySummary(migrationHistory).totalCount, 3);
const originalTz = process.env.TZ;
try {
  for (const zone of ["America/Bogota", "UTC", "Europe/Madrid"]) {
    process.env.TZ = zone;
    const before = activityHistorySummaryForGameDay(migrationHistory, gameDayKey(previousGameDay));
    const after = activityHistorySummaryForGameDay(migrationHistory, gameDayKey(newGameDay));
    assert.deepEqual([before.today.date, before.today.points], ["2026-12-15", 5], zone);
    assert.deepEqual([after.today.date, after.today.points], ["2026-12-16", 1], zone);
  }
} finally {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
}
