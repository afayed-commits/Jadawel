import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parseTimetableXml, TimetableXmlParseError } from '../src/core/timetableXml';
import { normalizeProject } from '../src/core/project';
import { analyzeProject } from '../src/core/solver';

const FIXTURE = path.join(__dirname, 'fixtures', 'asc-timetables-demo1.xml');
const fixture = fs.readFileSync(FIXTURE);

describe('Timetable XML importer', () => {
  it('imports the complete exported database', () => {
    const { project, report } = parseTimetableXml(fixture, 'asc-timetables-demo1.xml');

    expect(report.format).toBe('XML للجداول');
    expect(report.formatVersion).toBe('2021.1.9');
    expect(report.encoding).toMatch(/1256/);
    expect(report.counts).toEqual({
      periods: 8,
      days: 5,
      grades: 20,
      subjects: 24,
      teachers: 45,
      classes: 27,
      classrooms: 34,
      groups: 126,
      students: 0,
      sourceLessons: 350,
      lessons: 397,
      cards: 767,
      placements: 831,
      pendingSessions: 81
    });

    expect(project.subjects).toHaveLength(24);
    expect(project.subjects.map((item) => item.name)).toContain('Spanish language');
    expect(project.teachers).toHaveLength(45);
    expect(project.teachers.map((item) => item.name)).toContain('Kayleigh Brown');
    expect(project.classes).toHaveLength(27);
    expect(project.classes[0].name).toBe('5.A');
    expect(project.classrooms).toHaveLength(34);
    expect(project.classrooms.map((item) => item.name)).toContain('S106');

    // Combined lessons are split per class: 350 source lessons -> 397 class lessons.
    expect(project.lessons).toHaveLength(397);
    expect(project.placements).toHaveLength(831);
    expect(project.meta.generatedAt).not.toBeNull();
  });

  it('keeps the calendar and daily limits faithful to the export', () => {
    const { project } = parseTimetableXml(fixture, 'demo.xml');
    // The demo week is Monday-Friday, so the day masks map to weekdays 1..5.
    expect(project.settings.activeDays).toEqual([1, 2, 3, 4, 5]);
    expect(project.settings.periods).toHaveLength(8);
    expect(project.settings.periods[0]).toEqual({ start: '07:10', end: '07:55' });
    expect(project.settings.periods[7]).toEqual({ start: '14:00', end: '14:45' });
    // 8 teaching periods per day: the imported schedule must not be rejected
    // by an invented 7-period cap.
    expect(project.settings.defaultMaxLessonsPerDay).toBe(8);
  });

  it('links joint lessons and reports no false teacher/room conflicts', () => {
    const { project } = parseTimetableXml(fixture, 'demo.xml');
    const jointGroups = new Set(
      project.lessons.map((lesson) => lesson.jointGroupId).filter(Boolean)
    );
    expect(jointGroups.size).toBe(47);
    expect(normalizeProject(project).lessons.filter((l) => l.jointGroupId)).toHaveLength(
      project.lessons.filter((l) => l.jointGroupId).length
    );

    const analysis = analyzeProject(project);
    const falseConflicts = analysis.issues.filter(
      (issue) => issue.code === 'teacher-collision' || issue.code === 'room-collision'
    );
    expect(falseConflicts).toEqual([]);
    expect(analysis.issues.some((issue) => issue.code === 'joint-desync')).toBe(false);
  });

  it('keeps every reference valid and every placement unique', () => {
    const { project } = parseTimetableXml(fixture, 'demo.xml');
    const classIds = new Set(project.classes.map((item) => item.id));
    const subjectIds = new Set(project.subjects.map((item) => item.id));
    const teacherIds = new Set(project.teachers.map((item) => item.id));
    const roomIds = new Set(project.classrooms.map((item) => item.id));
    const lessonIds = new Set(project.lessons.map((item) => item.id));

    for (const lesson of project.lessons) {
      expect(classIds.has(lesson.classId)).toBe(true);
      expect(subjectIds.has(lesson.subjectId)).toBe(true);
      expect(teacherIds.has(lesson.teacherId)).toBe(true);
      expect(lesson.periodsPerWeek).toBeGreaterThan(0);
      expect(lesson.pattern === 'double' ? lesson.periodsPerWeek % 2 : 0).toBe(0);
    }

    const keys = new Set<string>();
    for (const placement of project.placements) {
      expect(lessonIds.has(placement.lessonId)).toBe(true);
      expect(roomIds.has(placement.roomId)).toBe(true);
      expect(project.settings.activeDays).toContain(placement.day);
      expect(placement.period).toBeGreaterThanOrEqual(0);
      expect(placement.period).toBeLessThan(project.settings.periods.length);
      expect(keys.has(placement.key)).toBe(false);
      keys.add(placement.key);
      expect(placement.key).toBe(`${placement.lessonId}#${placement.session}`);
    }
  });

  it('links teachers to the subjects they teach and classes to their rooms', () => {
    const { project } = parseTimetableXml(fixture, 'demo.xml');
    const subjectById = new Map(project.subjects.map((item) => [item.id, item]));
    for (const lesson of project.lessons) {
      const teacher = project.teachers.find((item) => item.id === lesson.teacherId);
      expect(teacher?.subjectIds).toContain(lesson.subjectId);
    }
    expect(subjectById.size).toBe(24);
    expect(project.classes.some((item) => item.homeRoomId)).toBe(true);
    expect(project.classes.every((item) => item.groups.length > 0)).toBe(true);
    expect(
      project.classes.reduce((sum, item) => sum + item.groups.length, 0)
    ).toBe(126);
  });

  it('survives project normalization without losing imported data', () => {
    const { project } = parseTimetableXml(fixture, 'demo.xml');
    const normalized = normalizeProject(project);
    expect(normalized.subjects).toHaveLength(project.subjects.length);
    expect(normalized.teachers).toHaveLength(project.teachers.length);
    expect(normalized.classes).toHaveLength(project.classes.length);
    expect(normalized.classrooms).toHaveLength(project.classrooms.length);
    expect(normalized.lessons).toHaveLength(project.lessons.length);
    expect(normalized.placements).toHaveLength(project.placements.length);
    expect(normalized.settings.activeDays).toEqual([1, 2, 3, 4, 5]);
  });

  it('reads UTF-8 exports as well as the default ANSI encoding', () => {
    const text = new TextDecoder('windows-1256').decode(fixture);
    const utf8 = new TextEncoder().encode(
      text.replace('encoding="windows-1256"', 'encoding="utf-8"')
    );
    const { project, report } = parseTimetableXml(utf8, 'demo-utf8.xml');
    expect(report.encoding).toBe('UTF-8');
    expect(project.classes).toHaveLength(27);
    expect(project.subjects.map((item) => item.name)).toContain('Spanish language');
    expect(report.counts.placements).toBe(831);
  });

  it('rejects a file that is not a timetable XML export with a clear Arabic message', () => {
    const xml = new TextEncoder().encode('<?xml version="1.0"?><root><item id="1"/></root>');
    expect(() => parseTimetableXml(xml, 'other.xml')).toThrow(TimetableXmlParseError);
    try {
      parseTimetableXml(xml, 'other.xml');
    } catch (error) {
      expect((error as TimetableXmlParseError).code).toBe('xml-root');
      expect((error as Error).message).toMatch(/ملف XML صالحاً لبيانات الجداول/);
    }
  });

  it('rejects an empty buffer', () => {
    expect(() => parseTimetableXml(new Uint8Array([1, 2, 3]), 'empty.xml')).toThrow(/فارغ/);
  });
});
