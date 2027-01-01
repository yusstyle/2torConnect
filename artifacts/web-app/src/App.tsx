import { Switch, Route, Router as WouterRouter } from "wouter";
import { useEffect } from "react";
import { applyStoredTheme } from "@/lib/theme";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";

import LandingPage from "@/pages/Landing";
import AboutPage from "@/pages/About";
import LoginPage from "@/pages/auth/Login";
import ForgotPasswordPage from "@/pages/auth/ForgotPassword";
import RegisterChoicePage from "@/pages/auth/Register";
import RegisterStudentPage from "@/pages/auth/RegisterStudent";
import RegisterTutorPage from "@/pages/auth/RegisterTutor";
import RegisterSponsorPage from "@/pages/auth/RegisterInvestor";

import StudentDashboard from "@/pages/student/Dashboard";
import FindTutorPage from "@/pages/student/FindTutor";
import StudentSessionsPage from "@/pages/student/Sessions";
import StudentMaterialsPage from "@/pages/student/Materials";
import AIAssistantPage from "@/pages/student/AIAssistant";
import StudentWalletPage from "@/pages/student/Wallet";
import SponsorshipRequestPage from "@/pages/student/SponsorshipRequest";

import TutorDashboardPage from "@/pages/tutor/Dashboard";
import TutorSessionsPage from "@/pages/tutor/Sessions";
import TutorEarningsPage from "@/pages/tutor/Earnings";
import TutorAvailabilityPage from "@/pages/tutor/Availability";
import TutorMaterialsPage from "@/pages/tutor/Materials";

import SponsorDashboard from "@/pages/investor/Dashboard";
import SponsorUniversitiesPage from "@/pages/investor/Universities";
import SponsorStudentRequestsPage from "@/pages/investor/StudentRequests";
import UniversityDetailPage from "@/pages/UniversityDetail";
import ProfilePage from "@/pages/Profile";

import MessagesPage from "@/pages/Messages";
import VideoRoom from "@/pages/session/VideoRoom";
import LiveSessionsPage from "@/pages/live/LiveSessions";
import SocialisePage from "@/pages/social/Socialise";

import AdminDashboard from "@/pages/admin/Dashboard";
import AdminUsersPage, { AdminCommunicationsPage } from "@/pages/admin/Users";
import AdminTransactionsPage from "@/pages/admin/Transactions";
import SuperAdminPage from "@/pages/admin/SuperAdmin";

import StudentAssignmentsPage from "@/pages/student/Assignments";
import TutorAssignmentsPage from "@/pages/tutor/Assignments";
import LeaderboardPage from "@/pages/Leaderboard";
import ReferralPage from "@/pages/Referral";
import GroupSessionsPage from "@/pages/GroupSessions";
import PublicGroupSessionPage from "@/pages/PublicGroupSession";
import PastQuestionsPage from "@/pages/PastQuestions";
import CgpaCalculatorPage from "@/pages/CgpaCalculator";
import WhiteboardPage from "@/pages/Whiteboard";
import ArenaPage from "@/pages/Arena";
import FlashcardsPage from "@/pages/Flashcards";
import StudyLoungePage from "@/pages/StudyLounge";

const queryClient = new QueryClient();

function NotFound() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="glass-panel p-10 rounded-3xl text-center max-w-lg">
        <h1 className="text-5xl font-bold text-white mb-4">404</h1>
        <p className="text-muted-foreground mb-8">This page doesn't exist.</p>
        <a href="/" className="px-6 py-3 rounded-xl bg-gradient-to-r from-primary to-accent text-white font-bold hover:opacity-90 transition-all">
          Go Home
        </a>
      </div>
    </div>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={LandingPage} />
      <Route path="/about" component={AboutPage} />
      <Route path="/login" component={LoginPage} />
      <Route path="/forgot-password" component={ForgotPasswordPage} />
      <Route path="/register" component={RegisterChoicePage} />
      <Route path="/register/student" component={RegisterStudentPage} />
      <Route path="/register/tutor" component={RegisterTutorPage} />
      <Route path="/register/investor" component={RegisterSponsorPage} />

      <Route path="/student/dashboard" component={StudentDashboard} />
      <Route path="/student/find-tutor" component={FindTutorPage} />
      <Route path="/student/sessions" component={StudentSessionsPage} />
      <Route path="/student/materials" component={StudentMaterialsPage} />
      <Route path="/student/wallet" component={StudentWalletPage} />
      <Route path="/student/live" component={() => <LiveSessionsPage role="student" />} />
      <Route path="/student/sponsorship" component={SponsorshipRequestPage} />
      <Route path="/student/ai-assistant" component={AIAssistantPage} />

      <Route path="/tutor/dashboard" component={TutorDashboardPage} />
      <Route path="/tutor/sessions" component={TutorSessionsPage} />
      <Route path="/tutor/earnings" component={TutorEarningsPage} />
      <Route path="/tutor/availability" component={TutorAvailabilityPage} />
      <Route path="/tutor/materials" component={TutorMaterialsPage} />
      <Route path="/tutor/live" component={() => <LiveSessionsPage role="tutor" />} />

      <Route path="/investor/dashboard" component={SponsorDashboard} />
      <Route path="/investor/universities" component={SponsorUniversitiesPage} />
      <Route path="/investor/student-requests" component={SponsorStudentRequestsPage} />
      <Route path="/university/:name" component={UniversityDetailPage} />

      <Route path="/profile" component={ProfilePage} />
      <Route path="/socialise" component={SocialisePage} />

      <Route path="/messages" component={MessagesPage} />
      <Route path="/session/:id" component={VideoRoom} />

      <Route path="/superadmin" component={SuperAdminPage} />

      <Route path="/student/assignments" component={StudentAssignmentsPage} />
      <Route path="/tutor/assignments" component={TutorAssignmentsPage} />
      <Route path="/leaderboard" component={LeaderboardPage} />
      <Route path="/referral" component={ReferralPage} />
      <Route path="/group-sessions" component={GroupSessionsPage} />
      <Route path="/group-session/:id" component={PublicGroupSessionPage} />
      <Route path="/past-questions" component={PastQuestionsPage} />
      <Route path="/cgpa-calculator" component={CgpaCalculatorPage} />
      <Route path="/whiteboard" component={WhiteboardPage} />
      <Route path="/arena" component={ArenaPage} />
      <Route path="/flashcards" component={FlashcardsPage} />
      <Route path="/study-lounge" component={StudyLoungePage} />

      <Route path="/admin/dashboard" component={AdminDashboard} />
      <Route path="/admin/users" component={() => <AdminUsersPage />} />
      <Route path="/admin/communications" component={() => <AdminCommunicationsPage />} />
      <Route path="/admin/transactions" component={AdminTransactionsPage} />

      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  useEffect(() => {
    applyStoredTheme();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
        <Router />
      </WouterRouter>
      <Toaster />
    </QueryClientProvider>
  );
}

export default App;
