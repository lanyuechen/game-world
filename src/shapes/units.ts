/**
 * Keep in sync with ScrewWorld.SCREW_HOLE_RADIUS (must not import ScrewWorld).
 * Unit = 2 × hole diameter = 4 × hole radius.
 */
const HOLE_R = 14 * 0.82;
/** Design unit: 2× nail-hole diameter. */
export const SHAPE_UNIT = HOLE_R * 4;
/** Min distance from board edge to nail center: 1 × hole diameter. */
export const NAIL_EDGE_MARGIN = HOLE_R * 2;
