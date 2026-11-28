import type { Vision } from "./model.ts";

// The maintenance start switches the help. The rules apply upon server reopening.
export const RESONANCE_HELP_UPDATE = {
  maintenanceStartsAt: "2026-12-02T23:00:00.000Z",
  sourceUrl: "https://www.oncehuman.game/news/devBlog/20261127/40781_1321258.html",
  es: [
    "La Guerra del Eco admite hasta cuatro jugadores. Su ventana de entrada dura 30 minutos por ronda. El minuto de apertura del portal en la Rueda está por confirmar en el juego.",
    "Deleite, Ira, Lamento y Terror están disponibles todo el día. Localiza los Movimientos Resonantes en el mapa del juego y activa la Campana del Eco para completar tu partitura.",
    "En Normal recibes una caja de módulos de Ritmo de nivel Maestro. En Difícil recibes una de nivel Pesadilla y avanzas hacia la caja de módulos legendaria garantizada.",
    "Registra 1 punto por cada recompensa reclamada de la Guerra del Eco o de los Movimientos Resonantes.",
    "El Polvo disonante abre cajas de resonancia que entregan Ritmo divino para canjear en la tienda. La Rueda incluye mundos visionales de Islas del Abismo y excluye Manibus Novato.",
  ],
  en: [
    "Up to four players can enter The Echo War. The entry window lasts 30 minutes per round. The portal's opening minute within the Wheel still needs to be checked in-game.",
    "Delight, Wrath, Lament, and Terror are available all day. Find Resonant Movements on the in-game map and ring the Echo Bell to complete your score.",
    "Basic awards one Master-tier Rhythm mod crate. Hard awards one Nightmare-tier Rhythm mod crate and counts toward the Legendary mod crate guarantee.",
    "Record 1 point per claimed reward from The Echo War or Resonant Movements.",
    "Use Dissonant Dust to open Resonance Boxes and earn Divine Rhythm for the shop. The Wheel includes Vision worlds in Isles of Abyss and excludes Manibus Novice.",
  ],
};

export function visionHelpAt(vision: Vision, now: number) {
  const update = vision.id === "resonance" ? RESONANCE_HELP_UPDATE : undefined;
  const updateDisplayed = update !== undefined && now >= Date.parse(update.maintenanceStartsAt);
  return { information: updateDisplayed ? update : vision.information, update, updateDisplayed };
}
