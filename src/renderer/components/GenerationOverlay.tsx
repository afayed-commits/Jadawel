import React from 'react';
import { useAppStore } from '../store/useAppStore';
import { Icon } from './Icon';
import { latn } from '../lib/format';

export function GenerationOverlay() {
  const generation = useAppStore((state) => state.generation);
  const project = useAppStore((state) => state.project);
  if (!generation.running) return null;

  const steps =
    generation.kind === 'optimize'
      ? [
          { at: 0, label: 'قراءة الجدول الحالي' },
          { at: 20, label: 'قياس الازدحام والفراغات' },
          { at: 45, label: 'تجريب توزيعات بديلة' },
          { at: 75, label: 'اختيار أفضل ترتيب' },
          { at: 96, label: 'حفظ النتيجة' }
        ]
      : [
          { at: 0, label: 'تحليل القيود والتوفر' },
          { at: 20, label: 'ترتيب الحصص الصعبة أولاً' },
          { at: 45, label: 'توزيع الحصص على الفترات' },
          { at: 70, label: 'إصلاح التعارضات' },
          { at: 88, label: 'تحسين الفراغات والتوازن' }
        ];

  const totalSessions = project?.lessons.reduce((sum, l) => sum + l.periodsPerWeek, 0) ?? 0;
  const size = 156;
  const radius = 62;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="gen-layer" role="status" aria-live="polite">
      <div className="gen-panel">
        <div className="gen-visual">
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--chart-track)" strokeWidth="9" />
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="url(#genGradient)"
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference - (generation.progress / 100) * circumference}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              className="gen-ring"
            />
            <defs>
              <linearGradient id="genGradient" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#5eead4" />
                <stop offset="100%" stopColor="#d97706" />
              </linearGradient>
            </defs>
          </svg>
          <div className="gen-center">
            <strong>{latn(Math.round(generation.progress))}٪</strong>
            <span>{generation.kind === 'optimize' ? 'تحسين' : 'جدولة'}</span>
          </div>
          <span className="gen-orbit gen-orbit-1" />
          <span className="gen-orbit gen-orbit-2" />
        </div>
        <div className="gen-copy">
          <span className="eyebrow eyebrow-light">
            <Icon name="sparkles" size={14} /> محرك جداول
          </span>
          <h2>{generation.kind === 'optimize' ? 'نُعيد ترتيب أسبوعك…' : 'نصنع جدولاً متوازناً…'}</h2>
          <p>{generation.phase}</p>
          <div className="gen-steps">
            {steps.map((step) => {
              const done = generation.progress >= step.at + 12;
              const active = generation.progress >= step.at && !done;
              return (
                <div key={step.label} className={`gen-step ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}>
                  <span className="gen-step-icon">
                    {done ? <Icon name="check" size={12} /> : <span />}
                  </span>
                  {step.label}
                </div>
              );
            })}
          </div>
          <div className="gen-meta">
            <span><Icon name="layers" size={15} /> {latn(totalSessions)} حصة أسبوعية</span>
            <span><Icon name="users" size={15} /> {latn(project?.classes.length ?? 0)} شعب</span>
            <span><Icon name="shield" size={15} /> يعمل محلياً</span>
          </div>
        </div>
      </div>
    </div>
  );
}
