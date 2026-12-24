import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACHIEVEMENTS_CATALOG,
  calculateWorkoutXp,
  computeCappedWorkoutXpTotals,
  computeZoneCutoffs,
  DAILY_WORKOUT_XP_CAP,
  evaluateLocalAchievements,
  getStreakMultiplier,
  LEAGUE_TIERS_CATALOG,
  WORKOUT_BASE_XP_CAP,
} from './gamificationService';
import type { DailyWellnessSnapshot, WorkoutLogEntry } from '../types/somatra';

describe('Somatra Gamification — Anti-Cheese XP Formula', () => {
  it('awards 5 XP/min with single-workout cap of 450 XP + completion bonuses', () => {
    // 30-min Guided YouTube workout, no HR, day 1 streak => 150 + 25 = 175 XP
    const guided = calculateWorkoutXp({
      durationSec: 1800,
      sourceType: 'youtube',
      avgHr: null,
      hrZones: null,
      streakDays: 1,
    });
    assert.equal(guided.baseXp, 150);
    assert.equal(guided.completionBonus, 25);
    assert.equal(guided.rawXp, 175);

    // 3-hour accidental timer (180 min) caps base XP at 450 XP
    const marathon = calculateWorkoutXp({
      durationSec: 180 * 60,
      sourceType: 'session',
      avgHr: null,
      hrZones: null,
      streakDays: 1,
    });
    assert.equal(marathon.baseXp, WORKOUT_BASE_XP_CAP);
    assert.equal(marathon.completionBonus, 50);
    assert.equal(marathon.rawXp, 500);

    // Freestyle under 5 min gets 0 completion bonus; >= 5 min gets +20 XP
    const shortFreestyle = calculateWorkoutXp({
      durationSec: 240,
      sourceType: 'freestyle',
      avgHr: null,
      hrZones: null,
      streakDays: 1,
    });
    assert.equal(shortFreestyle.completionBonus, 0);

    const validFreestyle = calculateWorkoutXp({
      durationSec: 600,
      sourceType: 'freestyle',
      avgHr: null,
      hrZones: null,
      streakDays: 1,
    });
    assert.equal(validFreestyle.completionBonus, 20);
    assert.equal(validFreestyle.rawXp, 70);
  });

  it('applies wearable HR intensity multipliers and streak multipliers accurately', () => {
    assert.equal(getStreakMultiplier(1), 1.0);
    assert.equal(getStreakMultiplier(3), 1.1);
    assert.equal(getStreakMultiplier(7), 1.2);
    assert.equal(getStreakMultiplier(14), 1.3);
    assert.equal(getStreakMultiplier(30), 1.5);

    // 30 min YouTube (150 + 25 = 175), Vigorous HR (+30%), 7-day streak (1.2x) => round(175 * 1.3 * 1.2) = 273
    const vigorous = calculateWorkoutXp({
      durationSec: 1800,
      sourceType: 'youtube',
      avgHr: 158,
      hrZones: { z1: 5, z2: 15, z3: 25, z4: 40, z5: 15 },
      streakDays: 7,
    });
    assert.equal(vigorous.intensityMultiplier, 1.3);
    assert.equal(vigorous.streakMultiplier, 1.2);
    assert.equal(vigorous.rawXp, 273);

    // Moderate HR (+15%), 3-day streak (1.1x)
    const moderate = calculateWorkoutXp({
      durationSec: 1200,
      sourceType: 'youtube',
      avgHr: 132,
      hrZones: { z1: 10, z2: 30, z3: 45, z4: 15, z5: 0 },
      streakDays: 4,
    });
    assert.equal(moderate.intensityMultiplier, 1.15);
    assert.equal(moderate.streakMultiplier, 1.1);
    assert.equal(moderate.rawXp, Math.round(125 * 1.15 * 1.1));
  });

  it('enforces the 1,000 XP/day workout guardrail cap', () => {
    const todayIso = new Date().toISOString();
    const logs: WorkoutLogEntry[] = [1, 2, 3].map((idx) => ({
      id: `log-${idx}`,
      workoutTitle: `Heavy Session ${idx}`,
      category: 'Strength',
      source: 'youtube',
      sourceType: 'session',
      durationSec: 5400, // 90 min => 450 base + 50 bonus = 500 XP
      caloriesBurned: 500,
      avgHr: 155, // 1.3x => 650 XP each
      maxHr: 175,
      hrZones: { z1: 5, z2: 15, z3: 25, z4: 40, z5: 15 },
      rpe: 8,
      wearableProvider: 'apple_watch',
      completedAt: todayIso,
    }));

    const totals = computeCappedWorkoutXpTotals(logs, 1, todayIso.slice(0, 10));
    assert.equal(totals.todayWorkoutXp, DAILY_WORKOUT_XP_CAP);
    assert.equal(totals.totalWorkoutXp, DAILY_WORKOUT_XP_CAP);
  });
});

describe('Somatra Gamification — Leagues & Achievements', () => {
  it('defines 5 league tiers and computes 20% promote / 15% demote cutoffs accurately', () => {
    assert.equal(LEAGUE_TIERS_CATALOG.length, 5);
    assert.deepEqual(
      LEAGUE_TIERS_CATALOG.map((t) => t.id),
      ['Bronze', 'Silver', 'Gold', 'Platinum', 'Obsidian']
    );

    // 100-user Bronze cohort: Top 20 promote, no demotion
    const bronze100 = computeZoneCutoffs(100, 'Bronze');
    assert.equal(bronze100.promoteCutoffRank, 20);
    assert.equal(bronze100.demoteStartRank, 101);

    // 100-user Silver cohort: Top 20 promote, Ranks 86-100 demote
    const silver100 = computeZoneCutoffs(100, 'Silver');
    assert.equal(silver100.promoteCutoffRank, 20);
    assert.equal(silver100.demoteStartRank, 86);

    // 100-user Obsidian cohort: no promotion, Top 10 Obsidian Crown, Ranks 86-100 demote
    const obsidian100 = computeZoneCutoffs(100, 'Obsidian');
    assert.equal(obsidian100.promoteCutoffRank, 0);
    assert.equal(obsidian100.obsidianCrownCutoffRank, 10);
    assert.equal(obsidian100.demoteStartRank, 86);

    // Smaller 10-user cohort: minimum Top 3 promote
    const gold10 = computeZoneCutoffs(10, 'Gold');
    assert.equal(gold10.promoteCutoffRank, 3);
    assert.equal(gold10.demoteStartRank, 10);
  });

  it('seeds 21 achievements and evaluates unlocked + in-progress states cleanly', () => {
    assert.equal(ACHIEVEMENTS_CATALOG.length, 21);

    const wellness: DailyWellnessSnapshot = {
      wellnessDate: '2026-12-23',
      steps: 8000,
      stepGoal: 10000,
      distanceKm: 6.2,
      activeCalories: 400,
      hydrationMl: 2600,
      hydrationGoalMl: 2500,
      mindfulMinutes: 15,
      mindfulGoalMin: 15,
      hrAlerts: [],
    };

    const logs: WorkoutLogEntry[] = [
      {
        id: 'w1',
        workoutTitle: 'Morning Outdoor Run',
        category: 'Cardio',
        source: 'wearable',
        sourceType: 'freestyle',
        activityType: 'outdoor_run',
        durationSec: 1800,
        caloriesBurned: 300,
        avgHr: 158,
        maxHr: 178,
        hrZones: { z1: 5, z2: 15, z3: 25, z4: 40, z5: 15 },
        rpe: 8,
        wearableProvider: 'apple_watch',
        completedAt: '2026-12-23T07:15:00',
      },
    ];

    const evaluated = evaluateLocalAchievements({
      workoutLogs: logs,
      streakDays: 3,
      sleepTelemetry: null,
      dailyWellness: wellness,
      acceptedFriendsCount: 1,
      currentTier: 'Bronze',
    });

    const byId = Object.fromEntries(evaluated.map((a) => [a.id, a]));
    assert.equal(byId.first_spark.unlocked, true);
    assert.equal(byId.streak_3.unlocked, true);
    assert.equal(byId.off_the_script.unlocked, true);
    assert.equal(byId.social_butterfly.unlocked, true);
    assert.equal(byId.zone4_finisher.unlocked, true); // 30 min * 55% = 17 min >= 10
    assert.equal(byId.road_runner.unlocked, false);
    assert.equal(byId.road_runner.progressValue, 1);
    assert.equal(byId.obsidian_elite.progressValue, 0);
  });
});
