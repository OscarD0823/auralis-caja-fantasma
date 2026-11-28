import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useOverlayInteraction, useOverlayPosition } from "./floatingOverlay";
import type { PersistedState } from "./model";
import { pointerSettings, STORAGE_KEY } from "./storage";
import PointerMark from "./PointerMark";

function readPointer(text?: string | null) {
  try {
    if (text === undefined) text = localStorage.getItem(STORAGE_KEY);
    return pointerSettings((JSON.parse(text ?? "null") as Partial<PersistedState> | null)?.settings?.pointer);
  } catch {
    return pointerSettings();
  }
}

export default function PointerOverlay() {
  const [pointer, setPointer] = useState(() => readPointer());
  const interactive = useOverlayInteraction();
  useOverlayPosition("pointer");

  useEffect(() => {
    const updatePointer = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setPointer(readPointer(event.newValue));
    };
    window.addEventListener("storage", updatePointer);
    return () => window.removeEventListener("storage", updatePointer);
  }, []);

  return <div className={`pointer-surface ${interactive ? "editing" : ""}`} onMouseDown={(event) => {
    if (interactive && event.button === 0) void getCurrentWindow().startDragging().catch(() => undefined);
  }}>
    <PointerMark shape={pointer.shape} color={pointer.color} />
  </div>;
}
