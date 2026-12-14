import { UserRound, Users } from "lucide-react";
import { translate, type UiLanguage } from "./i18n";
import type { AccountProfile, CharacterProfile } from "./model";

export type CharacterSelectorProps = {
  accounts: readonly AccountProfile[];
  accountId: string;
  characters: readonly CharacterProfile[];
  characterId: string;
  language: UiLanguage;
  onSelectAccount: (id: string) => void;
  onSelectCharacter: (id: string) => void;
  onCreateAccount?: () => void;
  onCreateCharacter?: () => void;
  accountOnly?: boolean;
};

export default function CharacterSelector({ accounts, accountId, characters, characterId, language, onSelectAccount, onSelectCharacter, onCreateAccount, onCreateCharacter, accountOnly = false }: CharacterSelectorProps) {
  const spanish = language === "es";
  return <div className="profile-selectors">
    <label className="character-selector">
      <span><Users size={15} aria-hidden="true" />{translate(language, "Cuenta", "Account")}</span>
      <select value={accountId} onChange={(event) => {
        const id = event.currentTarget.value;
        if (id) onSelectAccount(id);
        else onCreateAccount?.();
      }}>
        {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
        {onCreateAccount && <option value="">{spanish ? "Crear cuenta…" : "Add an account…"}</option>}
      </select>
    </label>
    {!accountOnly && <label className="character-selector">
      <span><UserRound size={15} aria-hidden="true" />{translate(language, "Personaje", "Character")}</span>
      <select value={characterId} onChange={(event) => {
        const id = event.currentTarget.value;
        if (id) onSelectCharacter(id);
        else onCreateCharacter?.();
      }}>
        {characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
        {onCreateCharacter && <option value="">{spanish ? "Crear personaje…" : "Add a character…"}</option>}
      </select>
    </label>}
  </div>;
}
