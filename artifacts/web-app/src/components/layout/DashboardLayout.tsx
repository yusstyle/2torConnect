import { ReactNode, useEffect, useState, useRef } from "react";
import { Link, useLocation } from "wouter";
import { useAuthStore } from "@/lib/auth";
import { Logo } from "@/components/Logo";
import { hasAdminPermission } from "@/lib/admin-permissions";
import {
  LogOut, LayoutDashboard, Users, BookOpen,
  CreditCard, MessageSquare, Calendar, Mail, Shield,
  Search, FileText, X, Video, Globe, GraduationCap, UserCircle, HandCoins, Wallet, Sparkles,
  Trophy, Gift, Users2, ClipboardList, MoreHorizontal, ChevronUp, Calculator, Smartphone,
  Zap, Layers, PenTool, Headphones,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import NotificationBell from "@/components/NotificationBell";
import InstallAppModal from "@/components/InstallAppModal";

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
  accent?: string;
}

interface DashboardLayoutProps {
  children: ReactNode;
  role?: string;
  title?: string;
}

function ConnectFeedBadge() {
  return (
    <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded-full bg-gradient-to-r from-primary to-accent text-white font-bold leading-none">
      NEW
    </span>
  );
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);
  return isMobile;
}

export function DashboardLayout({ children, role: roleProp, title }: DashboardLayoutProps) {
  const { user, logout } = useAuthStore();
  const [location, setLocation] = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const [showInstallApp, setShowInstallApp] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [slideDir, setSlideDir] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lockedAxisRef = useRef<"x" | "y" | null>(null);
  const isMobile = useIsMobile();

  if (!user) { setLocation("/login"); return null; }

  const handleLogout = () => { logout(); setLocation("/"); };
  const role = roleProp ?? user.role;

  const allNavItems: Record<string, NavItem[]> = {
    student: [
      { label: "Dashboard", href: "/student/dashboard", icon: LayoutDashboard },
      { label: "Find a Tutor", href: "/student/find-tutor", icon: Search },
      { label: "My Sessions", href: "/student/sessions", icon: BookOpen },
      { label: "Live Sessions", href: "/student/live", icon: Video },
      { label: "Daily Practice Quiz", href: "/arena", icon: Zap },
      { label: "2torCards (Flashcards)", href: "/flashcards", icon: Layers },
      { label: "2torBoard (Whiteboard)", href: "/whiteboard", icon: PenTool },
      { label: "24/7 Study Lounge", href: "/study-lounge", icon: Headphones },
      { label: "Past Questions & CBT", href: "/past-questions", icon: GraduationCap },
      { label: "5.0 CGPA Calculator", href: "/cgpa-calculator", icon: Calculator },
      { label: "Study Materials", href: "/student/materials", icon: FileText },
      { label: "Study Assistant & Homework Solver", href: "/student/ai-assistant", icon: Sparkles },
      { label: "My Wallet", href: "/student/wallet", icon: Wallet },
      { label: "Sponsorship", href: "/student/sponsorship", icon: HandCoins },
      { label: "Assignments Board", href: "/student/assignments", icon: ClipboardList },
      { label: "Group Sessions", href: "/group-sessions", icon: Users2 },
      { label: "Leaderboard", href: "/leaderboard", icon: Trophy },
      { label: "Refer & Earn", href: "/referral", icon: Gift },
      { label: "Messages", href: "/messages", icon: MessageSquare },
      { label: "ConnectFeed", href: "/socialise", icon: Globe },
      { label: "My Profile", href: "/profile", icon: UserCircle },
    ],
    tutor: [
      { label: "Dashboard", href: "/tutor/dashboard", icon: LayoutDashboard },
      { label: "My Sessions", href: "/tutor/sessions", icon: BookOpen },
      { label: "Live Sessions", href: "/tutor/live", icon: Video },
      { label: "Daily Practice Quiz", href: "/arena", icon: Zap },
      { label: "2torCards (Flashcards)", href: "/flashcards", icon: Layers },
      { label: "2torBoard (Whiteboard)", href: "/whiteboard", icon: PenTool },
      { label: "24/7 Study Lounge", href: "/study-lounge", icon: Headphones },
      { label: "Past Questions & CBT", href: "/past-questions", icon: GraduationCap },
      { label: "5.0 CGPA Calculator", href: "/cgpa-calculator", icon: Calculator },
      { label: "Materials", href: "/tutor/materials", icon: FileText },
      { label: "Availability", href: "/tutor/availability", icon: Calendar },
      { label: "Earnings", href: "/tutor/earnings", icon: CreditCard },
      { label: "Assignments Board", href: "/tutor/assignments", icon: ClipboardList },
      { label: "Group Sessions", href: "/group-sessions", icon: Users2 },
      { label: "Leaderboard", href: "/leaderboard", icon: Trophy },
      { label: "Refer & Earn", href: "/referral", icon: Gift },
      { label: "Messages", href: "/messages", icon: MessageSquare },
      { label: "ConnectFeed", href: "/socialise", icon: Globe },
      { label: "My Profile", href: "/profile", icon: UserCircle },
    ],
    investor: [
      { label: "Dashboard", href: "/investor/dashboard", icon: LayoutDashboard },
      { label: "Student Requests", href: "/investor/student-requests", icon: HandCoins },
      { label: "Sponsor a University", href: "/investor/universities", icon: GraduationCap },
      { label: "Leaderboard", href: "/leaderboard", icon: Trophy },
      { label: "Refer & Earn", href: "/referral", icon: Gift },
      { label: "Messages", href: "/messages", icon: MessageSquare },
      { label: "ConnectFeed", href: "/socialise", icon: Globe },
      { label: "My Profile", href: "/profile", icon: UserCircle },
    ],
    admin: [
      { label: "Dashboard", href: "/admin/dashboard", icon: LayoutDashboard },
      { label: "Users", href: "/admin/users", icon: Users },
      { label: "Transactions", href: "/admin/transactions", icon: CreditCard },
      { label: "ConnectFeed", href: "/socialise", icon: Globe },
      { label: "My Profile", href: "/profile", icon: UserCircle },
    ],
  };

  // Primary items shown in mobile bottom bar (5 slots matching mockup structure)
  const mobileBottomItems: Record<string, NavItem[]> = {
    student: [
      { label: "Home", href: "/student/dashboard", icon: LayoutDashboard },
      { label: "Tutors", href: "/student/find-tutor", icon: Search },
      { label: "Calendar", href: "/student/sessions", icon: Calendar },
      { label: "Chat", href: "/messages", icon: MessageSquare },
      { label: "More", href: "/profile", icon: UserCircle },
    ],
    tutor: [
      { label: "Home", href: "/tutor/dashboard", icon: LayoutDashboard },
      { label: "Students", href: "/tutor/sessions", icon: Users },
      { label: "Calendar", href: "/tutor/availability", icon: Calendar },
      { label: "Chat", href: "/messages", icon: MessageSquare },
      { label: "More", href: "/profile", icon: UserCircle },
    ],
    investor: [
      { label: "Home", href: "/investor/dashboard", icon: LayoutDashboard },
      { label: "Requests", href: "/investor/student-requests", icon: HandCoins },
      { label: "Sponsor", href: "/investor/universities", icon: GraduationCap },
      { label: "Chat", href: "/messages", icon: MessageSquare },
      { label: "More", href: "/profile", icon: UserCircle },
    ],
    admin: [
      { label: "Home", href: "/admin/dashboard", icon: LayoutDashboard },
      { label: "Users", href: "/admin/users", icon: Users },
      { label: "Sessions", href: "/admin/sessions", icon: BookOpen },
      { label: "Transactions", href: "/admin/transactions", icon: CreditCard },
      { label: "More", href: "/profile", icon: UserCircle },
    ],
  };

  const isSuperAdmin = ["admin2-yusstyle@gmail.com", "yusstyle13@gmail.com"].includes(user.email.toLowerCase());
  const canDashboard = hasAdminPermission(user, "dashboard_security") || hasAdminPermission(user, "transactions");
  const canUsersOrModeration = hasAdminPermission(user, "user_management") || hasAdminPermission(user, "connectfeed_moderation");
  const adminNav = (allNavItems.admin ?? []).filter((item) => {
    if (item.href === "/admin/dashboard") return canDashboard;
    if (item.href === "/admin/users") return canUsersOrModeration;
    if (item.href === "/admin/transactions") return hasAdminPermission(user, "transactions");
    return true;
  });
  if (hasAdminPermission(user, "communications")) {
    adminNav.push({ label: "Email & Broadcasts", href: "/admin/communications", icon: Mail });
  }
  if (isSuperAdmin) {
    adminNav.push({ label: "Super Admin Control", href: "/superadmin", icon: Shield });
  }

  const currentNav = role === "admin" ? adminNav : allNavItems[role] || allNavItems[user.role] || [];
  const bottomNav = role === "admin"
    ? (mobileBottomItems.admin ?? []).filter((item) => {
      if (item.href === "/admin/dashboard") return canDashboard;
      if (item.href === "/admin/users") return canUsersOrModeration;
      if (item.href === "/admin/transactions") return hasAdminPermission(user, "transactions");
      if (item.href === "/admin/sessions") return false;
      return true;
    })
    : mobileBottomItems[role] || mobileBottomItems[user.role] || [];
  // "More" drawer shows items NOT already in bottom bar
  const bottomHrefs = new Set(bottomNav.map((i) => i.href));
  const moreItems = currentNav.filter((i) => !bottomHrefs.has(i.href));

  const roleGradient: Record<string, string> = {
    student: "from-accent to-primary",
    tutor: "from-primary to-purple-600",
    investor: "from-yellow-500 to-orange-400",
    admin: "from-red-500 to-pink-500",
  };

  // Check if any "more" item is currently active
  const moreIsActive = moreItems.some(
    (i) => location === i.href || location.startsWith(i.href + "/")
  );

  const firstName = user.name.split(" ")[0];

  const currentTabIndex = bottomNav.findIndex(
    (i) => location === i.href || location.startsWith(i.href + "/")
  );
  const swipeEnabled = isMobile && currentTabIndex !== -1 && !moreOpen;

  const onContentTouchStart = (e: React.TouchEvent) => {
    if (!swipeEnabled) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    lockedAxisRef.current = null;
    setDragging(true);
  };
  const onContentTouchMove = (e: React.TouchEvent) => {
    if (!swipeEnabled || !touchStartRef.current) return;
    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = e.touches[0].clientY - touchStartRef.current.y;
    if (lockedAxisRef.current === null && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
      lockedAxisRef.current = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }
    if (lockedAxisRef.current !== "x") return;
    const atStart = currentTabIndex === 0 && dx > 0;
    const atEnd = currentTabIndex === bottomNav.length - 1 && dx < 0;
    setDragX((atStart || atEnd) ? dx * 0.3 : dx);
  };
  const onContentTouchEnd = () => {
    if (swipeEnabled && lockedAxisRef.current === "x") {
      const threshold = 80;
      if (dragX < -threshold && currentTabIndex < bottomNav.length - 1) {
        setSlideDir(1);
        setLocation(bottomNav[currentTabIndex + 1].href);
      } else if (dragX > threshold && currentTabIndex > 0) {
        setSlideDir(-1);
        setLocation(bottomNav[currentTabIndex - 1].href);
      }
    }
    setDragging(false);
    setDragX(0);
    touchStartRef.current = null;
    lockedAxisRef.current = null;
  };

  return (
    <div className="min-h-screen bg-background flex flex-col md:flex-row">

      {/* Ã¢â€â‚¬Ã¢â€â‚¬ DESKTOP SIDEBAR (unchanged) Ã¢â€â‚¬Ã¢â€â‚¬ */}
      <aside className="hidden md:flex w-64 glass-panel border-r border-y-0 border-l-0 flex-col sticky top-0 h-screen">
        <div className="p-5 flex items-center justify-between border-b border-white/5">
          <Logo size={44} />
          <div className="flex items-center gap-1">
            <NotificationBell />
          </div>
        </div>

        <div className="px-4 py-4 flex-1 overflow-y-auto">
          <Link href="/profile"
            className="flex items-center gap-3 mb-5 p-3 rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 transition-all group">
            <div className={`w-10 h-10 rounded-full bg-gradient-to-tr ${roleGradient[user.role] ?? "from-primary to-accent"} flex items-center justify-center font-bold text-white shrink-0 overflow-hidden`}>
              {user.avatarUrl
                ? <img src={user.avatarUrl} alt="avatar" className="w-full h-full object-cover" />
                : <span>{user.name.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase()}</span>
              }
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">{user.name}</p>
              <p className={`text-xs capitalize font-medium ${user.role === "investor" ? "text-yellow-400" : user.role === "admin" ? "text-red-400" : "text-accent"}`}>
                {user.role === "investor" ? "Sponsor" : user.role}
              </p>
            </div>
            <UserCircle className="w-4 h-4 text-muted-foreground group-hover:text-white ml-auto shrink-0 transition-colors" />
          </Link>

          <nav className="space-y-0.5">
            {currentNav.map((item) => {
              const isActive = location === item.href || location.startsWith(item.href + "/");
              const isFeed = item.href === "/socialise";
              return (
                <Link key={item.href} href={item.href}
                  className={`flex items-center gap-3 px-3 py-3 rounded-xl transition-all duration-200 group ${
                    isActive
                      ? "bg-primary/20 text-primary border border-primary/30 shadow-lg shadow-primary/10"
                      : "text-muted-foreground hover:bg-white/5 hover:text-white"
                  } ${isFeed ? "mt-2 border-t border-white/5 pt-4" : ""}`}
                >
                  <item.icon className={`w-5 h-5 shrink-0 ${isActive ? "text-accent" : isFeed ? "text-accent/70 group-hover:text-accent" : "group-hover:text-accent transition-colors"}`} />
                  <span className="font-medium text-sm">{item.label}</span>
                  {isFeed && !isActive && <ConnectFeedBadge />}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-white/5 space-y-2">
          <button
            onClick={() => setShowInstallApp(true)}
            className="flex items-center gap-2.5 px-3 py-2.5 w-full rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 transition-all text-xs font-bold"
          >
            <Smartphone className="w-4 h-4 shrink-0" />
            <span>Install App (APK/PWA)</span>
          </button>
          <button onClick={handleLogout}
            className="flex items-center gap-3 px-3 py-2.5 w-full rounded-xl text-muted-foreground hover:bg-destructive/20 hover:text-destructive hover:border hover:border-destructive/30 transition-all duration-200">
            <LogOut className="w-5 h-5" />
            <span className="font-medium text-sm">Logout</span>
          </button>
        </div>
      </aside>

      {/* Ã¢â€â‚¬Ã¢â€â‚¬ MOBILE TOP HEADER Ã¢â€â‚¬Ã¢â€â‚¬ */}
      {/* ── MOBILE TOP HEADER ── */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 border-b border-white/10 bg-card/90 backdrop-blur-md sticky top-0 z-40">
        {/* Left: avatar + greeting + status dot */}
        <Link href="/profile" className="flex items-center gap-2.5 min-w-0 mr-2 group">
          <div className="relative">
            <div className={`w-9 h-9 rounded-full bg-gradient-to-tr ${roleGradient[user.role] ?? "from-primary to-accent"} flex items-center justify-center font-bold text-white shrink-0 overflow-hidden border border-emerald-500/40 shadow-sm`}>
              {user.avatarUrl
                ? <img src={user.avatarUrl} alt="avatar" className="w-full h-full object-cover" />
                : <span>{user.name.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase()}</span>
              }
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border border-card" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] text-muted-foreground leading-none mb-0.5">Hi,</p>
            <p className="text-xs sm:text-sm font-extrabold text-white leading-tight truncate max-w-[130px] sm:max-w-[180px]">
              {user.name}
            </p>
          </div>
        </Link>

        {/* Right: Help/Support + Wallet + App + Notification bell */}
        <div className="flex items-center gap-1.5 shrink-0">
          <a
            href="mailto:support@2torconnect.com"
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors relative"
            title="Help & Support"
          >
            <Headphones className="w-4 h-4 text-emerald-400" />
            <span className="absolute -top-1 -right-1 text-[8px] font-black px-1 rounded-full bg-emerald-500 text-black leading-tight">
              HELP
            </span>
          </a>
          <Link
            href={user.role === "tutor" ? "/tutor/earnings" : "/student/wallet"}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-emerald-400 hover:text-emerald-300 transition-colors"
            title="Wallet"
          >
            <Wallet className="w-4 h-4" />
          </Link>
          <button
            onClick={() => setShowInstallApp(true)}
            className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold"
            title="Install Mobile App"
          >
            <Smartphone className="w-3.5 h-3.5" />
          </button>
          <NotificationBell />
        </div>
      </div>

      {/* Ã¢â€â‚¬Ã¢â€â‚¬ MORE DRAWER BACKDROP Ã¢â€â‚¬Ã¢â€â‚¬ */}
      <AnimatePresence>
        {moreOpen && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm md:hidden"
            onClick={() => setMoreOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Ã¢â€â‚¬Ã¢â€â‚¬ MORE SLIDE-UP DRAWER Ã¢â€â‚¬Ã¢â€â‚¬ */}
      <AnimatePresence>
        {moreOpen && (
          <motion.div
            initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            className="fixed bottom-0 left-0 right-0 z-50 md:hidden bg-card border-t border-white/10 rounded-t-3xl pb-safe"
          >
            {/* Drawer handle & header */}
            <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/5">
              <div>
                <span className="text-sm font-bold text-white">More Features & Tools</span>
                <p className="text-[11px] text-muted-foreground">Study tools, CBT practice & rewards</p>
              </div>
              <button onClick={() => setMoreOpen(false)} className="p-1.5 rounded-full bg-white/10 text-muted-foreground hover:text-white transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 py-3 max-h-[65vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-2 mb-4">
                {moreItems.map((item) => {
                  const isActive = location === item.href || location.startsWith(item.href + "/");
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMoreOpen(false)}
                      className={`flex items-center gap-2.5 p-2.5 sm:p-3 rounded-2xl transition-all border ${
                        isActive
                          ? "bg-primary/20 border-primary/40 shadow-sm"
                          : "bg-white/5 border-white/5 hover:bg-white/10"
                      }`}
                    >
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${isActive ? "bg-primary/30 text-accent" : "bg-white/10 text-white"}`}>
                        <item.icon className="w-4 h-4" />
                      </div>
                      <span className={`text-xs font-semibold leading-tight line-clamp-2 ${isActive ? "text-accent font-bold" : "text-white/90"}`}>
                        {item.label}
                      </span>
                    </Link>
                  );
                })}
              </div>

              {/* Install App button in drawer */}
              <button
                onClick={() => { setMoreOpen(false); setShowInstallApp(true); }}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-bold text-xs mb-2 transition-all active:scale-[0.98]"
              >
                <Smartphone className="w-4 h-4 shrink-0" />
                <span>Install Mobile App (APK/PWA)</span>
              </button>

              {/* Logout button in drawer */}
              <button onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive hover:bg-destructive/20 font-bold text-xs transition-all active:scale-[0.98]">
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Log Out</span>
              </button>
            </div>
            {/* Safe area spacer */}
            <div className="h-6" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Ã¢â€â‚¬Ã¢â€â‚¬ MAIN CONTENT Ã¢â€â‚¬Ã¢â€â‚¬ */}
      <main className="flex-1 overflow-y-auto overflow-x-hidden relative min-w-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-primary/10 via-background to-background -z-10" />
        {/* pb-28 on mobile to comfortably clear the bottom nav bar */}
        <div className="p-3.5 sm:p-4 md:p-8 lg:p-10 max-w-7xl mx-auto pb-28 md:pb-10">
          <AnimatePresence mode="wait" custom={slideDir}>
            <motion.div
              key={location}
              custom={slideDir}
              variants={{
                enter: (dir: number) => ({ x: dir > 0 ? 32 : dir < 0 ? -32 : 0, opacity: 0 }),
                center: { x: 0, opacity: 1 },
              }}
              initial="enter"
              animate="center"
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              style={dragging ? { transform: `translateX(${dragX}px)` } : undefined}
              onTouchStart={onContentTouchStart}
              onTouchMove={onContentTouchMove}
              onTouchEnd={onContentTouchEnd}
            >
              {title && <h1 className="text-xl md:text-2xl lg:text-3xl font-bold text-white mb-5">{title}</h1>}
              {children}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* Ã¢â€â‚¬Ã¢â€â‚¬ MOBILE BOTTOM NAV BAR Ã¢â€â‚¬Ã¢â€â‚¬ */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-card/95 backdrop-blur-xl border-t border-white/10">
        <div className="flex items-stretch justify-around">
          {bottomNav.map((item) => {
            const isActive = location === item.href || location.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex-1 flex flex-col items-center justify-center gap-1 py-2.5 px-1 transition-all relative ${
                  isActive ? "text-emerald-400 font-bold" : "text-muted-foreground hover:text-white"
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="bottomNavIndicator"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-emerald-400"
                  />
                )}
                <item.icon className={`w-5 h-5 ${isActive ? "text-emerald-400" : ""}`} strokeWidth={isActive ? 2.5 : 1.8} />
                <span className={`text-[10px] font-medium leading-none ${isActive ? "text-emerald-400" : ""}`}>
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>

        {/* iOS safe area spacer */}
        <div className="h-safe-area-inset-bottom" style={{ height: "env(safe-area-inset-bottom, 0px)" }} />
      </nav>

      {showInstallApp && (
        <InstallAppModal onClose={() => setShowInstallApp(false)} />
      )}
    </div>
  );
}

export default DashboardLayout;
