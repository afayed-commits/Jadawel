import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../src/core/defaults';
import { analyzeProject, expandSessions, generateTimetable, sessionsByBlock } from '../src/core/solver';
import { normalizeProject, sanitizeFileName } from '../src/core/project';
import type { Project } from '../src/core/types';
import seed from '../src/main/seed.json';

function blankDemo(): Project {
  const project = createDemoProject();
  project.placements = [];
  project.meta.generatedAt = null;
  return project;
}

describe('session expansion', () => {
  it('expands the demo curriculum into weekly sessions', () => {
    const project = createDemoProject();
    const sessions = expandSessions(project);
    expect(sessions).toHaveLength(186);
    expect(new Set(sessions.map((session) => session.key)).size).toBe(186);
  });

  it('keeps double lessons in blocks of two consecutive sessions', () => {
    const project = createDemoProject();
    const blocks = sessionsByBlock(project);
    for (const [, sessions] of blocks) {
      const double = project.lessons.find((lesson) => lesson.id === sessions[0].lessonId)?.pattern === 'double';
      if (double) expect(sessions).toHaveLength(2);
    }
  });
});

describe('generation', () => {
  it('places every demo session without hard conflicts', () => {
    const project = blankDemo();
    const result = generateTimetable(project, {
      maxAttempts: 24,
      optimizeIterations: 700,
      seed: 20261111
    });
    expect(result.unplaced).toHaveLength(0);
    expect(result.placements).toHaveLength(186);

    const generated = { ...project, placements: result.placements };
    const analysis = analyzeProject(generated);
    expect(analysis.metrics.placedSessions).toBe(186);
    expect(analysis.metrics.pendingSessions).toBe(0);
    expect(analysis.metrics.fillRate).toBe(100);
    expect(analysis.metrics.errors).toBe(0);

    // No two lessons may share a teacher, class or room in the same slot.
    const teacherSlots = new Set<string>();
    const classSlots = new Set<string>();
    const roomSlots = new Set<string>();
    for (const placement of result.placements) {
      const lesson = project.lessons.find((item) => item.id === placement.lessonId)!;
      const teacherKey = `${lesson.teacherId}|${placement.day}|${placement.period}`;
      const classKey = `${lesson.classId}|${placement.day}|${placement.period}`;
      const roomKey = `${placement.roomId}|${placement.day}|${placement.period}`;
      expect(teacherSlots.has(teacherKey)).toBe(false);
      expect(classSlots.has(classKey)).toBe(false);
      expect(roomSlots.has(roomKey)).toBe(false);
      teacherSlots.add(teacherKey);
      classSlots.add(classKey);
      roomSlots.add(roomKey);
    }
  }, 60_000);

  it('respects locked placements during regeneration', () => {
    const project = blankDemo();
    const first = generateTimetable(project, { maxAttempts: 12, optimizeIterations: 300, seed: 7 });
    expect(first.placements.length).toBe(186);

    // The UI locks a whole lesson block, so mirror that by taking complete blocks.
    const blockKeys = new Set<string>();
    for (const placement of first.placements) {
      blockKeys.add(`${placement.lessonId}::${placement.block}`);
      if (blockKeys.size === 1) break;
    }
    const locked = first.placements
      .filter((placement) => blockKeys.has(`${placement.lessonId}::${placement.block}`))
      .map((placement) => ({ ...placement, locked: true }));
    project.placements = locked;
    const result = generateTimetable(project, {
      maxAttempts: 40,
      optimizeIterations: 900,
      seed: 99,
      respectLocks: true
    });

    for (const placement of locked) {
      const match = result.placements.find((item) => item.key === placement.key);
      expect(match).toBeDefined();
      expect(match?.day).toBe(placement.day);
      expect(match?.period).toBe(placement.period);
      expect(match?.roomId).toBe(placement.roomId);
    }
    expect(result.unplaced).toHaveLength(0);
  }, 60_000);
});

describe('analysis', () => {
  it('accepts the shipped seed and reports introduced collisions', () => {
    const project = normalizeProject(seed);
    const analysis = analyzeProject(project);
    expect(analysis.metrics.errors).toBe(0);
    expect(analysis.metrics.placedSessions).toBe(186);

    // Force two sessions of the same class into one slot to guarantee a collision.
    const firstByClass = new Map<string, number>();
    let clashIndex = -1;
    project.placements.forEach((placement, index) => {
      const lesson = project.lessons.find((item) => item.id === placement.lessonId);
      if (!lesson) return;
      if (firstByClass.has(lesson.classId) && clashIndex < 0) clashIndex = index;
      else firstByClass.set(lesson.classId, index);
    });
    expect(clashIndex).toBeGreaterThan(0);
    const source = project.placements[firstByClass.get(
      project.lessons.find((lesson) => lesson.id === project.placements[clashIndex].lessonId)!.classId
    )!];
    const clash: Project = {
      ...project,
      placements: project.placements.map((placement, index) =>
        index === clashIndex
          ? { ...placement, day: source.day, period: source.period }
          : placement
      )
    };
    const broken = analyzeProject(clash);
    expect(broken.metrics.errors).toBeGreaterThan(0);
  });
});

describe('normalization', () => {
  it('repairs malformed project payloads into a usable project', () => {
    const project = normalizeProject({
      settings: { schoolName: 'مدرسة الاختبار', periods: [], activeDays: [9, 2, 2] },
      classes: [{ id: 'c1', name: 'سابع' }],
      teachers: [{ id: 't1' }],
      subjects: [{ id: 's1', name: 'علوم' }],
      classrooms: [{ id: 'r1' }],
      placements: [{ key: 'bad' }, { key: 'x', lessonId: 'missing' }]
    });
    expect(project.settings.schoolName).toBe('مدرسة الاختبار');
    expect(project.settings.periods.length).toBeGreaterThan(0);
    expect(project.settings.activeDays).toEqual([2]);
    expect(project.placements).toHaveLength(0);
    expect(project.teachers[0].name).toBeTruthy();
    expect(project.classrooms[0].capacity).toBeGreaterThan(0);
  });

  it('falls back safely for non-object input', () => {
    const project = normalizeProject(null);
    expect(project.settings.periods.length).toBeGreaterThan(0);
    expect(project.classes).toEqual([]);
    expect(project.meta.createdAt).toBeTruthy();
  });

  it('sanitizes Arabic export file names', () => {
    expect(sanitizeFileName('جدول: سابع/أ')).not.toMatch(/[\\/:*?"<>|]/);
    expect(sanitizeFileName('  ')).toBeTruthy();
  });
});
