import assert from "node:assert/strict";
import catalogData from "../catalog/visions.json" with { type: "json" };
import { activityRewardPoints, applyRemoteCatalog, applyScheduledVision, computeCountdownTransition, computeCycle, echoWarPortalStatus, overlayVisionName, sharedVisionId, upcomingVision, validateCatalog, visionSeasonChange, type Catalog } from "../src/model.ts";
import { initialState, loadState, personalSyncPayload, STORAGE_KEY } from "../src/storage.ts";
import { voiceSchedule } from "../src/voice.ts";
import { RESONANCE_HELP_UPDATE, visionHelpAt } from "../src/visionHelp.ts";

const catalog = catalogData as Catalog;
const resonance = catalog.visions.find(vision => vision.id === "resonance")!;
const changeAt = Date.parse("2026-11-18T23:00:00.000Z");
const observedAt = Date.parse("2026-11-19T00:35:57.734Z");
const oldNormalStart = "2026-11-19T00:15:05.500Z";
const minute = 60_000;
const opening = Date.parse("2026-12-03T03:30:05.500Z");
const closing = opening + 30 * minute;
const previousCatalog = structuredClone(catalog);
previousCatalog.catalogVersion = 62;
previousCatalog.eventTiming = {
  ...catalog.eventTiming!,
  selectedVisionId: "gravity",
  phaseStartedAt: "2026-10-05T02:22:26.240Z",
  updatedAt: "2026-10-05T02:23:26.240Z",
};
previousCatalog.visions.find(vision => vision.id === "resonance")!.cycleConfirmed = false;
assert(validateCatalog(catalog));
assert.equal(sharedVisionId(catalog, "gravity", changeAt - 1), "gravity");
assert.equal(sharedVisionId(catalog, "gravity", changeAt), "resonance");
assert.equal(sharedVisionId(catalog, "gravity", changeAt + 30 * 86_400_000), "resonance");
assert.equal(upcomingVision(catalog, changeAt - 1)?.id, "resonance");
assert.equal(upcomingVision(catalog, changeAt), undefined);
const ending = visionSeasonChange(catalog, changeAt - 3 * 86_400_000)!;
assert.equal(ending.current.id, "gravity");
assert.equal(ending.next.id, "resonance");
assert.equal(ending.next.transitionReason, "maintenance-start");
assert.equal(ending.remainingMs, 3 * 86_400_000);
assert.equal(ending.endingSoon, true);
assert.equal(ending.urgent, false);
assert.equal(visionSeasonChange(catalog, changeAt - 86_400_000)?.urgent, true);
assert.equal(visionSeasonChange(catalog, changeAt), undefined, "El aviso de cierre termina al comenzar el mantenimiento.");
const state = initialState();
state.catalog = previousCatalog;
state.settings.selectedVisionId = "gravity";
state.settings.lastVoiceAlertPhaseStartedAt = "2026-11-18T22:50:00Z";
state.actions = [{ id: "kept", activityId: "gravity-whale", activityName: "Ballena", points: 1, occurredAt: "2026-11-15T12:00:00Z" }];
state.activityHistory = [{ ...state.actions[0], count: 1 }];
state.boxes = [{ id: "box", occurredAt: "2026-11-14T12:00:00Z", points: 994, claims: 500, breakdown: [] }];
state.shinyMods = [{ id: "goal", characterId: state.activeCharacterId, catalogId: "new-shiny-19505234-2410234", modName: "Hora punta", variant: "Estrella Descendente", groupName: "Zapatos", attempts: 37, isShiny: true, createdAt: "2026-11-10T12:00:00Z", obtainedAt: "2026-11-14T12:00:00Z" }];
assert.strictEqual(applyScheduledVision(state, changeAt - 1), state);
const changed = applyScheduledVision(state, changeAt);
assert.equal(changed.settings.selectedVisionId, "resonance");
assert.equal(changed.settings.lastVoiceAlertPhaseStartedAt, undefined);
assert.deepEqual(personalSyncPayload(changed), personalSyncPayload(state), "La transición no puede borrar o reescribir progreso.");
assert.strictEqual(applyScheduledVision(changed, changeAt + 1), changed, "La transición debe ser idempotente.");
assert.equal(applyScheduledVision(JSON.parse(JSON.stringify(state)), changeAt + 10 * 86_400_000).settings.selectedVisionId, "resonance", "Una instalación sin conexión debe cambiar al reabrir después de la fecha.");
const oldResonanceCatalog = structuredClone(catalog);
oldResonanceCatalog.catalogVersion = 67;
oldResonanceCatalog.eventTiming = {
  ...catalog.eventTiming!,
  phaseStartedAt: oldNormalStart,
  updatedAt: "2026-11-19T00:31:29.914Z",
};
const oldResonance = applyRemoteCatalog(state, oldResonanceCatalog, observedAt);
const measuredCycle = computeCycle(oldResonance.settings, observedAt);
assert.equal(measuredCycle.phase, "active");
assert.equal(Math.ceil(measuredCycle.remainingMs / 1000), 9 * 60 + 8, "La referencia anterior conserva la lectura original del juego.");
const updated = applyRemoteCatalog(oldResonance, catalog, opening);
assert.equal(updated.settings.selectedVisionId, "resonance");
assert.deepEqual(personalSyncPayload(updated), personalSyncPayload(state));
const offline = initialState().settings;
assert.equal(offline.phaseStartedAt, updated.settings.phaseStartedAt, "Una instalación nueva usa la referencia incluida aunque arranque sin conexión.");
assert.equal(Date.parse(offline.phaseStartedAt), Date.parse(oldNormalStart) + 15 * minute, "El ancla es la última apertura sincronizada del portal.");
assert.equal(offline.activeMinutes, 30);
assert.equal(offline.waitMinutes, 30);
for (const [at, phase, remainingMs] of [
  [opening - 1, "waiting", 1],
  [opening, "active", 30 * minute],
  [closing - 1, "active", 1],
  [closing, "waiting", 30 * minute],
  [opening + 60 * minute, "active", 30 * minute],
] as const) {
  const cycle = computeCycle(offline, at);
  assert.equal(cycle.phase, phase);
  assert.equal(cycle.remainingMs, remainingMs);
  assert.equal(computeCountdownTransition(offline, at).active, false);
}
assert.equal(overlayVisionName(resonance, "spanish"), "Guerra del Eco");
assert.equal(overlayVisionName(resonance, "english"), "Echo War");
assert.equal(echoWarPortalStatus("waiting", false), "Abre en");
assert.equal(echoWarPortalStatus("active", true), "Closes in");
const savedStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
try {
  const savedState = { ...oldResonance, settings: { ...oldResonance.settings, sharedTimingUpdatedAt: "2030-01-01T00:00:00.000Z" } };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key: string) => key === STORAGE_KEY ? JSON.stringify(savedState) : null },
  });
  const restored = loadState();
  assert.equal(restored.catalog.catalogVersion, catalog.catalogVersion);
  assert.equal(restored.settings.phaseStartedAt, offline.phaseStartedAt);
  assert.deepEqual(JSON.parse(JSON.stringify(personalSyncPayload(restored))), JSON.parse(JSON.stringify(personalSyncPayload(state))));
} finally {
  if (savedStorage) Object.defineProperty(globalThis, "localStorage", savedStorage);
  else Reflect.deleteProperty(globalThis, "localStorage");
}
const corrected = structuredClone(catalog);
corrected.eventTiming = { ...corrected.eventTiming!, updatedAt: "2026-11-19T01:00:00Z", selectedVisionId: "gravity" };
assert.equal(sharedVisionId(corrected, "gravity", changeAt + 86_400_000), "gravity", "Una corrección publicada después puede reemplazar la programación.");
const noTiming = structuredClone(catalog);
delete noTiming.eventTiming;
assert.equal(sharedVisionId(noTiming, "gravity", changeAt), "resonance");
assert.equal(voiceSchedule(state.settings, changeAt - minute, previousCatalog).expiresAt, changeAt);
assert.equal(voiceSchedule(state.settings, changeAt, previousCatalog).enabled, false, "No debe quedar un aviso de Gravedad al rotar a una rueda sin horario publicado.");
assert.equal(voiceSchedule({ ...state.settings, voiceNotificationsEnabled: true, phase: "waiting", phaseStartedAt: new Date(changeAt - 25 * minute).toISOString(), waitMinutes: 30 }, changeAt - 1, previousCatalog).enabled, false, "Tampoco debe anunciar antes del cambio un evento de Gravedad que empezaría después.");
const voiceSettings = { ...updated.settings, voiceNotificationsEnabled: true, uiLanguage: "es" as const };
const newVoice = voiceSchedule(voiceSettings, closing, catalog);
assert.equal(newVoice.enabled, true);
assert.equal(newVoice.nextStartAt, opening + 60 * minute);
assert.equal(newVoice.repeatMs, 60 * minute);
assert.equal(newVoice.singularMessage, "Atención. La Guerra del Eco comienza en 1 minuto.");
assert.equal(voiceSchedule(voiceSettings, opening - minute, catalog).nextStartAt, opening);
assert.equal(voiceSchedule(voiceSettings, opening, catalog).nextStartAt, opening + 60 * minute);
assert.equal(resonance.cycleConfirmed, true);
const helpAt = Date.parse("2026-12-02T23:00:00.000Z");
assert.strictEqual(visionHelpAt(resonance, helpAt - 1).information, resonance.information);
assert.equal(visionHelpAt(resonance, helpAt - 1).updateDisplayed, false);
assert.strictEqual(visionHelpAt(resonance, helpAt - 1).update, RESONANCE_HELP_UPDATE);
assert.strictEqual(visionHelpAt(resonance, helpAt).information, RESONANCE_HELP_UPDATE);
assert.equal(visionHelpAt(resonance, helpAt).updateDisplayed, true);
assert.strictEqual(visionHelpAt(resonance, helpAt + 86_400_000).information, RESONANCE_HELP_UPDATE);
assert.equal(visionHelpAt(catalog.visions.find(vision => vision.id === "gravity")!, helpAt).update, undefined);
assert.equal(sharedVisionId(catalog, "gravity", helpAt), "resonance", "Actualizar la ayuda no cambia la Rueda ni su referencia horaria.");
assert.deepEqual(resonance.activities.map(activity => [activity.id, activityRewardPoints(activity)]), [
  ["echo-war-basic", 1],
  ["echo-war-hard", 1],
  ["movement-delight", 1],
  ["movement-wrath", 1],
  ["movement-lament", 1],
  ["movement-terror", 1],
]);
for (const startsAt of ["malformed", "2026-11-18T23:00:00"]) {
  const bad = structuredClone(catalog);
  bad.visions.at(-1)!.startsAt = startsAt;
  assert.equal(validateCatalog(bad), false, "La fecha debe contener una zona horaria explícita.");
}
console.log("Rueda: migración de Resonancia, apertura y cierre del Eco, avisos, carga sin conexión y puntos conservados.");
