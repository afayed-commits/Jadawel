export type ID = string;
export type Severity = 'error' | 'warning' | 'info';

export const WEEK_DAYS = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت'
] as const;

export const ROOM_TYPES = [
  'عادي',
  'مختبر علوم',
  'مختبر حاسوب',
  'ملعب',
  'مرسم',
  'موسيقى',
  'قاعة مصادر'
] as const;

export type RoomType = (typeof ROOM_TYPES)[number];

export interface Period {
  start: string;
  end: string;
}

export interface SolverWeights {
  teacherGap: number;
  classGap: number;
  spread: number;
  consecutive: number;
  roomPreference: number;
  dailyBalance: number;
}

export interface Settings {
  schoolName: string;
  academicYear: string;
  principal: string;
  activeDays: number[];
  periods: Period[];
  breaksAfter: number[];
  defaultMaxConsecutive: number;
  defaultMaxLessonsPerDay: number;
  autoBackup: boolean;
  weights: SolverWeights;
}

export interface Subject {
  id: ID;
  name: string;
  short: string;
  color: string;
  difficulty: 1 | 2 | 3;
  maxPerDay: number;
  roomType: RoomType | null;
  preferredRoomIds: ID[];
  notes: string;
}

export interface Classroom {
  id: ID;
  name: string;
  short: string;
  capacity: number;
  type: RoomType;
  building: string;
  blockedSlots: string[];
}

export interface TeacherConstraints {
  maxWindowsWeek: number | null;
  maxWindowsDay: number | null;
  maxDays: number | null;
  maxConsecutive: number | null;
  minLessonsDay: number | null;
  maxLessonsDay: number | null;
  avoidFirst: boolean;
  avoidLast: boolean;
}

export interface Teacher {
  id: ID;
  name: string;
  short: string;
  color: string;
  subjectIds: ID[];
  constraints: TeacherConstraints;
  blockedSlots: string[];
  notes: string;
}

export interface Group {
  id: ID;
  name: string;
}

export interface SchoolClass {
  id: ID;
  name: string;
  short: string;
  grade: string;
  students: number;
  homeRoomId: ID | null;
  classTeacherId: ID | null;
  groups: Group[];
  blockedSlots: string[];
  maxLessonsDay: number | null;
}

export interface Lesson {
  id: ID;
  classId: ID;
  subjectId: ID;
  teacherId: ID;
  groupIds: ID[];
  periodsPerWeek: number;
  pattern: 'single' | 'double';
  roomIds: ID[];
  locked: boolean;
  notes: string;
  /**
   * Links the per-class lessons created from a single joint lesson.
   * Joint lessons share the same day/period and may legitimately share a
   * teacher and a room, so the validator must not flag them as conflicts.
   */
  jointGroupId?: ID;
}

export type RelationType = 'notSameDay' | 'notConsecutive' | 'mustFollow';

export interface Relation {
  id: ID;
  subjectAId: ID;
  subjectBId: ID;
  classIds: ID[];
  type: RelationType;
  hard: boolean;
  enabled: boolean;
  notes: string;
}

export interface Placement {
  key: string;
  lessonId: ID;
  session: number;
  block: number;
  day: number;
  period: number;
  roomId: ID;
  locked: boolean;
}

export interface ProjectMeta {
  createdAt: string;
  updatedAt: string;
  generatedAt: string | null;
  version: number;
  /**
   * Seed used for the last generation run (P0-4). A fresh random seed is
   * generated for every run from the UI so re-generation actually explores
   * a new timetable; storing it here lets a result be reproduced by
   * re-running with the same seed.
   */
  generationSeed?: number | null;
}

export interface Project {
  schemaVersion: number;
  settings: Settings;
  subjects: Subject[];
  classrooms: Classroom[];
  teachers: Teacher[];
  classes: SchoolClass[];
  lessons: Lesson[];
  relations: Relation[];
  placements: Placement[];
  meta: ProjectMeta;
}

export interface GenerationOptions {
  maxAttempts?: number;
  optimizeIterations?: number;
  /**
   * Wall-clock budget (ms) for the per-attempt anneal inside
   * generateTimetable. Default 900. Tests that assert on the attempt
   * loop pass a large value so the annealer always finishes its
   * iterations: under parallel test load the 900 ms deadline can cut
   * later attempts short, which changes their scores and makes the
   * best attempt load-dependent (flaky P1-9 test, Dec 2026).
   */
  optimizeTimeLimitMs?: number;
  seed?: number;
  respectLocks?: boolean;
}

export interface GenerationResult {
  placements: Placement[];
  unplaced: string[];
  score: number;
  attempts: number;
  milliseconds: number;
  success: boolean;
}

export interface TimetableIssue {
  id: string;
  severity: Severity;
  code: string;
  message: string;
  lessonId?: ID;
  classId?: ID;
  teacherId?: ID;
  roomId?: ID;
  subjectId?: ID;
  day?: number;
  period?: number;
}

export interface ClassDayLoad {
  classId: ID;
  day: number;
  lessons: number;
}

export interface TeacherLoad {
  teacherId: ID;
  periods: number;
  days: number;
  windows: number;
  maxConsecutive: number;
  gaps: number;
}

export interface Metrics {
  totalLessons: number;
  placedSessions: number;
  pendingSessions: number;
  fillRate: number;
  classes: number;
  teachers: number;
  rooms: number;
  subjects: number;
  periodsPerWeek: number;
  teacherWindows: number;
  classGaps: number;
  averageTeacherLoad: number;
  roomUtilization: number;
  errors: number;
  warnings: number;
  readiness: number;
  totalRequiredSessions: number;
}

export interface Analysis {
  issues: TimetableIssue[];
  metrics: Metrics;
  teacherLoads: TeacherLoad[];
  classDayLoads: ClassDayLoad[];
  subjectLoads: { subjectId: ID; periods: number }[];
  dayLoads: { day: number; lessons: number }[];
  roomLoads: { roomId: ID; periods: number; utilization: number }[];
  softScore: number;
}

export const SCHEMA_VERSION = 1;

export interface BackupEntry {
  fileName: string;
  createdAt: string;
  label: string;
  schoolName: string;
  size: number;
  generatedAt: string | null;
  sessions: number;
}

export interface AppInfo {
  version: string;
  electron: string;
  chrome: string;
  node: string;
  dataDir: string;
  platform: string;
  isPackaged: boolean;
}

export function slotKey(day: number, period: number): string {
  return `${day}-${period}`;
}

export function parseSlot(key: string): { day: number; period: number } {
  const [day, period] = key.split('-').map(Number);
  return { day, period };
}
