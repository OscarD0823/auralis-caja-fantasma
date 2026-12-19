import assert from "node:assert/strict";
import { adjustModAttempts, catalogModRecordId, collectionModLevel, mergeModProgress, modLevel, modRecordCharacterId, modsForAccount, updateAccountMods, normalizeModLevel, setModProgress, updateCharacterMods } from "../src/modProgress.ts";
import { appendModConversion, modConversionProgress } from "../src/modConversions.ts";
import { applyPersonalSyncPayload, importState, initialState, mergePersonalSyncPayload, personalDurableHistoryCount, personalSyncPayload, recoverPersonalBackup } from "../src/storage.ts";
import { MOD_PIECES, SHINY_MOD_CATALOG, SHINY_MOD_GROUPS, canonicalModCatalogId, matchesModSearch, modVariantName, normalizeModSearch } from "../src/shinyModsCatalog.ts";
import collectionReference from "../catalog/mod-collection-order.json" with { type: "json" };
import resonanceReference from "../catalog/resonance-mod-variants.json" with { type: "json" };
import { DEFAULT_CHARACTER_ID, actionsForCharacter, actionsForPointCharacter, accountIdForTrackingId, detachCharacterFromActions, type ShinyModRecord } from "../src/model.ts";

const old: ShinyModRecord = { id: "old", catalogId: "new-shiny-19505234-2410234", modName: "Hora punta", groupName: "Zapatos", variant: "Estrella Descendente", attempts: 31, isShiny: false, createdAt: "2026-10-01T10:00:00.000Z" };
const t1 = "2026-11-17T14:00:00.000Z", t2 = "2026-11-17T14:01:00.000Z", t3 = "2026-11-17T14:02:00.000Z";
assert.equal(modLevel(), 0);
assert.equal(modLevel(old), undefined, "No inventar un nivel para un registro antiguo.");
assert.equal(modLevel({ ...old, isShiny: true }), 17);
let record = setModProgress(old, 8, t1);
assert.equal(modLevel(record), 8);
record = setModProgress(record, 9, t2);
assert.equal(modLevel(record), 9);
record = setModProgress(record, 17, t2);
assert.equal(record.isShiny, false);
record = setModProgress(record, "shiny", t2);
assert.equal(record.isShiny, true);
assert.equal(record.level, 17);
assert.equal(record.obtainedAt, t2);
assert.equal(record.attempts, 31);
const corrected = setModProgress(record, 8, t3);
const cleared = setModProgress(record, 0, t3);
for (const [current, stale] of [[corrected, record], [cleared, record], [setModProgress(old, 8, t1), old]] as const) {
  for (const [a, b] of [[current, stale], [stale, current]]) {
    const merged = mergeModProgress(a, b);
    assert.equal(merged.level, current.level);
    assert.equal(merged.isShiny, current.isShiny);
    assert.equal(merged.obtainedAt, current.obtainedAt);
    assert.equal(merged.attempts, 31);
  }
}
assert.equal(mergeModProgress(old, { ...old, isShiny: true }).isShiny, true, "Conservar Brillantes antiguos sin fecha.");
assert.equal(mergeModProgress(setModProgress(old, 8, t1), setModProgress(old, 9, t1)).level, 9);
assert.equal(normalizeModLevel(18), 17);
assert.equal(normalizeModLevel(-5), 0);
assert.equal(normalizeModLevel(NaN), undefined);
assert.equal(normalizeModLevel(Infinity), undefined);

const state = initialState();
state.shinyMods = [old, { ...old, id: "old-shiny", isShiny: true, obtainedAt: t1 }, { ...record, id: "new" }];
const roundTrip = importState(JSON.stringify(state));
assert.deepEqual(JSON.parse(JSON.stringify(roundTrip.shinyMods)), JSON.parse(JSON.stringify(state.shinyMods.map((record) => ({ ...record, characterId: DEFAULT_CHARACTER_ID })))));
const updated = { ...state, shinyMods: [setModProgress(old, 8, t3)] };
const stale = { ...state, shinyMods: [{ ...record, attempts: 40 }] };
for (const [a, b] of [[updated, stale], [stale, updated]]) {
  const result = mergePersonalSyncPayload(a, personalSyncPayload(b));
  assert.equal(result.shinyMods[0].level, 8);
  assert.equal(result.shinyMods[0].isShiny, false);
  assert.equal(result.shinyMods[0].attempts, 40);
}
const extraFailure = adjustModAttempts(record, 1, Date.parse(t2));
const correctedFailures = adjustModAttempts(adjustModAttempts(extraFailure, -1, Date.parse(t2)), -1, Date.parse(t2));
assert.equal(extraFailure.attempts, 32);
assert.equal(correctedFailures.attempts, 30);
assert.equal(correctedFailures.levelUpdatedAt, record.levelUpdatedAt);
for (const olderFailures of [extraFailure, record]) {
  const current = { ...state, shinyMods: [correctedFailures] };
  const previous = { ...state, shinyMods: [olderFailures] };
  for (const [a, b] of [[current, previous], [previous, current]]) {
    const result = mergePersonalSyncPayload(a, personalSyncPayload(b));
    assert.equal(result.shinyMods[0].attempts, 30);
    assert.equal(result.shinyMods[0].attemptsUpdatedAt, correctedFailures.attemptsUpdatedAt);
  }
}
const malformed = importState(JSON.stringify({ ...state, shinyMods: [{ ...old, level: 500, levelUpdatedAt: "invalid" }] }));
assert.equal(malformed.shinyMods[0].level, 17);
assert.equal(malformed.shinyMods[0].levelUpdatedAt, undefined);

const alternate = { id: "character-alternate", name: "Alterno", createdAt: t1 };
const oldBackup = { ...state, characters: [...state.characters, alternate], activeCharacterId: alternate.id, shinyMods: [old] };
const separated = importState(JSON.stringify(oldBackup));
assert.equal(separated.activeCharacterId, alternate.id);
assert.equal(separated.shinyMods[0].characterId, DEFAULT_CHARACTER_ID, "La colección anterior sigue disponible en el personaje principal.");
assert.equal(separated.shinyMods[0].attempts, 31);
const withoutMain = importState(JSON.stringify({ ...oldBackup, characters: [alternate] }));
assert.equal(withoutMain.shinyMods[0].characterId, alternate.id, "Un respaldo que ya no tiene personaje principal conserva su colección en el primer personaje restante.");
assert.equal(importState(JSON.stringify({ ...separated, characters: [alternate] })).shinyMods[0].characterId, DEFAULT_CHARACTER_ID, "Eliminar un personaje no reasigna su colección a otro.");

const sameVariant = canonicalModCatalogId(old.catalogId)!;
const alternateRecord = setModProgress({ ...old, id: catalogModRecordId(alternate.id, sameVariant), catalogId: sameVariant, attempts: 2 }, "shiny", t2);
separated.shinyMods = updateCharacterMods(separated.shinyMods, alternate.id, () => [alternateRecord]);
const own = (id: string) => separated.shinyMods.filter((record) => modRecordCharacterId(record) === id);
assert.equal(own(alternate.id)[0].isShiny, true);
assert.equal(own(alternate.id)[0].attempts, 2);
assert.equal(own(DEFAULT_CHARACTER_ID)[0].isShiny, false);
assert.equal(own(DEFAULT_CHARACTER_ID)[0].attempts, 31);
assert.notEqual(catalogModRecordId(DEFAULT_CHARACTER_ID, sameVariant), alternateRecord.id);

const payload = personalSyncPayload(separated);
assert.equal(payload.shinyMods.length, 1, "El protocolo anterior solo ve la colección principal.");
assert.equal(payload.characterMods?.[0].characterId, alternate.id);
assert.equal(personalDurableHistoryCount(payload), 2);
const { characterMods: _scoped, ...legacyPayload } = payload;
assert.deepEqual(applyPersonalSyncPayload(separated, legacyPayload).shinyMods.map((record) => record.id).sort(), separated.shinyMods.map((record) => record.id).sort());
for (const restored of [recoverPersonalBackup(initialState(), payload), mergePersonalSyncPayload(initialState(), payload), importState(JSON.stringify(separated))]) {
  assert.equal(restored.shinyMods.length, 2);
  assert.equal(restored.shinyMods.find((record) => record.characterId === alternate.id)?.level, 17);
  assert.equal(restored.shinyMods.find((record) => record.characterId === DEFAULT_CHARACTER_ID)?.attempts, 31);
}

const { accounts: _accounts, deletedCharacterIds: _deletedCharacters, ...legacyState } = state;
const legacyRewards = [
  { id: "main-reward", activityId: "silo", activityName: "Silo", points: 6, occurredAt: t1, characterIds: [DEFAULT_CHARACTER_ID] },
  { id: "alt-reward", activityId: "silo", activityName: "Silo", points: 9, occurredAt: t1, characterIds: [alternate.id] },
];
const legacyProfiles = {
  ...legacyState,
  characters: [{ id: DEFAULT_CHARACTER_ID, name: "Astralis", createdAt: t1 }, alternate],
  activeCharacterId: alternate.id,
  teamMemberIds: [DEFAULT_CHARACTER_ID, alternate.id],
  actions: legacyRewards,
  activityHistory: legacyRewards.map((action) => ({ ...action, count: 1 })),
  boxes: [{ id: "past-crate", characterId: alternate.id, occurredAt: t1, points: 27, claims: 27, breakdown: [] }],
  pointRoundBoundaries: { [`solo:${alternate.id}`]: t1 },
  shinyMods: [old, { ...alternateRecord, characterId: alternate.id }],
};
const migrated = importState(JSON.stringify(legacyProfiles));
assert.deepEqual(migrated.accounts.map(({ id, name }) => [id, name]), [
  [accountIdForTrackingId(DEFAULT_CHARACTER_ID), "Astralis"], [accountIdForTrackingId(alternate.id), "Alterno"],
]);
assert.equal(migrated.activeCharacterId, alternate.id);
assert.deepEqual(migrated.teamMemberIds, legacyProfiles.teamMemberIds);
assert.deepEqual(migrated.boxes, legacyProfiles.boxes);
assert.deepEqual(migrated.pointRoundBoundaries, legacyProfiles.pointRoundBoundaries);
assert.equal(migrated.shinyMods.find((item) => item.characterId === alternate.id)?.isShiny, true);
assert.equal(actionsForCharacter(migrated.actions, DEFAULT_CHARACTER_ID)[0].points, 6);
assert.equal(actionsForCharacter(migrated.actions, alternate.id)[0].points, 9);
assert.equal(recoverPersonalBackup(initialState(), legacyProfiles).accounts[0].name, "Astralis");

const otherCharacter = { id: "new-character", name: "Nómada", accountId: migrated.accounts[0].id, createdAt: t2 };
const grouped = { ...migrated, characters: [...migrated.characters, otherCharacter] };
const oldDevice = { ...legacyProfiles, characters: [...legacyProfiles.characters, { ...otherCharacter, accountId: undefined }] };
assert.equal(mergePersonalSyncPayload(grouped, oldDevice, true).characters.find((character) => character.id === otherCharacter.id)?.accountId, otherCharacter.accountId);
const independentlyMigrated = importState(JSON.stringify(oldDevice));
const restoredGrouping = mergePersonalSyncPayload(independentlyMigrated, personalSyncPayload(grouped));
assert.deepEqual(restoredGrouping.accounts, grouped.accounts);
assert.equal(restoredGrouping.characters.find((character) => character.id === otherCharacter.id)?.accountId, otherCharacter.accountId);

const renamed = { ...grouped, accounts: grouped.accounts.map((account, index) => index ? account : { ...account, name: "Astralis II", nameUpdatedAt: t3 }) };
assert.equal(recoverPersonalBackup(renamed, personalSyncPayload(grouped)).accounts[0].name, "Astralis II");
assert.equal(recoverPersonalBackup(grouped, personalSyncPayload(renamed)).accounts[0].name, "Astralis II");
const removed = { ...grouped, characters: migrated.characters, deletedCharacterIds: [otherCharacter.id] };
assert.equal(recoverPersonalBackup(removed, personalSyncPayload(grouped)).characters.length, 2);

const accountProgress = importState(JSON.stringify({
  ...grouped,
  actions: [
    ...grouped.actions,
    { ...legacyRewards[0], id: "legacy-sibling-reward", characterIds: [otherCharacter.id], points: 4 },
    { ...legacyRewards[0], id: "legacy-team-reward", characterIds: [DEFAULT_CHARACTER_ID, otherCharacter.id, alternate.id], trackingMode: "team" },
  ],
  boxes: [...migrated.boxes, { id: "closed-on-sibling", characterId: otherCharacter.id, occurredAt: t3, points: 4, claims: 1, actionIds: ["legacy-sibling-reward"], breakdown: [] }],
  pointRoundBoundaries: { [`solo:${DEFAULT_CHARACTER_ID}`]: t1, [`solo:${otherCharacter.id}`]: t2 },
  teamMemberIds: [DEFAULT_CHARACTER_ID, otherCharacter.id, alternate.id],
}));
assert.equal(accountProgress.actions.some((reward) => reward.id === "legacy-sibling-reward"), false);
assert.equal(accountProgress.boxes.find((box) => box.id === "closed-on-sibling")?.characterId, DEFAULT_CHARACTER_ID);
assert.deepEqual(accountProgress.actions.find((reward) => reward.id === "legacy-team-reward")?.characterIds, [DEFAULT_CHARACTER_ID, alternate.id]);
assert.deepEqual(accountProgress.teamMemberIds, [DEFAULT_CHARACTER_ID, alternate.id]);
assert.deepEqual(accountProgress.pointRoundBoundaries, { [`solo:${DEFAULT_CHARACTER_ID}`]: t2 });
const replacedPrimary = { ...accountProgress, characters: accountProgress.characters.filter((character) => character.id !== DEFAULT_CHARACTER_ID), deletedCharacterIds: [DEFAULT_CHARACTER_ID], activeCharacterId: otherCharacter.id };
for (const restored of [importState(JSON.stringify(replacedPrimary)), recoverPersonalBackup(replacedPrimary, personalSyncPayload(accountProgress))]) {
  assert.equal(restored.accounts.length, 2);
  assert.equal(restored.characters.some((character) => character.id === DEFAULT_CHARACTER_ID), false);
  assert.equal(actionsForCharacter(restored.actions, DEFAULT_CHARACTER_ID).reduce((points, action) => points + action.points, 0), 12);
}

// Characters earn points independently; the existing account ledger still counts every contribution once.
const sharedAccount = grouped.accounts[0];
const primary = grouped.characters.find((item) => item.id === DEFAULT_CHARACTER_ID)!;
const separateRewards = [
  { ...legacyRewards[0], id: "character-a-points", characterIds: [DEFAULT_CHARACTER_ID], pointCharacterId: primary.id, points: 10 },
  { ...legacyRewards[0], id: "character-b-points", characterIds: [DEFAULT_CHARACTER_ID], pointCharacterId: otherCharacter.id, points: 7 },
  { ...legacyRewards[1], id: "separate-account-points", pointCharacterId: alternate.id, points: 4 },
];
const sharedCollectionId = catalogModRecordId(DEFAULT_CHARACTER_ID, sameVariant);
const sharedBackup = importState(JSON.stringify({
  ...grouped, actions: separateRewards, activeCharacterId: otherCharacter.id, boxes: [],
  activityHistory: separateRewards.map((action) => ({ ...action, count: 1 })),
  shinyMods: [
    { ...record, id: sharedCollectionId, catalogId: sameVariant, characterId: primary.id },
    { ...alternateRecord, id: catalogModRecordId(otherCharacter.id, sameVariant), characterId: otherCharacter.id },
    { ...alternateRecord, characterId: alternate.id },
  ],
}));
for (const restored of [sharedBackup, importState(JSON.stringify(sharedBackup)), mergePersonalSyncPayload(initialState(), personalSyncPayload(sharedBackup))]) {
  assert.equal(actionsForPointCharacter(restored.actions, primary).reduce((sum, action) => sum + action.points, 0), 10);
  assert.equal(actionsForPointCharacter(restored.actions, otherCharacter).reduce((sum, action) => sum + action.points, 0), 7);
  assert.equal(actionsForCharacter(restored.actions, DEFAULT_CHARACTER_ID).reduce((sum, action) => sum + action.points, 0), 17);
  assert.equal(actionsForCharacter(restored.actions, alternate.id).reduce((sum, action) => sum + action.points, 0), 4);
  assert.equal(restored.activityHistory.find((entry) => entry.id === "character-b-points")?.pointCharacterId, otherCharacter.id);
  const variantRecords = modsForAccount(restored.shinyMods, sharedAccount.id);
  assert.equal(variantRecords.length, 2);
  assert.equal(variantRecords.reduce((sum, item) => sum + item.attempts, 0), 33);
  assert.equal(collectionModLevel(variantRecords)?.isShiny, true);
  assert.equal(restored.shinyMods.filter((item) => item.characterId === alternate.id).length, 1);
}
const afterSharedBox = detachCharacterFromActions(sharedBackup.actions, DEFAULT_CHARACTER_ID);
assert.equal(actionsForPointCharacter(afterSharedBox, primary).length, 0);
assert.equal(actionsForPointCharacter(afterSharedBox, otherCharacter).length, 0);
assert.equal(actionsForCharacter(afterSharedBox, alternate.id).length, 1);
const afterPersonalCorrection = detachCharacterFromActions(sharedBackup.actions, DEFAULT_CHARACTER_ID, new Set(["character-b-points"]));
assert.equal(actionsForPointCharacter(afterPersonalCorrection, primary).length, 1);
assert.equal(actionsForPointCharacter(afterPersonalCorrection, otherCharacter).length, 0);
assert.equal(sharedAccount.id, otherCharacter.accountId);

// Switch between sibling characters, edit their shared collection, then reopen or sync.
const siblingOnlyId = "legacy-custom-sibling";
const secondVariant = SHINY_MOD_CATALOG.find((item) => item.id !== sameVariant)!;
const siblingOnlyCatalog = {
  ...old, id: catalogModRecordId(otherCharacter.id, secondVariant.id), characterId: otherCharacter.id,
  catalogId: secondVariant.id, modName: secondVariant.baseName, variant: secondVariant.variant,
  groupName: secondVariant.groupName, level: 17, isShiny: false, levelUpdatedAt: t1, attempts: 3,
};
const oldSiblingBackup = { ...grouped, shinyMods: [
  ...sharedBackup.shinyMods,
  siblingOnlyCatalog,
  { ...old, id: siblingOnlyId, catalogId: undefined, characterId: otherCharacter.id, level: 12, attempts: 8 },
] };
let switched = importState(JSON.stringify(oldSiblingBackup));
const selectedMods = (snapshot: typeof switched) => {
  const selected = snapshot.characters.find((character) => character.id === snapshot.activeCharacterId)!;
  return modsForAccount(snapshot.shinyMods, selected.accountId);
};
switched = { ...switched, activeCharacterId: primary.id };
const primaryView = selectedMods(switched);
switched = { ...switched, activeCharacterId: otherCharacter.id };
assert.deepEqual(selectedMods(switched), primaryView, "Both characters must see identical levels, attempts and Shiny flags.");
assert.equal(primaryView.find((item) => item.id === siblingOnlyId)?.level, 12);
const secondId = siblingOnlyCatalog.id;
assert.equal(primaryView.find((item) => item.id === secondId)?.attempts, 3);
const modified = { ...switched, shinyMods: updateAccountMods(switched.shinyMods, otherCharacter.accountId, (records) =>
  records.map((item) => item.id === secondId ? setModProgress(adjustModAttempts(item, 1, Date.parse(t3)), "shiny", t3) : item)) };
const expected = modsForAccount(modified.shinyMods, sharedAccount.id);
assert.equal(expected.find((item) => item.id === secondId)?.attempts, 4);
assert.equal(expected.find((item) => item.id === secondId)?.isShiny, true);
for (const restored of [
  importState(JSON.stringify(modified)),
  recoverPersonalBackup(initialState(), personalSyncPayload(modified)),
  mergePersonalSyncPayload(modified, personalSyncPayload(switched), true),
  mergePersonalSyncPayload(switched, personalSyncPayload(modified)),
  importState(JSON.stringify({ ...modified, characters: modified.characters.filter((item) => item.id !== primary.id), deletedCharacterIds: [primary.id] })),
]) {
  const restoredMods = modsForAccount(restored.shinyMods, sharedAccount.id);
  assert.deepEqual(restoredMods.map((item) => [item.id, item.level, item.attempts, item.isShiny]).sort(), expected.map((item) => [item.id, item.level, item.attempts, item.isShiny]).sort());
  assert.equal(modsForAccount(restored.shinyMods, accountIdForTrackingId(alternate.id)).length, 1);
  assert.equal(restored.trackingMode, "solo", "Legacy Team mode cannot become active.");
}
assert.deepEqual(selectedMods({ ...modified, activeCharacterId: alternate.id }), modsForAccount(modified.shinyMods, accountIdForTrackingId(alternate.id)));
assert.equal(importState(JSON.stringify({ ...modified, trackingMode: "team" })).trackingMode, "solo");

const differentLegacyCopies = [
  { ...record, accountLevel: undefined, levelUpdatedAt: t1 },
  { ...old, level: 8, levelUpdatedAt: t3 },
];
assert.equal(collectionModLevel(differentLegacyCopies)?.isShiny, true);
assert.equal(collectionModLevel([...differentLegacyCopies, setModProgress(old, 8, t3)])?.level, 8);

const conversionStart = Date.parse(t3);
const accountId = sharedAccount.id;
let five: typeof modified.modConversionEvents = [];
for (const [index, modId] of [sharedCollectionId, secondId, sharedCollectionId, secondId, sharedCollectionId].entries()) {
  five = appendModConversion(five, { kind: "failure", modId }, `failure-${index}`, accountId, conversionStart);
}
assert.equal(modConversionProgress(five).count, 5);
const honor = { ...record, id: "honor-copy", catalogId: sameVariant, characterId: DEFAULT_CHARACTER_ID, source: "honor" as const };
const beforeSuccess = { ...modified, shinyMods: [...modified.shinyMods, honor], modConversionEvents: five };
const restoredHonor = recoverPersonalBackup(initialState(), personalSyncPayload(beforeSuccess));
assert.equal(modConversionProgress(restoredHonor.modConversionEvents).count, 5);
assert.equal(restoredHonor.shinyMods.find((item) => item.id === honor.id)?.source, "honor");
const correction = appendModConversion(five, { kind: "undo", failureId: "failure-4" }, "undo-fifth", accountId, conversionStart);
assert.equal(modConversionProgress(correction).count, 4);
const success = appendModConversion(five, { kind: "shiny" }, "sixth", accountId, conversionStart);
const reset = { ...beforeSuccess, modConversionEvents: success };
for (const restored of [
  importState(JSON.stringify(reset)),
  mergePersonalSyncPayload(reset, personalSyncPayload(beforeSuccess)),
  mergePersonalSyncPayload(beforeSuccess, personalSyncPayload(reset), true),
]) {
  assert.equal(modConversionProgress(restored.modConversionEvents).count, 0);
  assert.equal(restored.modConversionEvents.length, 6);
  assert.equal(restored.shinyMods.find((item) => item.id === honor.id)?.isShiny, true);
}
const alternateAccountId = accountIdForTrackingId(alternate.id);
const accountAdjustment: typeof modified.modConversionEvents = [
  { id: "manual", accountId: alternateAccountId, occurredAt: t3, kind: "adjust", failures: 3 },
];
const newFailure = appendModConversion(accountAdjustment, { kind: "failure", modId: secondId }, "another", alternateAccountId, conversionStart);
const combined = mergePersonalSyncPayload(reset, personalSyncPayload({ ...modified, modConversionEvents: newFailure }));
assert.equal(modConversionProgress(combined.modConversionEvents.filter((event) => event.accountId === alternateAccountId)).count, 4);
assert.equal(modConversionProgress(combined.modConversionEvents.filter((event) => event.accountId === accountId)).count, 0);

const twelveCharacters = [...state.characters, ...Array.from({ length: 11 }, (_, index) => ({ id: `character-${index + 1}`, name: `Alterno ${index + 1}`, createdAt: t1 }))];
const fullCollection = twelveCharacters.flatMap((character) => SHINY_MOD_CATALOG.map((item) => ({
  id: catalogModRecordId(character.id, item.id), characterId: character.id, catalogId: item.id,
  modName: item.baseName, englishName: item.baseEnglishName, groupName: item.groupName, variant: item.variant,
  attempts: 9, isShiny: true, level: 17, levelUpdatedAt: t2, createdAt: t1, obtainedAt: t2,
})));
const fullBackup = { ...state, characters: twelveCharacters, shinyMods: fullCollection };
const fullPayload = personalSyncPayload(fullBackup);
assert.equal(new Set(fullCollection.map((record) => record.id)).size, twelveCharacters.length * SHINY_MOD_CATALOG.length);
assert.equal(importState(JSON.stringify(fullBackup)).shinyMods.length, fullCollection.length);
assert.equal(applyPersonalSyncPayload(initialState(), fullPayload).shinyMods.length, fullCollection.length);
assert.ok(Buffer.byteLength(JSON.stringify(fullPayload)) < 8 * 1024 * 1024, "Las colecciones completas caben en el transporte local existente.");

assert.deepEqual(MOD_PIECES.map(piece => piece.es), ["Arma", "Casco", "Superior", "Prenda inferior", "Zapatos", "Guantes", "Máscara"]);
assert.deepEqual(SHINY_MOD_GROUPS.map(group => group.id), Object.keys(collectionReference.groups), "La referencia observada cubre todas las piezas y estilos.");
const oldVariants = SHINY_MOD_CATALOG.filter(item => !item.visionId);
for (const [groupId, families] of Object.entries(collectionReference.groups)) {
  const observed = new Map<string, { baseName: string; scenarioId?: string; variantCount: number }>();
  for (const item of oldVariants.filter(entry => entry.groupId === groupId)) {
    const key = `${item.baseName}:${item.scenarioId ?? ""}`;
    const previous = observed.get(key);
    if (previous) previous.variantCount += 1;
    else observed.set(key, { baseName: item.baseName, ...(item.scenarioId ? { scenarioId: item.scenarioId } : {}), variantCount: 1 });
  }
  assert.deepEqual([...observed.values()], families, `Nombres, orden y variantes contrastados en el juego: ${groupId}`);
}
assert.equal(Object.values(collectionReference.groups).flat().length, collectionReference.counts.modules);
assert.equal(oldVariants.length, collectionReference.counts.variants);
assert.deepEqual(SHINY_MOD_GROUPS.filter(group => group.category === "weapon").map(group => group.id), ["weapon-burn", "weapon-power-surge", "weapon-frost-vortex", "weapon-the-bull-s-eye", "weapon-fortress-warfare", "weapon-unstable-bomber", "weapon-fast-gunner", "weapon-bounce", "weapon-shrapnel"], "Orden de los nueve tipos observado en la colección del juego.");
const burn = SHINY_MOD_CATALOG.filter(item => item.groupId === "weapon-burn");
assert.equal(burn.length, 20, "Quemadura incluye sus cuatro módulos de la colección del juego.");
assert.deepEqual([...new Set(burn.map(item => item.baseName))], ["Quemadura continua", "Brasas", "Bendición ígnea", "Ira ardiente"]);
assert.equal(modVariantName("Violencia"), "Violencia", "La ficha actual del juego usa Violencia, no Violento.");
const weaponAmplifier = SHINY_MOD_CATALOG.filter(item => item.groupId === "armor-guantes" && item.baseName === "Amplificación de arma");
assert.equal(weaponAmplifier.length, 11, "Nombre actual de la fila de guantes verificado en el juego.");
assert.ok(weaponAmplifier.every(item => item.searchAliases?.includes("Amplificador de municiones")), "El nombre anterior sigue siendo un alias de búsqueda.");
assert.ok(weaponAmplifier.every(item => matchesModSearch(item, normalizeModSearch("Amplificador de municiones"))));
assert.deepEqual([...new Set(SHINY_MOD_CATALOG.filter(item => item.groupId === "armor-parte-superior").map(item => item.baseName))], ["Fortificación de curación", "Regreso rápido", "Rejuvenecimiento", "Rescate crítico", "Conflicto frontal", "Líder de guardia", "Ventaja de resistencia", "Escudo duradero", "Inmune a estado", "Escudo ardiente"], "Escudo duradero ocupa la octava fila en la colección del juego.");
assert.deepEqual(new Set(burn.filter(item => item.baseName === "Quemadura continua").map(item => item.variant)), new Set(["Supervivencia", "General", "Violencia", "Energía de aberración", "Quemadura"]));
for (const [base, slot] of [["Precision Load", "armor-pantalones"], ["Turret Enhancement", "armor-guantes"]]) {
  const newMods = SHINY_MOD_CATALOG.filter(item => item.baseEnglishName === base);
  assert.equal(newMods.length, 11);
  assert.ok(newMods.every(item => item.groupId === slot && item.scenarioId === "isles-of-abyss" && !item.isCatalogShiny));
  assert.equal(new Set(newMods.map(item => item.variant)).size, 11);
}
assert.equal(SHINY_MOD_CATALOG.filter(item => item.scenarioId).length, 22);
assert.equal(SHINY_MOD_CATALOG.filter(item => matchesModSearch(item, normalizeModSearch("Precision Load Downstar Deviant Energy"))).length, 1, "La búsqueda reconoce también la variante inglesa del módulo nuevo.");
const rhythm = SHINY_MOD_CATALOG.filter(item => item.visionId === "resonance");
assert.equal(rhythm.length, 40);
assert.deepEqual([...new Set(rhythm.map(item => item.groupId))], ["armor-casco", "armor-parte-superior"]);
assert.ok(rhythm.every(item => !item.isCatalogShiny && !item.legacyShinyIds?.length && !item.scenarioId));
for (const group of resonanceReference.groups) {
  const entries = SHINY_MOD_CATALOG.filter(item => item.groupId === group.id);
  assert.equal(entries.length, group.variantTotal);
  for (const family of new Set(entries.map(item => item.baseName))) {
    const variants = entries.filter(item => item.baseName === family && item.visionId === "resonance");
    assert.deepEqual(variants.map(item => item.variant), ["Ritmo", "Energía de aberración de Ritmo"]);
  }
}
assert.equal(rhythm.filter(item => matchesModSearch(item, normalizeModSearch("Healing Fortification Rhythm Deviant Energy"))).length, 1);
assert.equal(canonicalModCatalogId(old.catalogId), "new-normal-19500542-2400542");
console.log("Colección: progreso, respaldos, orden del juego, módulos acuáticos y 40 variantes de S5 OK.");
