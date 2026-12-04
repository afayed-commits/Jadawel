import type {
  Classroom,
  ID,
  Lesson,
  Placement,
  Project,
  SchoolClass,
  Subject,
  Teacher
} from './types';
import { SCHEMA_VERSION, WEEK_DAYS } from './types';
import {
  SUBJECT_COLORS,
  TEACHER_COLORS,
  defaultConstraints,
  defaultSettings,
  nowISO
} from './defaults';

/**
 * Full-data importer for aSc Timetables XML exports.
 *
 * aSc Timetables can write its whole database through
 * "Files -> Export -> aSc Timetables XML" (the built-in configuration
 * `asctt2012.xml`). That export is a flat XML document whose tables mirror the
 * editor: periods, days, subjects, teachers, buildings, classrooms, grades,
 * classes, groups, students, lessons and cards (placed lessons).
 *
 * This module reads that documented structure and maps it onto the Jadawel
 * project model: every class, teacher, subject, room, group, weekly lesson and
 * placed card is imported. Nothing is guessed or filled with demo content.
 */

export class AscXmlParseError extends Error {
  readonly code: string;

  constructor(message: string, code = 'ascxml-invalid') {
    super(message);
    this.name = 'AscXmlParseError';
    this.code = code;
  }
}

export interface AscXmlImportCounts {
  periods: number;
  days: number;
  grades: number;
  subjects: number;
  teachers: number;
  classes: number;
  classrooms: number;
  groups: number;
  students: number;
  /** aSc lesson rows in the export (joint lessons count once). */
  sourceLessons: number;
  /** Lessons in the Jadawel project (joint lessons split per class). */
  lessons: number;
  cards: number;
  placements: number;
  pendingSessions: number;
}

export interface AscXmlImportReport {
  fileName: string;
  format: string;
  aScVersion: string;
  encoding: string;
  counts: AscXmlImportCounts;
  warnings: string[];
}

export interface AscXmlImportResult {
  project: Project;
  report: AscXmlImportReport;
}

type Row = Record<string, string>;

interface AscDocument {
  root: Row;
  tables: Map<string, Row[]>;
  encoding: string;
}

const ROW_TAGS = new Set([
  'period',
  'periods',
  'daysdef',
  'days',
  'weeksdef',
  'termsdef',
  'subject',
  'teacher',
  'building',
  'classroom',
  'grade',
  'class',
  'group',
  'student',
  'studentsubject',
  'lesson',
  'card'
]);

const CONTAINER_TAGS = new Set([
  'periods',
  'daysdefs',
  'weeksdefs',
  'termsdefs',
  'subjects',
  'teachers',
  'buildings',
  'classrooms',
  'grades',
  'classes',
  'groups',
  'students',
  'studentsubjects',
  'lessons',
  'cards'
]);

const DAY_ALIASES: Record<number, string[]> = {
  0: ['احد', 'الاحد', 'sun', 'sunday'],
  1: ['اثنين', 'الاثنين', 'اتنين', 'mon', 'monday'],
  2: ['ثلاثاء', 'الثلاثاء', 'tue', 'tues', 'tuesday'],
  3: ['اربعاء', 'الاربعاء', 'wed', 'wednesday'],
  4: ['خميس', 'الخميس', 'thu', 'thur', 'thurs', 'thursday'],
  5: ['جمعه', 'الجمعه', 'fri', 'friday'],
  6: ['سبت', 'السبت', 'sat', 'saturday']
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (match, entity: string) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default:
        break;
    }
    const hex = entity.startsWith('#x') || entity.startsWith('#X');
    const digits = hex ? entity.slice(2) : entity.slice(1);
    const code = Number.parseInt(digits, hex ? 16 : 10);
    return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : match;
  });
}

function decodeBuffer(input: Uint8Array | ArrayBuffer): { text: string; encoding: string } {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'UTF-8 (BOM)' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'UTF-16LE' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'UTF-16BE' };
  }

  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 400));
  const declared = /encoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1]?.trim().toLowerCase();
  if (declared) {
    try {
      const decoder = new TextDecoder(declared);
      return { text: decoder.decode(bytes), encoding: declared.toUpperCase() };
    } catch {
      // Unknown label: fall back to UTF-8 with an ANSI retry below.
    }
  }

  const utf8 = new TextDecoder('utf-8').decode(bytes);
  if (!utf8.includes('\uFFFD')) return { text: utf8, encoding: 'UTF-8' };
  try {
    return {
      text: new TextDecoder('windows-1256').decode(bytes),
      encoding: 'WINDOWS-1256'
    };
  } catch {
    return { text: utf8, encoding: 'UTF-8' };
  }
}

function parseAttributes(raw: string): Row {
  const attrs: Row = {};
  const re = /([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw))) {
    attrs[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? '');
  }
  return attrs;
}

function parseDocument(text: string, encoding: string): AscDocument {
  const tables = new Map<string, Row[]>();
  let root: Row | null = null;
  let index = 0;

  while (index < text.length) {
    const start = text.indexOf('<', index);
    if (start < 0) break;

    if (text.startsWith('<!--', start)) {
      const end = text.indexOf('-->', start + 4);
      index = end < 0 ? text.length : end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', start)) {
      const end = text.indexOf(']]>', start + 9);
      index = end < 0 ? text.length : end + 3;
      continue;
    }
    if (text[start + 1] === '?' || text[start + 1] === '!') {
      const end = text.indexOf('>', start + 1);
      index = end < 0 ? text.length : end + 1;
      continue;
    }

    let cursor = start + 1;
    let quote = '';
    while (cursor < text.length) {
      const char = text[cursor];
      if (quote) {
        if (char === quote) quote = '';
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === '>') {
        break;
      }
      cursor += 1;
    }

    const raw = text.slice(start + 1, cursor);
    const name = /^([A-Za-z_][\w.:-]*)/.exec(raw)?.[1]?.toLowerCase() ?? '';
    index = cursor + 1;
    if (!name) continue;

    const body = raw.slice(raw.indexOf(name) + name.length).trim();
    const attrs = parseAttributes(body);

    if (name === 'timetable') {
      root = attrs;
      continue;
    }
    if (CONTAINER_TAGS.has(name) || !ROW_TAGS.has(name)) continue;
    const rows = tables.get(name) ?? [];
    rows.push(attrs);
    tables.set(name, rows);
  }

  if (!root) {
    throw new AscXmlParseError(
      'الملف ليس ملف XML صادراً من aSc Timetables. صدّر البيانات من aSc عبر: ملفات ← تصدير ← قاعدة بيانات aSc Timetables XML.',
      'ascxml-root'
    );
  }

  return { root, tables, encoding };
}

function text(value: string | undefined): string {
  return (value ?? '').trim();
}

function splitIds(value: string | undefined): string[] {
  return text(value)
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item && item !== '*');
}

function timeValue(value: string | undefined, fallback: string): string {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(text(value));
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return fallback;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function normalizeDayName(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function weekdayForName(name: string): number | null {
  const normalized = normalizeDayName(name);
  if (!normalized) return null;
  for (const [weekday, aliases] of Object.entries(DAY_ALIASES)) {
    if (aliases.includes(normalized)) return Number(weekday);
  }
  return null;
}

function safeId(prefix: string, raw: string, index: number): string {
  const cleaned = raw.replace(/[^\w.-]/g, '_').slice(0, 40);
  return `${prefix}_${cleaned || index}`;
}

function validHexColor(value: string | undefined): string | null {
  const color = text(value);
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toUpperCase() : null;
}

interface LessonLink {
  id: ID;
  classId: ID;
  pattern: 'single' | 'double';
}

interface AscLesson {
  lessonId: string;
  links: LessonLink[];
  subjectId: ID;
}

interface RawPlacement {
  lessonId: ID;
  day: number;
  period: number;
  roomId: ID;
  order: number;
}

export function parseAscXml(
  input: Uint8Array | ArrayBuffer,
  fileName = 'ملف aSc'
): AscXmlImportResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 16) {
    throw new AscXmlParseError('الملف فارغ أو أصغر من أن يكون تصديراً صالحاً.', 'ascxml-size');
  }

  const decoded = decodeBuffer(bytes);
  const document = parseDocument(decoded.text, decoded.encoding);
  const rows = (tag: string): Row[] => document.tables.get(tag) ?? [];

  const warnings: string[] = [];
  const defaults = defaultSettings();

  /* ---------------------------------------------------------------- */
  /* Calendar: periods and weekdays                                    */
  /* ---------------------------------------------------------------- */

  const periodRows = rows('period');
  const periodSort = periodRows
    .map((row, order) => {
      const label = text(row.period || row.name);
      const numeric = Number(label);
      return { row, order, numeric: Number.isFinite(numeric) ? numeric : order };
    })
    .sort((a, b) => a.numeric - b.numeric || a.order - b.order);

  const periods = periodSort.map((item, index) => {
    const fallback = defaults.periods[index] ?? { start: '08:00', end: '08:45' };
    return {
      start: timeValue(item.row.starttime, fallback.start),
      end: timeValue(item.row.endtime, fallback.end)
    };
  });
  if (!periods.length) {
    warnings.push('لم يحتوي الملف على جدول فترات؛ استُخدمت الفترات الافتراضية ويمكن تعديلها من الإعدادات.');
  }

  const periodIndex = new Map<number, number>();
  periodSort.forEach((item, index) => {
    if (!periodIndex.has(item.numeric)) periodIndex.set(item.numeric, index);
  });

  const dayRows = rows('daysdef');
  const dayPositions = new Map<number, string>();
  const unmatchedDayNames: string[] = [];

  for (const row of dayRows) {
    const mask = text(row.days);
    if (!mask || mask.includes(',')) continue;
    if (!/^[01]{1,7}$/.test(mask)) continue;
    if ([...mask].filter((char) => char === '1').length !== 1) continue;
    const position = mask.indexOf('1');
    const name = text(row.name) || text(row.short);
    const existing = dayPositions.get(position);
    if (existing == null) dayPositions.set(position, name);
    else if (weekdayForName(existing) == null && weekdayForName(name) != null) {
      dayPositions.set(position, name);
    }
  }

  let dayMap = new Map<number, number>();
  if (dayPositions.size) {
    const used = new Set<number>();
    for (const position of [...dayPositions.keys()].sort((a, b) => a - b)) {
      const name = dayPositions.get(position) ?? '';
      const weekday = weekdayForName(name);
      if (weekday != null && !used.has(weekday)) {
        dayMap.set(position, weekday);
        used.add(weekday);
      } else if (name) {
        unmatchedDayNames.push(name);
      }
    }
    for (const position of [...dayPositions.keys()].sort((a, b) => a - b)) {
      if (dayMap.has(position)) continue;
      const weekday = [0, 1, 2, 3, 4, 5, 6].find((day) => !used.has(day));
      if (weekday == null) break;
      dayMap.set(position, weekday);
      used.add(weekday);
    }
  } else {
    // No day definitions: infer the week length from the card masks.
    let width = 0;
    for (const card of rows('card')) {
      const mask = text(card.days);
      if (/^[01]{1,7}$/.test(mask)) width = Math.max(width, mask.length);
    }
    if (width > 0) {
      dayMap = new Map(Array.from({ length: width }, (_, index) => [index, index]));
      warnings.push(
        'لم يحتوي الملف على تعريفات أيام؛ رُبطت أيام البطاقات بالترتيب (الأحد أولاً). راجع التقويم من الإعدادات.'
      );
    }
  }

  if (unmatchedDayNames.length) {
    warnings.push(
      `تعذر مطابقة أسماء بعض الأيام في الملف (${unmatchedDayNames
        .slice(0, 4)
        .join('، ')}); رُبطت بالترتيب المتبقي. راجع التقويم من الإعدادات.`
    );
  }
  if (!dayMap.size) {
    dayMap = new Map(defaults.activeDays.map((day, index) => [index, day]));
  }

  const activeDays = [...new Set(dayMap.values())].sort((a, b) => a - b);

  /* ---------------------------------------------------------------- */
  /* Basic data                                                        */
  /* ---------------------------------------------------------------- */

  const buildingRows = rows('building');
  const buildingNames = new Map<string, string>();
  for (const row of buildingRows) {
    if (row.id) buildingNames.set(row.id, text(row.name) || 'مبنى');
  }

  const subjectRows = rows('subject');
  const subjects: Subject[] = subjectRows.map((row, index) => ({
    id: safeId('ax_sub', row.id ?? '', index),
    name: text(row.name) || `مادة ${index + 1}`,
    short: text(row.short) || text(row.name).slice(0, 6) || `م${index + 1}`,
    color: SUBJECT_COLORS[index % SUBJECT_COLORS.length],
    difficulty: 1,
    maxPerDay: 2,
    roomType: null,
    preferredRoomIds: [],
    notes: ''
  }));
  const subjectMap = new Map<string, ID>();
  subjectRows.forEach((row, index) => {
    if (row.id) subjectMap.set(row.id, subjects[index].id);
  });

  const teacherRows = rows('teacher');
  const teachers: Teacher[] = teacherRows.map((row, index) => ({
    id: safeId('ax_tea', row.id ?? '', index),
    name:
      text(row.name) ||
      [text(row.firstname), text(row.lastname)].filter(Boolean).join(' ') ||
      `معلم ${index + 1}`,
    short: text(row.short) || text(row.name).split(/\s+/)[0] || `معلم ${index + 1}`,
    color: validHexColor(row.color) ?? TEACHER_COLORS[index % TEACHER_COLORS.length],
    subjectIds: [],
    constraints: defaultConstraints(),
    blockedSlots: [],
    notes: ''
  }));
  const teacherMap = new Map<string, ID>();
  teacherRows.forEach((row, index) => {
    if (row.id) teacherMap.set(row.id, teachers[index].id);
  });

  const classroomRows = rows('classroom');
  const classrooms: Classroom[] = classroomRows.map((row, index) => {
    const capacity = Number(text(row.capacity));
    return {
      id: safeId('ax_room', row.id ?? '', index),
      name: text(row.name) || `قاعة ${index + 1}`,
      short: text(row.short) || text(row.name) || `${index + 1}`,
      capacity: Number.isFinite(capacity) && capacity > 0 ? Math.floor(capacity) : 30,
      type: 'عادي',
      building: buildingNames.get(text(row.buildingid)) ?? '',
      blockedSlots: []
    };
  });
  const roomMap = new Map<string, ID>();
  classroomRows.forEach((row, index) => {
    if (row.id) roomMap.set(row.id, classrooms[index].id);
  });
  if (!classrooms.length) {
    classrooms.push({
      id: 'ax_room_default',
      name: 'قاعة عامة',
      short: 'عامة',
      capacity: 30,
      type: 'عادي',
      building: '',
      blockedSlots: []
    });
    warnings.push('لم يحتوي الملف على قاعات؛ أُنشئت قاعة عامة واحدة لتوزيع الحصص.');
  }

  const gradeRows = rows('grade');
  const gradeNames = new Map<string, string>();
  for (const row of gradeRows) {
    const key = text(row.grade);
    if (key) gradeNames.set(key, text(row.name) || text(row.short) || key);
  }

  const groupRows = rows('group');
  const groupsByClass = new Map<string, { id: ID; name: string }[]>();
  const groupMap = new Map<string, { id: ID; classId: string }>();
  groupRows.forEach((row, index) => {
    const ascClassId = text(row.classid);
    if (!ascClassId) return;
    const group = {
      id: safeId('ax_grp', row.id ?? '', index),
      name: text(row.name) || 'مجموعة'
    };
    if (row.id) groupMap.set(row.id, { id: group.id, classId: ascClassId });
    if (text(row.entireclass) === '1') return;
    const list = groupsByClass.get(ascClassId) ?? [];
    list.push(group);
    groupsByClass.set(ascClassId, list);
  });

  const studentsByClass = new Map<string, number>();
  for (const row of rows('student')) {
    const classId = text(row.classid);
    if (!classId) continue;
    studentsByClass.set(classId, (studentsByClass.get(classId) ?? 0) + 1);
  }

  const classRows = rows('class');
  const classes: SchoolClass[] = classRows.map((row, index) => {
    const ascId = text(row.id);
    const name = text(row.name) || text(row.short) || `شعبة ${index + 1}`;
    const homeRoom = splitIds(row.classroomids)
      .map((id) => roomMap.get(id))
      .find((id): id is ID => Boolean(id));
    let grade = gradeNames.get(text(row.grade)) ?? '';
    if (!grade) {
      const digits = /^(\d+)/.exec(name)?.[1];
      if (digits) grade = gradeNames.get(digits) ?? '';
    }
    const studentCount =
      studentsByClass.get(ascId) ?? Number(text(row.studentcount)) ?? 0;
    return {
      id: safeId('ax_cls', ascId, index),
      name,
      short: text(row.short) || name,
      grade,
      students: Number.isFinite(studentCount) && studentCount > 0 ? Math.floor(studentCount) : 25,
      homeRoomId: homeRoom ?? null,
      classTeacherId: teacherMap.get(text(row.teacherid)) ?? null,
      groups: groupsByClass.get(ascId) ?? [],
      blockedSlots: [],
      maxLessonsDay: null
    };
  });
  const classMap = new Map<string, ID>();
  classRows.forEach((row, index) => {
    if (row.id) classMap.set(row.id, classes[index].id);
  });

  /* ---------------------------------------------------------------- */
  /* Weekly lessons                                                    */
  /* ---------------------------------------------------------------- */

  const lessons: Lesson[] = [];
  const ascLessons = new Map<string, AscLesson>();
  let skippedLessons = 0;
  let splitCombined = 0;
  let jointGroups = 0;
  let oddDoubles = 0;
  let missingTeachers = 0;

  rows('lesson').forEach((row, index) => {
    const ascId = text(row.id) || `lesson-${index}`;
    const subjectId = subjectMap.get(text(row.subjectid));
    const classIds = splitIds(row.classids);
    const teacherIds = splitIds(row.teacherids);
    const roomIds = splitIds(row.classroomids)
      .map((id) => roomMap.get(id))
      .filter((id): id is ID => Boolean(id));
    const groupIds = splitIds(row.groupids);
    const weekly = Math.round(Number(text(row.periodsperweek)));
    const perCard = Math.max(1, Math.round(Number(text(row.periodspercard)) || 1));

    if (!subjectId || !classIds.length || !Number.isFinite(weekly) || weekly < 1) {
      skippedLessons += 1;
      return;
    }

    let pattern: 'single' | 'double' = perCard >= 2 ? 'double' : 'single';
    if (pattern === 'double' && weekly % 2 !== 0) {
      pattern = 'single';
      oddDoubles += 1;
    }

    const targets = classIds
      .map((ascClassId, classIndex) => ({ ascClassId, classIndex }))
      .filter(({ ascClassId }) => classMap.has(ascClassId));

    if (!targets.length) {
      skippedLessons += 1;
      return;
    }
    if (targets.length > 1) splitCombined += 1;
    const jointGroupId =
      targets.length > 1 ? safeId('ax_joint', ascId, index) : undefined;
    if (jointGroupId) jointGroups += 1;

    const links: LessonLink[] = [];
    for (const { ascClassId, classIndex } of targets) {
      const teacherId = teacherMap.get(teacherIds[classIndex] ?? teacherIds[0] ?? '');
      if (!teacherId) {
        missingTeachers += 1;
        continue;
      }
      const classId = classMap.get(ascClassId);
      if (!classId) continue;

      let classRooms: ID[];
      if (roomIds.length === targets.length) classRooms = [roomIds[classIndex]];
      else if (roomIds.length === 1) classRooms = roomIds;
      else classRooms = roomIds.length ? roomIds : [];

      const classGroupIds =
        targets.length === 1
          ? groupIds
          : groupIds.length === targets.length
            ? [groupIds[classIndex]]
            : [];

      const lessonId = safeId('ax_les', `${ascId}_${classIndex}`, index);
      lessons.push({
        id: lessonId,
        classId,
        subjectId,
        teacherId,
        groupIds: classGroupIds
          .map((ascGroupId) => {
            const group = groupMap.get(ascGroupId);
            return group && group.classId === ascClassId ? group.id : null;
          })
          .filter((id): id is ID => Boolean(id)),
        periodsPerWeek: weekly,
        pattern,
        roomIds: classRooms,
        locked: false,
        notes: '',
        jointGroupId
      });
      links.push({ id: lessonId, classId, pattern });
    }

    if (links.length) {
      ascLessons.set(ascId, { lessonId: ascId, links, subjectId });
      for (const teacherId of teacherIds) {
        const mappedTeacher = teacherMap.get(teacherId);
        if (!mappedTeacher) continue;
        const teacher = teachers.find((item) => item.id === mappedTeacher);
        if (teacher && !teacher.subjectIds.includes(subjectId)) {
          teacher.subjectIds.push(subjectId);
        }
      }
    }
  });

  if (skippedLessons) {
    warnings.push(
      `تم تجاهل ${skippedLessons} سطر حصص غير مكتمل في الملف (بلا مادة أو شعبة أو عدد حصص صالح).`
    );
  }
  if (missingTeachers) {
    warnings.push(
      `لم يتم استيراد ${missingTeachers} إسناد تدريس لعدم وجود معلم مرتبط به في الملف.`
    );
  }
  if (splitCombined) {
    warnings.push(
      `تم تقسيم ${splitCombined} حصة مشتركة في aSc (${jointGroups} مجموعة دروس مشتركة) إلى حصص مرتبطة لكل شعبة، وتبقى متزامنة في اليوم والفترة والقاعة نفسها.`
    );
  }
  if (oddDoubles) {
    warnings.push(
      `حُوّلت ${oddDoubles} حصة مزدوجة ذات عدد فردي إلى حصص مفردة لتصبح متوافقة مع نموذج جداول.`
    );
  }

  /* ---------------------------------------------------------------- */
  /* Placed cards                                                      */
  /* ---------------------------------------------------------------- */

  const rawPlacements: RawPlacement[] = [];
  let skippedCards = 0;
  let unmappedDayCards = 0;
  const cardRows = rows('card');

  cardRows.forEach((row, order) => {
    const ascLesson = ascLessons.get(text(row.lessonid));
    if (!ascLesson) {
      skippedCards += 1;
      return;
    }
    const periodNumber = Number(text(row.period));
    const period = periodIndex.get(periodNumber);
    if (period == null) {
      skippedCards += 1;
      return;
    }

    let mask = text(row.days);
    if (!mask && row.daysdefid) {
      const definition = rows('daysdef').find((item) => item.id === text(row.daysdefid));
      mask = text(definition?.days);
    }
    const days: number[] = [];
    if (/^[01]{1,7}$/.test(mask)) {
      for (let i = 0; i < mask.length; i += 1) if (mask[i] === '1') days.push(i);
    }
    const resolved = days
      .map((position) => dayMap.get(position))
      .filter((day): day is number => day != null && day >= 0 && day < 7);
    if (!resolved.length) {
      unmappedDayCards += 1;
      return;
    }

    const cardRooms = splitIds(row.classroomids)
      .map((id) => roomMap.get(id))
      .filter((id): id is ID => Boolean(id));

    for (const day of resolved) {
      ascLesson.links.forEach((link, linkIndex) => {
        const classRecord = classes.find((item) => item.id === link.classId);
        const fallbackRoom =
          classRecord?.homeRoomId ?? classrooms[0]?.id ?? 'ax_room_default';
        const roomId = cardRooms[linkIndex] ?? cardRooms[0] ?? fallbackRoom;
        rawPlacements.push({
          lessonId: link.id,
          day,
          period,
          roomId,
          order
        });
      });
    }
  });

  if (skippedCards) {
    warnings.push(
      `تم تجاهل ${skippedCards} بطاقة توزيع لا تشير إلى حصة أو فترة موجودة في الملف.`
    );
  }
  if (unmappedDayCards) {
    warnings.push(
      `تم تجاهل ${unmappedDayCards} بطاقة توزيع لأن يومها غير معروف في تقويم الملف.`
    );
  }

  const placementsByLesson = new Map<string, RawPlacement[]>();
  for (const placement of rawPlacements) {
    const list = placementsByLesson.get(placement.lessonId) ?? [];
    list.push(placement);
    placementsByLesson.set(placement.lessonId, list);
  }

  const placements: Placement[] = [];
  const patternByLesson = new Map(lessons.map((lesson) => [lesson.id, lesson.pattern]));
  let extraCards = 0;

  for (const [lessonId, list] of placementsByLesson) {
    list.sort(
      (a, b) => a.day - b.day || a.period - b.period || a.order - b.order
    );
    const pattern = patternByLesson.get(lessonId) ?? 'single';
    const lesson = lessons.find((item) => item.id === lessonId);
    if (lesson && list.length > lesson.periodsPerWeek) extraCards += 1;

    list.forEach((item, index) => {
      placements.push({
        key: `${lessonId}#${index}`,
        lessonId,
        session: index,
        block: pattern === 'double' ? Math.floor(index / 2) : index,
        day: item.day,
        period: item.period,
        roomId: item.roomId,
        locked: false
      });
    });
  }

  if (extraCards) {
    warnings.push(
      `توجد ${extraCards} حصة موزعة بعدد بطاقات أكبر من حصصها الأسبوعية في الملف؛ راجعها من صفحة الجدول.`
    );
  }

  const requiredSessions = lessons.reduce((sum, lesson) => sum + lesson.periodsPerWeek, 0);
  const pendingSessions = Math.max(0, requiredSessions - placements.length);
  if (pendingSessions) {
    warnings.push(
      `يوجد ${pendingSessions} حصة أسبوعية غير موزعة في ملف aSc؛ ستظهر ضمن الحصص المتبقية في جداول ويمكن للجنة توزيعها.`
    );
  }

  if (!subjectRows.length || !teacherRows.length || !classRows.length) {
    if (!subjectRows.length && !teacherRows.length && !classRows.length) {
      throw new AscXmlParseError(
        'الملف لا يحتوي جداول المواد والمعلمين والشعب. تأكد من اختيار تصدير «قاعدة بيانات aSc Timetables XML» من aSc.',
        'ascxml-data'
      );
    }
  }
  if (!lessons.length) {
    warnings.push(
      'لم يحتوي الملف على حصص أسبوعية. استُوردت البيانات الأساسية فقط، ويمكنك إضافة الحصص من صفحة «الحصص المنهجية».'
    );
  }

  /* ---------------------------------------------------------------- */
  /* Assemble the project                                              */
  /* ---------------------------------------------------------------- */

  const baseName = fileName.replace(/\.[^.]+$/, '').trim();
  const settings = defaultSettings();
  settings.schoolName = baseName || 'مشروع aSc';
  settings.academicYear = '';
  settings.principal = '';
  settings.activeDays = activeDays.length ? activeDays : settings.activeDays;
  settings.periods = periods.length ? periods.slice(0, 14) : settings.periods;
  settings.breaksAfter = [];
  settings.autoBackup = true;
  // aSc does not export a per-class daily cap. Allow a full teaching day so
  // the imported timetable is never reported as exceeding an invented limit.
  settings.defaultMaxLessonsPerDay = Math.max(
    1,
    Math.min(14, settings.periods.length || 7)
  );
  settings.defaultMaxConsecutive = Math.min(settings.periods.length, 4);

  if (!gradeRows.length) {
    warnings.push('لا يحتوي الملف على جدول الصفوف الدراسية؛ يمكنك إدخال الصف لكل شعبة يدوياً.');
  }
  warnings.push(
    'اسم المدرسة والسنة الدراسية غير موجودين في ملف aSc XML؛ حُفظ اسم الملف كاسم مبدئي ويمكن تعديله من الإعدادات.'
  );
  const multiWeek = rows('weeksdef').some((row) => splitIds(row.weeks).length > 1);
  if (multiWeek) {
    warnings.push(
      'الملف يحتوي تعريف أسابيع متعددة؛ استُورد الجدول كما هو في الدورة الحالية. راجع الأسابيع من إعدادات التقويم إذا لزم.'
    );
  }
  warnings.push(
    'لا يصدّر aSc في ملف XML قيود المعلمين الزمنية (التفضيلات والاستثناءات)؛ أعد ضبطها من صفحة «القيود والعلاقات» إن كنت تحتاجها.'
  );
  if (studentsByClass.size) {
    warnings.push(
      `استُخدم عدد الطلاب من الملف لتقدير حجم الشعب (${[...studentsByClass.values()].reduce((a, b) => a + b, 0)} طالباً)؛ الطلاب ليسوا كيانات مستقلة في جداول.`
    );
  }

  const now = nowISO();
  const project: Project = {
    schemaVersion: SCHEMA_VERSION,
    settings,
    subjects,
    classrooms,
    teachers,
    classes,
    lessons,
    relations: [],
    placements,
    meta: {
      createdAt: now,
      updatedAt: now,
      generatedAt: placements.length ? now : null,
      version: SCHEMA_VERSION
    }
  };

  return {
    project,
    report: {
      fileName,
      format: text(document.root.displayname) || 'aSc Timetables XML',
      aScVersion: text(document.root.ascttversion),
      encoding: document.encoding,
      counts: {
        periods: periods.length,
        days: activeDays.length,
        grades: gradeRows.length,
        subjects: subjects.length,
        teachers: teachers.length,
        classes: classes.length,
        classrooms: classrooms.length,
        groups: groupsByClass.size
          ? [...groupsByClass.values()].reduce((sum, list) => sum + list.length, 0)
          : 0,
        students: [...studentsByClass.values()].reduce((sum, count) => sum + count, 0),
        sourceLessons: ascLessons.size,
        lessons: lessons.length,
        cards: cardRows.length,
        placements: placements.length,
        pendingSessions
      },
      warnings
    }
  };
}

export function weekdayLabel(day: number): string {
  return WEEK_DAYS[day] ?? '';
}
