import { Clock3, ExternalLink, Music2 } from "lucide-react";
import type { Vision } from "./model";
import { formatDuration } from "./model";
import { localeForLanguage, type UiLanguage } from "./i18n";
import { visionVisualImage } from "./assets";
import { visionHelpAt } from "./visionHelp";

function formatVisionTime(timestamp: string, language: UiLanguage) {
  return new Date(timestamp).toLocaleString(localeForLanguage(language), {
    dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota",
  });
}

export function visionChangeDate(vision: Vision, language: UiLanguage) {
  return vision.startsAt ? formatVisionTime(vision.startsAt, language) : "";
}

export function VisionScheduleNotice({ vision, currentVision, now, language, onDetails }: { vision?: Vision; currentVision?: Vision; now: number; language: UiLanguage; onDetails: () => void }) {
  if (!vision?.startsAt || Date.parse(vision.startsAt) <= now) return null;
  const english = language !== "es";
  const remainingMs = Date.parse(vision.startsAt) - now;
  const endingSoon = !!currentVision && remainingMs <= 7 * 86_400_000;
  const name = currentVision && (english ? currentVision.englishName || currentVision.name : currentVision.name);
  return <aside className={`vision-schedule-notice ${endingSoon ? "ending-soon" : ""} ${remainingMs <= 86_400_000 ? "urgent" : ""}`} aria-label={english ? "Vision season change" : "Fin de la rueda visional"}>
    <Clock3 size={19} aria-hidden="true" />
    <div><strong>{endingSoon ? (english ? `${name} is ending soon` : `${name} está por acabar`) : (english ? vision.englishName || vision.name : vision.name)}</strong><span>{vision.transitionReason === "maintenance-start" ? (english ? "Changes when maintenance begins" : "Cambia al comenzar el mantenimiento") : (english ? "Automatic change" : "Cambio automático")}: {visionChangeDate(vision, language)} · {english ? "Colombia time" : "hora de Colombia"}</span></div>
    <time className="vision-season-countdown" dateTime={vision.startsAt} aria-label={english ? "Time until season change" : "Tiempo para el cambio de rueda"}>{formatDuration(remainingMs)}</time>
    <button type="button" className="link-button" onClick={onDetails}>{english ? "Details" : "Ver detalles"}</button>
  </aside>;
}

export function VisionInformation({ vision, now, language }: { vision: Vision; now: number; language: UiLanguage }) {
  const { information, update, updateDisplayed } = visionHelpAt(vision, now);
  if (!information) return null;
  const english = language !== "es";
  const upcoming = !!vision.startsAt && Date.parse(vision.startsAt) > now;
  const officialAnnouncement = english ? "Official announcement" : "Anuncio oficial";
  return <article className="vision-information panel" data-vision={vision.id}>
    <figure className="vision-information-art"><img src={visionVisualImage(vision)} width={1920} height={1080} decoding="async" alt={english ? `${vision.englishName || vision.name} · Once Human official artwork` : `${vision.name} · imagen oficial de Once Human`} /></figure>
    <header><Music2 size={25} aria-hidden="true" /><div><span className="eyebrow">{english ? "VISION INFORMATION" : "INFORMACIÓN DE LA RUEDA"}</span><h2>{english ? vision.englishName || vision.name : vision.name}</h2></div></header>
    {vision.startsAt && !updateDisplayed && <div className="vision-change-date"><Clock3 size={17} aria-hidden="true" /><div><strong>{vision.transitionReason === "maintenance-start" ? (english ? "Changes when maintenance begins" : "Cambia al comenzar el mantenimiento") : (english ? "Automatic change of the tracker" : "Cambio automático del contador")}: {visionChangeDate(vision, language)} ({english ? "Colombia" : "hora de Colombia"})</strong><span>{upcoming ? `${english ? "In" : "Faltan"} ${formatDuration(Date.parse(vision.startsAt) - now)}. ` : ""}{english ? "The tracker changes at the start of maintenance, without waiting for servers to reopen." : "El contador cambia al iniciar el mantenimiento, sin esperar a que los servidores vuelvan a abrir."}</span></div></div>}
    {update && <div className="vision-change-date">
      <Clock3 size={17} aria-hidden="true" />
      <div>
        <strong>{english ? "Rules after the servers reopen" : "Reglas tras la reapertura de los servidores"}</strong>
        <span>{english ? "Scheduled maintenance start" : "Inicio previsto del mantenimiento"} · <time dateTime={update.maintenanceStartsAt}>{formatVisionTime(update.maintenanceStartsAt, language)}</time> ({english ? "Colombia time" : "hora de Colombia"})</span>
        {!updateDisplayed && <details className="vision-information-preview">
          <summary>{english ? "See the announced changes" : "Ver los cambios anunciados"}</summary>
          <ul>{(english ? update.en : update.es).map((line) => <li key={line}>{line}</li>)}</ul>
          <a className="vision-information-source" href={update.sourceUrl} target="_blank" rel="noreferrer">{officialAnnouncement}<ExternalLink size={14} /></a>
        </details>}
      </div>
    </div>}
    <ul>{(english ? information.en : information.es).map((line) => <li key={line}>{line}</li>)}</ul>
    {vision.cycleConfirmed === false && <p className="vision-unconfirmed">{english ? "Event timing awaits confirmation." : "Ciclo horario por confirmar."}</p>}
    {vision.activities.some((activity) => !activity.enabled && activity.points === 0) && (
      <p className="vision-unconfirmed">{english ? "Some rewards still have unconfirmed point values." : "Algunas recompensas tienen puntos por confirmar."}</p>
    )}
    <a className="vision-information-source" href={information.sourceUrl} target="_blank" rel="noreferrer">{officialAnnouncement}<ExternalLink size={14} /></a>
  </article>;
}
