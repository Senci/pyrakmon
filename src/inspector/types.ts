import type { ElementPath, SnapshotSelection } from "../document/selection";
import type { DocumentSession } from "../document/session";
import type { ArtworkPaintPick } from "../swatches/paint";

export type InspectorPanel = "style" | "color" | "repeat" | "mandala";

export interface InspectorProps {
  session: DocumentSession;
  selection: SnapshotSelection | null;
  panel: InspectorPanel;
  onPanelChange: (panel: InspectorPanel) => void;
  /** Undefined selection preserves the current selection. Ghosts are view-only, scoped to next.draft. */
  onUpdate: (
    next: DocumentSession,
    selection?: SnapshotSelection | null,
    repeatGhosts?: readonly ElementPath[],
  ) => void;
  active?: boolean;
  onEditSeed?: () => void;
  onResetPivot?: () => void;
  onPickArtwork?: (pick: ArtworkPaintPick) => void;
}

export interface RangeSpec {
  label: string;
  min: number;
  max: number;
  step: number;
  reset: number;
  unit?: string;
  central?: boolean;
}
