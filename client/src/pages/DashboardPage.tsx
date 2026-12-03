import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { Link } from 'react-router-dom';
import { api, todayDateParam } from '../services/api';
import { getIdToken } from '../services/auth';
import { DashboardWelcome } from '../components/dashboard/DashboardWelcome';
import { PlanStatusCard } from '../components/dashboard/PlanStatusCard';
import type { AppUser, Dashboard } from '../types';
import { TodayNutrition } from '../components/dashboard/TodayNutrition';
import { TodayExercise } from '../components/dashboard/TodayExercise';
import { HomeWeightCard } from '../components/dashboard/HomeWeightCard';
import { UpcomingCheckInsCard } from '../components/dashboard/UpcomingCheckInsCard';
import { isCoachRole } from '../utils/roles';
import { useTutorial } from '../components/tutorial/TutorialContext';
import { AUTO_START_DASHBOARD_TUTORIAL } from '../components/tutorial/tutorialPresenterTimeline';
import { SMS_PHONE_DISPLAY, SMS_PHONE_NUMBER } from '../config/sms';
import { useNutritionMealsExpanded } from '../hooks/useNutritionMealsExpanded';
import { useWakeLock } from '../hooks/useWakeLock';
import { useDashboardLayout } from '../utils/dashboardLayoutPreference';
import { CoachHomeDashboard } from '../components/dashboard/coachHome/CoachHomeDashboard';
import { ClassicDashboardHint } from '../components/dashboard/ClassicDashboardHint';
import { SourcesLink } from '../components/nutrition/SourcesLink';
import { withPendingActuals, type ActualMacros } from '../utils/justLogOptimistic';
import {
  FirstDayChecklist,
  isFirstDayChecklistDismissedLocally,
  persistFirstDayChecklistDismissedLocally
} from '../components/dashboard/FirstDayChecklist';

function MacroDonut({
  label,
  actual,
  target,
  unit,
  color
}: {
  label: string;
  actual: number;
  target: number;
  unit?: string;
  color: string;
}) {
  const remaining = Math.round(target - actual);
  const fill = target > 0 ? Math.min(Math.max((actual / target) * 100, 0), 100) : 0;
  const data = [{ value: fill }, { value: Math.max(100 - fill, 0) }];

  return (
    <Link
      to="/nutrition/plan?targets=1"
      className="block rounded-xl text-center transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green"
      aria-label={`Adjust ${label} target`}
    >
      <div className="relative mx-auto h-16 w-16">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} innerRadius={20} outerRadius={30} dataKey="value" startAngle={90} endAngle={-270}>
              <Cell fill={color} />
              <Cell fill="var(--app-progress-track)" />
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 grid place-items-center">
          <p className="text-xs font-bold tabular-nums text-app-text">
            {remaining}
            {unit}
          </p>
        </div>
      </div>
      <p className="mt-1 text-[11px] font-semibold text-app-text-muted">{label}</p>
    </Link>
  );
}

function RemainingMacrosDisplay({
  calories,
  protein,
  carbs,
  fat
}: {
  calories: { actual: number; target: number };
  protein: { actual: number; target: number };
  carbs: { actual: number; target: number };
  fat: { actual: number; target: number };
}) {
  return (
    <div data-tour="macros-remaining">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-app-text">Today&apos;s targets</p>
        <SourcesLink />
      </div>
      <div className="grid grid-cols-4 gap-3">
        <MacroDonut label="Kcal" actual={calories.actual} target={calories.target} color="#eab308" />
        <MacroDonut label="Protein" actual={protein.actual} target={protein.target} unit="g" color="#22c55e" />
        <MacroDonut label="Carbs" actual={carbs.actual} target={carbs.target} unit="g" color="#3b82f6" />
        <MacroDonut label="Fat" actual={fat.actual} target={fat.target} unit="g" color="#ef4444" />
      </div>
    </div>
  );
}


async function fetchDashboard(): Promise<Dashboard> {
  const token = await getIdToken();
  if (!token) {
    throw new Error('Not signed in yet. Please refresh or sign in again.');
  }

  const dashboard = await api<Dashboard>(`/api/dashboard/today?${todayDateParam()}&_=${Date.now()}`, {
    cache: 'no-store'
  });
  if (dashboard.program && !dashboard.summary) {
    throw new Error('Dashboard data is incomplete. Restart the backend server and try again.');
  }

  return dashboard;
}

export function DashboardPage({
  user,
  onUserUpdated
}: {
  user?: AppUser | null;
  onUserUpdated?: (user: AppUser) => void;
}) {
  const location = useLocation();
  const [dashboardLayout] = useDashboardLayout();
  const { startTour, hasAutoStarted, isActive } = useTutorial();
  useWakeLock(true);
  const [data, setData] = useState<Dashboard | null>(null);
  const [pendingActuals, setPendingActuals] = useState<ActualMacros>({ calories: 0, protein: 0, carbs: 0, fat: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checklistDismissed, setChecklistDismissed] = useState(
    () => Boolean(user?.firstDayChecklistDismissedAt) || isFirstDayChecklistDismissedLocally(user?.id)
  );
  const { planExpanded, planSaveError, changePlanExpanded } = useNutritionMealsExpanded(
    Boolean(user?.nutritionMealsExpanded),
    onUserUpdated
  );

  const loadDashboard = useCallback(async (options?: { silent?: boolean; throwOnError?: boolean }) => {
    if (!options?.silent) {
      setLoading(true);
      setError('');
    }

    try {
      const dashboard = await fetchDashboard();

      setData(dashboard);
      return true;
    } catch (err) {
      if (options?.throwOnError) throw err;
      if (!options?.silent) {
        setData(null);
        setError(err instanceof Error ? err.message : 'Unable to load dashboard');
      }
      return false;
    } finally {
      if (!options?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (location.pathname !== '/') return;
    let cancelled = false;
    void fetchDashboard()
      .then((dashboard) => {
        if (cancelled) return;
        setData(dashboard);
        setError('');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setData(null);
        setError(err instanceof Error ? err.message : 'Unable to load dashboard');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [location.pathname]);

  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState === 'visible' && location.pathname === '/') {
        void loadDashboard({ silent: true });
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [location.pathname, loadDashboard]);

  useEffect(() => {
    function handleMealsUpdated() {
      void loadDashboard({ silent: true });
    }
    function handleExercisesUpdated() {
      void loadDashboard({ silent: true });
    }
    window.addEventListener('nutrition-meals-updated', handleMealsUpdated);
    window.addEventListener('exercise-plan-updated', handleExercisesUpdated);
    return () => {
      window.removeEventListener('nutrition-meals-updated', handleMealsUpdated);
      window.removeEventListener('exercise-plan-updated', handleExercisesUpdated);
    };
  }, [loadDashboard]);

  useEffect(() => {
    if (!AUTO_START_DASHBOARD_TUTORIAL) return;
    if (
      dashboardLayout === 'coachHome' ||
      loading ||
      error ||
      !data?.program ||
      user?.dashboardTutorialCompletedAt ||
      hasAutoStarted ||
      isActive
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      startTour();
    }, 600);

    return () => window.clearTimeout(timer);
  }, [
    loading,
    error,
    data?.program,
    user?.dashboardTutorialCompletedAt,
    hasAutoStarted,
    isActive,
    startTour,
    dashboardLayout
  ]);

  if (loading) return <p className="text-app-text-muted">Loading dashboard...</p>;
  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 p-6 text-red-900 dark:text-red-200">
        <h1 className="text-xl font-bold">Dashboard could not load</h1>
        <p className="mt-2 text-sm">{error}</p>
        <p className="mt-4 text-sm text-red-700 dark:text-red-300">
          {error.includes('Could not reach the server')
            ? 'Check your internet connection and try again. If this continues on the iPhone app, the API may not allow this app origin yet.'
            : 'Check that the backend is running and that Firebase Admin credentials are configured in server/.env.'}
        </p>
      </div>
    );
  }
  if (!data?.program) {
    return (
      <div className="rounded-2xl border border-brand-green/30 bg-brand-green/10 p-6 text-brand-navy dark:text-brand-off-white">
        <h1 className="text-xl font-bold">No active program yet</h1>
        <p className="mt-2 text-sm text-app-text-muted">
          Finish setting up your program to unlock the dashboard, nutrition, and exercise tools.
        </p>
        <Link
          to="/setup"
          className="mt-4 inline-flex items-center rounded-full bg-brand-navy px-5 py-2.5 text-sm font-semibold text-brand-off-white transition hover:bg-brand-navy/90 dark:bg-brand-green dark:text-brand-navy"
        >
          Complete setup
        </Link>
      </div>
    );
  }

  const showChecklist =
    !checklistDismissed &&
    !user?.firstDayChecklistDismissedAt &&
    !isFirstDayChecklistDismissedLocally(user?.id) &&
    Boolean(data?.program);

  function handleChecklistDismiss(updatedUser?: AppUser) {
    setChecklistDismissed(true);
    persistFirstDayChecklistDismissedLocally(updatedUser?.id ?? user?.id);
    if (updatedUser?.id) onUserUpdated?.(updatedUser);
  }

  if (dashboardLayout === 'coachHome') {
    return (
      <div className="space-y-5">
        {showChecklist && (
          <FirstDayChecklist user={user} data={data} onDismiss={handleChecklistDismiss} />
        )}
        <CoachHomeDashboard user={user} data={data} />
      </div>
    );
  }

  const displayLog = data.dailyLog ? withPendingActuals(data.dailyLog, pendingActuals) : null;

  return (
    <div className="space-y-8">
      {showChecklist && (
        <FirstDayChecklist user={user} data={data} onDismiss={handleChecklistDismiss} />
      )}
      <ClassicDashboardHint />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div data-tour="welcome">
          <DashboardWelcome firstName={user?.firstName} />
        </div>
        <RemainingMacrosDisplay
          calories={{
            actual: Number(displayLog?.caloriesActual ?? 0),
            target: Number(displayLog?.calorieTarget ?? 0)
          }}
          protein={{
            actual: Number(displayLog?.proteinActual ?? 0),
            target: Number(displayLog?.proteinTarget ?? 0)
          }}
          carbs={{
            actual: Number(displayLog?.carbsActual ?? 0),
            target: Number(displayLog?.carbTarget ?? 0)
          }}
          fat={{
            actual: Number(displayLog?.fatActual ?? 0),
            target: Number(displayLog?.fatTarget ?? 0)
          }}
        />
        <PlanStatusCard user={user} meals={data.allMeals ?? data.meals} />
      </div>

      {isCoachRole(user?.role) && <UpcomingCheckInsCard />}

      <section className="grid gap-6 lg:grid-cols-2">
        <div data-tour="today-nutrition">
          <TodayNutrition
            meals={data.meals}
            allMeals={data.allMeals}
            onChange={() => loadDashboard({ silent: true })}
            onPendingActualsChange={setPendingActuals}
            showPlanToggle
            enableMealFoodLookup
            onFoodAdded={async () => {
              await loadDashboard({ silent: true, throwOnError: true });
            }}
            planExpanded={planExpanded}
            onPlanExpandedChange={(next) => void changePlanExpanded(next)}
            planSaveError={planSaveError}
          />
        </div>
        <div data-tour="today-exercise">
          <TodayExercise
            exercises={data.exercises}
            routineStatus={data.exerciseRoutineStatus}
            onChange={() => {
              void loadDashboard({ silent: true });
            }}
          />
        </div>
        <div className="lg:col-span-2" data-tour="macro-progress">
          <HomeWeightCard
            program={data.program}
            timeZone={user?.timezone}
            onRecorded={() => {
              void loadDashboard({ silent: true });
            }}
          />
        </div>
      </section>

      <section
        data-tour="sms-quick-log"
        className="rounded-2xl border border-dashed border-app-border bg-app-surface/70 p-6 text-center"
      >
        <h2 className="text-lg font-semibold text-brand-navy dark:text-brand-off-white">Quick Log via SMS</h2>
        <p className="mt-2 text-sm text-app-text-muted max-w-xl mx-auto">
          Text meals, photos, or questions to our AI assistant. To get started, text{' '}
          <strong className="text-brand-navy dark:text-brand-off-white">START</strong> to:
        </p>
        <a
          href={`sms:${SMS_PHONE_NUMBER}?body=START`}
          className="mt-4 inline-block text-lg font-semibold tracking-wide text-brand-green transition hover:text-brand-green-light"
        >
          {SMS_PHONE_DISPLAY}
        </a>
        <p className="mt-3 text-xs text-app-text-muted max-w-lg mx-auto">
          Your phone number must be linked to your Metabolic account. Message and data rates may apply.
        </p>
      </section>
    </div>
  );
}
