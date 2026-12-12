import { useLoggedFoodEditor } from '../../hooks/useLoggedFoodEditor';
import { applyLoggedFoodChanges } from '../../utils/loggedFoodAmount';
import { LoggedFoodErrorToast } from '../nutrition/LoggedFoodRow';
import { MealFoodLookup } from './MealFoodLookup';
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Camera, ChevronDown, Leaf, Pencil, Plus, Utensils, X } from 'lucide-react';
import type { Meal, MealItem } from '../../types';
import { usePhotoPicker } from '../../hooks/usePhotoPicker';
import { FoodSearch } from '../nutrition/FoodSearch';
import { api, clientTimeZone, dayDateParam, todayDateParam, todayKey } from '../../services/api';
import { useDayMeals } from '../../hooks/useDayMeals';
import { useNow } from '../../hooks/useNow';
import { defaultMealSlot, groupLoggedFood, mealSlotLabel, type MealSlot } from '../../utils/mealSlots';
import { formatDay } from '../../utils/nutritionDay';
import { LoggedMealSections } from './LoggedMealSections';
import { MealChips } from './MealChips';
import { NutritionDayNav } from './NutritionDayNav';
import {
  claimFoodSave,
  EMPTY_ACTUALS,
  reconcileSavedPending,
  sumActuals,
  type ActualMacros,
  type PendingActual
} from '../../utils/justLogOptimistic';
import { readJustLogToday, writeJustLogToday } from '../../utils/justLogToday';
import type { RecentlyEatenFood } from '../../utils/loggedPortion';
import { isWaterLogRequest } from '../../utils/waterLog';
import { parseFoodEntry } from '../../utils/foodEntryParse';
import { MealTypeIcon } from '../nutrition/MealTypeIcon';
import { PlannedItemChecklist } from '../nutrition/PlannedItemChecklist';
import { SourcesLink } from '../nutrition/SourcesLink';
import { MealStatusMenu } from '../nutrition/MealStatusMenu';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { displayPortionMacros } from '../../utils/portionDisplay';
import { Drawer } from '../ui/Drawer';
import { useAiConsent } from '../../context/AiConsentContext';
import { AI_CONSENT_REQUIRED_MESSAGE } from '../../content/aiConsentCopy';

type LookupResult = {
  items: Array<{
    source: 'existing' | 'ai';
    food?: {
      id: string;
      name: string;
      servingUnit: string;
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
    };
    lookup?: { id: string };
    estimate?: Pick<MealItem, 'calories' | 'protein' | 'carbs' | 'fat'> & { normalizedFoodName: string };
  }>;
};

type MealSuggestion = {
  name: string;
  description: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

const FREE_FOOD_TRIGGERS = new Set(['free', 'free food', 'free foods']);
const MEAL_SUGGESTION_QUESTION_PATTERN =
  /\b(what (?:can|should) i (?:eat|order|get)|what do you suggest|what would you suggest|help me (?:choose|pick|order)|(?:any )?suggestions? for|recommend(?:ations)? for)\b/i;
const MEAL_SUGGESTION_AT_VENUE_PATTERN = /\b(i'm|im) at\b.+\b(what|suggest|recommend)\b/i;

const FREE_FOOD_SECTIONS = [
  {
    title: 'Vegetables and add-ons',
    items: [
      'Green vegetables',
      'Onions',
      'Garlic',
      'Celery',
      'Cucumbers',
      'Cauliflower',
      'Bell peppers',
      'Pickles',
      'Pepperoncini',
      'Salsa',
      'Mushrooms',
      'Sprouts',
      'Water chestnuts',
      'Tomatoes',
      'Kimchi'
    ]
  },
  {
    title: 'Seasonings',
    items: [
      'Chili powder',
      'Cinnamon',
      'Season-all',
      'Mrs. Dash',
      'Cumin',
      'Hot sauce',
      'Mustard',
      'Ranch powder',
      'Cooking spray',
      "I Can't Believe It's Not Butter spray",
      'Butter Buds',
      'Molly McButter'
    ]
  },
  {
    title: 'Dressings and sauces',
    items: [
      'Lemon or lime juice',
      'Red wine vinegar',
      'Salad spritzers',
      'Walden Farms-style dressing',
      'Low-sodium soy sauce',
      'Low-sodium chicken broth',
      'Taco sauce',
      'Enchilada sauce',
      'Low-sugar buffalo sauce',
      'Sugar-free ketchup',
      'Sugar-free teriyaki',
      'Sugar-free BBQ sauce'
    ]
  },
  {
    title: 'Drinks and sweets',
    items: [
      'Black coffee',
      'Green tea',
      'Sugar-free drinks',
      'Dairy-free sugar-free creamer',
      'Stevia',
      'Truvia',
      'Sugar-free gum',
      'Sugar-free gelatin'
    ]
  }
];

function isFreeFoodRequest(input: string) {
  return FREE_FOOD_TRIGGERS.has(input.trim().toLowerCase());
}

function isMealSuggestionRequest(input: string) {
  const text = input.trim();
  if (!text) return false;
  if (text.endsWith('?')) return true;
  if (/^(what|how|can you|could you|help me|i need|looking for)\b/i.test(text)) return true;
  return MEAL_SUGGESTION_QUESTION_PATTERN.test(text) || MEAL_SUGGESTION_AT_VENUE_PATTERN.test(text);
}

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.includes(',') ? result.split(',')[1] ?? '' : result);
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function formatPlannedTime(plannedTime?: string | null) {
  if (!plannedTime) return null;
  const match = plannedTime.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) return plannedTime;

  const [, hour, minute] = match;
  return new Date(2000, 0, 1, Number(hour), Number(minute))
    .toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    .replace(' AM', 'am')
    .replace(' PM', 'pm');
}

function countActuals(meals: Meal[]) {
  return meals.reduce((sum, meal) => sum + (meal.items ?? []).filter((item) => item.type === 'ACTUAL').length, 0);
}

function formatDetailMacros(item: MealItem) {
  const shown = displayPortionMacros({
    quantity: Number(item.quantity),
    unit: item.unit,
    name: item.nameSnapshot,
    calories: Number(item.calories),
    protein: Number(item.protein),
    carbs: Number(item.carbs),
    fat: Number(item.fat)
  });
  return `${Math.round(shown.calories)} kcal · ${Math.round(shown.protein)}g protein · ${Math.round(shown.carbs)}g carbs · ${Math.round(shown.fat)}g fat`;
}

type FoodPhoto = { file: File; previewUrl: string };

type TodayNutritionProps = {
  meals: Meal[];
  /** Full day meal list for add-food parsing; dashboard `meals` may hide untouched planned slots. */
  allMeals?: Meal[];
  onChange: () => void | Promise<void | boolean>;
  /** Home and the nutrition page. The choice is the account setting, not browser storage. */
  showPlanToggle?: boolean;
  planExpanded?: boolean;
  onPlanExpandedChange?: (expanded: boolean) => void;
  planSaveError?: string;
  enableMealFoodLookup?: boolean;
  onFoodAdded?: () => void | Promise<void>;
  /** Home rings add this on top of server actuals until the refresh includes the food. */
  onPendingActualsChange?: (pending: ActualMacros) => void;
};

/**
 * The card's header and selected day. Opens on today, and returns there when it remounts. `meals`
 * and the other props are today's; a past day loads its own meals and never touches today's rings.
 *
 * A past day always shows the food log. Its plan stays on the nutrition plan page, so the plan
 * toggle is hidden and nothing here can check off or edit an old plan.
 */
export function TodayNutrition(props: TodayNutritionProps) {
  const { onChange, showPlanToggle = false, planExpanded = false, onPlanExpandedChange, planSaveError = '' } = props;
  const now = new Date(useNow(60_000));
  const today = todayKey(now);
  // Null follows today, including past midnight.
  const [pastDay, setPastDay] = useState<string | null>(null);
  const date = pastDay && pastDay < today ? pastDay : today;
  const isToday = date === today;
  const past = useDayMeals(isToday ? null : date);

  const [justLogToday, setJustLogToday] = useState(() => readJustLogToday());
  const [focusSearch, setFocusSearch] = useState(true);
  const [busy, setBusy] = useState(false);
  // A chosen meal lasts for the day it was chosen on. Until then the clock decides.
  const [chosenSlot, setChosenSlot] = useState<{ on: string; slot: MealSlot } | null>(null);
  const slot = chosenSlot?.on === today ? chosenSlot.slot : defaultMealSlot(now);
  // Kept here so a food typed before switching days is not lost.
  const [entry, setEntry] = useState('');
  const [photo, setPhoto] = useState<FoodPhoto | null>(null);

  const loadedToday = useRef(today);
  useEffect(() => {
    if (loadedToday.current === today) return;
    loadedToday.current = today;
    void onChange();
  }, [today, onChange]);

  function selectDay(day: string) {
    // Reopening the recent foods list on every step would cover the day.
    setFocusSearch(false);
    setPastDay(day < today ? day : null);
  }

  function toggleJustLog() {
    const next = !justLogToday;
    writeJustLogToday(next);
    setFocusSearch(true);
    setJustLogToday(next);
  }

  const headerActions = isToday ? (
    <>
      <button
        type="button"
        className="whitespace-nowrap text-sm font-semibold text-brand-green disabled:opacity-50"
        disabled={busy}
        onClick={toggleJustLog}
      >
        {justLogToday ? "Show today's plan" : 'Just log today'}
      </button>
      {showPlanToggle && !justLogToday && (
        <Button type="button" variant="secondary" className="px-3" onClick={() => onPlanExpandedChange?.(!planExpanded)}>
          {planExpanded ? 'Collapse all' : 'Expand all'}
        </Button>
      )}
    </>
  ) : (
    <button
      type="button"
      className="relative whitespace-nowrap text-sm font-semibold text-brand-green after:absolute after:-inset-3 disabled:opacity-50"
      aria-label="Back to today"
      disabled={busy}
      onClick={() => selectDay(today)}
    >
      Today
    </button>
  );

  return (
    <Card>
      <div className="mb-4">
        <div className="flex items-center justify-between gap-2">
          <NutritionDayNav day={date} today={today} disabled={busy} onSelectDay={selectDay} />
          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden items-center gap-3 sm:flex">{headerActions}</div>
            <Link
              to="/nutrition/plan"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-app-border text-app-text-muted transition hover:border-brand-green/50 hover:text-brand-green"
              aria-label="Edit nutrition"
            >
              <Pencil size={16} />
            </Link>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <SourcesLink />
          <div className="flex items-center gap-3 sm:hidden">{headerActions}</div>
        </div>
      </div>
      {planSaveError && <p className="mb-3 text-sm text-red-600">{planSaveError}</p>}
      {!isToday && past.error && (
        <p className="mb-3 text-sm text-red-600">
          {past.error}{' '}
          <button type="button" className="font-bold underline" onClick={() => void past.reload()}>
            Try again
          </button>
        </p>
      )}
      {/* Keyed by day: no list, pending save, or edit from one day can appear on another. */}
      <NutritionDay
        key={date}
        {...props}
        {...(isToday
          ? {}
          : {
              meals: past.meals ?? [],
              allMeals: undefined,
              onChange: past.reload,
              onFoodAdded: undefined,
              onPendingActualsChange: undefined
            })}
        date={date}
        title={isToday ? 'Logged today' : `Logged ${formatDay(date, today)}`}
        dayLabel={isToday ? null : formatDay(date, today)}
        loaded={isToday || past.meals !== null}
        loadFailed={!isToday && past.error !== null}
        justLog={!isToday || justLogToday}
        focusSearch={focusSearch}
        slot={slot}
        onSlotChange={(next) => setChosenSlot({ on: today, slot: next })}
        entry={entry}
        setEntry={setEntry}
        photo={photo}
        setPhoto={setPhoto}
        onBusyChange={setBusy}
      />
    </Card>
  );
}

/** One day's food and the ways to add to it. Everything here logs to `date`. */
function NutritionDay({
  meals,
  allMeals,
  onChange,
  showPlanToggle = false,
  planExpanded = false,
  enableMealFoodLookup = false,
  onFoodAdded,
  onPendingActualsChange,
  date,
  title,
  dayLabel,
  loaded,
  loadFailed,
  justLog,
  focusSearch,
  slot,
  onSlotChange,
  entry,
  setEntry,
  photo,
  setPhoto,
  onBusyChange
}: TodayNutritionProps & {
  date: string;
  title: string;
  /** Named next to the meal when it is not today. */
  dayLabel: string | null;
  /** False until a past day's meals arrive. */
  loaded: boolean;
  loadFailed: boolean;
  justLog: boolean;
  focusSearch: boolean;
  slot: MealSlot;
  onSlotChange: (slot: MealSlot) => void;
  entry: string;
  setEntry: Dispatch<SetStateAction<string>>;
  photo: FoodPhoto | null;
  setPhoto: Dispatch<SetStateAction<FoodPhoto | null>>;
  onBusyChange: (busy: boolean) => void;
}) {
  const mealsForParse = allMeals ?? meals;
  const { accepted, openReview } = useAiConsent();
  const [searchParams] = useSearchParams();
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);
  const [hiddenWhenExpanded, setHiddenWhenExpanded] = useState<Set<string>>(() => new Set());
  const [detailsMealId, setDetailsMealId] = useState<string | null>(null);
  const [openedFromQuery, setOpenedFromQuery] = useState(false);
  const requestedMealId = searchParams.get('meal');
  if (!openedFromQuery && requestedMealId && meals.some((meal) => meal.id === requestedMealId)) {
    setExpandedMealId(requestedMealId);
    setOpenedFromQuery(true);
  }
  const [seenPlanExpanded, setSeenPlanExpanded] = useState(planExpanded);
  if (seenPlanExpanded !== planExpanded) {
    // Expand all / Collapse all starts every meal over.
    setSeenPlanExpanded(planExpanded);
    setHiddenWhenExpanded(new Set());
    setExpandedMealId(null);
    setDetailsMealId(null);
  }
  const entryRef = useRef<HTMLTextAreaElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [freeFoodsOpen, setFreeFoodsOpen] = useState(false);
  const [selectedFreeMealId, setSelectedFreeMealId] = useState<string | null>(null);
  const [freeFoodError, setFreeFoodError] = useState<string | null>(null);
  const [freeFoodSaving, setFreeFoodSaving] = useState<string | null>(null);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<MealSuggestion[]>([]);
  const [selectedSuggestionMealId, setSelectedSuggestionMealId] = useState<string | null>(null);
  const [suggestionError, setSuggestionError] = useState<string | null>(null);
  const [suggestionSaving, setSuggestionSaving] = useState<string | null>(null);
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [suggestionPrompt, setSuggestionPrompt] = useState('');
  const [suggestionIntro, setSuggestionIntro] = useState('');
  const [recentFoods, setRecentFoods] = useState<RecentlyEatenFood[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentTick, setRecentTick] = useState(0);
  const [quickLogError, setQuickLogError] = useState<string | null>(null);
  const [pendingActuals, setPendingActuals] = useState<PendingActual[]>([]);
  const [foodSaveBusy, setFoodSaveBusy] = useState(false);
  const [logToast, setLogToast] = useState<string | null>(null);
  const pendingActualsRef = useRef<PendingActual[]>([]);
  const serverActualCountRef = useRef<number | null>(null);
  const foodSaveLock = useRef(false);

  function updatePendingActuals(next: PendingActual[]) {
    pendingActualsRef.current = next;
    setPendingActuals(next);
  }

  const editor = useLoggedFoodEditor(async () => {
    setRecentTick((tick) => tick + 1);
    await onChange();
  });
  const editChanges = editor.changes;
  const editedDay = useMemo(
    () => mealsForParse.map((meal) => applyLoggedFoodChanges(meal, editChanges)),
    [mealsForParse, editChanges]
  );
  const editedMeals = meals.map((meal) => applyLoggedFoodChanges(meal, editChanges).meal);

  const sections = useMemo(
    () => groupLoggedFood(editedDay.map(({ meal }) => meal), pendingActuals, date),
    [editedDay, pendingActuals, date]
  );

  useEffect(() => {
    onPendingActualsChange?.(sumActuals([...pendingActuals, ...editedDay.map(({ delta }) => delta)]));
  }, [onPendingActualsChange, pendingActuals, editedDay]);

  // Leaving today must not leave its unsaved food on the rings.
  useEffect(() => () => onPendingActualsChange?.(EMPTY_ACTUALS), [onPendingActualsChange]);

  const busy = saving || foodSaveBusy || editor.busy || freeFoodSaving !== null || suggestionSaving !== null;
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);

  useEffect(() => {
    if (!logToast) return;
    const timer = window.setTimeout(() => setLogToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [logToast]);

  useEffect(() => {
    if (!loaded) return;
    const serverCount = countActuals(mealsForParse);
    if (serverActualCountRef.current === null) {
      serverActualCountRef.current = serverCount;
      return;
    }
    const reconciled = reconcileSavedPending(pendingActualsRef.current, serverActualCountRef.current, serverCount);
    serverActualCountRef.current = reconciled.serverCount;
    if (reconciled.pending.length !== pendingActualsRef.current.length) {
      updatePendingActuals(reconciled.pending);
    }
  }, [loaded, mealsForParse]);

  useEffect(() => {
    if (!justLog) return;
    let cancelled = false;
    // Up to today on every day: what was eaten since is just as likely to be what was missed.
    api<RecentlyEatenFood[]>(`/api/foods/recently-eaten?${todayDateParam()}`)
      .then((rows) => {
        if (!cancelled) setRecentFoods(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setRecentFoods([]);
      })
      .finally(() => {
        if (!cancelled) setRecentLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [justLog, recentTick]);

  /** The server reuses the day's meal for the slot, or creates it. */
  async function ensureMealId(target: MealSlot) {
    const params = new URLSearchParams({ timeZone: clientTimeZone() });
    const meal = await api<{ id: string }>(`/api/daily-logs/${date}/meals?${params}`, {
      method: 'POST',
      body: JSON.stringify({ slot: target })
    });
    return meal.id;
  }

  function addToMeal(target: MealSlot) {
    onSlotChange(target);
    entryRef.current?.focus();
  }

  async function logActualFood(food: {
    foodId?: string | null;
    name: string;
    quantity: number;
    unit: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  }) {
    if (!claimFoodSave(foodSaveLock)) return;
    setFoodSaveBusy(true);
    const pending: PendingActual = {
      id: `pending-${crypto.randomUUID()}`,
      name: food.name,
      quantity: Number(food.quantity) || 1,
      unit: food.unit || 'serving',
      calories: Number(food.calories) || 0,
      protein: Number(food.protein) || 0,
      carbs: Number(food.carbs) || 0,
      fat: Number(food.fat) || 0,
      foodId: food.foodId || null,
      slot,
      saved: false
    };
    updatePendingActuals([pending, ...pendingActualsRef.current]);
    setQuickLogError(null);
    setLogToast(null);
    try {
      try {
        const mealId = await ensureMealId(slot);
        const started = performance.now();
        await api(`/api/meals/${mealId}/items`, {
          method: 'POST',
          body: JSON.stringify({
            foodId: food.foodId || undefined,
            type: 'ACTUAL',
            nameSnapshot: pending.name,
            quantity: pending.quantity,
            unit: pending.unit,
            calories: pending.calories,
            protein: pending.protein,
            carbs: pending.carbs,
            fat: pending.fat
          })
        });
        console.info(`[just-log] POST /api/meals/${mealId}/items ${Math.round(performance.now() - started)}ms`);
      } catch (err) {
        updatePendingActuals(pendingActualsRef.current.filter((item) => item.id !== pending.id));
        const message = err instanceof Error ? err.message : 'Could not log that food.';
        setQuickLogError(message);
        setLogToast(message);
        return;
      }

      updatePendingActuals(
        pendingActualsRef.current.map((item) => (item.id === pending.id ? { ...item, saved: true } : item))
      );
      setRecentTick((tick) => tick + 1);
      const refreshed = await onChange();
      if (refreshed !== false) {
        updatePendingActuals(pendingActualsRef.current.filter((item) => item.id !== pending.id));
      }
    } finally {
      foodSaveLock.current = false;
      setFoodSaveBusy(false);
    }
  }

  // With the plan showing, the meal this entry will log to (parsed from a "meal 5"/"for lunch"/"at 6pm"
  // directive, or the expanded/next-meal fallback) — surfaced under the box so the user sees the
  // target before adding. Just log names its selected meal next to the chips instead.
  const detectedMealLabel = useMemo(() => {
    if (justLog || !entry.trim() || isWaterLogRequest(entry)) return undefined;
    const { targetMeal, newMeal } = parseFoodEntry(meals, entry, expandedMealId, mealsForParse);
    return targetMeal?.name ?? (newMeal ? `${newMeal.name} (new)` : undefined);
  }, [entry, justLog, meals, mealsForParse, expandedMealId]);
  const { openPicker: openPhotoPicker, fileInput: photoFileInput } = usePhotoPicker({
    disabled: saving,
    onSelect: selectPhoto,
    onError: setError
  });

  function foodsOpen(mealId: string) {
    if (showPlanToggle && planExpanded) return !hiddenWhenExpanded.has(mealId);
    return expandedMealId === mealId;
  }

  function toggleMeal(mealId: string) {
    if (showPlanToggle && planExpanded) {
      setHiddenWhenExpanded((current) => {
        const next = new Set(current);
        if (next.has(mealId)) next.delete(mealId);
        else next.add(mealId);
        return next;
      });
      setDetailsMealId((current) => (current === mealId ? null : current));
      return;
    }
    setExpandedMealId((current) => (current === mealId ? null : mealId));
    setDetailsMealId((current) => (current === mealId ? null : current));
  }

  function clearPhoto() {
    setPhoto((current) => {
      if (current) URL.revokeObjectURL(current.previewUrl);
      return null;
    });
  }

  function selectPhoto(file: File) {
    setError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Use a JPG, PNG, or WEBP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Image must be 10 MB or smaller.');
      return;
    }
    setPhoto((current) => {
      if (current) URL.revokeObjectURL(current.previewUrl);
      return { file, previewUrl: URL.createObjectURL(file) };
    });
  }

  function openFreeFoods() {
    setError(null);
    setFreeFoodError(null);
    setSelectedFreeMealId(expandedMealId);
    setFreeFoodsOpen(true);
  }

  async function addFreeFood(foodName: string) {
    const planMealId = expandedMealId ?? selectedFreeMealId;
    if (!justLog && !planMealId) {
      setFreeFoodError('Select a meal first, then tap a food to log it.');
      return;
    }

    setFreeFoodSaving(foodName);
    setFreeFoodError(null);
    try {
      const targetMealId = justLog || !planMealId ? await ensureMealId(slot) : planMealId;
      await api(`/api/meals/${targetMealId}/items`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'ACTUAL',
          nameSnapshot: foodName,
          quantity: 1,
          unit: 'serving',
          calories: 0,
          protein: 0,
          carbs: 0,
          fat: 0
        })
      });
      setExpandedMealId(targetMealId);
      if (justLog) setRecentTick((tick) => tick + 1);
      await onChange();
    } catch (err) {
      setFreeFoodError(err instanceof Error ? err.message : 'Could not log that free food.');
    } finally {
      setFreeFoodSaving(null);
    }
  }

  function ensureAiConsent(setMessage: (message: string) => void) {
    if (accepted) return true;
    openReview();
    setMessage(AI_CONSENT_REQUIRED_MESSAGE);
    return false;
  }

  async function loadMealSuggestions(inputText: string) {
    if (!ensureAiConsent(setSuggestionError)) return;
    setSuggestionPrompt(inputText);
    setSelectedSuggestionMealId(expandedMealId);
    setSuggestionError(null);
    setSuggestions([]);
    setSuggestionIntro('');
    setSuggestionsOpen(true);
    setSuggestionLoading(true);
    try {
      const result = await api<{ intro: string; options: MealSuggestion[] }>('/api/ai/meal-suggestions', {
        method: 'POST',
        body: JSON.stringify({ inputText })
      });
      setSuggestionIntro(result.intro);
      setSuggestions(result.options);
    } catch (err) {
      setSuggestionError(err instanceof Error ? err.message : 'Could not get meal suggestions.');
    } finally {
      setSuggestionLoading(false);
    }
  }

  async function addMealSuggestion(option: MealSuggestion) {
    const planMealId = expandedMealId ?? selectedSuggestionMealId;
    if (!justLog && !planMealId) {
      setSuggestionError('Select a meal first, then tap an option to log it.');
      return;
    }

    setSuggestionSaving(option.name);
    setSuggestionError(null);
    try {
      const targetMealId = justLog || !planMealId ? await ensureMealId(slot) : planMealId;
      await api(`/api/meals/${targetMealId}/items`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'ACTUAL',
          nameSnapshot: option.name,
          quantity: 1,
          unit: 'meal',
          calories: option.calories,
          protein: option.protein,
          carbs: option.carbs,
          fat: option.fat
        })
      });
      setEntry('');
      setExpandedMealId(targetMealId);
      if (justLog) setRecentTick((tick) => tick + 1);
      await onChange();
      try {
        await api(`/api/gamification/meals/${targetMealId}/log`, {
          method: 'POST',
          body: JSON.stringify({
            status: 'ATE_SOMETHING_DIFFERENT',
            actualFoodDescription: option.name
          })
        });
      } catch {
        // Meal was logged; gamification is best-effort.
      }
    } catch (err) {
      setSuggestionError(err instanceof Error ? err.message : 'Could not log that meal option.');
    } finally {
      setSuggestionSaving(null);
    }
  }

  async function addFood() {
    const input = entry.trim();
    if (!input && !photo) return;
    if (!photo && isFreeFoodRequest(input)) {
      openFreeFoods();
      return;
    }
    if (!photo && isMealSuggestionRequest(input)) {
      await loadMealSuggestions(input);
      return;
    }
    if (!photo && isWaterLogRequest(input)) {
      setSaving(true);
      setError(null);
      try {
        await api(`/api/hydration/log?${dayDateParam(date)}`, {
          method: 'POST',
          body: JSON.stringify({ text: input, source: 'AI' })
        });
        setEntry('');
        window.dispatchEvent(new Event('hydration-updated'));
        onChange();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not log water');
      } finally {
        setSaving(false);
      }
      return;
    }

    const { targetMeal, newMeal, foodText } = parseFoodEntry(meals, input, expandedMealId, mealsForParse);
    if (!targetMeal && !newMeal && !justLog) {
      setError('No meal is available for today.');
      return;
    }
    if (!foodText && !photo) {
      setError('Add the food on the line after the meal name.');
      return;
    }

    if (!ensureAiConsent(setError)) return;

    setSaving(true);
    setError(null);
    try {
      const lookup = photo
        ? await api<LookupResult>('/api/ai/food-lookup/photo', {
            method: 'POST',
            body: JSON.stringify({
              imageBase64: await fileToBase64(photo.file),
              mimeType: photo.file.type,
              inputText: foodText
            })
          })
        : await api<LookupResult>('/api/ai/food-lookup', {
            method: 'POST',
            body: JSON.stringify({ inputText: foodText })
          });

      if (!lookup.items.length) throw new Error('Could not estimate nutrition for that food.');

      // Just log uses the selected meal. Otherwise log to the parsed meal, or create "Meal N".
      const mealId = justLog
        ? await ensureMealId(slot)
        : targetMeal
          ? targetMeal.id
          : (
              await api<{ id: string }>(`/api/daily-logs/${date}/meals`, {
                method: 'POST',
                body: JSON.stringify(newMeal)
              })
            ).id;

      const lookupIds = lookup.items
        .filter((item) => item.source === 'ai' && item.lookup?.id && item.estimate)
        .map((item) => item.lookup!.id);
      if (lookupIds.length) {
        await api('/api/ai/food-lookup/accept-batch', {
          method: 'POST',
          body: JSON.stringify({ lookupIds, mealId, type: 'ACTUAL' })
        });
      }

      await Promise.all(
        lookup.items
          .filter((item) => item.source === 'existing' && item.food)
          .map((item) =>
            api(`/api/meals/${mealId}/items`, {
              method: 'POST',
              body: JSON.stringify({
                foodId: item.food!.id,
                type: 'ACTUAL',
                nameSnapshot: item.food!.name,
                quantity: 1,
                unit: item.food!.servingUnit,
                calories: Number(item.food!.calories),
                protein: Number(item.food!.protein),
                carbs: Number(item.food!.carbs),
                fat: Number(item.food!.fat)
              })
            })
          )
      );

      try {
        await api(`/api/gamification/meals/${mealId}/log`, {
          method: 'POST',
          body: JSON.stringify({
            status: 'ATE_SOMETHING_DIFFERENT',
            actualFoodDescription: foodText || 'Dashboard quick add'
          })
        });
      } catch {
        // The food is logged. An error here would invite adding it twice.
      }
      setEntry('');
      clearPhoto();
      setExpandedMealId(mealId);
      if (justLog) setRecentTick((tick) => tick + 1);
      await onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add food.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {justLog ? (
        <div className="space-y-3">
          <FoodSearch
            autoFocus={focusSearch}
            disabled={foodSaveBusy || editor.busy}
            recentFoods={recentFoods}
            recentLoading={recentLoading}
            onSelectRecent={(food) =>
              void logActualFood({
                foodId: food.foodId,
                name: food.name,
                quantity: Number(food.quantity) || 1,
                unit: food.unit,
                calories: Number(food.calories),
                protein: Number(food.protein),
                carbs: Number(food.carbs),
                fat: Number(food.fat)
              })
            }
            onSelect={(food) =>
              void logActualFood({
                foodId: food.id,
                name: food.name,
                quantity: Number(food.servingSize) || 1,
                unit: food.servingUnit,
                calories: Number(food.calories),
                protein: Number(food.protein),
                carbs: Number(food.carbs),
                fat: Number(food.fat)
              })
            }
          />
          {quickLogError && <p className="text-sm text-red-600">{quickLogError}</p>}
        </div>
      ) : meals.length > 0 ? (
        <div className="space-y-3">
          {editedMeals.map((meal) => {
            const expanded = foodsOpen(meal.id);
            const plannedCount = (meal.items ?? []).filter((item) => item.type === 'PLANNED').length;
            const plannedTime = formatPlannedTime(meal.plannedTime);
            const detailsOpen = detailsMealId === meal.id;
            const plannedItems = (meal.items ?? []).filter((item) => item.type === 'PLANNED');

            return (
              <div key={meal.id} className="rounded-2xl bg-app-muted">
                <div className="flex items-center gap-2 p-3">
                  {showPlanToggle && <MealTypeIcon name={meal.name} />}
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => toggleMeal(meal.id)}
                    aria-expanded={expanded}
                  >
                    <p className="font-semibold text-app-text">
                      {meal.mealNumber}. {plannedTime ? `${meal.name} - ${plannedTime}` : meal.name}
                    </p>
                    <p className="text-sm text-app-text-muted">
                      {Math.round(Number(meal.actualCalories))} / {Math.round(Number(meal.plannedCalories))} kcal
                      {plannedCount > 0 && ` · ${plannedCount} item${plannedCount === 1 ? '' : 's'}`}
                    </p>
                  </button>
                  <MealStatusMenu meal={meal} onChange={() => void onChange()} />
                  <button
                    type="button"
                    className="grid h-8 w-8 shrink-0 place-items-center text-app-text-muted"
                    onClick={() => toggleMeal(meal.id)}
                    aria-expanded={expanded}
                    aria-label={expanded ? `Collapse ${meal.name}` : `Expand ${meal.name}`}
                  >
                    <ChevronDown size={18} className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
                  </button>
                </div>
                {expanded && (
                  <>
                    <PlannedItemChecklist meal={meal} editor={editor} onChange={async () => { await onChange(); }} reading={showPlanToggle} />
                    {enableMealFoodLookup && (
                      <MealFoodLookup mealId={meal.id} mealName={meal.name} onChange={() => void (onFoodAdded ?? onChange)()} />
                    )}
                    {showPlanToggle && (
                      <div className="px-3 pb-3">
                        <button
                          type="button"
                          className="text-sm font-semibold text-brand-green"
                          aria-expanded={detailsOpen}
                          onClick={() => setDetailsMealId((current) => (current === meal.id ? null : meal.id))}
                        >
                          {detailsOpen ? 'Hide macros, recipe, and prep' : 'Macros, recipe, and prep'}
                        </button>
                        {detailsOpen && (
                          <div className="mt-3 space-y-3 border-t border-app-border pt-3">
                            <div>
                              <p className="text-xs font-semibold uppercase tracking-wide text-app-text-muted">Macros</p>
                              <ul className="mt-2 space-y-2">
                                {plannedItems.map((item) => (
                                  <li key={item.id} className="text-sm text-app-text">
                                    <span className="font-medium">{item.nameSnapshot}</span>
                                    <span className="mt-0.5 block text-app-text-muted">{formatDetailMacros(item)}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <p className="text-xs font-semibold uppercase tracking-wide text-app-text-muted">Recipe</p>
                              <p className="mt-1 text-sm leading-6 text-app-text">No recipe on this meal.</p>
                            </div>
                            <div>
                              <p className="text-xs font-semibold uppercase tracking-wide text-app-text-muted">Prep</p>
                              <p className="mt-1 text-sm leading-6 text-app-text">No prep note on this meal.</p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-app-border bg-app-muted/50 px-6 py-8 text-center">
          <Utensils className="mb-3 h-10 w-10 text-app-text-muted/60" aria-hidden />
          <p className="font-semibold text-app-text">No meals planned yet</p>
          <p className="mt-1 max-w-xs text-sm text-app-text-muted">
            Plan your meals ahead or log what you eat throughout the day.
          </p>
          <Link
            to="/nutrition/plan"
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-brand-navy px-4 py-2 text-sm font-semibold text-brand-off-white transition hover:bg-brand-navy/90 dark:bg-brand-green dark:text-brand-navy dark:hover:bg-brand-green-light"
          >
            <Utensils size={14} />
            Plan meals
          </Link>
        </div>
      )}
      <div className="mt-4 border-t border-app-border pt-4">
        <p className="mb-2 text-sm font-medium text-app-text">Add food directly or ask about restaurant choices</p>
        {justLog && (
          <>
            <MealChips selected={slot} onSelect={onSlotChange} />
            <p className="mb-2.5 mt-2 text-xs text-app-text-muted" aria-live="polite">
              Adding to <span className="font-medium text-app-text">{mealSlotLabel(slot)}</span>
              {dayLabel && <> on {dayLabel}</>}
            </p>
          </>
        )}
        <div className="flex gap-2">
          <textarea
            ref={entryRef}
            className="min-h-24 w-full min-w-0 flex-1 rounded-xl border border-app-border bg-app-bg p-3 text-sm"
            placeholder={
              justLog
                ? `Type what you ate for ${slot === 'SNACK' ? 'a snack' : mealSlotLabel(slot).toLowerCase()}, log water, or ask about a restaurant.`
                : 'Type what you ate, log water (e.g. 16 oz water), or mention a meal like lunch.'
            }
            value={entry}
            onChange={(event) => setEntry(event.target.value)}
          />
          <div className="flex shrink-0 flex-col gap-2">
            <button
              type="button"
              className="grid h-12 w-12 place-items-center rounded-xl border border-app-border bg-app-muted text-app-text-muted transition hover:border-brand-green/40 hover:text-app-text disabled:cursor-not-allowed disabled:opacity-50"
              aria-label="Upload food photo"
              title="Upload food photo"
              disabled={saving}
              onClick={() => void openPhotoPicker()}
            >
              <Camera size={20} />
            </button>
            <button
              type="button"
              className="flex h-12 w-12 flex-col items-center justify-center rounded-xl border border-brand-green/30 bg-brand-green/10 text-[10px] font-semibold uppercase tracking-wide text-brand-green transition hover:border-brand-green/60 hover:bg-brand-green/15 disabled:cursor-not-allowed disabled:opacity-50 dark:text-brand-green-light"
              aria-label="Show free foods"
              title="Show free foods"
              disabled={saving}
              onClick={openFreeFoods}
            >
              <Leaf size={16} />
              Free
            </button>
            <button
              type="button"
              className="grid h-12 w-12 place-items-center rounded-xl bg-brand-navy text-brand-off-white shadow-sm transition hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-brand-green dark:text-brand-navy dark:hover:bg-brand-green-light"
              aria-label="Add food"
              title="Add food"
              disabled={saving || (!entry.trim() && !photo)}
              onClick={() => void addFood()}
            >
              <Plus size={20} />
            </button>
          </div>
        </div>
        {detectedMealLabel && (
          <p className="mt-2 text-xs text-app-text-muted">
            Logging to <span className="font-medium text-app-text">{detectedMealLabel}</span>
          </p>
        )}
        {photoFileInput}
        {photo && (
          <div className="relative mt-3 overflow-hidden rounded-xl border border-app-border">
            <img src={photo.previewUrl} alt="Food preview" className="h-36 w-full object-cover" />
            <button
              type="button"
              className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white"
              aria-label="Remove food photo"
              disabled={saving}
              onClick={clearPhoto}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
        {saving && <p className="mt-2 text-sm text-app-text-muted">Adding food…</p>}
      </div>
      {justLog &&
        (loaded ? (
          <LoggedMealSections
            title={title}
            sections={sections}
            selected={slot}
            editor={{ ...editor, busy: editor.busy || foodSaveBusy }}
            onAdd={addToMeal}
          />
        ) : (
          !loadFailed && (
            <p className="mt-4 border-t border-app-border pt-4 text-sm text-app-text-muted">Loading {dayLabel}…</p>
          )
        ))}
      <Drawer open={freeFoodsOpen} title="Free foods" onClose={() => setFreeFoodsOpen(false)}>
        <div className="space-y-5">
          <p className="text-sm text-app-text-muted">
            Tap a food to log it as a zero-macro add-on.
            {!justLog && ' If a meal is expanded, it will be added there automatically.'}
          </p>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-app-text-muted">Log to meal</p>
            {justLog ? (
              <MealChips selected={slot} onSelect={onSlotChange} />
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  {meals.map((meal) => {
                    const active = (expandedMealId ?? selectedFreeMealId) === meal.id;
                    return (
                      <button
                        key={meal.id}
                        type="button"
                        className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                          active
                            ? 'bg-brand-green text-brand-navy'
                            : 'border border-app-border bg-app-surface text-app-text-muted hover:border-brand-green/50 hover:text-app-text'
                        }`}
                        onClick={() => {
                          setSelectedFreeMealId(meal.id);
                          setFreeFoodError(null);
                        }}
                      >
                        {meal.mealNumber}. {meal.name}
                      </button>
                    );
                  })}
                </div>
                {!expandedMealId && !selectedFreeMealId && (
                  <p className="mt-2 text-sm text-brand-gold">Select a meal, then tap a free food to log it.</p>
                )}
              </>
            )}
          </div>
          {freeFoodError && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{freeFoodError}</p>}
          {FREE_FOOD_SECTIONS.map((section) => (
            <section key={section.title} className="rounded-2xl border border-app-border bg-app-muted/50 p-4">
              <h3 className="font-semibold text-app-text">{section.title}</h3>
              <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                {section.items.map((item) => (
                  <li key={item}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-app-border bg-app-surface px-3 py-2 text-left text-app-text transition hover:border-brand-green/50 hover:bg-brand-green/10 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={Boolean(freeFoodSaving)}
                      onClick={() => void addFreeFood(item)}
                    >
                      <span>{item}</span>
                      <Plus size={14} className="shrink-0 text-brand-green" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className="rounded-2xl bg-brand-gold/10 p-4 text-sm text-app-text-muted">
            "Free" means friendly to most plans in normal servings. Packaged sauces, dressings, drinks, and sweeteners can still
            add sodium, calories, or sugar alcohols, so check labels when portions get larger.
          </p>
          {freeFoodSaving && <p className="text-sm text-app-text-muted">Logging {freeFoodSaving}...</p>}
        </div>
      </Drawer>
      <Drawer open={suggestionsOpen} title="Meal suggestions" onClose={() => setSuggestionsOpen(false)}>
        <div className="space-y-5">
          <p className="text-sm text-app-text-muted">
            Select the meal, then tap the option you want to log. Estimates are approximate and based on your current targets.
          </p>
          {suggestionPrompt && (
            <p className="rounded-2xl bg-app-muted p-3 text-sm font-medium text-app-text">{suggestionPrompt}</p>
          )}
          {suggestionIntro && (
            <p className="rounded-2xl border border-brand-green/20 bg-brand-green/10 p-4 text-sm text-app-text">
              {suggestionIntro}
            </p>
          )}
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-app-text-muted">Log to meal</p>
            {justLog ? (
              <MealChips selected={slot} onSelect={onSlotChange} />
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  {meals.map((meal) => {
                    const active = (expandedMealId ?? selectedSuggestionMealId) === meal.id;
                    return (
                      <button
                        key={meal.id}
                        type="button"
                        className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                          active
                            ? 'bg-brand-green text-brand-navy'
                            : 'border border-app-border bg-app-surface text-app-text-muted hover:border-brand-green/50 hover:text-app-text'
                        }`}
                        onClick={() => {
                          setSelectedSuggestionMealId(meal.id);
                          setSuggestionError(null);
                        }}
                      >
                        {meal.mealNumber}. {meal.name}
                      </button>
                    );
                  })}
                </div>
                {!expandedMealId && !selectedSuggestionMealId && (
                  <p className="mt-2 text-sm text-brand-gold">Select a meal, then tap an option to log it.</p>
                )}
              </>
            )}
          </div>
          {suggestionLoading && <p className="text-sm text-app-text-muted">Looking up options...</p>}
          {suggestionError && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{suggestionError}</p>}
          <div className="space-y-3">
            {suggestions.map((option) => (
              <button
                key={`${option.name}-${option.calories}`}
                type="button"
                className="w-full rounded-2xl border border-app-border bg-app-surface p-4 text-left transition hover:border-brand-green/50 hover:bg-brand-green/10 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={Boolean(suggestionSaving)}
                onClick={() => void addMealSuggestion(option)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-app-text">{option.name}</p>
                    <p className="mt-1 text-sm text-app-text-muted">{option.description}</p>
                  </div>
                  <Plus size={18} className="mt-1 shrink-0 text-brand-green" />
                </div>
                <p className="mt-3 text-sm font-medium text-app-text-muted">
                  {Math.round(option.calories)} kcal · {Math.round(option.protein)}g P · {Math.round(option.carbs)}g C ·{' '}
                  {Math.round(option.fat)}g F
                </p>
              </button>
            ))}
          </div>
          {suggestionSaving && <p className="text-sm text-app-text-muted">Logging {suggestionSaving}...</p>}
        </div>
      </Drawer>
      <LoggedFoodErrorToast error={editor.error} />
      {logToast && (
        <p
          role="alert"
          className="fixed bottom-4 left-1/2 z-[200] max-w-sm -translate-x-1/2 rounded-2xl border border-app-border bg-app-surface px-4 py-3 text-sm text-red-600 shadow-lg"
        >
          {logToast}
        </p>
      )}
    </>
  );
}
