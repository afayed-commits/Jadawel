import type {
  Analysis,
  ClassDayLoad,
  Classroom,
  GenerationOptions,
  GenerationResult,
  ID,
  Lesson,
  Metrics,
  Placement,
  Project,
  Relation,
  SchoolClass,
  Subject,
  Teacher,
  TeacherLoad,
  TimetableIssue
} from './types';
import { slotKey } from './types';

/* ------------------------------------------------------------------ */
/* Session expansion                                                   */
/* ------------------------------------------------------------------ */

export interface SessionDef {
  key: string;
  lessonId: ID;
  session: number;
  block: number;
  blockSize: number;
  classId: ID;
  teacherId: ID;
  subjectId: ID;
  groupIds: ID[];
  roomIds: ID[];
  pattern: 'single' | 'double';
}

export function expandSessions(project: Project): SessionDef[] {
  const out: SessionDef[] = [];
  for (const lesson of project.lessons) {
    const n = Math.max(0, Math.floor(lesson.periodsPerWeek));
    for (let i = 0; i < n; i += 1) {
      const block = lesson.pattern === 'double' ? Math.floor(i / 2) : i;
      const blockSize =
        lesson.pattern === 'double' ? (i % 2 === 0 && i + 1 < n ? 2 : 1) : 1;
      out.push({
        key: `${lesson.id}#${i}`,
        lessonId: lesson.id,
        session: i,
        block,
        blockSize,
        classId: lesson.classId,
        teacherId: lesson.teacherId,
        subjectId: lesson.subjectId,
        groupIds: lesson.groupIds,
        roomIds: lesson.roomIds,
        pattern: lesson.pattern
      });
    }
  }
  return out;
}

export function sessionsByBlock(project: Project): Map<string, SessionDef[]> {
  const map = new Map<string, SessionDef[]>();
  for (const s of expandSessions(project)) {
    const key = `${s.lessonId}::${s.block}`;
    const arr = map.get(key) ?? [];
    arr.push(s);
    map.set(key, arr);
  }
  return map;
}

function blockKey(s: SessionDef): string {
  return `${s.lessonId}::${s.block}`;
}

/* ------------------------------------------------------------------ */
/* Seeded RNG                                                          */
/* ------------------------------------------------------------------ */

function mulberry32(a: number) {
  return function rnd() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* Lookup helpers                                                      */
/* ------------------------------------------------------------------ */

export interface Ctx {
  project: Project;
  subjects: Map<ID, Subject>;
  teachers: Map<ID, Teacher>;
  classes: Map<ID, SchoolClass>;
  rooms: Map<ID, Classroom>;
  lessons: Map<ID, Lesson>;
  activeDays: number[];
  periods: number;
  breaksAfter: Set<number>;
  hardRelations: Relation[];
  allRelations: Relation[];
  /** Total weekly sessions per teacher (sum of periodsPerWeek). P1-6. */
  teacherTotalLessons: Map<ID, number>;
  /**
   * Weekly sessions pinned to each room (sum of periodsPerWeek over the
   * lessons whose roomIds include it). P1-8: a pin is only honoured as an
   * exclusive list while it is satisfiable — when the pinned sessions
   * exceed the room's weekly slots the pin degrades to a weak preference.
   */
  roomPinSessions: Map<ID, number>;
  /** Weekly slots a single room can serve (active days × periods). P1-8. */
  slotsPerWeek: number;
  /**
   * MRV cache (P1-6): candidate count of each block on the empty grid,
   * computed once per generation in generateTimetable. Absent outside
   * generation (e.g. optimize/repair), where difficulty falls back to the
   * static terms only.
   */
  mrvCounts?: Map<string, number>;
}

function makeCtx(project: Project): Ctx {
  const periods = project.settings.periods.length;
  const activeDays = [...project.settings.activeDays].filter(
    (d) => d >= 0 && d < 7
  );
  const teacherTotalLessons = new Map<ID, number>();
  const roomPinSessions = new Map<ID, number>();
  for (const lesson of project.lessons) {
    const n = Math.max(0, Math.floor(lesson.periodsPerWeek));
    if (n > 0) {
      teacherTotalLessons.set(lesson.teacherId, (teacherTotalLessons.get(lesson.teacherId) ?? 0) + n);
      for (const roomId of lesson.roomIds) {
        roomPinSessions.set(roomId, (roomPinSessions.get(roomId) ?? 0) + n);
      }
    }
  }
  return {
    project,
    subjects: new Map(project.subjects.map((s) => [s.id, s])),
    teachers: new Map(project.teachers.map((t) => [t.id, t])),
    classes: new Map(project.classes.map((c) => [c.id, c])),
    rooms: new Map(project.classrooms.map((r) => [r.id, r])),
    lessons: new Map(project.lessons.map((l) => [l.id, l])),
    activeDays,
    periods,
    breaksAfter: new Set(project.settings.breaksAfter),
    hardRelations: project.relations.filter((r) => r.enabled && r.hard),
    allRelations: project.relations.filter((r) => r.enabled),
    teacherTotalLessons,
    roomPinSessions,
    slotsPerWeek: activeDays.length * periods
  };
}

function groupSet(lesson: Lesson, cls: SchoolClass | undefined): Set<string> {
  if (!cls) return new Set(['__missing__']);
  const ids = cls.groups.length ? cls.groups.map((g) => g.id) : [`__class_${cls.id}`];
  if (!lesson.groupIds.length) return new Set(ids);
  return new Set(lesson.groupIds.filter((id) => ids.includes(id)));
}

function intersects(a: Set<string>, b: Set<string>): boolean {
  for (const x of a) if (b.has(x)) return true;
  return false;
}

/**
 * Rooms a lesson may use, in preference order.
 *
 * P1-8 — a pinned room is an exclusive list only while the pin is
 * satisfiable. The import used to pin every lesson to a single shared
 * room (e.g. one general hall), which capped generation at that room's
 * weekly slots (35 sessions) even with 15 rooms in the project. When the
 * lessons pinned to a room need more weekly sessions than the room has
 * slots, the pin degrades to a WEAK preference: the pinned rooms come
 * first, then the class home room, then the remaining rooms by capacity —
 * so the room is still preferred, but it no longer blocks the rest.
 * A genuine pin (few lessons on a lab, say) stays exclusive.
 */
function roomCandidates(ctx: Ctx, lesson: Lesson, cls: SchoolClass | undefined): Classroom[] {
  const all = [...ctx.rooms.values()];
  const capacity = cls?.students ?? 0;
  const fits = (r: Classroom) => !capacity || r.capacity >= capacity;
  const byCapacity = all.filter(fits);
  const subject = ctx.subjects.get(lesson.subjectId);
  const sortByName = (rooms: Classroom[]) =>
    [...rooms].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  /** Keep only rooms the class fits in; fall back to the full list when none fit. */
  const applyCapacity = (rooms: Classroom[], keepOrder: boolean) => {
    const withCapacity = rooms.filter(fits);
    const list = withCapacity.length ? withCapacity : rooms;
    return keepOrder ? list : sortByName(list);
  };
  /** Split pinned room ids into exclusive pins and over-subscribed (weak) ones. */
  const splitPins = (ids: ID[]): { exclusive: Classroom[]; weak: Classroom[] } => {
    const exclusive: Classroom[] = [];
    const weak: Classroom[] = [];
    for (const id of ids) {
      const room = ctx.rooms.get(id);
      if (!room) continue;
      if ((ctx.roomPinSessions.get(id) ?? 0) > ctx.slotsPerWeek) weak.push(room);
      else exclusive.push(room);
    }
    return { exclusive, weak };
  };
  /** Weak-preference list: pinned rooms first, then home room, then the rest. */
  const weakList = (pinned: Classroom[]): Classroom[] => {
    const list = [...pinned];
    if (cls?.homeRoomId) {
      const home = ctx.rooms.get(cls.homeRoomId);
      if (home && !list.some((r) => r.id === home.id)) list.push(home);
    }
    for (const r of byCapacity.length ? byCapacity : all) {
      if (!list.some((x) => x.id === r.id)) list.push(r);
    }
    return list;
  };

  if (lesson.roomIds.length) {
    const { exclusive, weak } = splitPins(lesson.roomIds);
    if (exclusive.length) return applyCapacity(exclusive, false);
    return applyCapacity(weakList(weak), true);
  }
  if (subject?.preferredRoomIds.length) {
    const { exclusive, weak } = splitPins(subject.preferredRoomIds);
    if (exclusive.length) return applyCapacity(exclusive, false);
    return applyCapacity(weakList(weak), true);
  }
  if (subject?.roomType) {
    const typed = all.filter((r) => r.type === subject.roomType);
    if (typed.length) return applyCapacity(typed, false);
  }
  if (cls?.homeRoomId) {
    const home = ctx.rooms.get(cls.homeRoomId);
    if (home) return applyCapacity([home], false);
  }
  return applyCapacity(byCapacity.length ? byCapacity : all, false);
}

/* ------------------------------------------------------------------ */
/* Feasibility                                                         */
/* ------------------------------------------------------------------ */

function teacherDayPeriods(
  ctx: Ctx,
  placements: Placement[],
  teacherId: ID,
  day: number
): number[] {
  const res: number[] = [];
  for (const p of placements) {
    const l = ctx.lessons.get(p.lessonId);
    if (l?.teacherId === teacherId && p.day === day) res.push(p.period);
  }
  return res;
}

function longestRun(periods: number[]): number {
  const set = [...new Set(periods)].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let prev = -2;
  for (const p of set) {
    run = p === prev + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = p;
  }
  return best;
}

function relationBuddy(
  ctx: Ctx,
  relation: Relation,
  subjectId: ID
): ID | null {
  if (relation.subjectAId === subjectId) return relation.subjectBId;
  if (relation.subjectBId === subjectId) return relation.subjectAId;
  return null;
}

function relationApplies(relation: Relation, classId: ID): boolean {
  return relation.classIds.length === 0 || relation.classIds.includes(classId);
}

interface BlockCandidate {
  day: number;
  period: number;
  roomId: ID;
  cost: number;
}

function blockFeasible(
  ctx: Ctx,
  remaining: Placement[],
  blockSessions: SessionDef[],
  lesson: Lesson,
  cls: SchoolClass | undefined,
  subject: Subject | undefined,
  teacher: Teacher | undefined,
  day: number,
  start: number,
  roomId: ID
): boolean {
  const len = blockSessions.length;
  if (!cls || !teacher || !subject) return false;
  if (!ctx.activeDays.includes(day)) return false;
  if (start < 0 || start + len > ctx.periods) return false;
  for (let i = 0; i < len - 1; i += 1) {
    if (ctx.breaksAfter.has(start + i)) return false;
  }
  if (teacher.constraints.avoidFirst && start === 0) return false;
  if (teacher.constraints.avoidLast && start + len - 1 === ctx.periods - 1) return false;
  const blockedTeacher = new Set(teacher.blockedSlots);
  const blockedClass = new Set(cls.blockedSlots);
  const room = ctx.rooms.get(roomId);
  if (!room) return false;
  const blockedRoom = new Set(room.blockedSlots);

  for (let i = 0; i < len; i += 1) {
    const period = start + i;
    const sk = slotKey(day, period);
    if (blockedTeacher.has(sk) || blockedClass.has(sk) || blockedRoom.has(sk)) return false;
  }

  const groups = groupSet(lesson, cls);
  for (let i = 0; i < len; i += 1) {
    const period = start + i;
    for (const p of remaining) {
      if (p.day !== day || p.period !== period) continue;
      const otherLesson = ctx.lessons.get(p.lessonId);
      if (!otherLesson) continue;
      if (otherLesson.teacherId === lesson.teacherId) return false;
      if (p.roomId === roomId) return false;
      if (otherLesson.classId === cls.id) {
        const otherGroups = groupSet(otherLesson, ctx.classes.get(otherLesson.classId));
        if (intersects(groups, otherGroups)) return false;
      }
    }
  }

  // Teacher daily / weekly constraints
  const tdPeriods = teacherDayPeriods(ctx, remaining, teacher.id, day);
  const teacherMaxDay = teacher.constraints.maxLessonsDay;
  if (teacherMaxDay != null && tdPeriods.length + len > teacherMaxDay) return false;
  const teacherMaxConsecutive = teacher.constraints.maxConsecutive;
  if (teacherMaxConsecutive != null) {
    const combined = [...tdPeriods];
    for (let i = 0; i < len; i += 1) combined.push(start + i);
    if (longestRun(combined) > teacherMaxConsecutive) return false;
  }
  const maxDays = teacher.constraints.maxDays;
  if (maxDays != null) {
    const days = new Set(
      remaining
        .filter((p) => ctx.lessons.get(p.lessonId)?.teacherId === teacher.id)
        .map((p) => p.day)
    );
    days.add(day);
    if (days.size > maxDays) return false;
  }

  // Class daily limits
  const classDayCount = remaining.filter((p) => {
    const l = ctx.lessons.get(p.lessonId);
    return l?.classId === cls.id && p.day === day;
  }).length;
  const classMax = cls.maxLessonsDay ?? ctx.project.settings.defaultMaxLessonsPerDay;
  if (classDayCount + len > classMax) return false;

  // Same subject per day
  const subjectCount = remaining.filter((p) => {
    const l = ctx.lessons.get(p.lessonId);
    return l?.classId === cls.id && l.subjectId === lesson.subjectId && p.day === day;
  }).length;
  if (subjectCount + len > subject.maxPerDay) return false;

  // Hard relations
  for (const rel of ctx.hardRelations) {
    if (!relationApplies(rel, cls.id)) continue;
    const buddy = relationBuddy(ctx, rel, lesson.subjectId);
    if (!buddy) continue;
    if (rel.type === 'mustFollow') {
      // P2-10 — subject A must sit on a strictly earlier day than subject
      // B for this class. Placing A: any B on this day or earlier breaks
      // the order; placing B: any A on this day or later breaks it.
      if (rel.subjectAId === rel.subjectBId) continue;
      const placingA = lesson.subjectId === rel.subjectAId;
      for (const p of remaining) {
        const l = ctx.lessons.get(p.lessonId);
        if (!l || l.classId !== cls.id || l.subjectId !== buddy) continue;
        if (placingA && p.day <= day) return false;
        if (!placingA && p.day >= day) return false;
      }
      continue;
    }
    const buddyPeriods = remaining
      .filter((p) => {
        const l = ctx.lessons.get(p.lessonId);
        return l?.classId === cls.id && l.subjectId === buddy && p.day === day;
      })
      .map((p) => p.period);
    if (!buddyPeriods.length) continue;
    if (rel.type === 'notSameDay') return false;
    if (rel.type === 'notConsecutive') {
      for (const bp of buddyPeriods) {
        if (bp === start - 1 || bp === start + len) return false;
      }
    }
  }

  return true;
}

function quickCandidateCost(
  ctx: Ctx,
  placements: Placement[],
  blockSessions: SessionDef[],
  lesson: Lesson,
  cls: SchoolClass | undefined,
  subject: Subject | undefined,
  teacher: Teacher | undefined,
  day: number,
  start: number,
  roomId: ID,
  rnd: () => number
): number {
  const len = blockSessions.length;
  if (!cls || !subject || !teacher) return 1e9;
  const w = ctx.project.settings.weights;
  let cost = rnd() * 0.8;

  const teacherPeriods: number[] = [];
  const classPeriods: number[] = [];
  for (const p of placements) {
    const l = ctx.lessons.get(p.lessonId);
    if (!l) continue;
    if (l.teacherId === teacher.id && p.day === day) teacherPeriods.push(p.period);
    if (l.classId === cls.id && p.day === day) classPeriods.push(p.period);
  }
  for (let i = 0; i < len; i += 1) {
    teacherPeriods.push(start + i);
    classPeriods.push(start + i);
  }
  const teacherGap =
    teacherPeriods.length > 1
      ? Math.max(...teacherPeriods) - Math.min(...teacherPeriods) + 1 - new Set(teacherPeriods).size
      : 0;
  const classGap =
    classPeriods.length > 1
      ? Math.max(...classPeriods) - Math.min(...classPeriods) + 1 - new Set(classPeriods).size
      : 0;
  cost += teacherGap * w.teacherGap * 0.5 + classGap * w.classGap;

  const sameSubjectSameDay = placements.filter((p) => {
    const l = ctx.lessons.get(p.lessonId);
    return l?.classId === cls.id && l.subjectId === lesson.subjectId && p.day === day;
  });
  if (sameSubjectSameDay.length) cost += w.spread * 3;

  const badPeriod = subject.difficulty >= 3 && start >= 4;
  if (badPeriod) cost += 4;
  if (subject.difficulty <= 1 && start === 0) cost += 1;

  if (subject.preferredRoomIds.length && !subject.preferredRoomIds.includes(roomId)) {
    cost += w.roomPreference * 2;
  }

  const classDaily = ctx.activeDays.map(
    (d) =>
      placements.filter((p) => {
        const l = ctx.lessons.get(p.lessonId);
        return l?.classId === cls.id && p.day === d;
      }).length + (d === day ? len : 0)
  );
  const avg = classDaily.reduce((a, b) => a + b, 0) / Math.max(1, classDaily.length);
  const current = classDaily[ctx.activeDays.indexOf(day)] ?? 0;
  cost += Math.abs(current - avg) * w.dailyBalance;

  return cost;
}

function candidatesForBlock(
  ctx: Ctx,
  placements: Placement[],
  blockSessions: SessionDef[],
  rnd: () => number
): BlockCandidate[] {
  const first = blockSessions[0];
  const lesson = ctx.lessons.get(first.lessonId);
  if (!lesson) return [];
  const cls = ctx.classes.get(lesson.classId);
  const subject = ctx.subjects.get(lesson.subjectId);
  const teacher = ctx.teachers.get(lesson.teacherId);
  if (!cls || !subject || !teacher) return [];
  const rooms = roomCandidates(ctx, lesson, cls);
  const list: BlockCandidate[] = [];
  for (const day of ctx.activeDays) {
    for (let start = 0; start + blockSessions.length <= ctx.periods; start += 1) {
      let breakBlocked = false;
      for (let i = 0; i < blockSessions.length - 1; i += 1) {
        if (ctx.breaksAfter.has(start + i)) {
          breakBlocked = true;
          break;
        }
      }
      if (breakBlocked) continue;
      for (const room of rooms) {
        if (
          !blockFeasible(
            ctx,
            placements,
            blockSessions,
            lesson,
            cls,
            subject,
            teacher,
            day,
            start,
            room.id
          )
        ) {
          continue;
        }
        list.push({
          day,
          period: start,
          roomId: room.id,
          cost: quickCandidateCost(
            ctx,
            placements,
            blockSessions,
            lesson,
            cls,
            subject,
            teacher,
            day,
            start,
            room.id,
            rnd
          )
        });
      }
    }
  }
  list.sort((a, b) => a.cost - b.cost);
  return list;
}

function placementsForBlock(
  blockSessions: SessionDef[],
  day: number,
  start: number,
  roomId: ID
): Placement[] {
  return blockSessions.map((s, i) => ({
    key: s.key,
    lessonId: s.lessonId,
    session: s.session,
    block: s.block,
    day,
    period: start + i,
    roomId,
    locked: false
  }));
}

/* ------------------------------------------------------------------ */
/* Soft score                                                          */
/* ------------------------------------------------------------------ */

export function computeSoftScore(project: Project, placements: Placement[]): number {
  const ctx = makeCtx(project);
  const w = project.settings.weights;
  let score = 0;

  const teacherDays = new Map<string, number[]>();
  const classDays = new Map<string, number[]>();
  const classDayCounts = new Map<string, number>();
  const subjectKey = (c: ID, s: ID, d: number) => `${c}|${s}|${d}`;
  const subjectDays = new Map<string, number>();
  const consecutive = new Map<string, Set<number>>();

  for (const p of placements) {
    const l = ctx.lessons.get(p.lessonId);
    if (!l) continue;
    const tk = `${l.teacherId}|${p.day}`;
    const ck = `${l.classId}|${p.day}`;
    if (!teacherDays.has(tk)) teacherDays.set(tk, []);
    teacherDays.get(tk)!.push(p.period);
    if (!classDays.has(ck)) classDays.set(ck, []);
    classDays.get(ck)!.push(p.period);
    classDayCounts.set(ck, (classDayCounts.get(ck) ?? 0) + 1);
    const sk = subjectKey(l.classId, l.subjectId, p.day);
    subjectDays.set(sk, (subjectDays.get(sk) ?? 0) + 1);
    const pk = `${l.classId}|${l.subjectId}|${p.day}`;
    if (!consecutive.has(pk)) consecutive.set(pk, new Set());
    consecutive.get(pk)!.add(p.period);
  }

  for (const [key, periods] of teacherDays) {
    const teacherId = key.split('|')[0];
    const teacher = ctx.teachers.get(teacherId);
    const gaps =
      periods.length > 1
        ? Math.max(...periods) - Math.min(...periods) + 1 - new Set(periods).size
        : 0;
    score += gaps * w.teacherGap;
    if (teacher) {
      const limit = teacher.constraints.maxConsecutive ?? project.settings.defaultMaxConsecutive;
      const excess = Math.max(0, longestRun(periods) - limit);
      score += excess * w.consecutive * 4;
    }
  }

  for (const [, periods] of classDays) {
    const gaps =
      periods.length > 1
        ? Math.max(...periods) - Math.min(...periods) + 1 - new Set(periods).size
        : 0;
    score += gaps * w.classGap;
  }

  for (const [, count] of subjectDays) {
    if (count > 1) score += (count - 1) * w.spread;
  }

  for (const [key, set] of consecutive) {
    const lesson = project.lessons.find(
      (l) => `${l.classId}|${l.subjectId}` === key.split('|').slice(0, 2).join('|')
    );
    if (!lesson || lesson.pattern === 'double') continue;
    const arr = [...set].sort((a, b) => a - b);
    for (let i = 1; i < arr.length; i += 1) {
      if (arr[i] === arr[i - 1] + 1) score += w.spread * 2;
    }
  }

  // Daily balance per class
  const days = project.settings.activeDays;
  for (const cls of project.classes) {
    const loads = days.map((d) => classDayCounts.get(`${cls.id}|${d}`) ?? 0);
    const avg = loads.reduce((a, b) => a + b, 0) / Math.max(1, loads.length);
    score += loads.reduce((a, b) => a + Math.abs(b - avg), 0) * w.dailyBalance;
  }

  // Teacher windows per week limits
  for (const teacher of project.teachers) {
    const gapsByDay = days.map((d) => {
      const periods = teacherDays.get(`${teacher.id}|${d}`) ?? [];
      return periods.length > 1
        ? Math.max(...periods) - Math.min(...periods) + 1 - new Set(periods).size
        : 0;
    });
    const weekly = gapsByDay.reduce((a, b) => a + b, 0);
    if (teacher.constraints.maxWindowsWeek != null) {
      score += Math.max(0, weekly - teacher.constraints.maxWindowsWeek) * 10;
    }
    if (teacher.constraints.maxWindowsDay != null) {
      for (const g of gapsByDay) {
        score += Math.max(0, g - teacher.constraints.maxWindowsDay) * 10;
      }
    }
    if (teacher.constraints.minLessonsDay != null) {
      for (const d of days) {
        const count = (teacherDays.get(`${teacher.id}|${d}`) ?? []).length;
        if (count > 0 && count < teacher.constraints.minLessonsDay) score += 4;
      }
    }
  }

  // Soft relations
  for (const rel of ctx.allRelations) {
    if (rel.hard) continue;
    for (const cls of project.classes) {
      if (!relationApplies(rel, cls.id)) continue;
      for (const day of days) {
        const a = subjectDays.get(subjectKey(cls.id, rel.subjectAId, day)) ?? 0;
        const b = subjectDays.get(subjectKey(cls.id, rel.subjectBId, day)) ?? 0;
        if (rel.type === 'notSameDay' && a > 0 && b > 0) score += 8;
      }
    }
  }

  // Soft mustFollow (P2-10): subject A must precede subject B in the week.
  // The penalty grows with how far the order is inverted (latest day of A
  // minus earliest day of B), so the annealer has a gradient to climb down.
  for (const rel of ctx.allRelations) {
    if (rel.hard || rel.type !== 'mustFollow' || rel.subjectAId === rel.subjectBId) continue;
    for (const cls of project.classes) {
      if (!relationApplies(rel, cls.id)) continue;
      let maxA = -1;
      let minB = Number.POSITIVE_INFINITY;
      for (const day of days) {
        if ((subjectDays.get(subjectKey(cls.id, rel.subjectAId, day)) ?? 0) > 0) {
          maxA = Math.max(maxA, day);
        }
        if ((subjectDays.get(subjectKey(cls.id, rel.subjectBId, day)) ?? 0) > 0) {
          minB = Math.min(minB, day);
        }
      }
      if (maxA >= 0 && minB !== Number.POSITIVE_INFINITY && maxA >= minB) {
        score += 8 * (maxA - minB + 1);
      }
    }
  }

  return score;
}

/* ------------------------------------------------------------------ */
/* Generate                                                            */
/* ------------------------------------------------------------------ */

export function sessionDifficulty(s: SessionDef, ctx: Ctx): number {
  const teacher = ctx.teachers.get(s.teacherId);
  const subject = ctx.subjects.get(s.subjectId);
  let d = 0;
  if (s.blockSize > 1) d += 100;
  if (subject?.difficulty === 3) d += 30;
  if (teacher?.constraints.maxDays != null) d += 12;
  if (teacher?.constraints.avoidFirst || teacher?.constraints.avoidLast) d += 6;
  d += (subject?.maxPerDay ?? 2) <= 1 ? 10 : 0;
  // P1-6 — true most-constrained-first: a teacher's total weekly load
  // (a 25-session teacher is far more constrained than a 4-session one),
  // plus an MRV term — the fewer feasible slots a block has on the empty
  // grid, the harder it is to place, so it goes first.
  d += (ctx.teacherTotalLessons.get(s.teacherId) ?? 0) * 2;
  const mrv = ctx.mrvCounts?.get(blockKey(s));
  if (mrv != null) d += Math.max(0, 40 - mrv);
  return d;
}

/**
 * Build a difficulty context for a project: the lookup context plus the
 * MRV candidate counts of every block on the empty grid, computed once
 * (P1-6). generateTimetable uses this; tests use it to inspect the
 * hardest-first ordering without running a full generation. A fixed dummy
 * RNG is used so counting never perturbs any attempt stream.
 */
export function difficultyContext(project: Project): Ctx {
  const ctx = makeCtx(project);
  const blocks = sessionsByBlock(project);
  const mrvCounts = new Map<string, number>();
  const mrvRnd = mulberry32(987654321);
  for (const [key, sessions] of blocks) {
    mrvCounts.set(key, candidatesForBlock(ctx, [], sessions, mrvRnd).length);
  }
  ctx.mrvCounts = mrvCounts;
  return ctx;
}

/**
 * P2-12 — Fisher–Yates shuffle inside each contiguous run of equal
 * difficulty. Items of different difficulty keep their relative order
 * (most-constrained-first is preserved); ties are broken differently on
 * every attempt. A correct Fisher–Yates picks the swap partner uniformly
 * from the not-yet-shuffled prefix of the group — the old code swapped
 * each element with a random one with probability 0.55, a biased,
 * non-uniform shuffle across all bands.
 */
export function shuffleWithinDifficultyGroups<T>(
  items: T[],
  difficulty: (item: T) => number,
  rnd: () => number
): void {
  let groupStart = 0;
  for (let i = 1; i <= items.length; i += 1) {
    if (i === items.length || difficulty(items[i]) !== difficulty(items[groupStart])) {
      for (let j = i - 1; j > groupStart; j -= 1) {
        const k = groupStart + Math.floor(rnd() * (j - groupStart + 1));
        const tmp = items[j];
        items[j] = items[k];
        items[k] = tmp;
      }
      groupStart = i;
    }
  }
}

/**
 * P1-5 — derive a distinct, deterministic seed for one best-of-N run from
 * the generation's base seed. Different runs explore different
 * timetables; the same base seed reproduces the same set of runs.
 */
export function deriveRunSeed(baseSeed: number, run: number): number {
  return ((baseSeed + run * 7919) >>> 0);
}

/**
 * P1-5 — pick the best of several generation runs: fewest unplaced
 * sessions first, then the lowest soft score. Ties keep the earliest run
 * (stable). Returns null when there are no runs.
 */
export function pickBestGeneration(results: GenerationResult[]): GenerationResult | null {
  let best: GenerationResult | null = null;
  for (const result of results) {
    if (
      !best ||
      result.unplaced.length < best.unplaced.length ||
      (result.unplaced.length === best.unplaced.length && result.score < best.score)
    ) {
      best = result;
    }
  }
  return best;
}

export function generateTimetable(
  project: Project,
  options: GenerationOptions = {}
): GenerationResult {
  const started = Date.now();
  const ctx = difficultyContext(project);
  const allSessions = expandSessions(project);
  const blocks = sessionsByBlock(project);
  const respectLocks = options.respectLocks !== false;
  const fixed = respectLocks ? project.placements.filter((p) => p.locked) : [];
  const lockedKeys = new Set(fixed.map((p) => p.key));
  const attempts = Math.max(1, options.maxAttempts ?? 40);
  const rnd = mulberry32(options.seed ?? 20261111);

  const basePlacedKeys = new Set(fixed.map((p) => p.key));
  // Best partial attempt so far, selected by placed count first and by soft
  // score on ties (P0-3): a fuller timetable wins, but among equally full
  // ones the better-balanced one does.
  const bestPartial = { placements: [...fixed], count: 0, score: Number.POSITIVE_INFINITY };
  let best: GenerationResult | null = null;
  // P1-9 — consecutive attempts without improving the best result. The
  // loop runs to maxAttempts unless this reaches the patience limit.
  let staleAttempts = 0;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const placements = fixed.map((p) => ({ ...p }));
    const placed = new Set(basePlacedKeys);
    const openBlocks = [...blocks.entries()].filter(([, sessions]) =>
      sessions.every((s) => !lockedKeys.has(s.key))
    );
    openBlocks.sort((a, b) => {
      const da = sessionDifficulty(a[1][0], ctx);
      const db = sessionDifficulty(b[1][0], ctx);
      if (da !== db) return db - da;
      return a[0].localeCompare(b[0]);
    });
    if (attempt > 0) {
      // P2-12 — Fisher–Yates shuffle inside each equal-difficulty group
      // (see shuffleWithinDifficultyGroups).
      shuffleWithinDifficultyGroups(
        openBlocks,
        (entry) => sessionDifficulty(entry[1][0], ctx),
        rnd
      );
    }

    const skippedBlocks: string[] = [];
    for (const [, sessions] of openBlocks) {
      if (sessions.every((s) => placed.has(s.key))) continue;
      const candidates = candidatesForBlock(ctx, placements, sessions, rnd);
      if (!candidates.length) {
        // P0-2: skip this block and keep placing the rest instead of
        // discarding the whole attempt. A skipped block cannot become
        // placeable later in the same attempt (free slots only shrink),
        // but the easier blocks after it still can.
        skippedBlocks.push(blockKey(sessions[0]));
        continue;
      }
      const pickWindow = attempt === 0 ? 1 : Math.min(3, candidates.length);
      const index = attempt === 0 ? 0 : Math.floor(rnd() * pickWindow);
      const chosen = candidates[index];
      const newPlacements = placementsForBlock(sessions, chosen.day, chosen.period, chosen.roomId);
      placements.push(...newPlacements);
      for (const s of sessions) placed.add(s.key);
    }
    const failed = skippedBlocks.length > 0;

    // Track the best partial attempt by placed count, then soft score.
    if (placements.length >= bestPartial.count) {
      const partialScore = computeSoftScore(project, placements);
      if (placements.length > bestPartial.count || partialScore < bestPartial.score) {
        bestPartial.placements = placements.map((p) => ({ ...p }));
        bestPartial.count = placements.length;
        bestPartial.score = partialScore;
      }
    }
    if (failed) {
      // A failed attempt never improves the best result; count it toward
      // the patience limit (P1-9) instead of looping forever on dead ends.
      staleAttempts += 1;
      if (staleAttempts >= 10) break;
      continue;
    }

    const optimized = optimizePlacements(project, placements, {
      iterations: options.optimizeIterations ?? 900,
      timeLimitMs: options.optimizeTimeLimitMs ?? 900,
      seed: (options.seed ?? 20261111) + attempt * 17
    });
    const score = computeSoftScore(project, optimized);
    const unplaced = allSessions.filter((s) => !optimized.some((p) => p.key === s.key)).map((s) => s.key);
    const result: GenerationResult = {
      placements: optimized,
      unplaced,
      score,
      attempts: attempt + 1,
      milliseconds: Date.now() - started,
      success: unplaced.length === 0
    };
    // P1-9 — keep searching until maxAttempts, or stop after 10
    // consecutive attempts without improvement in the best result. (The
    // old code stopped after two successful attempts, so best-of-N never
    // really happened and the score stopped improving after the first win.)
    const improved =
      !best || score < best.score || (best.unplaced.length > 0 && unplaced.length === 0);
    if (improved) {
      best = result;
      staleAttempts = 0;
    } else {
      staleAttempts += 1;
      if (staleAttempts >= 10) break;
    }
  }

  if (best) {
    best.milliseconds = Date.now() - started;
    return best;
  }

  // No attempt placed every session: polish the best partial result before
  // returning it (P0-3) instead of handing back raw greedy output, then try
  // to place the sessions that are still unplaced (P0-1).
  const optimizedPartial = optimizePlacements(project, bestPartial.placements, {
    iterations: 1500,
    timeLimitMs: 1500,
    seed: (options.seed ?? 20261111) + attempts * 17
  });
  const repaired = repairUnplaced(project, optimizedPartial, {
    rounds: 3,
    seed: (options.seed ?? 20261111) + attempts * 17 + 1
  });
  const repairedUnplaced = allSessions
    .filter((s) => !repaired.some((p) => p.key === s.key))
    .map((s) => s.key);
  return {
    placements: repaired,
    unplaced: repairedUnplaced,
    score: computeSoftScore(project, repaired),
    attempts,
    milliseconds: Date.now() - started,
    success: repairedUnplaced.length === 0
  };
}

/* ------------------------------------------------------------------ */
/* Optimize                                                            */
/* ------------------------------------------------------------------ */

export interface OptimizeOptions {
  iterations?: number;
  timeLimitMs?: number;
  seed?: number;
  /**
   * Initial annealing temperature. When omitted it is calibrated from the
   * score deltas of the first 50 iterations (P1-7): T0 = 0.75 × median
   * |Δscore|, clamped to 5–30. (Measured on the demo grid: 3 × median
   * ≈ 54–63 accepts ~70–80% of uphill moves and random-walks away from
   * good basins, while ~0.5–0.75 × median ≈ 10–15 escapes shallow minima
   * without losing the descent.)
   */
  initialTemperature?: number;
  /**
   * Diagnostic hook (tests only): called with (iteration, temperature)
   * every time the annealer reheats after a stall. Does not affect the
   * search; it only makes the reheat observable.
   */
  onReheat?: (iteration: number, temperature: number) => void;
}

export function optimizePlacements(
  project: Project,
  input: Placement[],
  options: OptimizeOptions = {}
): Placement[] {
  const ctx = makeCtx(project);
  const blocks = sessionsByBlock(project);
  const rnd = mulberry32(options.seed ?? 99173);
  const iterations = Math.max(0, options.iterations ?? 1200);
  const deadline = Date.now() + Math.max(150, options.timeLimitMs ?? 1200);
  let placements = input.map((p) => ({ ...p }));
  let score = computeSoftScore(project, placements);
  const activeDays = ctx.activeDays;

  // P1-7 — annealing recalibrated to the score scale. The old schedule
  // (T = 2.35 → 0.15) accepted an uphill move of 10 points with ~1%
  // probability, so the "annealer" was greedy hill-climbing in disguise.
  // T0 is calibrated from the first 50 trial deltas (0.75 × median |Δ|,
  // clamped to 5–30; default 15), cooling is geometric (×0.995), and the
  // temperature reheats to T0 × 0.5 after 300 iterations without
  // improvement so the search can escape local minima. The best state seen
  // is tracked and returned (never worse than the input) — with reheating
  // the final state may be mid-wander, so returning it would sometimes
  // make the timetable worse. A greedy quench at the end polishes the
  // best state seen, so the annealer never hands back a half-wandered one.
  let t0 = options.initialTemperature ?? 15;
  let tempBase = t0;
  let tempBaseIter = 0;
  let calibrated = options.initialTemperature != null;
  const deltaSamples: number[] = [];
  let bestScore = score;
  let bestPlacements = placements;
  let sinceImprovement = 0;

  for (let iter = 0; iter < iterations; iter += 1) {
    if ((iter & 15) === 0 && Date.now() > deadline) break;
    const found = randomTrial(ctx, blocks, placements, rnd);
    if (!found) continue;
    const { trial, trialScore } = found;
    const delta = trialScore - score;
    // Ignore floating-point noise: scores that differ only in the last
    // bits (e.g. 4.8 vs 4.800000000000001 from summation order) are not
    // real score steps, and counting them would "calibrate" T0 to the
    // 5-point floor on a flat landscape.
    if (!calibrated && Math.abs(delta) > 1e-9) deltaSamples.push(Math.abs(delta));
    if (!calibrated && iter >= 49) {
      if (deltaSamples.length >= 10) {
        const sorted = [...deltaSamples].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const median =
          sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        t0 = Math.min(30, Math.max(5, 0.75 * median));
      }
      tempBase = t0;
      tempBaseIter = iter;
      calibrated = true;
    }
    const temperature = Math.max(0.05, tempBase * Math.pow(0.995, iter - tempBaseIter));
    const accept = delta <= 0 || rnd() < Math.exp(-delta / temperature);
    if (accept) {
      placements = trial;
      score = trialScore;
      if (score < bestScore) {
        bestScore = score;
        bestPlacements = placements;
        sinceImprovement = 0;
      } else {
        sinceImprovement += 1;
      }
    } else {
      sinceImprovement += 1;
    }
    if (sinceImprovement >= 300) {
      // Reheat: half the initial temperature, cooling restarts from here.
      tempBase = t0 * 0.5;
      tempBaseIter = iter + 1;
      sinceImprovement = 0;
      options.onReheat?.(iter, tempBase);
    }
  }

  // Greedy quench: polish the best state seen with improving moves only.
  // The anneal explores; the quench makes sure the returned timetable is
  // locally optimal, never a mid-wander state.
  const quenchIterations = Math.min(1000, Math.max(200, Math.floor(iterations / 8)));
  for (let q = 0; q < quenchIterations; q += 1) {
    if (Date.now() > deadline) break;
    const found = randomTrial(ctx, blocks, bestPlacements, rnd);
    if (!found) continue;
    if (found.trialScore < bestScore) {
      bestPlacements = found.trial;
      bestScore = found.trialScore;
    }
  }

  return bestPlacements.sort((a, b) => a.lessonId.localeCompare(b.lessonId) || a.period - b.period);
}

/**
 * One random single-block move: pick a random unlocked block, remove it,
 * and re-place it at a random slot among its cheapest candidates.
 * Returns the trial placements and their soft score, or null when the
 * block cannot move anywhere.
 */
function randomTrial(
  ctx: Ctx,
  blocks: Map<string, SessionDef[]>,
  placements: Placement[],
  rnd: () => number
): { trial: Placement[]; trialScore: number } | null {
  const movable = placements.filter((p) => !p.locked);
  if (!movable.length) return null;
  const chosen = movable[Math.floor(rnd() * movable.length)];
  const key = `${chosen.lessonId}::${chosen.block}`;
  const blockSessions = blocks.get(key);
  if (!blockSessions) return null;
  const first = blockSessions[0];
  const lesson = ctx.lessons.get(first.lessonId);
  if (!lesson) return null;
  const cls = ctx.classes.get(lesson.classId);
  if (!cls) return null;
  const remaining = placements.filter((p) => !blockSessions.some((s) => s.key === p.key));
  const candidates = candidatesForBlock(ctx, remaining, blockSessions, rnd);
  if (!candidates.length) return null;
  const candidate =
    candidates[Math.floor(rnd() * Math.min(candidates.length, 8))] ?? candidates[0];
  const trial = [...remaining, ...placementsForBlock(blockSessions, candidate.day, candidate.period, candidate.roomId)];
  return { trial, trialScore: computeSoftScore(ctx.project, trial) };
}

/* ------------------------------------------------------------------ */
/* Repair (P0-1)                                                       */
/* ------------------------------------------------------------------ */

export interface RepairOptions {
  rounds?: number;
  seed?: number;
  timeLimitMs?: number;
}

// Upper bound on expensive ejection attempts per unplaced block, so the
// repair phase stays bounded even on a fully packed grid.
const MAX_EJECTION_ATTEMPTS_PER_BLOCK = 24;

/**
 * Try to place one unplaced block by moving a single conflicting placed
 * block out of the way (single ejection): for every slot the target could
 * take, if exactly one placed block collides with it, tentatively remove
 * that block, check the target fits, then re-place the ejected block at
 * its cheapest alternative slot (with the target in place). Returns the
 * new placement list on success, or null when no single ejection works.
 * Locked blocks are never moved, and only fully placed blocks are moved.
 */
function trySingleEjection(
  ctx: Ctx,
  placements: Placement[],
  blocks: Map<string, SessionDef[]>,
  targetSessions: SessionDef[],
  rnd: () => number
): Placement[] | null {
  const first = targetSessions[0];
  const lesson = ctx.lessons.get(first.lessonId);
  if (!lesson) return null;
  const cls = ctx.classes.get(lesson.classId);
  const subject = ctx.subjects.get(lesson.subjectId);
  const teacher = ctx.teachers.get(lesson.teacherId);
  if (!cls || !subject || !teacher) return null;
  const rooms = roomCandidates(ctx, lesson, cls);
  const groups = groupSet(lesson, cls);
  const len = targetSessions.length;

  let attempts = 0;
  for (const day of ctx.activeDays) {
    for (let start = 0; start + len <= ctx.periods; start += 1) {
      let breakBlocked = false;
      for (let i = 0; i < len - 1; i += 1) {
        if (ctx.breaksAfter.has(start + i)) {
          breakBlocked = true;
          break;
        }
      }
      if (breakBlocked) continue;
      for (const room of rooms) {
        // Collect the distinct placed blocks colliding with this slot
        // (same teacher, same room, or overlapping class groups).
        const conflictKeys = new Set<string>();
        for (let i = 0; i < len; i += 1) {
          const period = start + i;
          for (const p of placements) {
            if (p.day !== day || p.period !== period) continue;
            const other = ctx.lessons.get(p.lessonId);
            if (!other) continue;
            if (other.teacherId === lesson.teacherId || p.roomId === room.id) {
              conflictKeys.add(`${p.lessonId}::${p.block}`);
            } else if (other.classId === cls.id) {
              const otherGroups = groupSet(other, ctx.classes.get(other.classId));
              if (intersects(groups, otherGroups)) conflictKeys.add(`${p.lessonId}::${p.block}`);
            }
          }
        }
        if (conflictKeys.size !== 1) continue;
        if (attempts >= MAX_EJECTION_ATTEMPTS_PER_BLOCK) return null;
        attempts += 1;

        const [conflictKey] = [...conflictKeys];
        const conflictSessions = blocks.get(conflictKey);
        if (!conflictSessions) continue;
        const conflictPlacements = placements.filter(
          (p) => `${p.lessonId}::${p.block}` === conflictKey
        );
        // Never move locked blocks, and only fully placed blocks.
        if (conflictPlacements.some((p) => p.locked)) continue;
        if (conflictPlacements.length !== conflictSessions.length) continue;

        const remaining = placements.filter(
          (p) => `${p.lessonId}::${p.block}` !== conflictKey
        );
        if (
          !blockFeasible(ctx, remaining, targetSessions, lesson, cls, subject, teacher, day, start, room.id)
        ) {
          continue;
        }
        const withTarget = [
          ...remaining,
          ...placementsForBlock(targetSessions, day, start, room.id)
        ];
        const alternatives = candidatesForBlock(ctx, withTarget, conflictSessions, rnd);
        if (!alternatives.length) continue;
        const alt = alternatives[0];
        return [...withTarget, ...placementsForBlock(conflictSessions, alt.day, alt.period, alt.roomId)];
      }
    }
  }
  return null;
}

/**
 * Targeted repair phase for lessons left unplaced by generation (P0-1).
 * For every fully unplaced block, first tries a direct placement; if none
 * exists, tries a single ejection (see trySingleEjection). Repeats for a
 * few rounds because placing one block can unlock another, and stops early
 * when a round makes no progress or the time budget is exhausted. The
 * placed count never decreases: every accepted move adds the target block
 * while keeping the ejected block placed elsewhere.
 */
export function repairUnplaced(
  project: Project,
  input: Placement[],
  options: RepairOptions = {}
): Placement[] {
  const ctx = makeCtx(project);
  const blocks = sessionsByBlock(project);
  const rnd = mulberry32(options.seed ?? 99173);
  const maxRounds = Math.max(1, options.rounds ?? 3);
  const deadline = Date.now() + Math.max(0, options.timeLimitMs ?? 5000);
  let placements = input.map((p) => ({ ...p }));

  for (let round = 0; round < maxRounds; round += 1) {
    if (Date.now() > deadline) break;
    const placedKeys = new Set(placements.map((p) => p.key));
    // Only fully unplaced blocks: partially placed (double) blocks are the
    // rare import edge case the optimizer already completes.
    const unplacedBlocks = [...blocks.entries()].filter(([, sessions]) =>
      sessions.every((s) => !placedKeys.has(s.key))
    );
    if (!unplacedBlocks.length) break;
    let progressed = false;
    for (const [, sessions] of unplacedBlocks) {
      if (Date.now() > deadline) break;
      if (sessions.every((s) => placements.some((p) => p.key === s.key))) continue;
      const direct = candidatesForBlock(ctx, placements, sessions, rnd);
      if (direct.length) {
        const c = direct[0];
        placements.push(...placementsForBlock(sessions, c.day, c.period, c.roomId));
        progressed = true;
        continue;
      }
      const ejected = trySingleEjection(ctx, placements, blocks, sessions, rnd);
      if (ejected) {
        placements = ejected;
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  return placements.sort((a, b) => a.lessonId.localeCompare(b.lessonId) || a.period - b.period);
}

/* ------------------------------------------------------------------ */
/* Analysis                                                            */
/* ------------------------------------------------------------------ */

function teacherDayInfo(periods: number[]): { windows: number; longest: number } {
  if (!periods.length) return { windows: 0, longest: 0 };
  const unique = [...new Set(periods)].sort((a, b) => a - b);
  const windows = unique[unique.length - 1] - unique[0] + 1 - unique.length;
  return { windows, longest: longestRun(unique) };
}

function issue(
  severity: TimetableIssue['severity'],
  code: string,
  message: string,
  extra: Partial<TimetableIssue> = {}
): TimetableIssue {
  return {
    id: `${code}_${Math.random().toString(36).slice(2, 9)}`,
    severity,
    code,
    message,
    ...extra
  };
}

export function analyzeProject(project: Project): Analysis {
  const ctx = makeCtx(project);
  const issues: TimetableIssue[] = [];
  const sessions = expandSessions(project);
  const byKey = new Map(project.placements.map((p) => [p.key, p]));
  const lessonById = ctx.lessons;

  const clsName = (id: ID) => ctx.classes.get(id)?.name ?? 'شعبة محذوفة';
  const teacherName = (id: ID) => ctx.teachers.get(id)?.name ?? 'معلم محذوف';
  const subjectName = (id: ID) => ctx.subjects.get(id)?.name ?? 'مادة محذوفة';
  const roomName = (id: ID) => ctx.rooms.get(id)?.name ?? 'قاعة محذوفة';
  const lessonLabel = (l: Lesson | undefined) => {
    if (!l) return 'حصة غير معروفة';
    return `${subjectName(l.subjectId)} — ${clsName(l.classId)}`;
  };

  /* Unplaced sessions */
  for (const s of sessions) {
    if (!byKey.has(s.key)) {
      const l = lessonById.get(s.lessonId);
      issues.push(
        issue('error', 'unplaced', `حصة غير مجدولة: ${lessonLabel(l)} (${teacherName(l?.teacherId ?? '')})`, {
          lessonId: s.lessonId,
          classId: l?.classId,
          teacherId: l?.teacherId
        })
      );
    }
  }

  /* Collisions */
  const occupiedTeacher = new Map<string, Placement>();
  const occupiedRoom = new Map<string, Placement>();
  const sameJointGroup = (a: Lesson, b: Lesson | undefined) =>
    Boolean(a.jointGroupId) && b?.jointGroupId === a.jointGroupId;
  for (const p of project.placements) {
    const l = lessonById.get(p.lessonId);
    if (!l) continue;
    const tKey = `${l.teacherId}|${p.day}|${p.period}`;
    if (occupiedTeacher.has(tKey)) {
      const other = occupiedTeacher.get(tKey)!;
      const otherLesson = lessonById.get(other.lessonId);
      // Joint lessons legitimately share a teacher in the same slot.
      if (!sameJointGroup(l, otherLesson)) {
        issues.push(
          issue('error', 'teacher-collision', `تعارض معلم: ${teacherName(l.teacherId)} لديه حصتان في نفس الوقت (${clsName(l.classId)} و${clsName(otherLesson?.classId ?? '')})`, {
            teacherId: l.teacherId,
            day: p.day,
            period: p.period,
            lessonId: l.id
          })
        );
      }
    } else {
      occupiedTeacher.set(tKey, p);
    }
    const rKey = `${p.roomId}|${p.day}|${p.period}`;
    if (occupiedRoom.has(rKey)) {
      const other = occupiedRoom.get(rKey)!;
      const otherLesson = lessonById.get(other.lessonId);
      if (!sameJointGroup(l, otherLesson)) {
        issues.push(
          issue('error', 'room-collision', `تعارض قاعة: ${roomName(p.roomId)} محجوزة لأكثر من حصة`, {
            roomId: p.roomId,
            day: p.day,
            period: p.period,
            lessonId: l.id
          })
        );
      }
    } else {
      occupiedRoom.set(rKey, p);
    }
  }

  /* Class / group collisions */
  for (let i = 0; i < project.placements.length; i += 1) {
    const p1 = project.placements[i];
    const l1 = lessonById.get(p1.lessonId);
    if (!l1) continue;
    for (let j = i + 1; j < project.placements.length; j += 1) {
      const p2 = project.placements[j];
      const l2 = lessonById.get(p2.lessonId);
      if (!l2 || l1.classId !== l2.classId || p1.day !== p2.day || p1.period !== p2.period) continue;
      const cls = ctx.classes.get(l1.classId);
      if (!cls) continue;
      if (intersects(groupSet(l1, cls), groupSet(l2, cls))) {
        issues.push(
          issue('error', 'class-collision', `تعارض شعبة: ${clsName(cls.id)} لديها حصتان في نفس الوقت (${subjectName(l1.subjectId)} و${subjectName(l2.subjectId)})`, {
            classId: cls.id,
            day: p1.day,
            period: p1.period,
            lessonId: l1.id
          })
        );
      }
    }
  }

  /* Joint lessons must keep sharing the same slot */
  const jointSessions = new Map<string, Map<number, Set<string>>>();
  for (const p of project.placements) {
    const l = lessonById.get(p.lessonId);
    if (!l?.jointGroupId) continue;
    const bySession =
      jointSessions.get(l.jointGroupId) ?? new Map<number, Set<string>>();
    const slots = bySession.get(p.session) ?? new Set<string>();
    slots.add(slotKey(p.day, p.period));
    bySession.set(p.session, slots);
    jointSessions.set(l.jointGroupId, bySession);
  }
  for (const [groupId, bySession] of jointSessions) {
    const desynced = [...bySession.values()].some((slots) => slots.size > 1);
    if (!desynced) continue;
    const lesson = project.lessons.find((l) => l.jointGroupId === groupId);
    issues.push(
      issue(
        'warning',
        'joint-desync',
        `الحصص المشتركة (${subjectName(lesson?.subjectId ?? '')} — ${clsName(lesson?.classId ?? '')}) لم تعد متزامنة في اليوم والفترة نفسها`,
        { lessonId: lesson?.id, subjectId: lesson?.subjectId }
      )
    );
  }

  /* Teacher availability and limits */
  for (const teacher of project.teachers) {
    const teacherPlacements = project.placements.filter(
      (p) => lessonById.get(p.lessonId)?.teacherId === teacher.id
    );
    const byDay = new Map<number, number[]>();
    for (const p of teacherPlacements) {
      if (!byDay.has(p.day)) byDay.set(p.day, []);
      byDay.get(p.day)!.push(p.period);
      const l = lessonById.get(p.lessonId)!;
      if (teacher.blockedSlots.includes(slotKey(p.day, p.period))) {
        issues.push(
          issue('error', 'teacher-timeoff', `${teacher.name} مجدول في وقت غير متاح (${clsName(l.classId)} — ${subjectName(l.subjectId)})`, {
            teacherId: teacher.id,
            day: p.day,
            period: p.period,
            lessonId: l.id
          })
        );
      }
    }
    let windowsWeek = 0;
    for (const [day, periods] of byDay) {
      const info = teacherDayInfo(periods);
      windowsWeek += info.windows;
      if (
        teacher.constraints.maxWindowsDay != null &&
        info.windows > teacher.constraints.maxWindowsDay
      ) {
        issues.push(
          issue('warning', 'teacher-windows-day', `${teacher.name} تجاوز عدد الفراغات المسموح في اليوم (${info.windows} > ${teacher.constraints.maxWindowsDay})`, { teacherId: teacher.id, day })
        );
      }
      if (
        teacher.constraints.maxLessonsDay != null &&
        new Set(periods).size > teacher.constraints.maxLessonsDay
      ) {
        issues.push(
          issue('error', 'teacher-max-day', `${teacher.name} تجاوز الحد الأقصى للحصص اليومية (${new Set(periods).size} > ${teacher.constraints.maxLessonsDay})`, { teacherId: teacher.id, day })
        );
      }
      const limit = teacher.constraints.maxConsecutive;
      if (limit != null && info.longest > limit) {
        issues.push(
          issue('error', 'teacher-consecutive', `${teacher.name} تجاوز الحد الأقصى للحصص المتتالية (${info.longest} > ${limit})`, { teacherId: teacher.id, day })
        );
      }
    }
    if (teacher.constraints.maxWindowsWeek != null && windowsWeek > teacher.constraints.maxWindowsWeek) {
      issues.push(
        issue('warning', 'teacher-windows-week', `${teacher.name} تجاوز عدد الفراغات الأسبوعية (${windowsWeek} > ${teacher.constraints.maxWindowsWeek})`, { teacherId: teacher.id })
      );
    }
    if (teacher.constraints.maxDays != null && byDay.size > teacher.constraints.maxDays) {
      issues.push(
        issue('error', 'teacher-max-days', `${teacher.name} يعمل ${byDay.size} أيام، والحد ${teacher.constraints.maxDays}`, { teacherId: teacher.id })
      );
    }
    for (const [day, periods] of byDay) {
      if (teacher.constraints.minLessonsDay != null && new Set(periods).size < teacher.constraints.minLessonsDay) {
        issues.push(
          issue('warning', 'teacher-min-day', `${teacher.name} لديه ${new Set(periods).size} حصة فقط في اليوم، والحد الأدنى ${teacher.constraints.minLessonsDay}`, { teacherId: teacher.id, day })
        );
      }
    }
    if (
      teacher.constraints.avoidFirst &&
      teacherPlacements.some((p) => p.period === 0)
    ) {
      issues.push(issue('warning', 'teacher-avoid-first', `${teacher.name} لديه حصة في الحصة الأولى رغم تجنّبها`, { teacherId: teacher.id }));
    }
    if (
      teacher.constraints.avoidLast &&
      teacherPlacements.some((p) => p.period === project.settings.periods.length - 1)
    ) {
      issues.push(issue('warning', 'teacher-avoid-last', `${teacher.name} لديه حصة في آخر اليوم رغم تجنّبها`, { teacherId: teacher.id }));
    }
  }

  /* Class constraints */
  for (const cls of project.classes) {
    const classPlacements = project.placements.filter(
      (p) => lessonById.get(p.lessonId)?.classId === cls.id
    );
    const byDay = new Map<number, number[]>();
    for (const p of classPlacements) {
      if (!byDay.has(p.day)) byDay.set(p.day, []);
      byDay.get(p.day)!.push(p.period);
      const l = lessonById.get(p.lessonId)!;
      if (cls.blockedSlots.includes(slotKey(p.day, p.period))) {
        issues.push(
          issue('error', 'class-timeoff', `${cls.name}: حصة في وقت غير متاح (${subjectName(l.subjectId)})`, {
            classId: cls.id,
            day: p.day,
            period: p.period,
            lessonId: l.id
          })
        );
      }
      const subject = ctx.subjects.get(l.subjectId);
      const daySubjectCount = classPlacements.filter((q) => {
        const ql = lessonById.get(q.lessonId);
        return ql?.subjectId === l.subjectId && q.day === p.day;
      }).length;
      if (subject && daySubjectCount > subject.maxPerDay) {
        issues.push(
          issue('warning', 'subject-max-day', `${cls.name}: ${subject.name} ${daySubjectCount} حصص في يوم واحد (الحد ${subject.maxPerDay})`, {
            classId: cls.id,
            subjectId: subject.id,
            day: p.day,
            lessonId: l.id
          })
        );
      }
    }
    const maxDay = cls.maxLessonsDay ?? project.settings.defaultMaxLessonsPerDay;
    for (const [day, periods] of byDay) {
      // Parallel group lessons share a period: count occupied periods, not rows.
      const occupied = new Set(periods).size;
      if (occupied > maxDay) {
        issues.push(
          issue('error', 'class-max-day', `${cls.name}: ${occupied} حصص في اليوم، والحد ${maxDay}`, { classId: cls.id, day })
        );
      }
    }
    // Gaps for classes (soft, warning)
    for (const [day, periods] of byDay) {
      const info = teacherDayInfo(periods);
      if (info.windows > 0) {
        issues.push(
          issue('warning', 'class-gap', `${cls.name}: يوجد فراغ داخل اليوم (${day + 1})`, { classId: cls.id, day })
        );
      }
    }
  }

  /* Rooms */
  for (const p of project.placements) {
    const l = lessonById.get(p.lessonId);
    if (!l) continue;
    const room = ctx.rooms.get(p.roomId);
    const cls = ctx.classes.get(l.classId);
    if (!room) continue;
    if (room.blockedSlots.includes(slotKey(p.day, p.period))) {
      issues.push(issue('error', 'room-timeoff', `${roomName(room.id)} غير متاحة في هذا الوقت`, { roomId: room.id, day: p.day, period: p.period, lessonId: l.id }));
    }
    if (cls && room.capacity < cls.students) {
      issues.push(issue('warning', 'room-capacity', `${room.name} سعتها ${room.capacity} أقل من عدد طلاب ${cls.name} (${cls.students})`, { roomId: room.id, classId: cls.id, lessonId: l.id }));
    }
    const subject = ctx.subjects.get(l.subjectId);
    if (subject?.roomType && room.type !== subject.roomType && !l.roomIds.includes(room.id)) {
      issues.push(issue('warning', 'room-type', `${subject.name} تحتاج ${subject.roomType} لكنها في ${room.name}`, { roomId: room.id, lessonId: l.id }));
    }
  }

  /* Double blocks consecutive */
  for (const l of project.lessons) {
    if (l.pattern !== 'double') continue;
    const ps = project.placements.filter((p) => p.lessonId === l.id).sort((a, b) => a.block - b.block);
    const byBlock = new Map<number, Placement[]>();
    for (const p of ps) {
      if (!byBlock.has(p.block)) byBlock.set(p.block, []);
      byBlock.get(p.block)!.push(p);
    }
    for (const [, arr] of byBlock) {
      if (arr.length === 2) {
        const [a, b] = arr.sort((x, y) => x.period - y.period);
        if (a.day !== b.day || b.period !== a.period + 1) {
          issues.push(issue('error', 'double-split', `${lessonLabel(l)}: الحصة المزدوجة غير متتالية`, { lessonId: l.id }));
        }
      }
    }
  }

  /* Relations */
  for (const rel of ctx.allRelations) {
    for (const cls of project.classes) {
      if (!relationApplies(rel, cls.id)) continue;
      for (const day of ctx.activeDays) {
        const a = project.placements.filter((p) => {
          const l = lessonById.get(p.lessonId);
          return l?.classId === cls.id && l.subjectId === rel.subjectAId && p.day === day;
        });
        const b = project.placements.filter((p) => {
          const l = lessonById.get(p.lessonId);
          return l?.classId === cls.id && l.subjectId === rel.subjectBId && p.day === day;
        });
        if (rel.type === 'notSameDay' && a.length && b.length) {
          issues.push(
            issue(rel.hard ? 'error' : 'warning', 'relation-same-day', `${cls.name}: ${subjectName(rel.subjectAId)} و${subjectName(rel.subjectBId)} في اليوم نفسه`, { classId: cls.id, day })
          );
        }
        if (rel.type === 'notConsecutive') {
          for (const pa of a) {
            if (b.some((pb) => Math.abs(pb.period - pa.period) === 1)) {
              issues.push(
                issue(rel.hard ? 'error' : 'warning', 'relation-consecutive', `${cls.name}: ${subjectName(rel.subjectAId)} و${subjectName(rel.subjectBId)} متتاليتان`, { classId: cls.id, day })
              );
              break;
            }
          }
        }
      }
      // P2-10 — mustFollow is a whole-week order, not a per-day check:
      // the latest day of A must be strictly before the earliest day of B.
      if (rel.type === 'mustFollow' && rel.subjectAId !== rel.subjectBId) {
        const aDays = new Set<number>();
        const bDays = new Set<number>();
        for (const p of project.placements) {
          const l = lessonById.get(p.lessonId);
          if (!l || l.classId !== cls.id) continue;
          if (l.subjectId === rel.subjectAId) aDays.add(p.day);
          if (l.subjectId === rel.subjectBId) bDays.add(p.day);
        }
        if (aDays.size && bDays.size) {
          const maxA = Math.max(...aDays);
          const minB = Math.min(...bDays);
          if (maxA >= minB) {
            issues.push(
              issue(
                rel.hard ? 'error' : 'warning',
                'relation-must-follow',
                `${cls.name}: ${subjectName(rel.subjectAId)} يجب أن تسبق ${subjectName(rel.subjectBId)} في أيام الأسبوع`,
                { classId: cls.id }
              )
            );
          }
        }
      }
    }
  }

  /* Teacher subject mismatch */
  for (const l of project.lessons) {
    const teacher = ctx.teachers.get(l.teacherId);
    if (teacher && teacher.subjectIds.length && !teacher.subjectIds.includes(l.subjectId)) {
      issues.push(issue('warning', 'teacher-subject', `${teacher.name} غير مرتبط بمادة ${subjectName(l.subjectId)}`, { teacherId: teacher.id, lessonId: l.id }));
    }
  }

  /* Deduplicate near-identical issues */
  const seen = new Set<string>();
  const uniqueIssues = issues.filter((i) => {
    const k = `${i.code}|${i.message}|${i.day ?? ''}|${i.period ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  /* Loads */
  const teacherLoads: TeacherLoad[] = project.teachers.map((t) => {
    const ps = project.placements.filter((p) => lessonById.get(p.lessonId)?.teacherId === t.id);
    const byDay = new Map<number, number[]>();
    const slots = new Set<string>();
    for (const p of ps) {
      // A joint lesson occupies one slot for the teacher even when it serves
      // several classes at once.
      const slot = slotKey(p.day, p.period);
      if (slots.has(slot)) continue;
      slots.add(slot);
      if (!byDay.has(p.day)) byDay.set(p.day, []);
      byDay.get(p.day)!.push(p.period);
    }
    let windows = 0;
    let longest = 0;
    for (const [, periods] of byDay) {
      const info = teacherDayInfo(periods);
      windows += info.windows;
      longest = Math.max(longest, info.longest);
    }
    return {
      teacherId: t.id,
      periods: slots.size,
      days: byDay.size,
      windows,
      maxConsecutive: longest,
      gaps: windows
    };
  });

  const classDayLoads: ClassDayLoad[] = [];
  for (const cls of project.classes) {
    for (const day of ctx.activeDays) {
      const slots = new Set(
        project.placements
          .filter((p) => {
            const l = lessonById.get(p.lessonId);
            return l?.classId === cls.id && p.day === day;
          })
          .map((p) => p.period)
      );
      classDayLoads.push({
        classId: cls.id,
        day,
        lessons: slots.size
      });
    }
  }

  const subjectLoads = project.subjects
    .map((s) => ({
      subjectId: s.id,
      periods: project.lessons
        .filter((l) => l.subjectId === s.id)
        .reduce((sum, l) => sum + l.periodsPerWeek, 0)
    }))
    .filter((s) => s.periods > 0);

  const dayLoads = ctx.activeDays.map((day) => ({
    day,
    lessons: project.placements.filter((p) => p.day === day).length
  }));

  const totalRoomSlots = project.classrooms.length * ctx.activeDays.length * ctx.periods;
  const roomLoads = project.classrooms.map((r) => {
    const slots = new Set(
      project.placements
        .filter((p) => p.roomId === r.id)
        .map((p) => slotKey(p.day, p.period))
    );
    return {
      roomId: r.id,
      periods: slots.size,
      utilization: totalRoomSlots ? Math.round((slots.size / (ctx.activeDays.length * ctx.periods)) * 100) : 0
    };
  });
  const occupiedRoomSlots = roomLoads.reduce((sum, r) => sum + r.periods, 0);

  const teacherWindows = teacherLoads.reduce((sum, t) => sum + t.windows, 0);
  let classGaps = 0;
  for (const cls of project.classes) {
    for (const day of ctx.activeDays) {
      const periods = project.placements
        .filter((p) => {
          const l = lessonById.get(p.lessonId);
          return l?.classId === cls.id && p.day === day;
        })
        .map((p) => p.period);
      if (periods.length > 1) {
        classGaps += Math.max(...periods) - Math.min(...periods) + 1 - new Set(periods).size;
      }
    }
  }
  const errors = uniqueIssues.filter((i) => i.severity === 'error').length;
  const warnings = uniqueIssues.filter((i) => i.severity === 'warning').length;
  const placedSessions = project.placements.length;
  const totalRequiredSessions = sessions.length;
  const fillRate = totalRequiredSessions ? Math.round((placedSessions / totalRequiredSessions) * 100) : 0;
  const readinessBase =
    (project.classes.length ? 15 : 0) +
    (project.teachers.length ? 15 : 0) +
    (project.subjects.length ? 10 : 0) +
    (project.classrooms.length ? 10 : 0) +
    (project.lessons.length ? 20 : 0);
  const readiness = Math.max(
    0,
    Math.min(100, readinessBase + Math.round(fillRate * 0.3) - Math.min(30, errors * 3))
  );

  const metrics: Metrics = {
    totalLessons: project.lessons.reduce((sum, l) => sum + l.periodsPerWeek, 0),
    placedSessions,
    pendingSessions: Math.max(0, totalRequiredSessions - placedSessions),
    fillRate,
    classes: project.classes.length,
    teachers: project.teachers.length,
    rooms: project.classrooms.length,
    subjects: project.subjects.length,
    periodsPerWeek: ctx.activeDays.length * ctx.periods,
    teacherWindows,
    classGaps,
    averageTeacherLoad: teacherLoads.length
      ? Math.round((teacherLoads.reduce((s, t) => s + t.periods, 0) / teacherLoads.length) * 10) / 10
      : 0,
    roomUtilization: totalRoomSlots
      ? Math.round((occupiedRoomSlots / totalRoomSlots) * 100)
      : 0,
    errors,
    warnings,
    readiness,
    totalRequiredSessions
  };

  return {
    issues: uniqueIssues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1)),
    metrics,
    teacherLoads,
    classDayLoads,
    subjectLoads,
    dayLoads,
    roomLoads,
    softScore: computeSoftScore(project, project.placements)
  };
}

export function getPendingSessions(project: Project): SessionDef[] {
  const placed = new Set(project.placements.map((p) => p.key));
  return expandSessions(project).filter((s) => !placed.has(s.key));
}
