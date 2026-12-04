import fs from 'node:fs';
import path from 'node:path';
import { createDemoProject } from '../src/core/defaults';
import { generateTimetable, analyzeProject } from '../src/core/solver';
import { normalizeProject } from '../src/core/project';

const project = createDemoProject();
const started = Date.now();
const result = generateTimetable(project, {
  maxAttempts: 3,
  optimizeIterations: 4000,
  seed: 20261111
});
project.placements = result.placements;
project.meta.generatedAt = new Date().toISOString();
project.meta.updatedAt = new Date().toISOString();
const normalized = normalizeProject(project);
const analysis = analyzeProject(normalized);

const output = path.join(process.cwd(), 'src', 'main', 'seed.json');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(normalized, null, 2), 'utf8');

console.log(
  JSON.stringify(
    {
      output,
      sessions: normalized.lessons.reduce((sum, l) => sum + l.periodsPerWeek, 0),
      placed: normalized.placements.length,
      unplaced: result.unplaced.length,
      errors: analysis.metrics.errors,
      warnings: analysis.metrics.warnings,
      score: Math.round(analysis.softScore),
      teacherWindows: analysis.metrics.teacherWindows,
      milliseconds: Date.now() - started
    },
    null,
    2
  )
);
