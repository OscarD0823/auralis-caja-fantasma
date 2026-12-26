import { ChevronDown, UserRound, Users } from "lucide-react";
import { type ReactNode } from "react";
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

function ProfileSelect({ label, icon, profiles, value, onSelect, onCreate, createLabel }: {
  label: string;
  icon: ReactNode;
  profiles: readonly { id: string; name: string }[];
  value: string;
  onSelect: (id: string) => void;
  onCreate?: () => void;
  createLabel: string;
}) {
  const name = profiles.find((profile) => profile.id === value)?.name;
  return <label className="character-selector">
    <span>{icon}{label}</span>
    <span className="profile-select-field">
      <span className="profile-select-value" aria-hidden="true"><span>{name}</span><ChevronDown size={15} /></span>
      <select value={value} title={name} onChange={(event) => {
        const id = event.currentTarget.value;
        if (id) onSelect(id);
        else onCreate?.();
      }}>
        {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
        {onCreate && <option value="">{createLabel}</option>}
      </select>
    </span>
  </label>;
}

export default function CharacterSelector({ accounts, accountId, characters, characterId, language, onSelectAccount, onSelectCharacter, onCreateAccount, onCreateCharacter, accountOnly = false }: CharacterSelectorProps) {
  const spanish = language === "es";
  return <div className="profile-selectors">
    <ProfileSelect label={translate(language, "Cuenta", "Account")} icon={<Users size={15} aria-hidden="true" />}
      profiles={accounts} value={accountId} onSelect={onSelectAccount} onCreate={onCreateAccount}
      createLabel={spanish ? "Crear cuenta…" : "Add an account…"} />
    {!accountOnly && <ProfileSelect label={translate(language, "Personaje", "Character")} icon={<UserRound size={15} aria-hidden="true" />}
      profiles={characters} value={characterId} onSelect={onSelectCharacter} onCreate={onCreateCharacter}
      createLabel={spanish ? "Crear personaje…" : "Add a character…"} />}
  </div>;
}
