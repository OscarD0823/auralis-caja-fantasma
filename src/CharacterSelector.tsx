import { UserRound } from "lucide-react";
import type { UiLanguage } from "./i18n";
import type { CharacterProfile } from "./model";

export type CharacterSelectorProps = {
  characters: readonly CharacterProfile[];
  characterId: string;
  language: UiLanguage;
  onSelectCharacter: (id: string) => void;
  label?: string;
  onCreateCharacter?: () => void;
};

export default function CharacterSelector({ characters, characterId, language, onSelectCharacter, label, onCreateCharacter }: CharacterSelectorProps) {
  const spanish = language === "es";
  return <label className="character-selector">
    <span><UserRound size={15} aria-hidden="true" />{label ?? (spanish ? "Personaje activo" : "Active character")}</span>
    <select value={characterId} onChange={(event) => {
      const id = event.currentTarget.value;
      if (id) onSelectCharacter(id);
      else onCreateCharacter?.();
    }}>
      {characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
      {onCreateCharacter && <option value="">{spanish ? "Crear otro personaje…" : "Add a character…"}</option>}
    </select>
  </label>;
}
