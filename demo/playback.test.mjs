import test from 'node:test';
import assert from 'node:assert/strict';
import { nextCue, accent } from './cues.ts';
import { duration, scenes } from './year.ts';

test('story cues stay on the original musical phrases across loops', () => {
  for (const lap of [0, duration, duration * 10]) {
    for (const [index, scene] of scenes.entries()) {
      const expected = scenes[index+1]?.at ?? duration;
      assert.equal(nextCue(lap + scene.at), lap + expected);
    }
  }
});

test('resuming waits for a phrase without a sudden page change', () => {
  assert.equal(nextCue(11, 1.2), 13.1);
  assert.equal(nextCue(12.8, 1.2), 16.8);
  assert.equal(nextCue(35, 1.2), 38);
  assert.equal(nextCue(37.5, 1.2), 42.7);
});

test('an attack pulses on the recording clock and releases over 200 ms', () => {
  const samples = 'f' + '0'.repeat(25);
  assert.equal(accent(samples, 0), 1);
  assert.ok(accent(samples, 0.10) > 0 && accent(samples, 0.10) < 1);
  assert.equal(accent(samples, 0.2), 0);
  assert.equal(accent('', 0), 0);
});