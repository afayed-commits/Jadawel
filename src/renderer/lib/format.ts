export function latn(n: number): string {
  return new Intl.NumberFormat('ar-SA-u-nu-latn').format(n);
}

export function percent(n: number): string {
  return `${latn(Math.round(n))}٪`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ar-SA-u-nu-latn', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(date);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ar-SA-u-nu-latn', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

export function formatHijri(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(date);
  } catch {
    return '—';
  }
}

export function formatTime(value: string): string {
  if (!value) return '';
  const [h, m] = value.split(':');
  return `${h}:${m}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${latn(bytes)} بايت`;
  if (bytes < 1024 * 1024) return `${latn(Math.round(bytes / 1024))} ك.ب`;
  return `${latn(Math.round((bytes / (1024 * 1024)) * 10) / 10)} م.ب`;
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return 'لم يُحفظ بعد';
  const date = new Date(iso).getTime();
  if (Number.isNaN(date)) return '—';
  const diff = Math.round((Date.now() - date) / 1000);
  if (diff < 5) return 'الآن';
  if (diff < 60) return `قبل ${latn(diff)} ثانية`;
  if (diff < 3600) return `قبل ${latn(Math.floor(diff / 60))} دقيقة`;
  if (diff < 86400) return `قبل ${latn(Math.floor(diff / 3600))} ساعة`;
  if (diff < 604800) return `قبل ${latn(Math.floor(diff / 86400))} يوم`;
  return formatDate(iso);
}

export function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'صباح الخير';
  if (hour < 17) return 'طاب يومك';
  return 'مساء الخير';
}

export function initials(name: string): string {
  const cleaned = name.replace(/^(أ\.|د\.|م\.)\s*/, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (!parts.length) return '؟';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0]}${parts[1][0]}`;
}

export function truncate(value: string, length = 34): string {
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

export function arabicDay(index: number): string {
  return ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'][index] ?? '';
}
