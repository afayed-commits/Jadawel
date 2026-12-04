import type {
  Classroom,
  ID,
  Lesson,
  Project,
  SchoolClass,
  Settings,
  Subject,
  Teacher
} from './types';
import { SCHEMA_VERSION } from './types';

export const SUBJECT_COLORS = [
  '#0f766e',
  '#0e7490',
  '#2563eb',
  '#7c3aed',
  '#c026d3',
  '#db2777',
  '#dc2626',
  '#ea580c',
  '#ca8a04',
  '#65a30d',
  '#16a34a',
  '#475569'
];

export const TEACHER_COLORS = [
  '#0f766e',
  '#0e7490',
  '#2563eb',
  '#7c3aed',
  '#c026d3',
  '#db2777',
  '#dc2626',
  '#ea580c',
  '#ca8a04',
  '#65a30d',
  '#16a34a',
  '#0891b2'
];

let counter = 0;
export function uid(prefix = 'id'): string {
  counter += 1;
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${stamp}${counter.toString(36)}${rand}`;
}

export function nowISO(): string {
  return new Date().toISOString();
}

export const DEFAULT_PERIODS: Settings['periods'] = [
  { start: '07:30', end: '08:15' },
  { start: '08:20', end: '09:05' },
  { start: '09:10', end: '09:55' },
  { start: '10:15', end: '11:00' },
  { start: '11:05', end: '11:50' },
  { start: '12:05', end: '12:50' },
  { start: '12:55', end: '13:40' }
];

export function defaultSettings(): Settings {
  return {
    schoolName: 'مدرسة الأفق الأهلية',
    academicYear: '1448هـ / 2026–2027م',
    principal: 'أ. عبد الرحمن الحارثي',
    activeDays: [0, 1, 2, 3, 4],
    periods: DEFAULT_PERIODS.map((p) => ({ ...p })),
    breaksAfter: [1, 3],
    defaultMaxConsecutive: 4,
    defaultMaxLessonsPerDay: 7,
    autoBackup: true,
    weights: {
      teacherGap: 6,
      classGap: 9,
      spread: 5,
      consecutive: 3,
      roomPreference: 2,
      dailyBalance: 3
    }
  };
}

export function defaultConstraints(): Teacher['constraints'] {
  return {
    maxWindowsWeek: null,
    maxWindowsDay: null,
    maxDays: null,
    maxConsecutive: null,
    minLessonsDay: null,
    maxLessonsDay: null,
    avoidFirst: false,
    avoidLast: false
  };
}

export function emptyProject(): Project {
  const now = nowISO();
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: defaultSettings(),
    subjects: [],
    classrooms: [],
    teachers: [],
    classes: [],
    lessons: [],
    relations: [],
    placements: [],
    meta: { createdAt: now, updatedAt: now, generatedAt: null, version: SCHEMA_VERSION }
  };
}

interface DemoSpec {
  name: string;
  short: string;
  color: string;
  difficulty: 1 | 2 | 3;
  periods: number;
  pattern: 'single' | 'double';
  roomKind?: 'lab' | 'computer' | 'art' | 'sport';
}

const DEMO_SUBJECTS: DemoSpec[] = [
  { name: 'القرآن الكريم', short: 'قرآن', color: '#0f766e', difficulty: 1, periods: 1, pattern: 'single' },
  { name: 'اللغة العربية', short: 'عربي', color: '#0e7490', difficulty: 2, periods: 5, pattern: 'single' },
  { name: 'الرياضيات', short: 'رياضيات', color: '#2563eb', difficulty: 3, periods: 5, pattern: 'single' },
  { name: 'العلوم', short: 'علوم', color: '#7c3aed', difficulty: 2, periods: 4, pattern: 'double', roomKind: 'lab' },
  { name: 'اللغة الإنجليزية', short: 'إنجليزي', color: '#c026d3', difficulty: 2, periods: 4, pattern: 'single' },
  { name: 'الدراسات الاجتماعية', short: 'اجتماعيات', color: '#db2777', difficulty: 1, periods: 2, pattern: 'single' },
  { name: 'التربية الإسلامية', short: 'إسلامية', color: '#dc2626', difficulty: 1, periods: 2, pattern: 'single' },
  { name: 'الحاسوب', short: 'حاسوب', color: '#ea580c', difficulty: 1, periods: 2, pattern: 'double', roomKind: 'computer' },
  { name: 'التربية الفنية', short: 'فنية', color: '#ca8a04', difficulty: 1, periods: 1, pattern: 'single', roomKind: 'art' },
  { name: 'التربية البدنية', short: 'بدنية', color: '#65a30d', difficulty: 1, periods: 2, pattern: 'double', roomKind: 'sport' },
  { name: 'المهارات الحياتية', short: 'مهارات', color: '#16a34a', difficulty: 1, periods: 1, pattern: 'single' },
  { name: 'اللغة الفرنسية', short: 'فرنسي', color: '#475569', difficulty: 2, periods: 2, pattern: 'single' }
];

const CLASS_NAMES = ['سابع / أ', 'سابع / ب', 'ثامن / أ', 'ثامن / ب', 'تاسع / أ', 'تاسع / ب'];
const CLASS_GRADES = ['الصف السابع', 'الصف السابع', 'الصف الثامن', 'الصف الثامن', 'الصف التاسع', 'الصف التاسع'];
const TEACHER_NAMES = [
  'أ. سارة العتيبي',
  'أ. منى الحربي',
  'أ. خالد الشمري',
  'أ. عبدالله القحطاني',
  'أ. نورة السالم',
  'أ. فاطمة الزهراني',
  'أ. يوسف الدوسري',
  'أ. ريم الغامدي',
  'أ. أحمد المالكي',
  'أ. سلمان العمري',
  'أ. هدى الشهري',
  'أ. ماجد العنزي',
  'أ. لينا الصاعدي',
  'أ. فهد المطيري',
  'أ. جواهر السبيعي'
];

export function createDemoProject(): Project {
  const project = emptyProject();
  project.settings.schoolName = 'مدرسة الأفق الأهلية';
  project.settings.principal = 'أ. عبد الرحمن الحارثي';

  const subjects: Subject[] = DEMO_SUBJECTS.map((s, i) => ({
    id: `sub_${i + 1}`,
    name: s.name,
    short: s.short,
    color: s.color,
    difficulty: s.difficulty,
    maxPerDay: s.periods >= 5 ? 1 : s.pattern === 'double' ? 2 : 2,
    roomType:
      s.roomKind === 'lab'
        ? 'مختبر علوم'
        : s.roomKind === 'computer'
          ? 'مختبر حاسوب'
          : s.roomKind === 'art'
            ? 'مرسم'
            : s.roomKind === 'sport'
              ? 'ملعب'
              : null,
    preferredRoomIds: [],
    notes: ''
  }));
  project.subjects = subjects;

  const rooms: Classroom[] = [
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `room_${i + 1}`,
      name: `فصل ${101 + i}`,
      short: `${101 + i}`,
      capacity: 30,
      type: 'عادي' as const,
      building: 'المبنى الرئيسي',
      blockedSlots: []
    })),
    {
      id: 'room_7',
      name: 'مختبر العلوم',
      short: 'مختبر',
      capacity: 30,
      type: 'مختبر علوم',
      building: 'المبنى الرئيسي',
      blockedSlots: []
    },
    {
      id: 'room_8',
      name: 'مختبر الحاسوب',
      short: 'حاسوب',
      capacity: 32,
      type: 'مختبر حاسوب',
      building: 'المبنى الرئيسي',
      blockedSlots: []
    },
    {
      id: 'room_9',
      name: 'الملعب الداخلي',
      short: 'ملعب',
      capacity: 60,
      type: 'ملعب',
      building: 'المبنى الرياضي',
      blockedSlots: []
    },
    {
      id: 'room_10',
      name: 'مرسم الفنون',
      short: 'مرسم',
      capacity: 30,
      type: 'مرسم',
      building: 'المبنى الرئيسي',
      blockedSlots: []
    }
  ];
  project.classrooms = rooms;

  const teachers: Teacher[] = TEACHER_NAMES.map((name, i) => ({
    id: `tea_${i + 1}`,
    name,
    short: name.replace('أ. ', '').split(' ')[0] ?? name,
    color: TEACHER_COLORS[i % TEACHER_COLORS.length],
    subjectIds: [],
    constraints: { ...defaultConstraints() },
    blockedSlots: [],
    notes: ''
  }));

  const subjectId = (name: string) => subjects.find((s) => s.name === name)!.id;
  const assign = (teacherIndex: number, subjectNames: string[]) => {
    teachers[teacherIndex].subjectIds = subjectNames.map(subjectId);
  };
  assign(0, ['اللغة العربية']);
  assign(1, ['اللغة العربية']);
  assign(2, ['الرياضيات']);
  assign(3, ['الرياضيات']);
  assign(4, ['العلوم']);
  assign(5, ['العلوم']);
  assign(6, ['اللغة الإنجليزية']);
  assign(7, ['اللغة الإنجليزية']);
  assign(8, ['القرآن الكريم', 'التربية الإسلامية', 'المهارات الحياتية']);
  assign(9, ['اللغة الفرنسية']);
  assign(10, ['الدراسات الاجتماعية']);
  assign(11, ['الحاسوب']);
  assign(12, ['اللغة الفرنسية']);
  assign(13, ['التربية البدنية']);
  assign(14, ['التربية الفنية']);

  teachers[4].constraints.maxConsecutive = 4;
  teachers[0].constraints.avoidFirst = true;
  teachers[7].constraints.maxDays = 4;
  teachers[9].blockedSlots = ['4-0', '4-1', '4-2', '4-3', '4-4', '4-5', '4-6'];
  teachers[10].constraints.maxWindowsWeek = 2;

  project.teachers = teachers;

  const classes: SchoolClass[] = CLASS_NAMES.map((name, i) => ({
    id: `cls_${i + 1}`,
    name,
    short: name.replace(' / ', '-'),
    grade: CLASS_GRADES[i],
    students: 24 + i,
    homeRoomId: rooms[i].id,
    classTeacherId: teachers[i].id,
    groups: [
      { id: `grp_${i + 1}_a`, name: 'المجموعة أ' },
      { id: `grp_${i + 1}_b`, name: 'المجموعة ب' }
    ],
    blockedSlots: [],
    maxLessonsDay: null
  }));
  project.classes = classes;

  const teacherFor = (subject: Subject, classIndex: number) => {
    if (subject.name === 'اللغة العربية') return classIndex < 3 ? teachers[0].id : teachers[1].id;
    if (subject.name === 'الرياضيات') return classIndex < 3 ? teachers[2].id : teachers[3].id;
    if (subject.name === 'العلوم') return classIndex < 3 ? teachers[4].id : teachers[5].id;
    if (subject.name === 'اللغة الإنجليزية') return classIndex < 3 ? teachers[6].id : teachers[7].id;
    if (['القرآن الكريم', 'التربية الإسلامية', 'المهارات الحياتية'].includes(subject.name)) {
      return teachers[8].id;
    }
    if (subject.name === 'الحاسوب') return teachers[11].id;
    if (subject.name === 'الدراسات الاجتماعية') return teachers[10].id;
    if (subject.name === 'التربية البدنية') return teachers[13].id;
    if (subject.name === 'التربية الفنية') return teachers[14].id;
    if (subject.name === 'اللغة الفرنسية') return classIndex < 3 ? teachers[9].id : teachers[12].id;
    return teachers[0].id;
  };

  const lessons: Lesson[] = [];
  let lessonNo = 1;
  classes.forEach((cls, classIndex) => {
    DEMO_SUBJECTS.forEach((spec) => {
      const subject = subjects.find((s) => s.name === spec.name)!;
      let roomIds: string[] = [];
      if (spec.roomKind === 'lab') roomIds = ['room_7'];
      if (spec.roomKind === 'computer') roomIds = ['room_8'];
      if (spec.roomKind === 'art') roomIds = ['room_10'];
      if (spec.roomKind === 'sport') roomIds = ['room_9'];
      lessons.push({
        id: `les_${lessonNo}`,
        classId: cls.id,
        subjectId: subject.id,
        teacherId: teacherFor(subject, classIndex),
        groupIds: [],
        periodsPerWeek: spec.periods,
        pattern: spec.pattern,
        roomIds,
        locked: false,
        notes: ''
      });
      lessonNo += 1;
    });
  });
  project.lessons = lessons;

  project.relations = [
    {
      id: 'rel_1',
      subjectAId: subjectId('الرياضيات'),
      subjectBId: subjectId('العلوم'),
      classIds: [],
      type: 'notConsecutive',
      hard: true,
      enabled: true,
      notes: 'تخفيف الحمل الذهني بين الرياضيات والعلوم'
    },
    {
      id: 'rel_2',
      subjectAId: subjectId('اللغة الإنجليزية'),
      subjectBId: subjectId('اللغة الفرنسية'),
      classIds: [],
      type: 'notSameDay',
      hard: false,
      enabled: true,
      notes: 'تنويع اللغات على أيام الأسبوع'
    }
  ];

  project.meta.updatedAt = nowISO();
  project.meta.createdAt = nowISO();
  return project;
}

export function makeId(prefix: string): ID {
  return uid(prefix);
}

export function colorForIndex(index: number, palette = SUBJECT_COLORS): string {
  return palette[index % palette.length];
}
