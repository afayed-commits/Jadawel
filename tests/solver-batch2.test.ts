import { describe, expect, it } from 'vitest';
import { createDemoProject, defaultConstraints, emptyProject } from '../src/core/defaults';
import {
  analyzeProject,
  computeSoftScore,
  generateTimetable,
  optimizePlacements
} from '../src/core/solver';
import { normalizeProject } from '../src/core/project';
import {
  deriveBreaksAfter,
  inferRoomTypeFromName,
  parseTimetableXml
} from '../src/core/timetableXml';
import type { Lesson, Project } from '../src/core/types';

function allSlots(days: number[]): string[] {
  const slots: string[] = [];
  for (const day of days) {
    for (let period = 0; period < 7; period += 1) slots.push(`${day}-${period}`);
  }
  return slots;
}

/* ------------------------------------------------------------------ */
/* P1-8 — the single-room trap                                         */
/* ------------------------------------------------------------------ */

/** 10 classes × 1 lesson × 5 sessions = 50 sessions, ALL pinned to one room. */
function trapProject(): Project {
  const project = emptyProject();
  project.subjects = [
    { id: 'sub_1', name: 'مادة', short: 'م', color: '#000', difficulty: 2, maxPerDay: 2, roomType: null, preferredRoomIds: [], notes: '' }
  ];
  project.teachers = Array.from({ length: 10 }, (_, i) => ({
    id: `t_${i}`,
    name: `معلم ${i + 1}`,
    short: `م${i + 1}`,
    color: '#000',
    subjectIds: ['sub_1'],
    constraints: defaultConstraints(),
    blockedSlots: [],
    notes: ''
  }));
  project.classrooms = Array.from({ length: 15 }, (_, i) => ({
    id: `room_${i + 1}`,
    name: `قاعة ${i + 1}`,
    short: `${i + 1}`,
    capacity: 30,
    type: 'عادي' as const,
    building: '',
    blockedSlots: []
  }));
  project.classes = Array.from({ length: 10 }, (_, i) => ({
    id: `c_${i}`,
    name: `شعبة ${i + 1}`,
    short: `ش${i + 1}`,
    grade: 'سابع',
    students: 30,
    homeRoomId: `room_${i + 2}`,
    classTeacherId: null,
    groups: [],
    blockedSlots: [],
    maxLessonsDay: null
  }));
  project.lessons = Array.from({ length: 10 }, (_, i) => ({
    id: `les_${i}`,
    classId: `c_${i}`,
    subjectId: 'sub_1',
    teacherId: `t_${i}`,
    groupIds: [],
    periodsPerWeek: 5,
    pattern: 'single' as const,
    roomIds: ['room_1'],
    locked: false,
    notes: ''
  }));
  return project;
}

describe('single-room trap (P1-8)', () => {
  it('no longer caps generation at one room’s 35 weekly slots', () => {
    const project = trapProject();
    const result = generateTimetable(project, {
      maxAttempts: 6,
      optimizeIterations: 100,
      seed: 5
    });
    // 50 sessions pinned to a single room: the old exclusive pin could
    // place at most 35 (5 days × 7 periods). The weak preference must
    // place all 50, spilling into the other rooms.
    expect(result.unplaced).toHaveLength(0);
    expect(result.placements).toHaveLength(50);
  }, 120_000);

  it('keeps a genuine small pin exclusive', () => {
    const project = emptyProject();
    project.subjects = [
      { id: 'sub_1', name: 'مادة', short: 'م', color: '#000', difficulty: 2, maxPerDay: 2, roomType: null, preferredRoomIds: [], notes: '' }
    ];
    project.teachers = [
      { id: 't_a', name: 'معلم أ', short: 'أ', color: '#000', subjectIds: ['sub_1'], constraints: defaultConstraints(), blockedSlots: [], notes: '' },
      { id: 't_b', name: 'معلم ب', short: 'ب', color: '#000', subjectIds: ['sub_1'], constraints: defaultConstraints(), blockedSlots: [], notes: '' }
    ];
    project.classes = [
      { id: 'c_a', name: 'شعبة أ', short: 'أ', grade: 'سابع', students: 30, homeRoomId: 'room_1', classTeacherId: null, groups: [], blockedSlots: [], maxLessonsDay: null },
      { id: 'c_b', name: 'شعبة ب', short: 'ب', grade: 'سابع', students: 30, homeRoomId: 'room_1', classTeacherId: null, groups: [], blockedSlots: [], maxLessonsDay: null }
    ];
    project.classrooms = [
      { id: 'room_1', name: 'قاعة 1', short: '1', capacity: 30, type: 'عادي', building: '', blockedSlots: [] },
      { id: 'room_2', name: 'مختبر', short: 'م', capacity: 30, type: 'مختبر علوم', building: '', blockedSlots: [] }
    ];
    const lesson = (id: string, classId: string, teacherId: string, roomIds: string[]): Lesson => ({
      id, classId, subjectId: 'sub_1', teacherId, groupIds: [], periodsPerWeek: 5, pattern: 'single', roomIds, locked: false, notes: ''
    });
    // 5 pinned sessions << 35 weekly slots: a genuine pin, not the trap.
    project.lessons = [lesson('les_a', 'c_a', 't_a', ['room_2']), lesson('les_b', 'c_b', 't_b', [])];
    const result = generateTimetable(project, {
      maxAttempts: 4,
      optimizeIterations: 100,
      seed: 5
    });
    expect(result.unplaced).toHaveLength(0);
    const pinned = result.placements.filter((p) => p.lessonId === 'les_a');
    expect(pinned).toHaveLength(5);
    expect(pinned.every((p) => p.roomId === 'room_2')).toBe(true);
  }, 120_000);
});

describe('general-hall pin dropped on load (P1-8)', () => {
  function rawProject(roomNames: string[], pinRoomId: string): Project {
    const project = emptyProject();
    project.classrooms = roomNames.map((name, i) => ({
      id: `room_${i}`,
      name,
      short: `${i}`,
      capacity: 30,
      type: 'عادي' as const,
      building: '',
      blockedSlots: []
    }));
    project.subjects = [
      { id: 'sub_1', name: 'مادة', short: 'م', color: '#000', difficulty: 2, maxPerDay: 2, roomType: null, preferredRoomIds: [], notes: '' }
    ];
    project.teachers = [
      { id: 't_1', name: 'معلم', short: 'م', color: '#000', subjectIds: ['sub_1'], constraints: defaultConstraints(), blockedSlots: [], notes: '' }
    ];
    project.classes = [
      { id: 'c_1', name: 'شعبة', short: 'ش', grade: 'سابع', students: 30, homeRoomId: null, classTeacherId: null, groups: [], blockedSlots: [], maxLessonsDay: null }
    ];
    project.lessons = [
      { id: 'les_1', classId: 'c_1', subjectId: 'sub_1', teacherId: 't_1', groupIds: [], periodsPerWeek: 2, pattern: 'single', roomIds: [pinRoomId], locked: false, notes: '' }
    ];
    return project;
  }

  it('drops the pin when real rooms exist', () => {
    const normalized = normalizeProject(rawProject(['قاعة عامة', 'فصل 101'], 'room_0'));
    expect(normalized.lessons[0].roomIds).toEqual([]);
  });

  it('keeps the pin when the general hall is the only room', () => {
    const normalized = normalizeProject(rawProject(['قاعة عامة'], 'room_0'));
    expect(normalized.lessons[0].roomIds).toEqual(['room_0']);
  });
});

/* ------------------------------------------------------------------ */
/* P2-10 — mustFollow (enabled)                                        */
/* ------------------------------------------------------------------ */

/** One class, two one-session subjects A and B, two teachers. */
function twoSubjectProject(): Project {
  const project = emptyProject();
  project.subjects = [
    { id: 'sub_a', name: 'الرياضيات', short: 'رياضيات', color: '#2563eb', difficulty: 2, maxPerDay: 2, roomType: null, preferredRoomIds: [], notes: '' },
    { id: 'sub_b', name: 'العلوم', short: 'علوم', color: '#7c3aed', difficulty: 2, maxPerDay: 2, roomType: null, preferredRoomIds: [], notes: '' }
  ];
  project.teachers = [
    { id: 't_a', name: 'معلم أ', short: 'أ', color: '#000', subjectIds: ['sub_a'], constraints: defaultConstraints(), blockedSlots: [], notes: '' },
    { id: 't_b', name: 'معلم ب', short: 'ب', color: '#000', subjectIds: ['sub_b'], constraints: defaultConstraints(), blockedSlots: [], notes: '' }
  ];
  project.classes = [
    { id: 'c_1', name: 'شعبة', short: 'ش', grade: 'سابع', students: 30, homeRoomId: null, classTeacherId: null, groups: [], blockedSlots: [], maxLessonsDay: null }
  ];
  project.classrooms = [
    { id: 'room_1', name: 'قاعة', short: 'ق', capacity: 30, type: 'عادي', building: '', blockedSlots: [] }
  ];
  project.lessons = [
    { id: 'les_a', classId: 'c_1', subjectId: 'sub_a', teacherId: 't_a', groupIds: [], periodsPerWeek: 1, pattern: 'single', roomIds: [], locked: false, notes: '' },
    { id: 'les_b', classId: 'c_1', subjectId: 'sub_b', teacherId: 't_b', groupIds: [], periodsPerWeek: 1, pattern: 'single', roomIds: [], locked: false, notes: '' }
  ];
  return project;
}

function mustFollowRelation(hard: boolean) {
  return {
    id: 'rel_1',
    subjectAId: 'sub_a',
    subjectBId: 'sub_b',
    classIds: [] as string[],
    type: 'mustFollow' as const,
    hard,
    enabled: true,
    notes: ''
  };
}

function placement(lessonId: string, day: number, period = 0) {
  return {
    key: `${lessonId}#0`,
    lessonId,
    session: 0,
    block: 0,
    day,
    period,
    roomId: 'room_1',
    locked: false
  };
}

describe('mustFollow soft score (P2-10)', () => {
  it('penalizes an inverted order by exactly 8 per inverted day-step', () => {
    const project = twoSubjectProject();
    project.relations = [mustFollowRelation(false)];
    // A on day 2, B on day 1: maxA − minB + 1 = 2 → penalty 16.
    const violating = [placement('les_a', 2), placement('les_b', 1)];
    const clean = [placement('les_a', 1), placement('les_b', 2)];
    // The two arrangements have identical base scores (same day loads),
    // so the whole difference is the mustFollow penalty.
    expect(computeSoftScore(project, violating) - computeSoftScore(project, clean)).toBe(16);
  });

  it('charges nothing when A precedes B', () => {
    const project = twoSubjectProject();
    project.relations = [mustFollowRelation(false)];
    const clean = [placement('les_a', 1), placement('les_b', 2)];
    const noRelation = twoSubjectProject();
    expect(computeSoftScore(project, clean)).toBe(computeSoftScore(noRelation, clean));
  });
});

describe('mustFollow analysis (P2-10)', () => {
  it('flags an inverted order as an error when hard, a warning when soft', () => {
    const hard = twoSubjectProject();
    hard.relations = [mustFollowRelation(true)];
    hard.placements = [placement('les_a', 2), placement('les_b', 1)];
    const hardIssues = analyzeProject(hard).issues.filter(
      (i) => i.code === 'relation-must-follow'
    );
    expect(hardIssues).toHaveLength(1);
    expect(hardIssues[0].severity).toBe('error');

    const soft = twoSubjectProject();
    soft.relations = [mustFollowRelation(false)];
    soft.placements = [placement('les_a', 2), placement('les_b', 1)];
    const softIssues = analyzeProject(soft).issues.filter(
      (i) => i.code === 'relation-must-follow'
    );
    expect(softIssues).toHaveLength(1);
    expect(softIssues[0].severity).toBe('warning');
  });

  it('flags nothing when the order holds', () => {
    const project = twoSubjectProject();
    project.relations = [mustFollowRelation(true)];
    project.placements = [placement('les_a', 1), placement('les_b', 2)];
    expect(
      analyzeProject(project).issues.filter((i) => i.code === 'relation-must-follow')
    ).toHaveLength(0);
  });
});

describe('mustFollow end to end (P2-10)', () => {
  /** A can only go on days 3–4, B only on days 0–1: A-before-B is impossible. */
  function impossibleOrderProject(hard: boolean): Project {
    const project = twoSubjectProject();
    project.teachers[0].blockedSlots = allSlots([0, 1, 2]);
    project.teachers[1].blockedSlots = allSlots([2, 3, 4]);
    project.relations = [mustFollowRelation(hard)];
    return project;
  }

  it('hard: leaves one unplaced rather than violating the order', () => {
    const project = impossibleOrderProject(true);
    const result = generateTimetable(project, {
      maxAttempts: 4,
      optimizeIterations: 100,
      seed: 7
    });
    expect(result.unplaced.length).toBeGreaterThan(0);
    const analysis = analyzeProject({ ...project, placements: result.placements });
    expect(
      analysis.issues.filter((i) => i.code === 'relation-must-follow')
    ).toHaveLength(0);
  }, 120_000);

  it('soft: places both and flags the violation as a warning', () => {
    const project = impossibleOrderProject(false);
    const result = generateTimetable(project, {
      maxAttempts: 4,
      optimizeIterations: 100,
      seed: 7
    });
    expect(result.unplaced).toHaveLength(0);
    const analysis = analyzeProject({ ...project, placements: result.placements });
    const flagged = analysis.issues.filter((i) => i.code === 'relation-must-follow');
    expect(flagged.length).toBeGreaterThan(0);
    expect(flagged.every((i) => i.severity === 'warning')).toBe(true);
    // The soft penalty is real: the same placements score worse with the
    // relation than without it.
    const without = { ...project, relations: [] };
    expect(computeSoftScore(project, result.placements)).toBeGreaterThan(
      computeSoftScore(without, result.placements)
    );
  }, 120_000);
});

/* ------------------------------------------------------------------ */
/* P3-13 — import accuracy                                             */
/* ------------------------------------------------------------------ */

describe('inferRoomTypeFromName (P3-13)', () => {
  it.each([
    ['مختبر العلوم', 'مختبر علوم'],
    ['مختبر الحاسوب', 'مختبر حاسوب'],
    ['معمل العلوم', 'مختبر علوم'],
    ['معمل الحاسب', 'مختبر حاسوب'],
    ['مختبر', 'مختبر علوم'],
    ['الملعب', 'ملعب'],
    ['الصالة الرياضية', 'ملعب'],
    ['مرسم الفنون', 'مرسم'],
    ['قاعة الموسيقى', 'موسيقى'],
    ['مركز مصادر التعلم', 'قاعة مصادر'],
    ['فصل 101', 'عادي'],
    ['قاعة عامة', 'عادي']
  ] as const)('classifies %s as %s', (name, expected) => {
    expect(inferRoomTypeFromName(name)).toBe(expected);
  });
});

describe('deriveBreaksAfter (P3-13)', () => {
  it('treats only 20-minute-or-longer gaps as breaks', () => {
    const periods = [
      { start: '07:00', end: '07:45' },
      { start: '07:50', end: '08:35' }, // 5-minute gap: passing time
      { start: '08:50', end: '09:35' }, // 15-minute gap: passing time
      { start: '10:00', end: '10:45' } // 25-minute gap: a real break after period 2
    ];
    expect(deriveBreaksAfter(periods)).toEqual([2]);
  });

  it('returns no breaks for back-to-back periods or an empty list', () => {
    expect(
      deriveBreaksAfter([
        { start: '07:00', end: '07:45' },
        { start: '07:45', end: '08:30' }
      ])
    ).toEqual([]);
    expect(deriveBreaksAfter([])).toEqual([]);
  });
});

const MINI_XML = `<?xml version="1.0" encoding="utf-8"?>
<timetable ascttversion="2021.1.9">
  <periods>
    <period period="0" starttime="7:00" endtime="7:45"/>
    <period period="1" starttime="7:50" endtime="8:35"/>
    <period period="2" starttime="8:50" endtime="9:35"/>
    <period period="3" starttime="10:00" endtime="10:45"/>
  </periods>
  <daysdefs>
    <daysdef id="d0" name="الأحد" days="10000"/>
    <daysdef id="d1" name="الاثنين" days="01000"/>
    <daysdef id="d2" name="الثلاثاء" days="00100"/>
    <daysdef id="d3" name="الأربعاء" days="00010"/>
    <daysdef id="d4" name="الخميس" days="00001"/>
  </daysdefs>
  <subjects><subject id="s1" name="العلوم" short="علوم"/></subjects>
  <teachers><teacher id="t1" name="معلم" short="م"/></teachers>
  <classrooms>
    <classroom id="r1" name="مختبر العلوم" short="مختبر" capacity="30"/>
    <classroom id="r2" name="الملعب" short="ملعب" capacity="60"/>
    <classroom id="r3" name="فصل 101" short="101" capacity="30"/>
  </classrooms>
  <classes><class id="c1" name="سابع / أ" short="7أ" classroomids=""/></classes>
  <lessons><lesson id="l1" subjectid="s1" classids="c1" teacherids="t1" periodsperweek="2" periodspercard="1"/></lessons>
  <cards><card lessonid="l1" period="0" days="10000"/></cards>
</timetable>`;

describe('import accuracy on a minimal export (P3-13)', () => {
  it('infers room types, derives breaks, and leaves unpinned lessons unpinned', () => {
    const { project, report } = parseTimetableXml(
      new TextEncoder().encode(MINI_XML),
      'mini.xml'
    );
    expect(project.classrooms.map((r) => r.type)).toEqual([
      'مختبر علوم',
      'ملعب',
      'عادي'
    ]);
    // Only the 25-minute gap (after period 2, index 2) is a break.
    expect(project.settings.breaksAfter).toEqual([2]);
    // No classroomids on the lesson: no pinning.
    expect(project.lessons).toHaveLength(1);
    expect(project.lessons[0].roomIds).toEqual([]);
    expect(report.counts.placements).toBe(1);
    expect(report.counts.pendingSessions).toBe(1);
    expect(report.warnings.some((w) => w.includes('الاستراحة بعد الحصة 3'))).toBe(true);
    expect(report.warnings.some((w) => w.includes('حصتين'))).toBe(true);
    expect(report.warnings.some((w) => w.includes('اسم الملف كاسم مبدئي'))).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* P3-14 — packed-case tests                                           */
/* ------------------------------------------------------------------ */

/**
 * A synthetic packed grid mirroring the production case that failed:
 * 9 classes × 7 subjects × 5 sessions = 315 sessions on exactly
 * 9 × 35 slots, 14 teachers (2 per subject), 15 rooms.
 */
function packedProject(): Project {
  const project = emptyProject();
  project.subjects = Array.from({ length: 7 }, (_, i) => ({
    id: `sub_${i}`,
    name: `مادة ${i + 1}`,
    short: `م${i + 1}`,
    color: '#000',
    difficulty: 2,
    maxPerDay: 2,
    roomType: null,
    preferredRoomIds: [],
    notes: ''
  }));
  project.teachers = Array.from({ length: 14 }, (_, i) => ({
    id: `tea_${i}`,
    name: `معلم ${i + 1}`,
    short: `م${i + 1}`,
    color: '#000',
    subjectIds: [`sub_${Math.floor(i / 2)}`],
    constraints: defaultConstraints(),
    blockedSlots: [],
    notes: ''
  }));
  project.classrooms = Array.from({ length: 15 }, (_, i) => ({
    id: `room_${i}`,
    name: `قاعة ${i + 1}`,
    short: `${i + 1}`,
    capacity: 30,
    type: 'عادي' as const,
    building: '',
    blockedSlots: []
  }));
  project.classes = Array.from({ length: 9 }, (_, i) => ({
    id: `cls_${i}`,
    name: `شعبة ${i + 1}`,
    short: `ش${i + 1}`,
    grade: 'سابع',
    students: 30,
    homeRoomId: `room_${i}`,
    classTeacherId: null,
    groups: [],
    blockedSlots: [],
    maxLessonsDay: null
  }));
  const lessons: Lesson[] = [];
  for (let c = 0; c < 9; c += 1) {
    for (let s = 0; s < 7; s += 1) {
      lessons.push({
        id: `les_${c}_${s}`,
        classId: `cls_${c}`,
        subjectId: `sub_${s}`,
        teacherId: c < 5 ? `tea_${2 * s}` : `tea_${2 * s + 1}`,
        groupIds: [],
        periodsPerWeek: 5,
        pattern: 'single',
        roomIds: [],
        locked: false,
        notes: ''
      });
    }
  }
  project.lessons = lessons;
  return project;
}

function signature(placements: { key: string; day: number; period: number; roomId: string }[]) {
  return [...placements]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((p) => `${p.key}@${p.day}-${p.period}-${p.roomId}`)
    .join('|');
}

describe('packed grid (P3-14)', () => {
  it('places at least 310 of 315 sessions on the synthetic packed grid', () => {
    const project = packedProject();
    const result = generateTimetable(project, {
      maxAttempts: 6,
      optimizeIterations: 100,
      seed: 11
    });
    // Calibrated: this grid places 315/315; the floor leaves 5 sessions
    // of margin so a small solver change does not flip the test, while
    // any real packed-case regression still fails it.
    expect(result.placements.length).toBeGreaterThanOrEqual(310);
    expect(result.unplaced.length).toBeLessThanOrEqual(5);
  }, 180_000);

  it('different seeds can produce different timetables', () => {
    const seen = new Set<string>();
    for (const seed of [1, 2, 3]) {
      const result = generateTimetable(packedProject(), {
        maxAttempts: 3,
        optimizeIterations: 50,
        seed
      });
      seen.add(signature(result.placements));
    }
    expect(seen.size).toBeGreaterThan(1);
  }, 180_000);
});

describe('bestPartial comes back optimized (P3-14)', () => {
  it('returns only the impossible lesson unplaced, scored after optimization', () => {
    const project = createDemoProject();
    project.placements = [];
    // A lesson whose teacher is blocked on every slot can never be placed.
    project.teachers.push({
      id: 't_x',
      name: 'معلم مستحيل',
      short: 'م',
      color: '#000',
      subjectIds: ['sub_1'],
      constraints: defaultConstraints(),
      blockedSlots: allSlots([0, 1, 2, 3, 4]),
      notes: ''
    });
    project.lessons.push({
      id: 'les_x',
      classId: 'cls_1',
      subjectId: 'sub_1',
      teacherId: 't_x',
      groupIds: [],
      periodsPerWeek: 1,
      pattern: 'single',
      roomIds: [],
      locked: false,
      notes: ''
    });
    const result = generateTimetable(project, {
      maxAttempts: 4,
      optimizeIterations: 100,
      seed: 7
    });
    expect(result.unplaced).toEqual(['les_x#0']);
    expect(result.attempts).toBe(4);
    // The returned partial is scored after its optimization pass (P0-3).
    expect(result.score).toBe(computeSoftScore(project, result.placements));
  }, 180_000);

  it('the optimizer improves a deliberately ruined timetable', () => {
    const project = createDemoProject();
    project.placements = [];
    const good = generateTimetable(project, {
      maxAttempts: 2,
      optimizeIterations: 100,
      seed: 7
    });
    expect(good.unplaced).toHaveLength(0);
    // Ruin it: cram every session onto day 0 (huge daily imbalance).
    const ruined = good.placements.map((p) => ({ ...p, day: 0 }));
    const ruinedScore = computeSoftScore(project, ruined);
    expect(ruinedScore).toBeGreaterThan(good.score);
    const improved = optimizePlacements(project, ruined, {
      iterations: 500,
      timeLimitMs: 60000,
      seed: 3
    });
    expect(computeSoftScore(project, improved)).toBeLessThan(ruinedScore);
  }, 180_000);
});
