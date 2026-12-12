import { MEAL_SLOTS, type MealSlot } from '../../utils/mealSlots';

export function MealChips({ selected, onSelect }: { selected: MealSlot; onSelect: (slot: MealSlot) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5 sm:gap-2" role="group" aria-label="Meal to add to">
      {MEAL_SLOTS.map(({ slot, label }) => (
        <button
          key={slot}
          type="button"
          aria-pressed={slot === selected}
          className={`min-h-9 flex-1 rounded-full border px-2 text-sm transition sm:flex-none sm:px-3.5 ${
            slot === selected
              ? 'border-brand-green bg-brand-green font-semibold text-white'
              : 'border-app-border bg-app-surface font-medium text-app-text-muted hover:border-brand-green/50 hover:text-app-text'
          }`}
          onClick={() => onSelect(slot)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
