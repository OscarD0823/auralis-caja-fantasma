import { UserRound } from "lucide-react";
import type { UiLanguage } from "./i18n";
import type { CharacterProfile } from "./model";

export type CharacterSelectorProps = {
  characters: readonly CharacterProfile[];
  characterId: string;
  language: UiLanguage;
  onSelectCharacter: (id: string) => void;
};

export default function CharacterSelector({ characters, characterId, language, onSelectCharacter }: CharacterSelectorProps) {
  return <label className="character-selector">
    <span><UserRound size={15} aria-hidden="true" />{language === "es" ? "Personaje activo" : "Active character"}</span>
    <select value={characterId} onChange={(event) => onSelectCharacter(event.target.value)}>
      {characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
    </select>
  </label>;
}
