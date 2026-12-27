// The green "where I've been" line (trail.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { addToTrail, trailLines, packTrail, unpackTrail, TRAIL } from '../trail.js';

const M = 1 / 111320; // one metre north, in degrees
const at = (metres, seconds, accuracy = 8) => ({ lat: 37.5 + metres * M, lng: -121.9, accuracy, at: 1e12 + seconds * 1000 });
// Walks through a list of positions the way app.js does, remembering when GPS last spoke.
const walk = (fixes) => { let trail = []; let last = 0; for (const f of fixes) { trail = addToTrail(trail, f, last); last = f.at; } return trail; };

test('a walk becomes one line', () => {
  const lines = trailLines(walk([at(0, 0), at(12, 10), at(24, 20), at(36, 30)]));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].length, 4);
});

test('GPS wobble and blurry positions add nothing', () => {
  assert.equal(walk([at(0, 0), at(3, 5), at(-4, 10), at(5, 15)]).length, 1);
  assert.equal(walk([at(0, 0), at(30, 20, 120)]).length, 1);   // far too blurry
  assert.equal(walk([at(0, 0), at(12, 20, 40)]).length, 1);    // 12 m, but only good to 40 m
});

test('no line is drawn over a stretch the phone did not see, or over a GPS jump', () => {
  assert.equal(trailLines(walk([at(0, 0), at(12, 10), at(500, 600), at(512, 610)])).length, 2);
  assert.equal(trailLines(walk([at(0, 0), at(12, 10), at(1500, 80), at(1512, 90)])).length, 2); // drove there, unseen
  assert.equal(trailLines(walk([at(0, 0), at(12, 10), at(3000, 15), at(3012, 25)])).length, 2);
});

test('standing still for a long time does not break the line', () => {
  const still = Array.from({ length: 20 }, (_, i) => at(12, 10 + i * 30));
  assert.equal(trailLines(walk([at(0, 0), ...still, at(24, 620), at(36, 630)])).length, 1);
});

test('the saved trail comes back, without old points or rubbish', () => {
  const trail = walk([at(0, 0), at(12, 10), at(24, 20)]);
  const now = trail[2].at;
  assert.deepEqual(trailLines(unpackTrail(packTrail(trail), now)), trailLines(unpackTrail(packTrail(unpackTrail(packTrail(trail), now)), now)));
  assert.equal(unpackTrail(packTrail(trail), now).length, 3);
  assert.equal(unpackTrail(packTrail(trail), now + TRAIL.KEEP_MS).length, 0);
  assert.deepEqual(unpackTrail('not json', now), []);
  assert.deepEqual(unpackTrail(null, now), []);
  assert.equal(unpackTrail('[[1,2],["a",2,3],null]', now).length, 0);
});
