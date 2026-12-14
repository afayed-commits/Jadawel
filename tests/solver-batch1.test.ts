import { describe, expect, it } from 'vitest';
import { createDemoProject, defaultConstraints, emptyProject } from '../src/core/defaults';
import {
  deriveRunSeed,
  difficultyContext,
  generateTimetable,
  optimizePlacements,
  pickBestGeneration,
  sessionDifficulty,
  sessionsByBlock,
  shuffleWithinDifficultyGroups
} from '../src/core/solver';
import type { GenerationResult, Lesson, Project } from '../src/core/types';

/** Tiny deterministic PRNG for shuffle tests (same family as the solver's). */
function mulberry32(a: number) {
  return function rnd() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeResult(unplaced: number, score: number): GenerationResult {
  return {
    placements: [],
    unplaced: Array.from({ length: unplaced }, (_, i) => `s#${i}`),
    score,
    attempts: 1,
    milliseconds: 0,
    success: unplaced === 0
  };
}

describe('pickBestGeneration (P1-5)', () => {
  it('returns null when there are no runs', () => {
    expect(pickBestGeneration([])).toBeNull();
  });

  it('prefers fewest unplaced sessions first', () => {
    const a = makeResult(2, 10);
    const b = makeResult(0, 500);
    const c = makeResult(1, 5);
    expect(pickBestGeneration([a, b, c])).toBe(b);
    expect(pickBestGeneration([c, a, b])).toBe(b);
  });

  it('breaks unplaced ties by lowest soft score', () => {
    const a = makeResult(1, 200);
    const b = makeResult(1, 120);
    const c = makeResult(1, 300);
    expect(pickBestGeneration([a, b, c])).toBe(b);
  });

  it('keeps the earliest run on a full tie', () => {
    const a = makeResult(1, 100);
    const b = makeResult(1, 100);
    expect(pickBestGeneration([a, b])).toBe(a);
    expect(pickBestGeneration([b, a])).toBe(b);
  });
});

describe('deriveRunSeed (P1-5)', () => {
  it('gives a distinct deterministic 32-bit seed per run', () => {
    const seeds = [0, 1, 2].map((run) => deriveRunSeed(20261111, run));
    expect(new Set(seeds).size).toBe(3);
    for (const seed of seeds) {
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(2 ** 32);
      expect(Number.isInteger(seed)).toBe(true);
    }
    expect(deriveRunSeed(20261111, 1)).toBe(deriveRunSeed(20261111, 1));
    expect(deriveRunSeed(20261111, 0)).toBe(20261111);
  });
});

describe('shuffleWithinDifficultyGroups (P2-12)', () => {
  const difficulties = [5, 5, 5, 3, 3, 1];

  it('always returns a permutation of the input', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const items = difficulties.map((d, i) => ({ d, i }));
      shuffleWithinDifficultyGroups(items, (x) => x.d, mulberry32(seed));
      expect([...items.map((x) => x.i)].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    }
  });

  it('keeps harder groups before easier ones', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const items = difficulties.map((d, i) => ({ d, i }));
      shuffleWithinDifficultyGroups(items, (x) => x.d, mulberry32(seed));
      const ds = items.map((x) => x.d);
      expect(ds.slice(0, 3).every((d) => d === 5)).toBe(true);
      expect(ds.slice(3, 5).every((d) => d === 3)).toBe(true);
      expect(ds[5]).toBe(1);
    }
  });

  it('is deterministic for a fixed seed and actually varies the order', () => {
    const once = difficulties.map((d, i) => ({ d, i }));
    shuffleWithinDifficultyGroups(once, (x) => x.d, mulberry32(42));
    const twice = difficulties.map((d, i) => ({ d, i }));
    shuffleWithinDifficultyGroups(twice, (x) => x.d, mulberry32(42));
    expect(twice.map((x) => x.i)).toEqual(once.map((x) => x.i));
    const seen = new Set<string>();
    for (let seed = 1; seed <= 20; seed += 1) {
      const items = difficulties.map((d, i) => ({ d, i }));
      shuffleWithinDifficultyGroups(items, (x) => x.d, mulberry32(seed));
      seen.add(items.map((x) => x.i).join(','));
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

/** One subject / teacher / class / room / lesson on an otherwise empty grid. */
function tinyProject(): Project {
  const project = emptyProject();
  project.subjects = [
    { id: 'sub_1', name: 'مادة', short: 'م', color: '#000', difficulty: 2, maxPerDay: 2, roomType: null, preferredRoomIds: [], notes: '' }
  ];
  project.teachers = [
    { id: 't_1', name: 'معلم', short: 'م', color: '#000', subjectIds: ['sub_1'], constraints: defaultConstraints(), blockedSlots: [], notes: '' }
  ];
  project.classes = [
    { id: 'c_1', name: 'شعبة', short: 'ش', grade: 'سابع', students: 30, homeRoomId: null, classTeacherId: null, groups: [], blockedSlots: [], maxLessonsDay: null }
  ];
  project.classrooms = [
    { id: 'room_1', name: 'قاعة', short: 'ق', capacity: 30, type: 'عادي', building: '', blockedSlots: [] }
  ];
  project.lessons = [
    { id: 'les_1', classId: 'c_1', subjectId: 'sub_1', teacherId: 't_1', groupIds: [], periodsPerWeek: 1, pattern: 'single', roomIds: [], locked: false, notes: '' }
  ];
  return project;
}

describe('annealing reheat (P1-7, already implemented — verified here)', () => {
  it('reheats to half the initial temperature after a 300-iteration stall', () => {
    const project = tinyProject();
    // Every slot scores identically (one session: no gaps, same daily
    // balance wherever it sits), so the score can never improve and the
    // annealer stalls from the first iteration: a reheat must fire.
    const reheats: { iteration: number; temperature: number }[] = [];
    const placed = optimizePlacements(
      project,
      [{ key: 'les_1#0', lessonId: 'les_1', session: 0, block: 0, day: 0, period: 0, roomId: 'room_1', locked: false }],
      {
        iterations: 1200,
        timeLimitMs: 60000,
        seed: 1,
        onReheat: (iteration, temperature) => reheats.push({ iteration, temperature })
      }
    );
    expect(placed).toHaveLength(1);
    // No calibration is possible (all deltas are floating-point noise
    // below the 1e-9 sampling threshold), so T0 stays at the default 15
    // and the first reheat is 7.5 after 300 stalled iterations.
    expect(reheats.length).toBe(4);
    expect(reheats[0]).toEqual({ iteration: 299, temperature: 7.5 });
    for (const reheat of reheats) expect(reheat.temperature).toBe(7.5);
  });
});

/**
 * Two one-session lessons: A can only go in a single slot (its teacher is
 * blocked everywhere else), B can go anywhere. Both teachers carry the
 * same load and the subjects are identical, so only MRV separates them.
 */
function mrvProject(): Project {
  const project = emptyProject();
  project.subjects = [
    { id: 'sub_1', name: 'مادة', short: 'م', color: '#000', difficulty: 2, maxPerDay: 2, roomType: null, preferredRoomIds: [], notes: '' }
  ];
  const blocked: string[] = [];
  for (let day = 0; day < 5; day += 1) {
    for (let period = 0; period < 7; period += 1) {
      if (!(day === 0 && period === 0)) blocked.push(`${day}-${period}`);
    }
  }
  project.teachers = [
    { id: 't_a', name: 'معلم أ', short: 'أ', color: '#000', subjectIds: ['sub_1'], constraints: defaultConstraints(), blockedSlots: blocked, notes: '' },
    { id: 't_b', name: 'معلم ب', short: 'ب', color: '#000', subjectIds: ['sub_1'], constraints: defaultConstraints(), blockedSlots: [], notes: '' }
  ];
  project.classes = [
    { id: 'c_a', name: 'شعبة أ', short: 'أ', grade: 'سابع', students: 30, homeRoomId: null, classTeacherId: null, groups: [], blockedSlots: [], maxLessonsDay: null },
    { id: 'c_b', name: 'شعبة ب', short: 'ب', grade: 'سابع', students: 30, homeRoomId: null, classTeacherId: null, groups: [], blockedSlots: [], maxLessonsDay: null }
  ];
  project.classrooms = [
    { id: 'room_1', name: 'قاعة', short: 'ق', capacity: 30, type: 'عادي', building: '', blockedSlots: [] }
  ];
  const lesson = (id: string, classId: string, teacherId: string): Lesson => ({
    id, classId, subjectId: 'sub_1', teacherId, groupIds: [], periodsPerWeek: 1, pattern: 'single', roomIds: [], locked: false, notes: ''
  });
  project.lessons = [lesson('les_a', 'c_a', 't_a'), lesson('les_b', 'c_b', 't_b')];
  return project;
}

describe('hardest-first ordering (P1-6, already implemented — verified here)', () => {
  it('ranks the scarcest block (1 feasible slot) far above a free block (35 slots)', () => {
    const project = mrvProject();
    const ctx = difficultyContext(project);
    const blocks = sessionsByBlock(project);
    expect(ctx.mrvCounts?.get('les_a::0')).toBe(1);
    expect(ctx.mrvCounts?.get('les_b::0')).toBe(35);
    const diffA = sessionDifficulty(blocks.get('les_a::0')![0], ctx);
    const diffB = sessionDifficulty(blocks.get('les_b::0')![0], ctx);
    // Load term is identical (1 × 2); only the MRV term differs:
    // A: 2 + (40 − 1) = 41, B: 2 + (40 − 35) = 7.
    expect(diffA).toBe(41);
    expect(diffB).toBe(7);
    expect(diffA).toBeGreaterThan(diffB);
  });
});

describe('no early stop (P1-9, already implemented — verified here)', () => {
  it('keeps attempting past two successes', () => {
    const project = createDemoProject();
    project.placements = [];
    // Seed 8, not 7: with seed 7 the fully-annealed first attempt already
    // reaches the best score (462) and no later attempt beats it, so
    // result.attempts would be 1 even though the loop ran 11 attempts —
    // result.attempts reports the BEST attempt's index, not how many
    // attempts executed. With seed 8 the best result comes from attempt
    // 6 (score 461), which only happens if the loop kept searching past
    // two successes. Deterministic: verified twice with identical
    // attempts/score.
    // optimizeTimeLimitMs 60_000: the per-attempt anneal has a 900 ms
    // wall-clock deadline by default, and truncating it makes the scores
    // (and therefore the best attempt) load-dependent — with the default
    // budget two identical runs gave attempts=3 with scores 501.8 and
    // 480.8, and the test failed 4/4 in the full suite while passing in
    // isolation. A large budget lets the annealer finish its 300
    // iterations every time, so the test measures the loop logic, not the
    // machine's speed. Production default is unchanged (900).
    const result = generateTimetable(project, {
      maxAttempts: 12,
      optimizeIterations: 300,
      optimizeTimeLimitMs: 60_000,
      seed: 8
    });
    expect(result.unplaced).toHaveLength(0);
    expect(result.attempts).toBeGreaterThan(2);
    expect(result.attempts).toBeLessThanOrEqual(12);
  }, 120_000);
});

describe('shuffle inside generation (P2-12)', () => {
  it('never drops or duplicates a block across different seeds', () => {
    const project = createDemoProject();
    project.placements = [];
    for (const seed of [7, 8]) {
      const result = generateTimetable(project, { maxAttempts: 4, optimizeIterations: 100, seed });
      expect(result.unplaced).toHaveLength(0);
      const keys = result.placements.map((p) => p.key);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys.length).toBe(186);
    }
  }, 120_000);
});
