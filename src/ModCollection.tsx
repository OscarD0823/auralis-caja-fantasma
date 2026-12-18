import { memo, useMemo, useState, type ReactNode } from "react";
import { Gem, Minus, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import type { ModConversionEvent, ModConversionStep, ShinyModRecord } from "./model";
import { accountTrackingId, createId } from "./model";
import type { UiLanguage } from "./i18n";
import type { ShinyModCatalogItem } from "./shinyModsCatalog";
import { adjustModAttempts, catalogModRecordId, collectionModLevel, modLevel, setModProgress, type AccountModCollection } from "./modProgress";
import { appendModConversion, GUARANTEED_MOD_CONVERSION, MAX_CONVERSION_FAILURES, modConversionProgress } from "./modConversions";
import "./modCollection.css";

type CatalogModule = typeof import("./shinyModsCatalog");
type ModCardSelection = number | "converted" | "honor";
type Props = {
  catalog: CatalogModule;
  records: ShinyModRecord[];
  accountId: string;
  conversionEvents: ModConversionEvent[];
  language: UiLanguage;
  profilePicker: ReactNode;
  onChange: (update: (collection: AccountModCollection) => AccountModCollection) => void;
};

function ModCollection({ catalog, records, accountId, conversionEvents, language, profilePicker, onChange }: Props) {
  const en = language !== "es";
  const tx = (es: string, english: string) => en ? english : es;
  const [piece, setPiece] = useState("weapon");
  const [style, setStyle] = useState("weapon-burn");
  const [variant, setVariant] = useState("all");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [custom, setCustom] = useState("");
  const accountKey = accountTrackingId(accountId);
  const conversion = useMemo(() => modConversionProgress(conversionEvents), [conversionEvents]);
  const guaranteedNext = conversion.count === MAX_CONVERSION_FAILURES;
  const { SHINY_MOD_CATALOG: items, SHINY_MOD_GROUPS: groups, canonicalModCatalogId: canonical, normalizeModSearch } = catalog;
  const buckets = useMemo(() => {
    const result = new Map<string, ShinyModRecord[]>();
    for (const record of records) {
      const key = canonical(record.catalogId);
      if (key) result.set(key, [...(result.get(key) ?? []), record]);
    }
    return result;
  }, [records, canonical]);
  const progress = (item: ShinyModCatalogItem) => collectionModLevel(buckets.get(item.id) ?? []);
  const owned = items.filter(item => (modLevel(progress(item)) ?? 0) > 0);
  const shiny = owned.filter(item => progress(item)?.isShiny);
  const ready = owned.filter(item => modLevel(progress(item)) === 17 && !progress(item)?.isShiny);
  const honorCount = records.filter(record => record.isShiny && record.source === "honor").length;
  const normalizedSearch = normalizeModSearch(search);
  const visible = items.filter(item => {
    if (piece !== "all" && (piece === "weapon" ? item.groupId !== style : item.groupId !== piece)) return false;
    if (variant !== "all" && item.variant !== variant) return false;
    if (!catalog.matchesModSearch(item, normalizedSearch)) return false;
    const record = progress(item), level = modLevel(record);
    return status === "all" || (status === "owned" && (level ?? 0) > 0) || (status === "missing" && level === 0)
      || (status === "ready" && level === 17 && !record?.isShiny) || (status === "shiny" && record?.isShiny)
      || (status === "honor" && buckets.get(item.id)?.some(entry => entry.isShiny && entry.source === "honor"))
      || (status === "abyss" && item.scenarioId === "isles-of-abyss")
      || (status === "resonance" && item.visionId === "resonance");
  });
  const rows = new Map<string, { item: ShinyModCatalogItem; variants: ShinyModCatalogItem[] }>();
  for (const item of visible) {
    const key = `${item.groupId}:${item.baseName}:${item.scenarioId ?? ""}`;
    const row = rows.get(key);
    if (row) row.variants.push(item);
    else rows.set(key, { item, variants: [item] });
  }
  const availableVariants = [...new Set(items.filter(item => piece === "all" || (piece === "weapon" ? item.groupId === style : item.groupId === piece)).map(item => item.variant))].sort(catalog.compareModVariants);
  const catalogIds = new Set(items.map(item => item.id));
  const otherRecords = records.filter(record => !record.catalogId || !catalogIds.has(canonical(record.catalogId)!));

  const changeRecords = (update: (records: ShinyModRecord[]) => ShinyModRecord[]) => {
    onChange(collection => ({ ...collection, records: update(collection.records) }));
  };
  const changeConversion = (edit: (records: ShinyModRecord[], progress: ReturnType<typeof modConversionProgress>) => {
    records?: ShinyModRecord[];
    step?: ModConversionStep;
  } | undefined) => {
    const id = createId("conversion");
    const now = Date.now();
    onChange(collection => {
      const change = edit(collection.records, modConversionProgress(collection.conversionEvents));
      if (!change) return collection;
      return {
        records: change.records ?? collection.records,
        conversionEvents: change.step
          ? appendModConversion(collection.conversionEvents, change.step, id, accountId, now)
          : collection.conversionEvents,
      };
    });
  };
  const setLevel = (item: ShinyModCatalogItem, value: ModCardSelection) => {
    const timestamp = Date.now();
    const honorId = value === "honor" ? createId("honor-mod") : undefined;
    const matches = (record: ShinyModRecord) => canonical(record.catalogId) === item.id;
    const update = (current: ShinyModRecord[]) => {
      const matching = current.filter(matches);
      const revision = matching.reduce((next, record) => Math.max(next, (Date.parse(record.levelUpdatedAt ?? "") || 0) + 1), timestamp);
      const updatedAt = new Date(revision).toISOString();
      if (matching.length && value !== "honor") {
        return current.map(record => matches(record) ? setModProgress(record, value === "converted" ? "shiny" : value, updatedAt) : record);
      }
      const record: ShinyModRecord = {
        id: honorId ?? catalogModRecordId(accountKey, item.id), catalogId: item.id,
        modName: item.baseName, englishName: item.baseEnglishName, groupName: item.groupName, variant: item.variant,
        attempts: 0, isShiny: false, createdAt: updatedAt,
        ...(value === "honor" ? { source: "honor" as const } : {}),
      };
      return [setModProgress(record, typeof value === "number" ? value : "shiny", updatedAt), ...current];
    };
    if (value === "converted") changeConversion(current => ({ records: update(current), step: { kind: "shiny" } }));
    else changeRecords(update);
  };
  const setCustomLevel = (id: string, value: ModCardSelection) => {
    const update = (current: ShinyModRecord[]) => current.map(record => record.id === id
      ? setModProgress(value === "honor" ? { ...record, source: "honor" } : record, typeof value === "number" ? value : "shiny")
      : record);
    if (value === "converted") changeConversion(current => ({ records: update(current), step: { kind: "shiny" } }));
    else changeRecords(update);
  };
  const adjustAttempts = (matches: (record: ShinyModRecord) => boolean, amount: -1 | 1) => changeConversion((current, progress) => {
    const matching = current.filter(matches);
    if (amount === 1) {
      const target = collectionModLevel(matching);
      if (!target || target.isShiny || modLevel(target) !== 17 || progress.count >= MAX_CONVERSION_FAILURES) return;
      const updated = adjustModAttempts(target, amount);
      if (updated === target) return;
      return {
        records: current.map(record => record.id === target.id ? updated : record),
        step: { kind: "failure", modId: target.id },
      };
    }
    const candidates = new Map(matching.filter(record => record.attempts > 0).map(record => [record.id, record]));
    const failure = progress.latestFailures.find(entry => candidates.has(entry.modId));
    const target = failure ? candidates.get(failure.modId) : candidates.values().next().value;
    if (!target) return;
    return {
      records: current.map(record => record.id === target.id ? adjustModAttempts(record, amount) : record),
      step: failure ? { kind: "undo", failureId: failure.id } : undefined,
    };
  });
  const changePiece = (value: string) => { setPiece(value); setVariant("all"); };

  return <section className="page mod-collection-page">
    <div className="mod-collection-summary panel">
      {profilePicker}
      <p className="empty-inline">{tx("Colección compartida por todos los personajes de esta cuenta.", "Collection shared by every character on this account.")}</p>
      <div className="mod-collection-stats"><span><strong>{owned.length}<small> / {items.length}</small></strong>{tx("Con nivel registrado", "With a recorded level")}</span><span><strong>{ready.length}</strong>{tx("En nivel 17", "At level 17")}</span><span><strong>{shiny.length}</strong>Shiny</span><span><strong>{honorCount}</strong>{tx("Cajas de Honor", "Honor Crates")}</span></div>
    </div>

    <div className="panel mod-conversion-panel" data-guaranteed={guaranteedNext}>
      <div className="mod-conversion-progress">
        <div><h2>{tx("Conversión a Brillante", "Shiny conversion")}</h2><strong aria-live="polite">{conversion.count} / {GUARANTEED_MOD_CONVERSION}</strong></div>
        <progress value={conversion.count} max={GUARANTEED_MOD_CONVERSION} aria-label={tx("Fallos hacia Brillante garantizado", "Failures toward guaranteed Shiny")} />
        <p aria-live="polite">{guaranteedNext
          ? tx("La próxima conversión da un Brillante garantizado.", "Your next conversion yields a guaranteed Shiny.")
          : tx("Cuenta los fallos de cualquier módulo de esta cuenta. El sexto intento es garantizado.", "Failures on any mod count for this account. The sixth attempt is guaranteed.")}</p>
      </div>
      <label>{tx("Ajustar fallos actuales", "Adjust current failures")}
        <select value={conversion.count} onChange={event => {
          const failures = Number(event.currentTarget.value);
          changeConversion((_, progress) => failures === progress.count ? undefined : { step: { kind: "adjust", failures } });
        }}>
          {Array.from({ length: GUARANTEED_MOD_CONVERSION }, (_, count) => <option value={count} key={count}>{count}</option>)}
        </select>
      </label>
    </div>

    <article className="panel mod-collection-panel">
      <nav className="mod-piece-tabs" aria-label={tx("Pieza del módulo", "Mod slot")}>
        {catalog.MOD_PIECES.map(entry => <button type="button" key={entry.id} className={piece === entry.id ? "active" : ""} aria-pressed={piece === entry.id} onClick={() => changePiece(entry.id)}>{en ? entry.en : entry.es}</button>)}
        <button type="button" className={piece === "all" ? "active" : ""} aria-pressed={piece === "all"} onClick={() => changePiece("all")}>{tx("Todas", "All")}</button>
      </nav>
      {piece === "weapon" && <nav className="mod-style-tabs" aria-label={tx("Estilo del arma", "Weapon build")}>{groups.filter(group => group.category === "weapon").map(group => <button type="button" key={group.id} aria-pressed={style === group.id} className={style === group.id ? "active" : ""} onClick={() => { setStyle(group.id); setVariant("all"); }}>{catalog.modVariantName(group.name.replace("Arma · ", ""), en)}</button>)}</nav>}
      <div className="mod-collection-filters">
        <label className="mod-search"><span>{tx("Buscar módulo", "Find a mod")}</span><div><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder={tx("Nombre en español o inglés, variante o ID", "Spanish or English name, variant, or ID")} /></div></label>
        <label>{tx("Variante", "Variant")}<select value={variant} onChange={event => setVariant(event.target.value)}><option value="all">{tx("Todas las variantes", "All variants")}</option>{availableVariants.map(value => <option key={value} value={value}>{catalog.modVariantName(value, en)}</option>)}</select></label>
        <label>{tx("Mostrar", "Show")}
          <select value={status} onChange={event => {
            const value = event.target.value;
            setStatus(value);
            if (value === "abyss" || value === "resonance" || value === "honor") changePiece("all");
          }}>
            <option value="all">{tx("Todos", "All")}</option>
            <option value="owned">{tx("Los que tengo", "Owned")}</option>
            <option value="missing">{tx("No los tengo", "Missing")}</option>
            <option value="ready">{tx("Nivel 17", "Level 17")}</option>
            <option value="shiny">Shiny</option>
            <option value="honor">{tx("Brillantes de Caja de Honor", "Honor Crate Shiny mods")}</option>
            <option value="abyss">{tx("Islas del Abismo", "Isles of Abyss")}</option>
            <option value="resonance">{tx("Nuevas · Resonancia discordante", "New · Dissonant Resonance")}</option>
          </select>
        </label>
      </div>
      <p className="mod-attempt-help">{tx("En el módulo, pulsa «Registrar fallo» o «Brillante por conversión» según el resultado. Para una Caja de Honor, elige su opción en el selector de nivel.", "On the mod, log a failure or Shiny conversion according to the result. For an Honor Crate, choose its option in the level selector.")}</p>
      <div className="mod-collection-result-count"><span>{rows.size} {tx("módulos", "mods")} · {visible.length} {tx("variantes", "variants")}</span></div>
      <div className="mod-collection-scroll" tabIndex={0} aria-label={tx("Módulos y variantes", "Mods and variants")}>
        {[...rows.entries()].map(([key, row]) => <section className="mod-family-row" key={key} data-mod-family={row.item.baseEnglishName}>
          <header><span>{row.item.groupName}</span><h3>{en ? row.item.baseEnglishName : row.item.baseName}</h3>{!en && <small>{row.item.baseEnglishName}</small>}{row.item.scenarioId && <b className="mod-abyss-badge">{tx("NUEVO · ISLAS DEL ABISMO", "NEW · ISLES OF ABYSS")}</b>}</header>
          <div className="mod-variant-grid">{row.variants.map(item => {
            const matching = buckets.get(item.id) ?? [], record = progress(item);
            const variantName = catalog.modVariantName(item.variant, en);
            return <ModVariantCard key={item.id} itemId={item.id}
              name={`${en ? row.item.baseEnglishName : row.item.baseName} · ${variantName}`} variant={variantName}
              record={record} attempts={matching.reduce((sum, entry) => sum + entry.attempts, 0)}
              honorCount={matching.filter(entry => entry.isShiny && entry.source === "honor").length}
              guaranteedNext={guaranteedNext} en={en}
              onLevel={value => setLevel(item, value)} onAttempt={amount => adjustAttempts(entry => canonical(entry.catalogId) === item.id, amount)} />;
          })}</div>
        </section>)}
        {visible.length === 0 && <div className="empty-card"><Search size={25} /><strong>{tx("No hay módulos con estos filtros", "No mods match these filters")}</strong><button type="button" className="secondary compact" onClick={() => { setPiece("all"); setVariant("all"); setStatus("all"); setSearch(""); }}>{tx("Ver toda la colección", "View the whole collection")}</button></div>}
      </div>
      <p className="mod-collection-note">{tx("Los seguimientos anteriores conservan sus intentos. Si no tenían nivel anotado, aparecen como «Sin nivel» hasta que lo indiques.", "Previous trackers retain their attempts. Those without a recorded level show ‘Level unknown’ until you enter it.")}</p>
      <p className="mod-collection-note"><a href={catalog.SHINY_MOD_CATALOG_META.abyssSourceUrl} target="_blank" rel="noreferrer">{tx("Módulos del mapa acuático · anuncio oficial", "Ocean map mods · official announcement")}</a> · {tx("Los nombres en inglés permiten distinguir Carga de precisión (Precision Load) de Precision Charge.", "English names distinguish Precision Load from Precision Charge.")}</p>
    </article>

    <details className="panel mod-custom-records"><summary>{tx("Otros registros y módulos personalizados", "Other records and custom mods")} ({otherRecords.length})</summary>
      <form className="mod-custom-form" onSubmit={event => {
        event.preventDefault();
        const name = custom.trim();
        if (!name) return;
        const record: ShinyModRecord = {
          id: createId("shiny"), modName: name, groupName: tx("Módulo personalizado", "Custom mod"), variant: tx("Personalizado", "Custom"),
          attempts: 0, isShiny: false, level: 0, createdAt: new Date().toISOString(),
        };
        changeRecords(current => [record, ...current]);
        setCustom("");
      }}><label>{tx("Nombre del módulo", "Mod name")}<input value={custom} onChange={event => setCustom(event.target.value)} maxLength={120} /></label><button type="submit" className="secondary" disabled={!custom.trim()}><Plus size={16} />{tx("Agregar", "Add")}</button></form>
      <div className="mod-custom-grid">{otherRecords.map(record => <article key={record.id}>
        <header><div><strong>{record.modName}</strong><small>{record.groupName}</small></div><button type="button" className="shiny-delete" aria-label={`${tx("Eliminar", "Delete")} ${record.modName}`} onClick={() => changeRecords(current => current.filter(item => item.id !== record.id))}><Trash2 size={15} /></button></header>
        <ModVariantCard itemId={record.id} name={record.modName} variant={record.variant} record={record} attempts={record.attempts}
          honorCount={record.isShiny && record.source === "honor" ? 1 : 0} guaranteedNext={guaranteedNext} en={en}
          onLevel={value => setCustomLevel(record.id, value)} onAttempt={amount => adjustAttempts(entry => entry.id === record.id, amount)} />
      </article>)}</div>
    </details>
  </section>;
}

export default memo(ModCollection);

function ModVariantCard({ itemId, name, variant, record, attempts, honorCount, guaranteedNext, en, onLevel, onAttempt }: {
  itemId: string; name: string; variant: string; record?: ShinyModRecord; attempts: number; honorCount: number; guaranteedNext: boolean; en: boolean;
  onLevel: (value: ModCardSelection) => void; onAttempt: (amount: -1 | 1) => void;
}) {
  const level = modLevel(record);
  const value = record?.isShiny ? "shiny" : level === undefined ? "unknown" : String(level);
  const canConvert = level === 17 && !record?.isShiny;
  return <div className={`mod-variant-card ${record?.isShiny ? "is-shiny" : level ? "is-owned" : ""}`} data-mod-id={itemId}>
    <div className="mod-variant-title">
      <strong>{variant}</strong><span>{record?.isShiny ? <><Sparkles size={12} /> Shiny</> : level === undefined ? (en ? "Level unknown" : "Sin nivel") : level === 0 ? (en ? "Missing" : "No lo tengo") : `${en ? "Lv." : "Nv."} ${level}`}</span>
      {honorCount > 0 && <span>{en ? "Honor Crate" : "Caja de Honor"}{honorCount > 1 && ` ×${honorCount}`}</span>}
    </div>
    <div className="mod-level-controls"><select aria-label={`${en ? "Level of" : "Nivel de"} ${name}`} value={value} onChange={event => {
      const option = event.currentTarget.selectedOptions[0];
      if (!option || option.disabled) return;
      const selection = option.value;
      onLevel(selection === "honor" || selection === "converted" ? selection : Number(selection));
    }}>
      {level === undefined && <option value="unknown" disabled>{en ? "Level unknown" : "Sin nivel"}</option>}
      <option value="0">{en ? "I don't have it" : "No lo tengo"}</option>
      {Array.from({ length: 17 }, (_, index) => <option key={index + 1} value={index + 1}>{en ? "Level" : "Nivel"} {index + 1}</option>)}
      {record?.isShiny && <option value="shiny" disabled hidden>{en ? "Shiny obtained" : "Brillante registrado"}</option>}
      <option value="converted">{en ? "Shiny from conversion" : "Brillante por conversión"}</option>
      <option value="honor">{en ? "Shiny from an Honor Crate" : "Brillante de Caja de Honor"}</option>
    </select>{level !== 17 && <button type="button" aria-label={`${en ? "Increase level" : "Subir nivel"} · ${name}`} onClick={() => onLevel((level ?? 0) + 1)}><Plus size={17} /></button>}</div>
    {(level === 17 || attempts > 0) && <div className="mod-attempt-controls">
      <div className="mod-attempt-total"><span>{en ? "Failed attempts" : "Intentos fallidos"}</span><strong>{attempts}</strong></div>
      <div className="mod-attempt-actions">
        {canConvert && <button type="button" disabled={guaranteedNext} aria-label={`${en ? "Log failed attempt" : "Registrar fallo"} · ${name}`} onClick={() => onAttempt(1)}><Plus size={14} />{en ? "Log failed attempt" : "Registrar fallo"}</button>}
        <button type="button" disabled={attempts === 0} aria-label={`${en ? "Remove one failed attempt" : "Quitar un intento fallido"} · ${name}`} onClick={() => onAttempt(-1)}><Minus size={14} />{en ? "Remove one" : "Quitar 1"}</button>
        {canConvert && <button className="mod-mark-shiny" type="button" aria-label={`${en ? "Shiny from conversion" : "Brillante por conversión"} · ${name}`} onClick={() => onLevel("converted")}><Gem size={14} />{en ? "Shiny from conversion" : "Brillante por conversión"}</button>}
      </div>
    </div>}
  </div>;
}
