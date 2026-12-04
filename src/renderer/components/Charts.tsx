import React from 'react';
import { latn, percent } from '../lib/format';

export interface Datum {
  label: string;
  value: number;
  color: string;
  meta?: string;
}

export function DonutChart({
  data,
  size = 190,
  thickness = 20,
  centerLabel,
  centerValue
}: {
  data: Datum[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const total = data.reduce((sum, item) => sum + item.value, 0) || 1;
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div className="donut-wrap" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={centerLabel}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--chart-track)"
          strokeWidth={thickness}
        />
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {data.map((item, index) => {
            const length = (item.value / total) * circumference;
            const dash = `${Math.max(0, length - 2.5)} ${circumference}`;
            const dashOffset = -offset;
            offset += length;
            return (
              <circle
                key={item.label}
                className="donut-segment"
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={item.color}
                strokeWidth={thickness}
                strokeLinecap="round"
                strokeDasharray={dash}
                strokeDashoffset={dashOffset}
                style={{ animationDelay: `${index * 70}ms` }}
              >
                <title>{`${item.label}: ${latn(item.value)}`}</title>
              </circle>
            );
          })}
        </g>
      </svg>
      <div className="donut-center">
        <strong>{centerValue ?? latn(total)}</strong>
        <span>{centerLabel ?? 'إجمالي'}</span>
      </div>
    </div>
  );
}

export function BarChart({
  data,
  height = 170,
  unit = '',
  showValues = true
}: {
  data: Datum[];
  height?: number;
  unit?: string;
  showValues?: boolean;
}) {
  const max = Math.max(1, ...data.map((item) => item.value));
  return (
    <div className="bar-chart" style={{ height }} dir="rtl">
      {data.map((item, index) => (
        <div className="bar-column" key={item.label}>
          <span className="bar-value">{showValues ? latn(item.value) : ''}</span>
          <div className="bar-track">
            <div
              className="bar-fill"
              style={{
                height: `${Math.max(3, (item.value / max) * 100)}%`,
                background: item.color,
                animationDelay: `${index * 55}ms`
              }}
              title={`${item.label}: ${latn(item.value)} ${unit}`}
            />
          </div>
          <span className="bar-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

export function HBarList({
  data,
  unit = 'حصة',
  max,
  compact
}: {
  data: Datum[];
  unit?: string;
  max?: number;
  compact?: boolean;
}) {
  const top = max ?? Math.max(1, ...data.map((item) => item.value));
  return (
    <div className={`hbar-list ${compact ? 'is-compact' : ''}`}>
      {data.map((item, index) => (
        <div className="hbar-row" key={`${item.label}-${index}`}>
          <div className="hbar-top">
            <span className="hbar-label">
              <span className="hbar-dot" style={{ background: item.color }} />
              {item.label}
            </span>
            <span className="hbar-value">
              {latn(item.value)} <small>{unit}</small>
            </span>
          </div>
          <div className="hbar-track">
            <div
              className="hbar-fill"
              style={{
                width: `${Math.max(2, (item.value / top) * 100)}%`,
                background: item.color,
                animationDelay: `${index * 60}ms`
              }}
            />
          </div>
          {item.meta ? <span className="hbar-meta">{item.meta}</span> : null}
        </div>
      ))}
    </div>
  );
}

export function Gauge({
  value,
  size = 210,
  label,
  caption,
  tone = 'teal'
}: {
  value: number;
  size?: number;
  label?: string;
  caption?: string;
  tone?: 'teal' | 'gold' | 'danger';
}) {
  const stroke = 16;
  const height = Math.round(size * 0.6);
  const cx = size / 2;
  const cy = height - 12;
  const radius = Math.min(size / 2 - stroke, cy - 8);
  const circumference = Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, value));
  const offset = circumference - (clamped / 100) * circumference;
  const gradientId = `gauge-${tone}`;
  const colors =
    tone === 'gold'
      ? ['#fbbf24', '#d97706']
      : tone === 'danger'
        ? ['#fb7185', '#dc2626']
        : ['#2dd4bf', '#0f766e'];
  return (
    <div className="gauge" style={{ width: size }}>
      <svg width={size} height={height} viewBox={`0 0 ${size} ${height}`} role="img" aria-label={label}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={colors[0]} />
            <stop offset="100%" stopColor={colors[1]} />
          </linearGradient>
        </defs>
        <path
          d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
          fill="none"
          stroke="var(--chart-track)"
          strokeWidth={stroke}
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="gauge-progress"
        />
        <line
          x1={cx}
          y1={cy - radius + stroke / 2}
          x2={cx}
          y2={cy - radius - 6}
          stroke="var(--text-3)"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.55"
        />
      </svg>
      <div className="gauge-center" style={{ top: cy - radius * 0.52 }}>
        <strong>{latn(clamped)}</strong>
        <span>{label ?? 'نقطة'}</span>
      </div>
      {caption ? <p className="gauge-caption">{caption}</p> : null}
    </div>
  );
}

export function Heatmap({
  rows,
  days,
  values,
  color = 'teal',
  max
}: {
  rows: { id: string; label: string }[];
  days: string[];
  values: Record<string, number>;
  color?: 'teal' | 'gold';
  max?: number;
}) {
  const top = max ?? Math.max(1, ...Object.values(values));
  const rgb = color === 'gold' ? '217, 119, 6' : '15, 118, 110';
  return (
    <div className="heatmap" style={{ ['--heat-days' as string]: days.length }}>
      <div className="heatmap-head">
        <span />
        {days.map((day) => (
          <span key={day}>{day.replace('ال', '')}</span>
        ))}
      </div>
      {rows.map((row) => (
        <div className="heatmap-row" key={row.id}>
          <span className="heatmap-label">{row.label}</span>
          {days.map((day, dayIndex) => {
            const value = values[`${row.id}|${dayIndex}`] ?? 0;
            const intensity = value / top;
            return (
              <span
                key={day}
                className="heatmap-cell"
                style={{
                  background: value ? `rgba(${rgb}, ${0.08 + intensity * 0.78})` : 'var(--surface-3)',
                  color: intensity > 0.55 ? '#fff' : 'var(--text-2)'
                }}
                title={`${row.label} — ${day}: ${latn(value)} حصة`}
              >
                {value || '·'}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function MiniStat({
  label,
  value,
  suffix,
  tone
}: {
  label: string;
  value: string;
  suffix?: string;
  tone?: string;
}) {
  return (
    <div className="mini-stat">
      <span className="mini-stat-label">{label}</span>
      <strong style={{ color: tone }}>{value}</strong>
      {suffix ? <small>{suffix}</small> : null}
    </div>
  );
}

export function UtilizationGrid({
  rooms
}: {
  rooms: { name: string; utilization: number; periods: number }[];
}) {
  return (
    <div className="util-grid">
      {rooms.map((room, index) => (
        <div className="util-card" key={room.name} style={{ animationDelay: `${index * 45}ms` }}>
          <div className="util-top">
            <span>{room.name}</span>
            <strong>{percent(room.utilization)}</strong>
          </div>
          <div className="util-track">
            <div className="util-fill" style={{ width: `${Math.min(100, room.utilization)}%` }} />
          </div>
          <span className="util-periods">{latn(room.periods)} حصة أسبوعياً</span>
        </div>
      ))}
    </div>
  );
}
