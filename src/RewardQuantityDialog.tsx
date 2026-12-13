import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { activitiesByMap, isPrimeWarCrate } from "./activityMaps";
import { activityMapName, activityName, activityPhaseNames } from "./gameNames";
import { translate, type UiLanguage } from "./i18n";
import { activityRewardPoints, MAX_REWARD_QUANTITY, REWARD_PHASES, validRewardQuantity, type Activity, type RewardPhase, type Vision } from "./model";
import useDialogFocus from "./useDialogFocus";

type Props = {
  activities: Activity[];
  vision?: Vision;
  language: UiLanguage;
  destination: string;
  onClose: () => void;
  onAdd: (activity: Activity, vision: Vision | undefined, phase: RewardPhase | undefined, count: number) => void;
};

export default function RewardQuantityDialog({ activities, vision, language, destination, onClose, onAdd }: Props) {
  const tx = (es: string, en: string) => translate(language, es, en);
  const dialog = useRef<HTMLElement>(null);
  const activityPicker = useRef<HTMLSelectElement>(null);
  const [activityKey, setActivityKey] = useState("");
  const [phase, setPhase] = useState<RewardPhase>();
  const [quantity, setQuantity] = useState("");
  useDialogFocus(dialog, onClose);
  useEffect(() => { activityPicker.current?.focus(); }, []);

  const groups: { id: string; label: string; activities: Activity[]; vision?: Vision }[] = activitiesByMap(activities).map((map) => ({
    id: map.id, label: activityMapName(map.id, language), activities: map.activities,
  }));
  if (vision?.enabled) groups.push({ id: "vision", label: tx(vision.name, vision.englishName ?? vision.name), activities: vision.activities, vision });
  const hasWarCrates = activities.some((activity) => isPrimeWarCrate(activity.id));
  const optionsByGroup = groups.map((group) => ({
    ...group,
    options: group.activities.filter((activity) => activity.enabled && activity.points > 0 && !(activity.id === "pro-war" && hasWarCrates))
      .map((activity) => ({ key: `${group.id}:${activity.id}`, activity, vision: group.vision })),
  })).filter((group) => group.options.length > 0);
  const selected = optionsByGroup.flatMap((group) => group.options).find((option) => option.key === activityKey);
  const count = Number(quantity);
  const validQuantity = validRewardQuantity(count);
  const pointsEach = selected ? activityRewardPoints(selected.activity, phase) : 0;
  const phaseNames = selected ? activityPhaseNames(selected.activity, activities, language) : undefined;
  const total = validQuantity ? pointsEach * count : 0;
  const pointLabel = (points: number) => `${points} ${points === 1 ? tx("punto", "point") : tx("puntos", "points")}`;

  return <div className="experience-overlay">
    <section className="reward-quantity-dialog" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="reward-quantity-title">
      <button type="button" className="experience-close" onClick={onClose} aria-label={tx("Cerrar", "Close")}><X size={20} /></button>
      <h2 id="reward-quantity-title">{tx("Registrar cantidad", "Log a quantity")}</h2>
      <p className="reward-quantity-destination">{destination}</p>
      <form className="reward-quantity-form" onSubmit={(event) => {
        event.preventDefault();
        if (selected && total > 0) onAdd(selected.activity, selected.vision, phase, count);
      }}>
        <label>{tx("Actividad", "Activity")}
          <select ref={activityPicker} value={activityKey} onChange={(event) => { setActivityKey(event.target.value); setPhase(undefined); }} required>
            <option value="" disabled>{tx("Elige una actividad", "Choose an activity")}</option>
            {optionsByGroup.map((group) => <optgroup key={group.id} label={group.label}>
              {group.options.map((option) => <option key={option.key} value={option.key}>{activityName(option.activity, language)}</option>)}
            </optgroup>)}
          </select>
        </label>
        {selected?.activity.phaseCount && <label>{tx("Fase más alta alcanzada", "Highest phase reached")}
          <select value={phase ?? ""} onChange={(event) => setPhase(REWARD_PHASES.find((value) => value === Number(event.target.value)))} required>
            <option value="" disabled>{tx("Elige una fase", "Choose a phase")}</option>
            {REWARD_PHASES.map((value) => <option key={value} value={value}>{tx("Fase", "Phase")} {value}{phaseNames?.[value - 1] ? ` · ${phaseNames[value - 1]}` : ""}</option>)}
          </select>
        </label>}
        <label>{tx("Cantidad de recompensas", "Number of rewards")}
          <input type="number" min={1} max={MAX_REWARD_QUANTITY} step={1} inputMode="numeric" placeholder="100" value={quantity} onChange={(event) => setQuantity(event.target.value)} required
            aria-invalid={quantity !== "" && !validQuantity} aria-describedby={quantity && !validQuantity ? "reward-quantity-error" : undefined} />
        </label>
        {quantity !== "" && !validQuantity && <small id="reward-quantity-error" role="alert">{tx(`Escribe un número entero entre 1 y ${MAX_REWARD_QUANTITY}.`, `Enter a whole number from 1 to ${MAX_REWARD_QUANTITY}.`)}</small>}
        <output className="reward-quantity-total" aria-live="polite">
          <span>{total > 0 ? `${count} × ${pointLabel(pointsEach)}` : tx("Puntos a sumar", "Points to add")}</span>
          <strong>{total > 0 ? `+${pointLabel(total)}` : "—"}</strong>
        </output>
        <div className="experience-actions reward-quantity-actions">
          <button type="button" className="secondary" onClick={onClose}>{tx("Cancelar", "Cancel")}</button>
          <button type="submit" className="primary" disabled={total <= 0}><Plus size={16} />{tx("Sumar puntos", "Add points")}</button>
        </div>
      </form>
    </section>
  </div>;
}
