import { getPlatform } from '../platform';
import { emptyDesign, type ShapeDesign } from './model';

const DRAFT_KEY = 'crayon_shape_draft_v1';
/** Ops-saved ShapeDesign overlays (same schema as configs/shapes/library.json). */
const DESIGNS_KEY = 'crayon_shape_designs_v1';
/** Ids removed in the editor (hides builtins until configs are updated). */
const DELETED_KEY = 'crayon_shape_deleted_v1';
/** Legacy ShapeDef presets — migrated once into DESIGNS_KEY. */
const LEGACY_PRESETS_KEY = 'crayon_shape_presets_v1';

let designCache: ShapeDesign[] | null = null;
let deletedCache: Set<string> | null = null;

function normalizeDesign(raw: Partial<ShapeDesign>): ShapeDesign | null {
  if (!raw?.id) return null;
  return {
    id: String(raw.id),
    name: String(raw.name ?? raw.id),
    gridSize: Number(raw.gridSize) || emptyDesign().gridSize,
    cells: Array.isArray(raw.cells) ? raw.cells.map(String) : [],
    nails: Array.isArray(raw.nails) ? raw.nails.map(String) : [],
    difficultyTag: raw.difficultyTag,
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

export function loadDraft(): ShapeDesign {
  const raw = getPlatform().storage.get(DRAFT_KEY);
  if (!raw) return emptyDesign();
  try {
    const parsed = JSON.parse(raw) as Partial<ShapeDesign>;
    return normalizeDesign(parsed) ?? emptyDesign();
  } catch {
    return emptyDesign();
  }
}

export function saveDraft(design: ShapeDesign) {
  design.updatedAt = Date.now();
  getPlatform().storage.set(DRAFT_KEY, JSON.stringify(design));
}

/** Drop in-progress editor draft (next open starts blank). */
export function clearDraft() {
  getPlatform().storage.set(DRAFT_KEY, '');
}

export function loadCustomDesigns(): ShapeDesign[] {
  if (designCache) return designCache;
  const raw = getPlatform().storage.get(DESIGNS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<ShapeDesign>[];
      designCache = Array.isArray(parsed)
        ? parsed.map(normalizeDesign).filter((d): d is ShapeDesign => !!d)
        : [];
      return designCache;
    } catch {
      designCache = [];
      return designCache;
    }
  }

  // One-shot migrate: old ShapeDef presets cannot round-trip to grid; drop quietly.
  if (getPlatform().storage.get(LEGACY_PRESETS_KEY)) {
    getPlatform().storage.set(LEGACY_PRESETS_KEY, '');
  }
  designCache = [];
  return designCache;
}

function writeDesigns(list: ShapeDesign[]) {
  designCache = list;
  getPlatform().storage.set(DESIGNS_KEY, JSON.stringify(list));
}

/** Add or replace an ops-saved design by id (grid JSON schema). */
export function upsertCustomDesign(design: ShapeDesign): ShapeDesign[] {
  const next = normalizeDesign({ ...design, updatedAt: Date.now() });
  if (!next) return loadCustomDesigns();
  const list = loadCustomDesigns().filter((d) => d.id !== next.id);
  list.push(next);
  writeDesigns(list);
  return list;
}

export function removeCustomDesign(id: string): ShapeDesign[] {
  const list = loadCustomDesigns().filter((d) => d.id !== id);
  writeDesigns(list);
  return list;
}

export function loadDeletedDesignIds(): Set<string> {
  if (deletedCache) return deletedCache;
  const raw = getPlatform().storage.get(DELETED_KEY);
  if (!raw) {
    deletedCache = new Set();
    return deletedCache;
  }
  try {
    const parsed = JSON.parse(raw) as string[];
    deletedCache = new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    deletedCache = new Set();
  }
  return deletedCache;
}

function writeDeletedIds(ids: Set<string>) {
  deletedCache = ids;
  getPlatform().storage.set(DELETED_KEY, JSON.stringify([...ids]));
}

/**
 * Delete a shape from the working set: drop custom overlay and tombstone the id
 * so builtins disappear from the editor until removed from configs on publish.
 */
export function deleteDesign(id: string) {
  removeCustomDesign(id);
  const ids = loadDeletedDesignIds();
  ids.add(id);
  writeDeletedIds(ids);
}

/** If ops re-saves a previously deleted id, clear the tombstone. */
export function undeleteDesign(id: string) {
  const ids = loadDeletedDesignIds();
  if (!ids.has(id)) return;
  ids.delete(id);
  writeDeletedIds(ids);
}

/** Serialize designs for configs/shapes/library.json. */
export function libraryPayload(designs: ShapeDesign[]) {
  return designs.map((d) => ({
    id: d.id,
    name: d.name,
    gridSize: d.gridSize,
    cells: d.cells,
    nails: d.nails,
    ...(d.difficultyTag ? { difficultyTag: d.difficultyTag } : {}),
    updatedAt: d.updatedAt ?? 0,
  }));
}

/** Browser: download current shapes as library.json (manual commit into configs/). */
export function downloadLibraryJson(designs: ShapeDesign[], filename = 'library.json') {
  if (typeof document === 'undefined') return false;
  const blob = new Blob([JSON.stringify(libraryPayload(designs), null, 2) + '\n'], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}
