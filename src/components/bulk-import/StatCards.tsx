import { formatCount } from '../../lib/bulk-import/csv-fields';

export type StatTone = 'neutral' | 'success' | 'warning' | 'error';

export interface Stat {
  label: string;
  value: number;
  tone?: StatTone;
}

const TONE_CLASSES: Record<StatTone, string> = {
  neutral: 'text-text',
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-error',
};

interface StatCardsProps {
  stats: readonly Stat[];
  label: string;
}

/** A compact row of numeric summary cards, readable as a definition list. */
export function StatCards({ stats, label }: StatCardsProps) {
  return (
    <dl
      aria-label={label}
      className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
    >
      {stats.map((stat) => {
        const tone = stat.value === 0 ? 'neutral' : (stat.tone ?? 'neutral');
        return (
          <div
            key={stat.label}
            className="rounded-md border border-border bg-surface px-3 py-2"
          >
            <dt className="text-xs text-text-secondary">{stat.label}</dt>
            <dd
              className={`text-xl font-semibold tabular-nums ${TONE_CLASSES[tone]}`}
            >
              {formatCount(stat.value)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
