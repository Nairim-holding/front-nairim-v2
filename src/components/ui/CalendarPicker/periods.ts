import { isValidIsoDateString } from '@/shared/utils/date-utils';

export const presets = ['Hoje', 'Últimos 7 dias', 'Últimos 15 dias', 'Últimos 30 dias', 'Último mês', 'Este mês', 'Próximo mês', 'Este ano'] as const;
export type Preset = typeof presets[number];
export type DateRange = { from: string; to: string };

export function localISO(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function presetRange(preset: Preset, today = new Date()): DateRange {
  const year = today.getFullYear();
  const month = today.getMonth();
  const day = today.getDate();
  const iso = (m: number, d: number) => localISO(new Date(year, m, d));
  switch (preset) {
    case 'Este ano': return { from: iso(0, 1), to: iso(12, 0) };
    case 'Último mês':
    case 'Este mês':
    case 'Próximo mês': {
      const start = month + (preset === 'Último mês' ? -1 : preset === 'Próximo mês' ? 1 : 0);
      return { from: iso(start, 1), to: iso(start + 1, 0) };
    }
    default: {
      const days = { 'Hoje': 1, 'Últimos 7 dias': 7, 'Últimos 15 dias': 15, 'Últimos 30 dias': 30 };
      return { from: iso(month, day - days[preset] + 1), to: iso(month, day) };
    }
  }
}

export function maskDate(text: string) {
  return text.replace(/\D/g, '').slice(0, 8).replace(/^(\d{2})(\d)/, '$1/$2').replace(/^(\d{2}\/\d{2})(\d)/, '$1/$2');
}

export function parseDateInput(text: string) {
  const iso = text.split('/').reverse().join('-');
  return !iso.startsWith('0') && isValidIsoDateString(iso) ? iso : '';
}

export function inclusiveDays({ from, to }: DateRange) {
  if (!from || !to || from > to) return 0;
  return (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
}
