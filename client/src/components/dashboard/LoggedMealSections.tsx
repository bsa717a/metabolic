import { Plus } from 'lucide-react';
import type { LoggedFoodEditor } from '../../hooks/useLoggedFoodEditor';
import type { MealSection, MealSlot } from '../../utils/mealSlots';
import { LoggedFoodRow } from '../nutrition/LoggedFoodRow';

export function LoggedMealSections({
  title,
  sections,
  selected,
  editor,
  onAdd
}: {
  title: string;
  sections: MealSection[];
  selected: MealSlot;
  editor: LoggedFoodEditor;
  onAdd: (slot: MealSlot) => void;
}) {
  const total = sections.reduce((sum, section) => sum + section.calories, 0);

  return (
    <div className="@container mt-4 border-t border-app-border pt-4">
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-medium text-app-text">{title}</h3>
        <p className="text-xs text-app-text-muted">{Math.round(total)} cal total</p>
      </div>
      <div className="grid gap-2.5 @lg:grid-cols-2 @lg:gap-3">
        {sections.map(({ slot, label, items, pending, calories }) => {
          const isEmpty = items.length + pending.length === 0;
          return (
            <section
              key={slot}
              aria-label={label}
              className={`min-w-0 rounded-2xl bg-app-muted px-3 pb-2 pt-2.5 ${
                slot === selected ? 'ring-[1.5px] ring-inset ring-brand-green/55' : ''
              }`}
            >
              <div className="flex min-h-7 items-center gap-2">
                {/* The tag drops below the name when a two-column card is too narrow for both. */}
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
                  <h4 className="text-[15px] font-semibold text-app-text">{label}</h4>
                  {slot === selected && (
                    <span className="whitespace-nowrap rounded-full bg-brand-green/15 px-1.5 py-px text-[11px] font-semibold text-[var(--brand-deep)]">
                      Adding here
                    </span>
                  )}
                </div>
                {!isEmpty && (
                  <span className="whitespace-nowrap text-[13px] text-app-text-muted">{Math.round(calories)} cal</span>
                )}
                <button
                  type="button"
                  aria-label={`Add to ${label}`}
                  className="relative inline-flex h-7 shrink-0 items-center gap-0.5 rounded-full border border-brand-green/45 bg-brand-green/10 pl-2 pr-2.5 text-[13px] font-semibold text-[var(--brand-deep)] transition after:absolute after:-inset-2 hover:border-brand-green/60 hover:bg-brand-green/15"
                  onClick={() => onAdd(slot)}
                >
                  <Plus size={13} strokeWidth={2.5} aria-hidden />
                  Add
                </button>
              </div>
              {isEmpty ? (
                <p className="mt-1.5 border-t border-dashed border-app-border pb-1 pt-2 text-[13px] text-app-text-muted">
                  Nothing logged yet
                </p>
              ) : (
                <div className="mt-1.5 divide-y divide-app-border/60 border-t border-app-border/60">
                  {items.map((item) => (
                    <LoggedFoodRow key={item.id} item={item} editor={editor} compact />
                  ))}
                  {pending.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 py-1.5 opacity-60">
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-app-text">{item.name}</span>
                        <span className="block text-xs text-app-text-muted">
                          {item.quantity} {item.unit}
                        </span>
                      </span>
                      <span className="shrink-0 text-[13px] text-app-text-muted">{Math.round(item.calories)} cal</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
