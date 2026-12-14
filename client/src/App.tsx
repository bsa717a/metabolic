import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import type { User } from 'firebase/auth';
import { listenForAuth, reloadCurrentUser } from './services/auth';
import { api } from './services/api';
import { syncAppleEntitlements } from './services/appleIap';
import { syncGoogleEntitlements } from './services/googlePlay';
import { applyForegroundProfileSync } from './services/foregroundProfileSync';
import { listenForForegroundPush, syncPushTokenIfGranted } from './services/pushNotifications';
import type { AppUser } from './types';
import { AppShell } from './components/layout/AppShell';
import { DashboardPage } from './pages/DashboardPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { ProgramPage } from './pages/ProgramPage';
import { NutritionPage } from './pages/NutritionPage';
import { NutritionLogPage } from './pages/NutritionLogPage';
import { NutritionSourcesPage } from './pages/NutritionSourcesPage';
import { ExerciseAreaLayout } from './pages/exercise/ExerciseAreaLayout';
import { TodayTab } from './pages/exercise/TodayTab';
import { PlanTab } from './pages/exercise/PlanTab';
import { ManageTab } from './pages/exercise/ManageTab';
import { WorkoutSessionPage } from './pages/WorkoutSessionPage';
import { ProgressPage } from './pages/ProgressPage';
import { AssistantPage } from './pages/AssistantPage';
import { AdminPage } from './pages/AdminPage';
import { AdminNutritionTemplatesPage } from './pages/AdminNutritionTemplatesPage';
import { AdminNutritionTemplateEditorPage } from './pages/AdminNutritionTemplateEditorPage';
import { AdminMealCardSetEditorPage } from './pages/AdminMealCardSetEditorPage';
import { AdminExerciseTemplatesPage } from './pages/AdminExerciseTemplatesPage';
import { AdminExerciseTemplateEditorPage } from './pages/AdminExerciseTemplateEditorPage';
import { AdminExercisePlansPage } from './pages/AdminExercisePlansPage';
import { AdminExercisePlanEditorPage } from './pages/AdminExercisePlanEditorPage';
import { AdminCommunicationsPage } from './pages/AdminCommunicationsPage';
import { UnsubscribePage } from './pages/UnsubscribePage';
import { CoachPage } from './pages/CoachPage';
import { VirtualCoachPage } from './pages/VirtualCoachPage';
import { VirtualCoachDetailPage } from './pages/VirtualCoachDetailPage';
import { LoginPage } from './pages/LoginPage';
import { AuthActionPage } from './pages/AuthActionPage';
import { FirstTimeSetupPage } from './pages/FirstTimeSetupPage';
import { CampaignPolicyPage } from './pages/CampaignPolicyPage';
import { CampaignTermsPage } from './pages/CampaignTermsPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';
import { SupportPage } from './pages/SupportPage';
import { SmsOptInPage } from './pages/SmsOptInPage';
import { GamificationPage } from './pages/GamificationPage';
import { LevelPathPage } from './pages/LevelPathPage';
import { GuidedJourneyHomePage } from './pages/guidedJourney/GuidedJourneyHomePage';
import { JourneyArrivalPage } from './pages/guidedJourney/JourneyArrivalPage';
import { JourneyChapterIntroPage } from './pages/guidedJourney/JourneyChapterIntroPage';
import { JourneyDiscoveryPage } from './pages/guidedJourney/JourneyDiscoveryPage';
import { BadgesPage } from './pages/BadgesPage';
import { BaselineSnapshotPage } from './pages/BaselineSnapshotPage';
import { HydrationPage } from './pages/HydrationPage';
import { ExerciseExportPage } from './pages/export/ExerciseExportPage';
import { NutritionExportPage } from './pages/export/NutritionExportPage';
import { ShoppingListExportPage } from './pages/export/ShoppingListExportPage';
import { ProgressExportPage } from './pages/export/ProgressExportPage';
import { PricingPage } from './pages/PricingPage';
import { UpgradePage } from './pages/UpgradePage';
import { StorePage } from './pages/StorePage';
import { JoinCoachPage } from './pages/JoinCoachPage';
import { RestartOnboardingPage } from './pages/RestartOnboardingPage';
import { EntitlementsProvider } from './context/EntitlementsContext';
import { isAdminRole, isCoachRole } from './utils/roles';
import { AUTH_ACTION_PATH } from './utils/authAction';
import { isEmailVerificationRequired } from './utils/emailVerification';

function LoadingScreen() {
  return (
    <main className="grid min-h-screen place-items-center bg-app-bg p-4 text-app-text-muted">
      Loading…
    </main>
  );
}

function Protected({
  firebaseUser,
  authChecked,
  onboardingChecked,
  needsSetup,
  emailVerified
}: {
  firebaseUser: User | null;
  authChecked: boolean;
  onboardingChecked: boolean;
  needsSetup: boolean;
  emailVerified: boolean;
}) {
  if (!authChecked) return <LoadingScreen />;
  if (!firebaseUser) return <Navigate to="/login" replace />;
  if (!emailVerified) return <Navigate to="/verify-email" replace />;
  if (!onboardingChecked) return <LoadingScreen />;
  if (needsSetup) return <Navigate to="/setup" replace />;
  return <Outlet />;
}

function SetupRoute({
  firebaseUser,
  appUser,
  authChecked,
  onboardingChecked,
  needsSetup,
  emailVerified,
  onComplete,
  refreshOnboardingStatus
}: {
  firebaseUser: User | null;
  appUser: AppUser | null;
  authChecked: boolean;
  onboardingChecked: boolean;
  needsSetup: boolean;
  emailVerified: boolean;
  onComplete: () => void;
  refreshOnboardingStatus: () => Promise<void>;
}) {
  const [refreshing, setRefreshing] = useState(true);

  useEffect(() => {
    void refreshOnboardingStatus().finally(() => setRefreshing(false));
  }, [refreshOnboardingStatus]);

  if (!authChecked || refreshing) return <LoadingScreen />;
  if (!firebaseUser) return <Navigate to="/login" replace />;
  if (!emailVerified) return <Navigate to="/verify-email" replace />;
  if (!onboardingChecked) return <LoadingScreen />;
  if (!needsSetup) return <Navigate to="/" replace />;
  return <FirstTimeSetupPage user={appUser} onComplete={onComplete} />;
}

function AdminRoute({
  appUser,
  refreshAppUser,
  children
}: {
  appUser: AppUser | null;
  refreshAppUser: () => Promise<AppUser | null>;
  children?: React.ReactNode;
}) {
  // Gate on live appUser.role so focus-refresh demotions revoke access immediately.
  // When role is not yet admin, re-fetch /api/me once in case it was just promoted.
  const allowed = isAdminRole(appUser?.role);
  const [revalidated, setRevalidated] = useState(allowed);

  useEffect(() => {
    if (allowed) {
      setRevalidated(true);
      return;
    }
    let cancelled = false;
    setRevalidated(false);
    void refreshAppUser().finally(() => {
      if (!cancelled) setRevalidated(true);
    });
    return () => {
      cancelled = true;
    };
  }, [appUser?.id, appUser?.role, allowed, refreshAppUser]);

  if (!revalidated && !allowed) return <LoadingScreen />;
  if (!isAdminRole(appUser?.role)) {
    return (
      <div className="rounded-2xl border border-brand-gold/40 bg-brand-gold/10 p-6 text-brand-navy dark:text-brand-off-white">
        <h1 className="text-xl font-bold">Admin access required</h1>
        <p className="mt-2 text-sm text-app-text-muted">
          Your account does not have permission to view admin tools. Ask a super admin to grant you admin access.
        </p>
      </div>
    );
  }
  return children ?? <AdminPage />;
}

function CoachRoute({
  appUser,
  refreshAppUser
}: {
  appUser: AppUser | null;
  refreshAppUser: () => Promise<AppUser | null>;
}) {
  const allowed = isCoachRole(appUser?.role);
  const [revalidated, setRevalidated] = useState(allowed);

  useEffect(() => {
    if (allowed) {
      setRevalidated(true);
      return;
    }
    let cancelled = false;
    setRevalidated(false);
    void refreshAppUser().finally(() => {
      if (!cancelled) setRevalidated(true);
    });
    return () => {
      cancelled = true;
    };
  }, [appUser?.id, appUser?.role, allowed, refreshAppUser]);

  if (!revalidated && !allowed) return <LoadingScreen />;
  if (!isCoachRole(appUser?.role) || !appUser?.id) {
    return (
      <div className="rounded-2xl border border-brand-gold/40 bg-brand-gold/10 p-6 text-brand-navy dark:text-brand-off-white">
        <h1 className="text-xl font-bold">Coach access required</h1>
        <p className="mt-2 text-sm text-app-text-muted">Your account does not have permission to view coach tools.</p>
      </div>
    );
  }
  return <CoachPage coachUserId={appUser.id} />;
}

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const foregroundSyncGen = useRef(0);

  const refreshOnboardingStatus = useCallback(async () => {
    try {
      const status = await api<{ needsSetup: boolean }>('/api/onboarding/status');
      setNeedsSetup(status.needsSetup);
    } catch {
      setNeedsSetup(false);
    } finally {
      setOnboardingChecked(true);
    }
  }, []);

  const refreshAppUser = useCallback(async () => {
    try {
      const me = await api<{ user: AppUser }>('/api/me');
      setAppUser(me.user);
      return me.user;
    } catch {
      return null;
    }
  }, []);

  useEffect(
    () =>
      listenForAuth(async (user) => {
        setFirebaseUser(user);
        setAuthChecked(true);
        setEmailVerified(!isEmailVerificationRequired(user));
        if (user) {
          try {
            const me = await api<{ user: AppUser }>('/api/me');
            setAppUser(me.user);
            const appleUser = await syncAppleEntitlements();
            if (appleUser) setAppUser(appleUser);
            const googleUser = await syncGoogleEntitlements();
            if (googleUser) setAppUser(googleUser);
            await refreshOnboardingStatus();
          } catch {
            setAppUser(null);
            setNeedsSetup(false);
            setOnboardingChecked(true);
          }
        } else {
          setAppUser(null);
          setNeedsSetup(false);
          setOnboardingChecked(false);
        }
      }),
    [refreshOnboardingStatus]
  );

  const refreshEmailVerification = useCallback(async () => {
    const user = await reloadCurrentUser();
    if (user) {
      setFirebaseUser(user);
      setEmailVerified(!isEmailVerificationRequired(user));
    }
  }, []);

  // Role changes are admin-side DB updates; re-fetch /api/me when the tab is focused
  // so coach/admin access appears without requiring sign-out.
  // Also refresh email verification status in case user verified in another tab.
  useEffect(() => {
    if (!firebaseUser) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const generation = ++foregroundSyncGen.current;
      void applyForegroundProfileSync({
        generation,
        isCurrent: (value) => value === foregroundSyncGen.current,
        loadMe: async () => {
          try {
            const me = await api<{ user: AppUser }>('/api/me');
            return me.user;
          } catch {
            return null;
          }
        },
        syncApple: syncAppleEntitlements,
        syncGoogle: syncGoogleEntitlements,
        apply: setAppUser
      });
      void refreshEmailVerification();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [firebaseUser, refreshEmailVerification]);

  useEffect(() => {
    if (!appUser) return;
    void syncPushTokenIfGranted();
    return listenForForegroundPush();
  }, [appUser?.id]);

  const handleSetupComplete = useCallback(async () => {
    setNeedsSetup(false);
    await refreshAppUser();
    await refreshOnboardingStatus();
  }, [refreshAppUser, refreshOnboardingStatus]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage authenticated={Boolean(firebaseUser)} appUser={appUser} />} />
        <Route
          path={AUTH_ACTION_PATH}
          element={
            <AuthActionPage
              authenticated={Boolean(firebaseUser)}
              onActionComplete={refreshEmailVerification}
            />
          }
        />
        <Route
          path="/verify-email"
          element={
            <VerifyEmailPage
              emailVerified={emailVerified}
              authChecked={authChecked}
              isAuthenticated={Boolean(firebaseUser)}
              onRefreshVerification={refreshEmailVerification}
            />
          }
        />
        <Route path="/pricing" element={<PricingPage authenticated={Boolean(firebaseUser)} />} />
        <Route path="/sms-opt-in" element={<SmsOptInPage />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/campaign-policy" element={<CampaignPolicyPage />} />
        <Route path="/campaign-terms" element={<CampaignTermsPage />} />
        <Route path="/support" element={<SupportPage />} />
        <Route path="/unsubscribe" element={<UnsubscribePage />} />
        <Route
          path="/join"
          element={
            <JoinCoachPage
              authenticated={Boolean(firebaseUser)}
              authChecked={authChecked}
              onboardingChecked={onboardingChecked}
              needsSetup={needsSetup}
              appUser={appUser}
              onUserUpdated={setAppUser}
            />
          }
        />
        <Route
          path="/setup"
          element={
            <SetupRoute
              firebaseUser={firebaseUser}
              appUser={appUser}
              authChecked={authChecked}
              onboardingChecked={onboardingChecked}
              needsSetup={needsSetup}
              emailVerified={emailVerified}
              refreshOnboardingStatus={refreshOnboardingStatus}
              onComplete={() => {
                void handleSetupComplete();
              }}
            />
          }
        />
        <Route
          path="/restart-onboarding"
          element={
            !authChecked || (firebaseUser && emailVerified && !onboardingChecked) ? (
              <LoadingScreen />
            ) : !firebaseUser ? (
              <Navigate to="/login" replace />
            ) : !emailVerified ? (
              <Navigate to="/verify-email" replace />
            ) : needsSetup ? (
              <Navigate to="/setup" replace />
            ) : (
              <RestartOnboardingPage
                user={appUser}
                onComplete={() => {
                  void refreshAppUser();
                }}
              />
            )
          }
        />
        <Route
          element={
            <Protected
              firebaseUser={firebaseUser}
              authChecked={authChecked}
              onboardingChecked={onboardingChecked}
              needsSetup={needsSetup}
              emailVerified={emailVerified}
            />
          }
        >
          <Route path="nutrition/export" element={<NutritionExportPage />} />
          <Route path="nutrition/shopping-list/export" element={<ShoppingListExportPage />} />
          <Route path="exercise/export" element={<ExerciseExportPage />} />
          <Route
            path="exercise/session"
            element={
              <EntitlementsProvider user={appUser}>
                <WorkoutSessionPage />
              </EntitlementsProvider>
            }
          />
          <Route path="progress/export" element={<ProgressExportPage />} />
          <Route element={<AppShell user={appUser} onTutorialComplete={setAppUser} onUserUpdated={setAppUser} />}>
            <Route path="upgrade" element={<UpgradePage user={appUser} onUserUpdated={setAppUser} />} />
            <Route path="store" element={<StorePage user={appUser} />} />
            <Route index element={<DashboardPage user={appUser} onUserUpdated={setAppUser} />} />
            <Route path="program" element={<ProgramPage user={appUser} />} />
            <Route
              path="nutrition"
              element={
                <NutritionLogPage
                  mealsExpanded={Boolean(appUser?.nutritionMealsExpanded)}
                  onMealsExpandedSaved={setAppUser}
                />
              }
            />
            <Route path="nutrition/plan" element={<NutritionPage />} />
            <Route path="nutrition/sources" element={<NutritionSourcesPage />} />
            <Route path="exercise" element={<ExerciseAreaLayout />}>
              <Route index element={<TodayTab />} />
              <Route path="plan" element={<PlanTab />} />
              <Route path="manage" element={<ManageTab />} />
            </Route>
            <Route path="progress" element={<ProgressPage />} />
            <Route path="hydration" element={<HydrationPage />} />
            <Route path="level-up" element={<GamificationPage />} />
            <Route path="level-up/path" element={<LevelPathPage />} />
            <Route path="level-up/journey" element={<GuidedJourneyHomePage />} />
            <Route path="level-up/journey/arrival" element={<JourneyArrivalPage />} />
            <Route path="level-up/journey/chapter/:chapterId" element={<JourneyChapterIntroPage />} />
            <Route path="level-up/journey/discovery/:discoveryId" element={<JourneyDiscoveryPage />} />
            <Route path="level-up/badges" element={<BadgesPage />} />
            <Route path="level-up/baseline" element={<BaselineSnapshotPage />} />
            <Route path="assistant" element={<AssistantPage />} />
            <Route path="virtual-coach" element={<VirtualCoachPage user={appUser} />} />
            <Route path="virtual-coach/choose" element={<VirtualCoachPage user={appUser} picker />} />
            <Route
              path="virtual-coach/:coachId"
              element={
                <VirtualCoachDetailPage
                  user={appUser}
                  onSelected={(coachId) =>
                    setAppUser((current) => (current ? { ...current, selectedVirtualCoachId: coachId } : current))
                  }
                />
              }
            />
            <Route path="coach" element={<CoachRoute appUser={appUser} refreshAppUser={refreshAppUser} />} />
            <Route path="admin" element={<AdminRoute appUser={appUser} refreshAppUser={refreshAppUser} />} />
            <Route
              path="admin/nutrition-templates"
              element={
                <AdminRoute appUser={appUser} refreshAppUser={refreshAppUser}>
                  <AdminNutritionTemplatesPage />
                </AdminRoute>
              }
            />
            <Route
              path="admin/nutrition-templates/:id"
              element={
                <AdminRoute appUser={appUser} refreshAppUser={refreshAppUser}>
                  <AdminNutritionTemplateEditorPage />
                </AdminRoute>
              }
            />
            <Route
              path="admin/meal-cards/:id"
              element={
                <AdminRoute appUser={appUser} refreshAppUser={refreshAppUser}>
                  <AdminMealCardSetEditorPage />
                </AdminRoute>
              }
            />
            <Route
              path="admin/exercise-plans"
              element={
                <AdminRoute appUser={appUser} refreshAppUser={refreshAppUser}>
                  <AdminExercisePlansPage />
                </AdminRoute>
              }
            />
            <Route
              path="admin/exercise-plans/:id"
              element={
                <AdminRoute appUser={appUser} refreshAppUser={refreshAppUser}>
                  <AdminExercisePlanEditorPage />
                </AdminRoute>
              }
            />
            <Route
              path="admin/exercise-templates"
              element={
                <AdminRoute appUser={appUser} refreshAppUser={refreshAppUser}>
                  <AdminExerciseTemplatesPage />
                </AdminRoute>
              }
            />
            <Route
              path="admin/exercise-templates/:id"
              element={
                <AdminRoute appUser={appUser} refreshAppUser={refreshAppUser}>
                  <AdminExerciseTemplateEditorPage />
                </AdminRoute>
              }
            />
            <Route
              path="admin/communications"
              element={
                <AdminRoute appUser={appUser} refreshAppUser={refreshAppUser}>
                  <AdminCommunicationsPage />
                </AdminRoute>
              }
            />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
