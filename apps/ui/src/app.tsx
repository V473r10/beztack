import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import AdminDashboard from "./app/admin/admin.tsx";
import AdminAnalytics from "./app/admin/analytics.tsx";
// import { AdminLayout } from "./app/admin/components/admin-layout.tsx";
import { PlanSyncScreen } from "./app/admin/components/plan-sync/plan-sync-screen.tsx";
import FailedPlanChangesPage from "./app/admin/plan-changes.tsx";
import UsersPage from "./app/admin/users.tsx";
import { AI } from "./app/ai/ai.tsx";
import AuthLayout from "./app/auth/auth-layout.tsx";
import MagicLink from "./app/auth/magic-link/magic-link.tsx";
import SignIn from "./app/auth/sign-in/sign-in.tsx";
import TwoFactor from "./app/auth/sign-in/two-factor/two-factor.tsx";
import SignUp from "./app/auth/sign-up/sign-up.tsx";
import Billing from "./app/billing/billing.tsx";
import CheckoutConfirm from "./app/billing/checkout-confirm.tsx";
import CheckoutSuccess from "./app/billing/checkout-success.tsx";
import Pricing from "./app/billing/pricing.tsx";
import SubscriptionWelcome from "./app/billing/subscription-welcome.tsx";
import FilesDemo from "./app/examples/files-demo.tsx";
import NuqsDemo from "./app/examples/nuqs-demo.tsx";
import Home from "./app/home/home.tsx";
import OCR from "./app/ocr/ocr.tsx";
import RevampPrototype from "./app/prototype/prototype.tsx";
import AcceptInvitation from "./app/invitations/accept-invitation.tsx";
import OrganizationsPage from "./app/organizations/organizations.tsx";
import { Settings } from "./app/settings/settings.tsx";
import { AdminTierOverrideBanner } from "./components/admin-tier-override-banner.tsx";
import { DemoBanner } from "./components/demo-banner.tsx";
import { MainLayout } from "./components/main-layout.tsx";
import { PaymentProviderWrapper } from "./components/payment-provider-wrapper.tsx";
import {
  AdminRoute,
  BillingManagerRoute,
  OrgAdminRoute,
  ProtectedRoute,
} from "./components/protected-route.tsx";
import { PublicRoute } from "./components/public-route.tsx";
import { MembershipProvider } from "./contexts/membership-context.tsx";
import { ThemeProvider } from "./contexts/theme-context.tsx";

// Constants
const SECONDS_PER_MINUTE = 60;
const MILLISECONDS_PER_SECOND = 1000;
const DEFAULT_STALE_TIME_MS = SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND; // 60 seconds in milliseconds

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // With SSR, we usually want to set some default staleTime
        // above 0 to avoid refetching immediately on the client
        staleTime: DEFAULT_STALE_TIME_MS,
      },
    },
  });
}
let browserQueryClient: QueryClient | undefined;
function getQueryClient() {
  if (typeof window === "undefined") {
    // Server: always make a new query client
    return makeQueryClient();
  }
  // Browser: make a new query client if we don't already have one
  // This is very important, so we don't re-make a new client if React
  // suspends during the initial render. This may not be needed if we
  // have a suspense boundary BELOW the creation of the query client
  if (!browserQueryClient) {
    browserQueryClient = makeQueryClient();
  }
  return browserQueryClient;
}

function App() {
  const queryClient = getQueryClient();

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Routes>
            <Route
              element={
                <PublicRoute>
                  <AuthLayout />
                </PublicRoute>
              }
              path="auth"
            >
              <Route element={<SignIn />} path="sign-in" />
              <Route element={<TwoFactor />} path="sign-in/two-factor" />
              <Route element={<SignUp />} path="sign-up" />
              <Route element={<MagicLink />} path="magic-link" />
              <Route element={<Navigate replace to="sign-in" />} index />
            </Route>

            {/* PROTOTYPE (BZ-180), throwaway: fake data, no auth, never merged. */}
            <Route element={<RevampPrototype />} path="prototype" />

            {/* Todas las demás rutas con providers */}
            <Route
              element={
                <PaymentProviderWrapper>
                  <MembershipProvider>
                    <Routes>
                      <Route
                        element={
                          <ProtectedRoute>
                            <MainLayout />
                          </ProtectedRoute>
                        }
                      >
                        <Route element={<Home />} index />
                        <Route element={<Settings />} path="settings" />
                        <Route element={<CheckoutConfirm />} path="checkout-confirm" />
                        <Route
                          element={
                            <OrgAdminRoute>
                              <OrganizationsPage />
                            </OrgAdminRoute>
                          }
                          path="organizations"
                        />
                        <Route
                          element={
                            <BillingManagerRoute>
                              <Billing />
                            </BillingManagerRoute>
                          }
                          path="billing"
                        />
                      </Route>

                      <Route
                        element={
                          <AdminRoute>
                            <MainLayout />
                          </AdminRoute>
                        }
                        path="admin"
                      >
                        <Route element={<UsersPage />} path="users" />
                      </Route>

                      <Route
                        element={
                          <AdminRoute>
                            <MainLayout />
                          </AdminRoute>
                        }
                        path="admin"
                      >
                        <Route element={<AdminDashboard />} index />
                        <Route element={<AdminAnalytics />} path="analytics" />
                        <Route element={<PlanSyncScreen />} path="plans" />
                        <Route element={<FailedPlanChangesPage />} path="plan-changes" />
                      </Route>

                      <Route element={<Pricing />} path="pricing" />
                      <Route element={<AcceptInvitation />} path="accept-invitation/:id" />
                      <Route element={<CheckoutSuccess />} path="checkout-success" />
                      <Route element={<SubscriptionWelcome />} path="subscription-welcome" />
                      <Route element={<AI />} path="ai" />
                      <Route element={<OCR />} path="ocr" />
                      <Route element={<NuqsDemo />} path="nuqs-demo" />
                      <Route element={<FilesDemo />} path="files-demo" />

                      {/* Redirect any unknown routes to home */}
                      <Route element={<Navigate replace to="/" />} path="*" />
                    </Routes>
                    <AdminTierOverrideBanner />
                    <Toaster />
                  </MembershipProvider>
                </PaymentProviderWrapper>
              }
              path="/*"
            />
          </Routes>
        </BrowserRouter>
        <DemoBanner />
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
