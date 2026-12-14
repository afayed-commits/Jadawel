import type {
  Classroom,
  ID,
  Lesson,
  Project,
  Relation,
  SchoolClass,
  Settings,
  Subject,
  Teacher
} from './types';
import { SCHEMA_VERSION } from './types';
import { defaultConstraints, defaultSettings, emptyProject, nowISO } from './defaults';

function arr<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * The "general hall" room: the fallback room the importer creates when a
 * file has no classrooms ("قاعة عامة"), and the room every lesson was
 * pinned to in the single-room trap. P1-8 — its pin is dropped on load
 * when real rooms exist, so generation falls through to the home room /
 * capacity list instead of capping at one room's 35 slots.
 */
function isGeneralHallRoom(room: Classroom): boolean {
  return /قاعة\s*عامة/.test(room.name) || room.short === 'عامة';
}

function normalizeSettings(raw: unknown): Settings {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<Settings>;
  const periods = arr<Settings['periods'][number]>(r.periods)
    .filter((p) => p && typeof p.start === 'string' && typeof p.end === 'string')
    .slice(0, 14);
  const activeDays = arr<number>(r.activeDays)
    .map((d) => Math.floor(num(d, -1)))
    .filter((d) => d >= 0 && d < 7);
  return {
    schoolName: text(r.schoolName, base.schoolName),
    academicYear: text(r.academicYear, base.academicYear),
    principal: text(r.principal, base.principal),
    activeDays: activeDays.length ? [...new Set(activeDays)] : base.activeDays,
    periods: periods.length ? periods : base.periods,
    breaksAfter: arr<number>(r.breaksAfter).filter((n) => Number.isFinite(n)),
    defaultMaxConsecutive: Math.max(1, Math.floor(num(r.defaultMaxConsecutive, 4))),
    defaultMaxLessonsPerDay: Math.min(14, Math.max(1, Math.floor(num(r.defaultMaxLessonsPerDay, 7)))),
    autoBackup: bool(r.autoBackup, true),
    weights: {
      teacherGap: num(r.weights?.teacherGap, base.weights.teacherGap),
      classGap: num(r.weights?.classGap, base.weights.classGap),
      spread: num(r.weights?.spread, base.weights.spread),
      consecutive: num(r.weights?.consecutive, base.weights.consecutive),
      roomPreference: num(r.weights?.roomPreference, base.weights.roomPreference),
      dailyBalance: num(r.weights?.dailyBalance, base.weights.dailyBalance)
    }
  };
}

export function normalizeProject(raw: unknown): Project {
  const fallback = emptyProject();
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Partial<Project>;
  const settings = normalizeSettings(r.settings);

  const subjects: Subject[] = arr<Partial<Subject>>(r.subjects)
    .filter((s) => s && typeof s.id === 'string')
    .map((s, i) => ({
      id: s.id!,
      name: text(s.name, `مادة ${i + 1}`),
      short: text(s.short, text(s.name, 'مادة').slice(0, 5)),
      color: text(s.color, '#0f766e'),
      difficulty: ([1, 2, 3].includes(Number(s.difficulty)) ? Number(s.difficulty) : 1) as 1 | 2 | 3,
      maxPerDay: Math.max(1, Math.floor(num(s.maxPerDay, 2))),
      roomType: (text(s.roomType) || null) as Subject['roomType'],
      preferredRoomIds: arr<string>(s.preferredRoomIds),
      notes: text(s.notes)
    }));

  const classrooms: Classroom[] = arr<Partial<Classroom>>(r.classrooms)
    .filter((c) => c && typeof c.id === 'string')
    .map((c, i) => ({
      id: c.id!,
      name: text(c.name, `قاعة ${i + 1}`),
      short: text(c.short, text(c.name, `${i + 1}`)),
      capacity: Math.max(1, Math.floor(num(c.capacity, 30))),
      type: (text(c.type, 'عادي') as Classroom['type']),
      building: text(c.building, 'المبنى الرئيسي'),
      blockedSlots: arr<string>(c.blockedSlots)
    }));

  const teachers: Teacher[] = arr<Partial<Teacher>>(r.teachers)
    .filter((t) => t && typeof t.id === 'string')
    .map((t, i) => ({
      id: t.id!,
      name: text(t.name, `معلم ${i + 1}`),
      short: text(t.short, text(t.name, 'معلم').replace('أ. ', '')),
      color: text(t.color, '#0f766e'),
      subjectIds: arr<string>(t.subjectIds).filter((id) => subjects.some((s) => s.id === id)),
      constraints: {
        ...defaultConstraints(),
        ...(t.constraints ?? {})
      },
      blockedSlots: arr<string>(t.blockedSlots),
      notes: text(t.notes)
    }));

  const classes: SchoolClass[] = arr<Partial<SchoolClass>>(r.classes)
    .filter((c) => c && typeof c.id === 'string')
    .map((c, i) => ({
      id: c.id!,
      name: text(c.name, `شعبة ${i + 1}`),
      short: text(c.short, text(c.name, `${i + 1}`)),
      grade: text(c.grade, ''),
      students: Math.max(1, Math.floor(num(c.students, 25))),
      homeRoomId: text(c.homeRoomId) || null,
      classTeacherId: text(c.classTeacherId) || null,
      groups: arr<SchoolClass['groups'][number]>(c.groups)
        .filter((g) => g && typeof g.id === 'string')
        .map((g) => ({ id: g.id, name: text(g.name, 'مجموعة') })),
      blockedSlots: arr<string>(c.blockedSlots),
      maxLessonsDay: c.maxLessonsDay == null ? null : Math.max(1, Math.floor(num(c.maxLessonsDay, 7)))
    }));

  const teacherIds = new Set(teachers.map((t) => t.id));
  const classIds = new Set(classes.map((c) => c.id));
  const subjectIds = new Set(subjects.map((s) => s.id));
  const roomIds = new Set(classrooms.map((r) => r.id));
  // P1-8 — drop general-hall pins when real rooms exist (see
  // isGeneralHallRoom). When the general hall is the ONLY room, keep the
  // pin: there is nowhere else for the lessons to go.
  const generalHallIds = new Set(
    classrooms.filter((c) => isGeneralHallRoom(c)).map((c) => c.id)
  );
  const hasRealRooms = classrooms.some((c) => !generalHallIds.has(c.id));

  const lessons: Lesson[] = arr<Partial<Lesson>>(r.lessons)
    .filter((l) => l && typeof l.id === 'string' && classIds.has(text(l.classId)))
    .map((l, i) => {
      const cls = classes.find((c) => c.id === l.classId);
      const validGroups = arr<string>(l.groupIds).filter((g) =>
        cls?.groups.some((x) => x.id === g)
      );
      const validRooms = arr<string>(l.roomIds).filter((id) => roomIds.has(id));
      return {
        id: l.id!,
        classId: l.classId!,
        subjectId: subjectIds.has(text(l.subjectId)) ? l.subjectId! : subjects[0]?.id ?? '',
        teacherId: teacherIds.has(text(l.teacherId)) ? l.teacherId! : teachers[0]?.id ?? '',
        groupIds: validGroups,
        periodsPerWeek: Math.max(0, Math.min(40, Math.floor(num(l.periodsPerWeek, 1)))),
        pattern: l.pattern === 'double' ? 'double' : 'single',
        roomIds: hasRealRooms
          ? validRooms.filter((id) => !generalHallIds.has(id))
          : validRooms,
        locked: bool(l.locked),
        notes: text(l.notes),
        jointGroupId:
          typeof l.jointGroupId === 'string' && l.jointGroupId ? l.jointGroupId : undefined
      } satisfies Lesson;
    })
    .filter((l) => l.subjectId && l.teacherId);

  const relations: Relation[] = arr<Partial<Relation>>(r.relations)
    .filter((rel) => rel && typeof rel.id === 'string')
    .map((rel): Relation => ({
      id: rel.id!,
      subjectAId: subjectIds.has(text(rel.subjectAId)) ? rel.subjectAId! : subjects[0]?.id ?? '',
      subjectBId: subjectIds.has(text(rel.subjectBId)) ? rel.subjectBId! : subjects[0]?.id ?? '',
      classIds: arr<string>(rel.classIds).filter((id) => classIds.has(id)),
      type:
        rel.type === 'notConsecutive' || rel.type === 'mustFollow'
          ? rel.type
          : 'notSameDay',
      hard: bool(rel.hard, true),
      enabled: bool(rel.enabled, true),
      notes: text(rel.notes)
    }))
    .filter((rel) => rel.subjectAId && rel.subjectBId);

  const lessonIds = new Set(lessons.map((l) => l.id));
  const placementKeys = new Set<string>();
  const placements = arr<Project['placements'][number]>(r.placements)
    .filter(
      (p) =>
        p &&
        typeof p.key === 'string' &&
        lessonIds.has(text(p.lessonId)) &&
        !placementKeys.has(p.key)
    )
    .map((p) => {
      placementKeys.add(p.key);
      return {
        key: p.key,
        lessonId: p.lessonId,
        session: Math.max(0, Math.floor(num(p.session, 0))),
        block: Math.max(0, Math.floor(num(p.block, 0))),
        day: Math.max(0, Math.floor(num(p.day, 0))),
        period: Math.max(0, Math.floor(num(p.period, 0))),
        roomId: roomIds.has(text(p.roomId)) ? p.roomId : classrooms[0]?.id ?? '',
        locked: bool(p.locked)
      };
    })
    .filter((p) => p.roomId);

  return {
    schemaVersion: SCHEMA_VERSION,
    settings,
    subjects,
    classrooms,
    teachers,
    classes,
    lessons,
    relations,
    placements,
    meta: {
      createdAt: text(r.meta?.createdAt, nowISO()),
      updatedAt: text(r.meta?.updatedAt, nowISO()),
      generatedAt: r.meta?.generatedAt ? text(r.meta.generatedAt) : null,
      generationSeed:
        typeof r.meta?.generationSeed === 'number' && Number.isFinite(r.meta.generationSeed)
          ? r.meta.generationSeed >>> 0
          : null,
      version: Math.floor(num(r.meta?.version, SCHEMA_VERSION))
    }
  };
}

export function cloneProject(project: Project): Project {
  return JSON.parse(JSON.stringify(project)) as Project;
}

export interface LessonValidation {
  severity: 'error' | 'warning';
  message: string;
}

export function validateLesson(
  project: Project,
  lesson: Lesson,
  editingId?: ID
): LessonValidation[] {
  const errors: LessonValidation[] = [];
  const cls = project.classes.find((c) => c.id === lesson.classId);
  const subject = project.subjects.find((s) => s.id === lesson.subjectId);
  const teacher = project.teachers.find((t) => t.id === lesson.teacherId);
  if (!cls) errors.push({ severity: 'error', message: 'الشعبة غير موجودة' });
  if (!subject) errors.push({ severity: 'error', message: 'المادة غير موجودة' });
  if (!teacher) errors.push({ severity: 'error', message: 'المعلم غير موجود' });
  if (lesson.periodsPerWeek < 1) {
    errors.push({ severity: 'error', message: 'عدد الحصص الأسبوعية يجب أن يكون 1 على الأقل' });
  }
  if (lesson.periodsPerWeek > 40) {
    errors.push({ severity: 'error', message: 'عدد الحصص كبير جداً' });
  }
  if (lesson.pattern === 'double' && lesson.periodsPerWeek % 2 !== 0) {
    errors.push({ severity: 'error', message: 'الحصص المزدوجة تتطلب عدداً زوجياً من الحصص' });
  }
  const slots = project.settings.activeDays.length * project.settings.periods.length;
  if (lesson.periodsPerWeek > slots) {
    errors.push({ severity: 'error', message: 'عدد الحصص يتجاوز عدد الفترات المتاحة أسبوعياً' });
  }
  if (subject && teacher && teacher.subjectIds.length && !teacher.subjectIds.includes(subject.id)) {
    errors.push({
      severity: 'warning',
      message: `${teacher.name} غير مرتبط بمادة ${subject.name}، لكن يمكن المتابعة`
    });
  }
  if (subject?.roomType) {
    const available = lesson.roomIds.length
      ? lesson.roomIds
      : project.classrooms.filter((r) => r.type === subject.roomType).map((r) => r.id);
    if (!available.length) {
      errors.push({
        severity: 'warning',
        message: `لا توجد قاعة من نوع ${subject.roomType}. سيستخدم النظام قاعة الشعبة إن أمكن`
      });
    }
  }
  const duplicates = project.lessons.filter(
    (l) =>
      l.id !== editingId &&
      l.classId === lesson.classId &&
      l.subjectId === lesson.subjectId &&
      l.teacherId === lesson.teacherId &&
      l.pattern === lesson.pattern
  );
  if (duplicates.length) {
    errors.push({
      severity: 'warning',
      message: 'توجد حصة أخرى بالمادة والمعلم والنمط نفسيهما لهذه الشعبة، يمكن دمجها عادةً'
    });
  }
  return errors;
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim() || 'jadawel';
}
