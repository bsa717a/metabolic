import { ChevronLeft, ChevronRight } from 'lucide-react';
import { nextDay, nutritionDayTitle, previousDay } from '../../utils/nutritionDay';

const arrowClass =
  'grid h-11 w-11 shrink-0 place-items-center rounded-xl text-app-text-muted transition hover:text-brand-green disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:text-app-text-muted';

export function NutritionDayNav({
  day,
  today,
  disabled,
  onSelectDay
}: {
  day: string;
  today: string;
  /** While food is saving, so a save and its errors stay with the day they belong to. */
  disabled: boolean;
  onSelectDay: (day: string) => void;
}) {
  const next = nextDay(day, today);
  return (
    <div className="-ml-3 flex min-w-0 items-center">
      <button
        type="button"
        className={arrowClass}
        aria-label="Previous day"
        disabled={disabled}
        onClick={() => onSelectDay(previousDay(day))}
      >
        <ChevronLeft size={20} />
      </button>
      <h2 className="text-lg font-semibold text-brand-navy dark:text-brand-off-white" aria-live="polite">
        {nutritionDayTitle(day, today)}
      </h2>
      <button
        type="button"
        className={arrowClass}
        aria-label="Next day"
        disabled={disabled || !next}
        onClick={() => next && onSelectDay(next)}
      >
        <ChevronRight size={20} />
      </button>
    </div>
  );
}
