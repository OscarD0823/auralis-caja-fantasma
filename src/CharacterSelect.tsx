import { UserRound } from "lucide-react";
import type { CharacterProfile } from "./model";

export default function CharacterSelect({ characters, value, label, onSelect }: {
  characters: readonly CharacterProfile[];
  value: string;
  label: string;
  onSelect: (id: string) => void;
}) {
  return (
    <label className="character-select">
      <span><UserRound size={15} aria-hidden="true" />{label}</span>
      <select value={value} onChange={(event) => onSelect(event.target.value)}>
        {characters.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}
