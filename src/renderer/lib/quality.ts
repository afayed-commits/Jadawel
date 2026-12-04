import type { Metrics, TeacherLoad } from '@core/types';

export interface QualityBreakdown {
  quality: number;
  fillRate: number;
  conflictFree: number;
  gapFree: number;
}

/**
 * Normalized timetable quality (0–100), size-aware so the gauge moves with
 * real progress instead of sitting at 0 until errors are nearly gone
 * (P2-11). The old formula (`100 − errors×9 − …`) hit 0 with just 12
 * errors and never moved while coverage rose 78% → 86%.
 *
 *   quality = round(fillRate×0.6 + conflictFree×0.25 + gapFree×0.15)
 *
 * - fillRate: share of required sessions placed (0–100, from metrics).
 * - conflictFree: errors as a share of all required sessions, scaled ×2 —
 *   a timetable with half its sessions erroring scores ~0 here, while a
 *   handful of errors on a 315-session grid barely dent it.
 * - gapFree: teacher gaps per teaching day (total windows ÷ teacher-days
 *   with at least one lesson), at 25 points per average gap per day.
 *
 * A project with no required sessions has nothing to measure: quality 0.
 */
export function computeQuality(metrics: Metrics, teacherLoads: TeacherLoad[]): QualityBreakdown {
  const total = Math.max(1, metrics.totalRequiredSessions);
  const fillRate = metrics.fillRate;
  const conflictFree = Math.max(0, Math.min(100, 100 - (metrics.errors / total) * 100 * 2));
  const teacherDays = teacherLoads.reduce((sum, load) => sum + load.days, 0);
  const gapsPerDay = metrics.teacherWindows / Math.max(1, teacherDays);
  const gapFree = Math.max(0, Math.min(100, 100 - gapsPerDay * 25));
  if (metrics.totalRequiredSessions === 0 || metrics.placedSessions === 0) {
    // Nothing placed yet: no gap credit for an empty timetable, and the
    // gauge reads 0 however the (errors-based) conflict component looks.
    return { quality: 0, fillRate, conflictFree, gapFree: 0 };
  }
  const quality = Math.max(
    0,
    Math.min(100, Math.round(fillRate * 0.6 + conflictFree * 0.25 + gapFree * 0.15))
  );
  return { quality, fillRate, conflictFree, gapFree };
}
