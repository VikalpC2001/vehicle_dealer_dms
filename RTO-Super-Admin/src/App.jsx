import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/context/AuthContext'
import { PasswordResetProvider } from '@/context/PasswordResetContext'
import { ThemeProvider } from '@/context/ThemeContext'
import { ProtectedRoute } from '@/components/common/ProtectedRoute'
import { RequireAccess } from '@/components/common/RequireAccess'
import { AccessPausedNotice } from '@/components/common/AccessPausedNotice'
import { DashboardLayout } from '@/components/layout/DashboardLayout'
import { Toaster } from '@/components/ui/toaster'

import Login from '@/pages/Login'
import Register from '@/pages/Register'
import ForgotPassword from '@/pages/ForgotPassword'
import VerifyOtp from '@/pages/VerifyOtp'
import ResetPassword from '@/pages/ResetPassword'
import StateCity from '@/pages/StateCity'
import Dealers from '@/pages/Dealers'
import Dashboard from '@/pages/Dashboard'
import Subscriptions from '@/pages/Subscriptions'
import Settings from '@/pages/Settings'
import NoAccess from '@/pages/NoAccess'
import NotFound from '@/pages/NotFound'
import DealerDashboard from '@/pages/DealerDashboard'
import VehicleProcesses from '@/pages/VehicleProcesses'
import ExportProcessDetails from '@/pages/ExportProcessDetails'
import CreateVehicleProcess from '@/pages/CreateVehicleProcess'
import VehicleProcessDetail from '@/pages/VehicleProcessDetail'
import DealerBin from '@/pages/DealerBin'
import TaskBoard from '@/pages/TaskBoard'
import TaskHistory from '@/pages/TaskHistory'
import VehicleHistory from '@/pages/VehicleHistory'
import DealerSettings from '@/pages/DealerSettings'
import MyProfile from '@/pages/MyProfile'
import Agents from '@/pages/Agents'
import RtoServices from '@/pages/RtoServices'
import DocumentCategories from '@/pages/DocumentCategories'
import DealerAgents from '@/pages/DealerAgents'
import DealerAgentWork from '@/pages/DealerAgentWork'
import AccessRolesPage from '@/pages/access/AccessRolesPage'
import RoleMatrixPage from '@/pages/access/RoleMatrixPage'
import MemberAccessPage from '@/pages/access/MemberAccessPage'
import AccessCatalog from '@/pages/AccessCatalog'
import AgentDashboard from '@/pages/AgentDashboard'
import AgentBoard from '@/pages/AgentBoard'
import AgentAssignments from '@/pages/AgentAssignments'
import AgentAssignmentDetail from '@/pages/AgentAssignmentDetail'
import AgentDealers from '@/pages/AgentDealers'
import AgentDealerVehicles from '@/pages/AgentDealerVehicles'
import AgentCreateVehicleProcess from '@/pages/AgentCreateVehicleProcess'
import AgentVehicleProcessDetail from '@/pages/AgentVehicleProcessDetail'
import AgentBin from '@/pages/AgentBin'
import AgentSettings from '@/pages/AgentSettings'
import Ledger from '@/pages/Ledger'
import DealerPayments from '@/pages/DealerPayments'
import DealerBanks from '@/pages/DealerBanks'
import DealerBankDetail from '@/pages/DealerBankDetail'
import AgentOnboarding from '@/pages/AgentOnboarding'
import RegistrationRequests from '@/pages/RegistrationRequests'
import PendingApproval from '@/pages/PendingApproval'

/**
 * A dealer/agent page behind its roles & permissions check. `route` is the page's route in the
 * permission catalog; detail pages use their list page's route.
 */
const guard = (route, element) => <RequireAccess route={route}>{element}</RequireAccess>

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <PasswordResetProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/forgot-password/verify-otp" element={<VerifyOtp />} />
              <Route path="/forgot-password/reset" element={<ResetPassword />} />
              {/* Public agent onboarding via a dealer's invitation link (no auth). */}
              <Route path="/agent-onboarding/:token" element={<AgentOnboarding />} />
              {/* Authenticated but not-yet-approved dealer/agent lands here (pending or rejected). */}
              <Route path="/pending-approval" element={<ProtectedRoute><PendingApproval /></ProtectedRoute>} />
              <Route path="/" element={<Navigate to="/dashboard" replace />} />

              <Route element={<ProtectedRoute allowedRoles={['super_admin']}><DashboardLayout /></ProtectedRoute>}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/requests" element={<RegistrationRequests />} />
                <Route path="/dealers" element={<Dealers />} />
                <Route path="/agents" element={<Agents />} />
                <Route path="/rto-services" element={<RtoServices />} />
                <Route path="/document-categories" element={<DocumentCategories />} />
                <Route path="/state-city" element={<StateCity />} />
                <Route path="/subscriptions" element={<Subscriptions />} />
                <Route path="/access-catalog" element={<AccessCatalog />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/profile" element={<Navigate to="/settings?tab=profile" replace />} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={['dealer']}><DashboardLayout /></ProtectedRoute>}>
                <Route path="/dealer/dashboard" element={guard('/dealer/dashboard', <DealerDashboard />)} />
                <Route path="/dealer/processes" element={guard('/dealer/processes', <VehicleProcesses />)} />
                <Route path="/dealer/export" element={guard('/dealer/export', <ExportProcessDetails />)} />
                <Route path="/dealer/processes/new" element={guard('/dealer/processes', <CreateVehicleProcess />)} />
                <Route path="/dealer/processes/:id" element={guard('/dealer/processes', <VehicleProcessDetail />)} />
                <Route path="/dealer/bin" element={guard('/dealer/bin', <DealerBin />)} />
                <Route path="/dealer/board" element={guard('/dealer/board', <TaskBoard />)} />
                <Route path="/dealer/tasks/history" element={guard('/dealer/board', <TaskHistory />)} />
                <Route path="/dealer/vehicle-history" element={guard('/dealer/vehicle-history', <VehicleHistory />)} />
                <Route path="/dealer/settings" element={guard('/dealer/settings', <DealerSettings />)} />
                {/* Every login's own profile: no permission needed. */}
                <Route path="/dealer/profile" element={<MyProfile />} />
                <Route path="/dealer/agents" element={guard('/dealer/agents', <DealerAgents />)} />
                <Route path="/dealer/agents/:agentId" element={guard('/dealer/agents', <DealerAgentWork />)} />
                <Route path="/dealer/roles" element={guard('/dealer/roles', <AccessRolesPage />)} />
                <Route path="/dealer/roles/:roleId" element={guard('/dealer/roles', <RoleMatrixPage />)} />
                <Route path="/dealer/team/:memberId" element={guard('/dealer/roles', <MemberAccessPage />)} />
                <Route path="/dealer/ledger" element={guard('/dealer/ledger', <Ledger />)} />
                <Route path="/dealer/payments" element={guard('/dealer/payments', <DealerPayments />)} />
                <Route path="/dealer/banks" element={guard('/dealer/banks', <DealerBanks />)} />
                <Route path="/dealer/banks/:bankId" element={guard('/dealer/banks', <DealerBankDetail />)} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={['agent']}><DashboardLayout /></ProtectedRoute>}>
                <Route path="/agent/dashboard" element={guard('/agent/dashboard', <AgentDashboard />)} />
                <Route path="/agent/board" element={guard('/agent/board', <AgentBoard />)} />
                <Route path="/agent/assignments" element={guard('/agent/assignments', <AgentAssignments />)} />
                <Route path="/agent/assignments/:id" element={guard('/agent/assignments', <AgentAssignmentDetail />)} />
                <Route path="/agent/dealers" element={guard('/agent/dealers', <AgentDealers />)} />
                <Route path="/agent/dealers/:dealerId/vehicles" element={guard('/agent/dealers/:dealerId/vehicles', <AgentDealerVehicles />)} />
                <Route path="/agent/dealers/:dealerId/vehicles/new" element={guard('/agent/dealers/:dealerId/vehicles', <AgentCreateVehicleProcess />)} />
                <Route path="/agent/dealers/:dealerId/vehicles/:id" element={guard('/agent/dealers/:dealerId/vehicles', <AgentVehicleProcessDetail />)} />
                <Route path="/agent/bin" element={guard('/agent/bin', <AgentBin />)} />
                <Route path="/agent/settings" element={guard('/agent/settings', <AgentSettings />)} />
                <Route path="/agent/profile" element={<MyProfile />} />
                <Route path="/agent/ledger" element={guard('/agent/ledger', <Ledger />)} />
                <Route path="/agent/roles" element={guard('/agent/roles', <AccessRolesPage />)} />
                <Route path="/agent/roles/:roleId" element={guard('/agent/roles', <RoleMatrixPage />)} />
                <Route path="/agent/team/:memberId" element={guard('/agent/roles', <MemberAccessPage />)} />
              </Route>

              <Route
                path="/no-access"
                element={
                  <ProtectedRoute>
                    <NoAccess />
                  </ProtectedRoute>
                }
              />

              <Route path="*" element={<NotFound />} />
            </Routes>
            {/* Forced sign-out popup (firm paused by the super admin) — outside <Routes> so it shows on every route. */}
            <AccessPausedNotice />
          </BrowserRouter>
          <Toaster />
          </PasswordResetProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
