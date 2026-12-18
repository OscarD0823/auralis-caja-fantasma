import type { ModConversionEvent, ModConversionStep } from "./model.ts";

export const GUARANTEED_MOD_CONVERSION = 6;
export const MAX_CONVERSION_FAILURES = GUARANTEED_MOD_CONVERSION - 1;

export function clampConversionFailures(value: number) {
  return Math.max(0, Math.min(MAX_CONVERSION_FAILURES, Math.floor(value)));
}

export function modConversionProgress(events: readonly ModConversionEvent[]) {
  const ordered = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
  const failures = new Map<string, string>();
  let previousFailures = 0;
  for (const event of ordered) {
    switch (event.kind) {
      case "failure":
        failures.set(event.id, event.modId);
        break;
      case "undo":
        failures.delete(event.failureId);
        break;
      case "adjust":
      case "shiny":
        failures.clear();
        previousFailures = event.kind === "adjust" ? event.failures : 0;
        break;
    }
  }
  return {
    count: clampConversionFailures(previousFailures + failures.size),
    latestFailures: [...failures].reverse().map(([id, modId]) => ({ id, modId })),
  };
}

export function appendModConversion(events: ModConversionEvent[], step: ModConversionStep, id: string, accountId: string, now: number): ModConversionEvent[] {
  const nextTime = events.reduce((time, event) => Math.max(time, Date.parse(event.occurredAt) + 1), now);
  return [...events, { ...step, id, accountId, occurredAt: new Date(nextTime).toISOString() }];
}

export function sanitizeModConversions(value: unknown): ModConversionEvent[] {
  if (!Array.isArray(value)) return [];
  const events = new Map<string, ModConversionEvent>();
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const event = item as Partial<ModConversionEvent>;
    const time = typeof event.occurredAt === "string" ? Date.parse(event.occurredAt) : NaN;
    if (typeof event.id !== "string" || !event.id || typeof event.accountId !== "string" || !event.accountId || !Number.isFinite(time)) continue;
    const base = { id: event.id, accountId: event.accountId, occurredAt: new Date(time).toISOString() };
    if (event.kind === "failure" && typeof event.modId === "string" && event.modId) {
      events.set(base.id, { ...base, kind: "failure", modId: event.modId });
    } else if (event.kind === "undo" && typeof event.failureId === "string" && event.failureId) {
      events.set(base.id, { ...base, kind: "undo", failureId: event.failureId });
    } else if (event.kind === "adjust" && typeof event.failures === "number" && Number.isFinite(event.failures)) {
      events.set(base.id, { ...base, kind: "adjust", failures: clampConversionFailures(event.failures) });
    } else if (event.kind === "shiny") {
      events.set(base.id, { ...base, kind: "shiny" });
    }
  }
  return [...events.values()];
}
