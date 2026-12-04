/// <reference lib="webworker" />
import type { GenerationOptions, Project } from './types';
import { generateTimetable, optimizePlacements } from './solver';

interface WorkerRequest {
  id: number;
  kind: 'generate' | 'optimize';
  project: Project;
  options?: GenerationOptions & { iterations?: number; timeLimitMs?: number };
}

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, kind, project, options } = event.data;
  try {
    ctx.postMessage({ id, type: 'progress', progress: 8, phase: 'قراءة البيانات والقيود' });
    if (kind === 'generate') {
      ctx.postMessage({ id, type: 'progress', progress: 22, phase: 'بناء خريطة التوفر' });
      const result = generateTimetable(project, options);
      ctx.postMessage({ id, type: 'progress', progress: 92, phase: 'تحسين التوزيع' });
      ctx.postMessage({ id, type: 'result', result });
    } else {
      const placements = optimizePlacements(project, project.placements, {
        iterations: options?.iterations ?? 2600,
        timeLimitMs: options?.timeLimitMs ?? 2200,
        seed: options?.seed
      });
      ctx.postMessage({ id, type: 'result', result: { placements } });
    }
  } catch (error) {
    ctx.postMessage({
      id,
      type: 'error',
      message: error instanceof Error ? error.message : String(error)
    });
  }
};
