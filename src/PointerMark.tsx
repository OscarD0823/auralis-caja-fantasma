import type { PointerSettings } from "./model";

export default function PointerMark({ shape, color, className = "" }: Pick<PointerSettings, "shape" | "color"> & { className?: string }) {
  return <span className={`pointer-mark ${className}`} data-shape={shape} style={{ color }} aria-hidden="true" />;
}
