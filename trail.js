// trail.js: the green line of where this phone has been (like the path on a game map).
// Pure functions: no map, no storage and no clock in here, so it is easy to test.
// The trail stays on this phone. It is never sent to anyone.
//
// A trail is a list of points { lat, lng, at, gap }. gap: true means "don't join this point to
// the one before it" (the phone was locked, or GPS jumped), so the line never crosses a place
// nobody walked through.

export const TRAIL = {
  MAX_ACCURACY_M: 50,             // ASSUMPTION: a GPS point worse than this is left out
  MIN_MOVE_M: 8,                  // ASSUMPTION: smaller moves are GPS wobble
  GAP_MS: 30 * 1000,              // ASSUMPTION: no GPS for longer than this...
  GAP_M: 60,                      // ASSUMPTION: ...and this far away since: the way between is unknown
  MAX_SPEED_MPS: 45,              // ASSUMPTION: faster than a car on a highway is a GPS jump
  KEEP_MS: 12 * 60 * 60 * 1000,   // ASSUMPTION: older points are dropped
  MAX_POINTS: 5000,               // about 40 km of walking
};

// Metres between two points. Flat-earth maths is exact enough over a few kilometres.
function metresBetween(a, b) {
  const north = (b.lat - a.lat) * 111320;
  const east = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(north, east);
}

// Adds a GPS position to the trail. lastFixAt: when the GPS last said anything, even if I was
// standing still. Returns the new trail, or the same one if the position adds nothing.
export function addToTrail(trail, fix, lastFixAt = 0) {
  if (!(fix.accuracy <= TRAIL.MAX_ACCURACY_M)) return trail;
  const last = trail[trail.length - 1];
  const point = { lat: fix.lat, lng: fix.lng, at: fix.at, gap: !last };
  if (last) {
    const moved = metresBetween(last, fix);
    // A blurry position has to move further before we believe it.
    if (moved < Math.max(TRAIL.MIN_MOVE_M, fix.accuracy / 2)) return trail;
    const lost = fix.at - Math.max(last.at, lastFixAt) > TRAIL.GAP_MS && moved > TRAIL.GAP_M;
    const jumped = moved / Math.max(1, (fix.at - last.at) / 1000) > TRAIL.MAX_SPEED_MPS;
    point.gap = lost || jumped;
  }
  return [...trail, point].slice(-TRAIL.MAX_POINTS);
}

// The lines to draw: one list of points per unbroken stretch.
export function trailLines(trail) {
  const lines = [];
  for (const p of trail) {
    if (p.gap || !lines.length) lines.push([]);
    lines[lines.length - 1].push([p.lat, p.lng]);
  }
  return lines.filter((line) => line.length > 1);
}

// To and from the text kept on the phone. Old points, and anything unreadable, are dropped.
export function packTrail(trail) {
  return JSON.stringify(trail.map((p) => [+p.lat.toFixed(6), +p.lng.toFixed(6), p.at, p.gap ? 1 : 0]));
}
export function unpackTrail(text, now) {
  let rows;
  try { rows = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => Array.isArray(r) && r.slice(0, 3).every(Number.isFinite) && now - r[2] < TRAIL.KEEP_MS && r[2] <= now)
    .map(([lat, lng, at, gap], i) => ({ lat, lng, at, gap: i === 0 || Boolean(gap) }));
}
