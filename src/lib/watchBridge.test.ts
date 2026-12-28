import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  endWatchWorkout,
  normalizeWatchActivityType,
  pauseWatchWorkout,
  resumeWatchWorkout,
  startWatchWorkout,
} from './watchBridge.ts';

describe('watchBridge', () => {
  it('maps Somatra categories and freestyle IDs to canonical Watch activity tokens', () => {
    assert.equal(normalizeWatchActivityType('HIIT'), 'hiit');
    assert.equal(normalizeWatchActivityType('Strength'), 'strength');
    assert.equal(normalizeWatchActivityType('Yoga'), 'yoga');
    assert.equal(normalizeWatchActivityType('Mobility'), 'mobility');
    assert.equal(normalizeWatchActivityType('outdoor_run'), 'run');
    assert.equal(normalizeWatchActivityType('walk'), 'walk');
    assert.equal(normalizeWatchActivityType('cycling'), 'cycling');
    assert.equal(normalizeWatchActivityType('treadmill'), 'indoor_run');
    assert.equal(normalizeWatchActivityType('Core'), 'core');
    assert.equal(normalizeWatchActivityType(undefined), 'hiit');
  });

  it('gracefully no-ops on non-iOS platforms without throwing', async () => {
    const res = await startWatchWorkout({ activityType: 'HIIT', title: '20m HIIT Burn' });
    assert.deepEqual(res, { launched: false, reason: 'not_ios' });
    await pauseWatchWorkout();
    await resumeWatchWorkout();
    await endWatchWorkout();
  });
});
