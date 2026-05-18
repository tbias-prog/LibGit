import React, { useState, useEffect } from "react";
import { supabase, supabaseUrl } from "./lib/supabase";
import { QRCodeSVG } from "qrcode.react";
import Scanner from "./components/Scanner";
import { cn, formatDate } from "./lib/utils";
import { 
  Library, 
  ScanQrCode, 
  LayoutDashboard, 
  LogOut, 
  ChevronRight, 
  Users, 
  Clock, 
  MapPin,
  CheckCircle2,
  AlertCircle,
  User as UserIcon,
  ShieldCheck,
  History,
  QrCode
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer
} from "recharts";

type View = "home" | "scanner" | "details" | "admin" | "success" | "profile-setup" | "history";

interface LogEntry {
  id: string;
  student_id: string;
  student_name: string;
  purpose: string;
  section_id: string;
  check_in_at: string;
  check_out_at?: string;
  status: "active" | "completed";
}

interface StudentProfile {
  student_id: string;
  fullName: string;
  email: string;
}

export default function App() {
  const [view, setView] = useState<View>("home");
  const [adminTab, setAdminTab] = useState<"active" | "history" | "qr">("active");
  const [dbStatus, setDbStatus] = useState<"checking" | "ready" | "missing-tables" | "unconfigured">("checking");
  const [user, setUser] = useState<any>(null);
  const [isDemo, setIsDemo] = useState(false);
  const isDemoRef = React.useRef(false);
  const [studentProfile, setStudentProfile] = useState<StudentProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [scannedSectionId, setScannedSectionId] = useState<string | null>(null);
  const [purpose, setPurpose] = useState("");
  const [activeLogs, setActiveLogs] = useState<LogEntry[]>([]);
  const [allLogs, setAllLogs] = useState<LogEntry[]>([]);
  const [userLogs, setUserLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<any>(null);

  // Profile fields for setup
  const [setupId, setSetupId] = useState("");
  const [setupName, setSetupName] = useState("");

  useEffect(() => {
    // Check for errors in URL (both hash and search params)
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    const errorMsg = params.get("error_description") || hashParams.get("error_description") || params.get("error") || hashParams.get("error");
    if (errorMsg) {
      console.error("Auth error in URL:", errorMsg);
      setError(decodeURIComponent(errorMsg).replace(/\+/g, " "));
    }

    // Initial session check
    supabase.auth.getSession().then(({ data: { session }, error: sessionErr }) => {
      if (sessionErr) {
        console.error("Session check error:", sessionErr);
        setError(sessionErr.message);
      }
      if (!isDemoRef.current) {
        handleAuthStateChange(session?.user ?? null);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isDemoRef.current) {
        handleAuthStateChange(session?.user ?? null);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const probeDatabase = async () => {
      if (isDemoRef.current) {
        setDbStatus("ready");
        return;
      }
      try {
        const { error } = await supabase.from("logs").select("id").limit(1);
        if (error) {
          console.error("DB Probe Error", error);
          setDbStatus("missing-tables");
        } else {
          setDbStatus("ready");
        }
      } catch (e) {
        setDbStatus("missing-tables");
      }
    };
    probeDatabase();
  }, [user, isDemo]);

  const SQL_SETUP_SCRIPT = `-- SUPABASE SQL SETUP SCRIPT
-- Run this in your Supabase SQL Editor

-- 1. Create students table
CREATE TABLE IF NOT EXISTS students (
  id UUID REFERENCES auth.users ON DELETE CASCADE PRIMARY KEY,
  student_id TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Create admins table
CREATE TABLE IF NOT EXISTS admins (
  id UUID REFERENCES auth.users ON DELETE CASCADE PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Create logs table
CREATE TABLE IF NOT EXISTS logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  student_id UUID REFERENCES auth.users ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  purpose TEXT NOT NULL,
  section_id TEXT NOT NULL,
  check_in_at TIMESTAMPTZ DEFAULT NOW(),
  check_out_at TIMESTAMPTZ,
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Enable RLS
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE logs ENABLE ROW LEVEL SECURITY;

-- 5. Policies
CREATE POLICY "Users can read own profile" ON students FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update own profile" ON students FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Users can insert own profile" ON students FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "Admins can read all admins" ON admins FOR SELECT USING (true);
CREATE POLICY "Users can insert own logs" ON logs FOR INSERT WITH CHECK (auth.uid() = student_id);
CREATE POLICY "Users can read own logs" ON logs FOR SELECT USING (auth.uid() = student_id);
CREATE POLICY "Admins can read all logs" ON logs FOR SELECT USING (EXISTS (SELECT 1 FROM admins WHERE id = auth.uid()));
CREATE POLICY "Admins can update all logs" ON logs FOR UPDATE USING (EXISTS (SELECT 1 FROM admins WHERE id = auth.uid()));

-- 6. Add YOUR EMAIL as Admin
-- Replace your email below
INSERT INTO admins (id, email) 
SELECT id, email FROM auth.users WHERE email = 'tobiasrojeancarl@gmail.com'
ON CONFLICT (id) DO NOTHING;`;

  const handleAuthStateChange = async (u: any) => {
    setUser(u);
    if (u) {
      setLoading(true);
      setError(null);
      try {
        // Check if admin
        const { data: adminDoc, error: adminErr } = await supabase
          .from("admins")
          .select("*")
          .eq("id", u.id)
          .single();
        
        if (adminErr && adminErr.code !== 'PGRST116') {
          console.error("Admin check error:", adminErr);
        }
        setIsAdmin(!!adminDoc);

        // Fetch student profile
        const { data: studentDoc, error: studentErr } = await supabase
          .from("students")
          .select("*")
          .eq("id", u.id)
          .single();
        
        if (studentErr && studentErr.code !== 'PGRST116') {
          console.error("Student check error:", studentErr);
        }
        
        if (studentDoc) {
          setStudentProfile({
            student_id: studentDoc.student_id,
            fullName: studentDoc.full_name,
            email: studentDoc.email
          });
        } else if (!adminDoc) {
          setView("profile-setup");
        }
      } catch (err: any) {
        console.error("Auth state change error:", err);
        setError("Failed to sync profile: " + err.message);
      } finally {
        setLoading(false);
      }
    } else {
      setStudentProfile(null);
      setIsAdmin(false);
    }
  };

  // Real-time logs
  useEffect(() => {
    if (isDemo) return; // Prevent Supabase queries from overwriting local mock logs in Demo Mode

    let logsChannel: any;

    const fetchAdminLogs = async () => {
      const { data } = await supabase
        .from("logs")
        .select("*")
        .order("check_in_at", { ascending: false })
        .limit(50);
      if (data) {
        setAllLogs(data as LogEntry[]);
        setActiveLogs(data.filter((l: any) => l.status === "active") as LogEntry[]);
      }
    };

    const fetchUserLogs = async () => {
      if (!user) return;
      const { data } = await supabase
        .from("logs")
        .select("*")
        .eq("student_id", user.id)
        .order("check_in_at", { ascending: false });
      if (data) setUserLogs(data as LogEntry[]);
    };

    if (view === "admin" && isAdmin) {
      fetchAdminLogs();
      logsChannel = supabase
        .channel('admin-logs')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'logs' }, fetchAdminLogs)
        .subscribe();
    }

    if (view === "history" && user) {
      fetchUserLogs();
      logsChannel = supabase
        .channel('user-logs')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'logs', filter: `student_id=eq.${user.id}` }, fetchUserLogs)
        .subscribe();
    }

    return () => {
      if (logsChannel) supabase.removeChannel(logsChannel);
    };
  }, [view, isAdmin, user]);

  const handleProfileSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setLoading(true);
    try {
      const profileData = {
        id: user.id,
        student_id: setupId,
        full_name: setupName,
        email: user.email || ""
      };
      const { error: upsertError } = await supabase
        .from("students")
        .upsert(profileData);
      
      if (upsertError) throw upsertError;

      setStudentProfile({
        student_id: setupId,
        fullName: setupName,
        email: user.email || ""
      });
      setView("home");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const signInWithGoogle = async () => {
    setError(null);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
          queryParams: {
            prompt: 'select_account',
            access_type: 'offline'
          }
        }
      });
      if (error) {
        if (error.message.includes("provider is not enabled")) {
          setError("GOOGLE_NOT_ENABLED");
        } else if (error.message.includes("cancelled") || error.message.includes("popup")) {
          setError("AUTH_CANCELLED");
        } else {
          setError(error.message);
        }
      }
    } catch (err: any) {
      setError("An unexpected error occurred during sign in. Please try again or open in a new tab.");
      console.error(err);
    }
  };

  const errorMessage = () => {
    const projectRef = supabaseUrl?.includes(".") ? supabaseUrl.split(".")[0].split("//")[1] : "project-ref";
    const supabaseSqlUrl = `https://supabase.com/dashboard/project/${projectRef}/sql/new`;
    const isIframe = typeof window !== "undefined" && window.self !== window.top;

    if (error === "GOOGLE_NOT_ENABLED" || error?.includes("access_denied") || error?.includes("403") || error?.includes("configuration") || error?.includes("error")) {
      return (
        <div className="bg-white border-2 border-amber-200 p-6 rounded-[32px] space-y-6 shadow-xl shadow-amber-50 relative overflow-hidden text-left animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="absolute top-0 right-0 w-32 h-32 bg-amber-50 rounded-full -mr-16 -mt-16 opacity-50" />
          
          <div className="flex items-center gap-4 relative z-10 text-left">
            <div className="p-3 bg-amber-100 rounded-2xl">
              <ShieldCheck size={24} className="text-amber-600" />
            </div>
            <div>
              <p className="text-sm text-amber-900 font-black uppercase tracking-widest text-left">Google 403 Forbidden</p>
              <p className="text-xs text-amber-600 font-bold text-left">This is a Google Cloud configuration issue.</p>
            </div>
          </div>
          
          <div className="space-y-4 relative z-10 text-left">
            {isIframe && (
              <div className="p-4 bg-indigo-600 text-white rounded-2xl shadow-lg animate-pulse">
                <p className="text-xs font-bold mb-1">PRO TIP: Iframe Detected</p>
                <p className="text-[10px] leading-relaxed">
                  OAuth logins often fail inside small previews. 
                  <a href={window.location.href} target="_blank" className="underline font-black ml-1">Open app in NEW TAB →</a>
                </p>
              </div>
            )}

            <div className="p-4 bg-amber-50/50 rounded-2xl border border-amber-100">
              <p className="text-xs font-bold text-amber-900 mb-2 underline decoration-amber-300 italic">Solution Checklist (Google Console):</p>
              <div className="space-y-3">
                <section>
                  <p className="text-[10px] font-black uppercase text-amber-800 mb-1">1. FIX FOR 403: Add Test User</p>
                  <p className="text-[11px] text-amber-700 leading-relaxed mb-1">
                    Google blocks all logins in "Testing" mode unless you explicitly add them.
                  </p>
                  <p className="text-[11px] text-amber-950 font-bold">
                    Add: <span className="p-1 bg-white border rounded text-indigo-600 select-all">tobiasrojeancarl@gmail.com</span>
                  </p>
                </section>

                <section>
                  <p className="text-[10px] font-black uppercase text-amber-800 mb-1">2. Verify Redirect URI</p>
                  <div className="p-2 bg-zinc-900 text-zinc-300 rounded-md font-mono text-[8px] break-all select-all">
                    {supabaseUrl}/auth/v1/callback
                  </div>
                </section>
              </div>
            </div>

            <div className="p-4 bg-indigo-50 rounded-2xl border border-indigo-100 text-left">
              <p className="text-xs font-bold text-indigo-900 mb-2 italic">Database Sync Required:</p>
              <p className="text-[10px] text-indigo-700 leading-relaxed mb-3">
                Make sure you have run the initialized script in your <a href={supabaseSqlUrl} target="_blank" className="font-bold underline">Supabase SQL Editor</a>.
              </p>
              <button 
                onClick={() => navigator.clipboard.writeText(SQL_SETUP_SCRIPT)}
                className="w-full py-2 bg-indigo-600 text-white text-[10px] font-bold rounded-xl uppercase hover:bg-indigo-700"
              >
                Copy Initialization SQL
              </button>
            </div>
          </div>

          <div className="space-y-3 relative z-10 pt-2 text-center">
            <button 
              onClick={continueAsDemo}
              className="w-full py-4 bg-zinc-900 text-white rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-black transition-all shadow-xl shadow-zinc-200 scale-[1.02] active:scale-95"
            >
              <UserIcon size={20} />
              Skip Fix & Use Demo Mode
            </button>
            <p className="text-[10px] text-zinc-400 text-center italic">
              Use "Demo Mode" to see the full Admin Dashboard & QR Station immediately.
            </p>
          </div>
        </div>
      );
    }
    if (error === "AUTH_CANCELLED") {
      return <p className="text-xs text-zinc-500 text-center">Sign in was cancelled or the popup was blocked.</p>;
    }
    if (error) return <p className="text-xs text-red-500 text-center">{error}</p>;
    return null;
  };

  const continueAsDemo = () => {
    setLoading(true);
    try {
      isDemoRef.current = true;
      setIsDemo(true);
      setIsAdmin(true); 
      const demoUser = {
        id: "demo-user-123",
        email: "demo@student.edu",
        user_metadata: { full_name: "Demo Student" }
      };
      setUser(demoUser);
      setStudentProfile({
        student_id: "2024-DEMO-001",
        fullName: "Demo Student",
        email: "demo@student.edu"
      });
      
      const now = new Date();
      const demoLogs: LogEntry[] = [
        {
          id: "demo-1",
          student_id: "demo-user-123",
          student_name: "Demo Student",
          purpose: "Final Exam Review",
          section_id: "Main Hall",
          check_in_at: new Date(now.getTime() - 1000 * 60 * 30).toISOString(),
          status: "active" as const
        },
        {
          id: "demo-2",
          student_id: "demo-user-456",
          student_name: "Alice Smith",
          purpose: "Research Paper",
          section_id: "Quiet Zone",
          check_in_at: new Date(now.getTime() - 1000 * 60 * 120).toISOString(),
          status: "completed" as const,
          check_out_at: new Date(now.getTime() - 1000 * 60 * 15).toISOString()
        },
        {
          id: "demo-3",
          student_id: "demo-user-789",
          student_name: "Bob Johnson",
          purpose: "Group Project",
          section_id: "Collaboration Hub",
          check_in_at: new Date(now.getTime() - 1000 * 60 * 45).toISOString(),
          status: "active" as const
        }
      ];
      setUserLogs([demoLogs[0]]);
      setAllLogs(demoLogs);
      setActiveLogs(demoLogs.filter(l => l.status === "active"));
      setError(null);
      setView("home");
    } catch (err) {
      console.error("Demo mode failed", err);
    } finally {
      setLoading(false);
    }
  };

  const handleScanSuccess = (text: string) => {
    setScannedSectionId(text || "Main Hall");
    setView("details");
  };

  const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setError("Please sign in first");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (isDemo) {
        const newLog: LogEntry = {
          id: Math.random().toString(36).substr(2, 9),
          student_id: user.id,
          student_name: studentProfile?.fullName || "Demo Student",
          purpose,
          section_id: scannedSectionId || "Main Hall",
          check_in_at: new Date().toISOString(),
          status: "active" as const
        };
        const updatedLogs = [newLog, ...userLogs];
        setUserLogs(updatedLogs);
        setAllLogs(updatedLogs);
        setActiveLogs(updatedLogs.filter(l => l.status === "active"));
        setView("success");
        setPurpose("");
        return;
      }

      const { error: insertError } = await supabase
        .from("logs")
        .insert({
          student_id: user.id,
          student_name: studentProfile?.fullName || user.user_metadata?.full_name || "Student",
          purpose,
          section_id: scannedSectionId || "Main Hall",
          check_in_at: new Date().toISOString(),
          status: "active"
        });
      
      if (insertError) throw insertError;
      
      setView("success");
      setPurpose("");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckOut = async (logId: string) => {
    setError(null);
    const checkOutTime = new Date().toISOString();
    
    // Create helper to update status locally
    const updateLocalLogs = (logs: LogEntry[]) => 
      logs.map(log => log.id === logId ? { ...log, status: "completed" as const, check_out_at: checkOutTime } : log);

    // Store original state for rollback if database call fails
    const originalUserLogs = [...userLogs];
    const originalAllLogs = [...allLogs];
    const originalActiveLogs = [...activeLogs];

    try {
      // Optimistically update React state for instant UI response
      setUserLogs(prev => updateLocalLogs(prev));
      setAllLogs(prev => updateLocalLogs(prev));
      setActiveLogs(prev => updateLocalLogs(prev).filter(l => l.status === "active"));

      if (isDemo) return;

      const { data: updatedData, error: updateError } = await supabase
        .from("logs")
        .update({
          status: "completed",
          check_out_at: checkOutTime
        })
        .eq("id", logId)
        .select();
      
      if (updateError) throw updateError;

      // If no rows were updated, it means RLS blocked it or the row ID doesn't exist in Supabase!
      if (!updatedData || updatedData.length === 0) {
        throw new Error("Checkout rejected by database. This log was not found or your user account does not have update permissions.");
      }
    } catch (err: any) {
      console.error("Checkout failed:", err);
      setError("Failed to check out: " + err.message);
      
      // Rollback optimistic state changes
      setUserLogs(originalUserLogs);
      setAllLogs(originalAllLogs);
      setActiveLogs(originalActiveLogs);
    }
  };

  const fetchAIAnalytics = async () => {
    setLoading(true);
    try {
      const purposes = allLogs.map(l => l.purpose).filter(Boolean);
      const res = await fetch("/api/occupancy-analytics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logs: purposes })
      });
      const data = await res.json();
      setAnalytics(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFCFB] text-zinc-900 font-sans">
      {/* Navigation */}
      <nav className="sticky top-0 z-50 bg-white/80 backdrop-blur-md border-b border-zinc-200">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2 cursor-pointer" onClick={() => setView("home")}>
            <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-indigo-200">
              <Library size={24} />
            </div>
            <span className="font-bold text-xl tracking-tight">LibGate<span className="text-indigo-600">QR</span></span>
          </div>
          
          <div className="flex items-center gap-2 sm:gap-4">
            {user ? (
              <>
                <div className="hidden md:flex flex-col items-end mr-2">
                  <span className="text-sm font-bold text-zinc-900 truncate max-w-[150px]">
                    {studentProfile?.fullName || user.user_metadata?.full_name || "User"}
                  </span>
                  <span className="text-[10px] uppercase tracking-widest text-zinc-400 font-black flex items-center gap-1">
                    {isAdmin ? <ShieldCheck size={10} className="text-indigo-600" /> : <UserIcon size={10} />}
                    {isAdmin ? "Administrator" : "Student"}
                  </span>
                </div>
                <button 
                  onClick={() => supabase.auth.signOut()}
                  className="p-2 text-zinc-400 hover:text-zinc-900 transition-colors"
                  id="logout-btn"
                  title="Sign Out"
                >
                  <LogOut size={20} />
                </button>
              </>
            ) : (
              <button 
                onClick={signInWithGoogle}
                className="text-xs sm:text-sm font-semibold px-4 py-2 bg-zinc-900 text-white rounded-full hover:bg-zinc-800 transition-colors shadow-md flex items-center gap-2"
                id="login-btn"
              >
                <UserIcon size={16} />
                Sign In
              </button>
            )}
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-8">
        <AnimatePresence mode="wait">
          {view === "home" && (
            <motion.div 
              key="home"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="max-w-2xl mx-auto text-center"
              id="home-view"
            >
              <div className="mb-8">
                <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight mb-4 text-zinc-900">
                  Frictionless Library <br />
                  <span className="text-indigo-600">Access Control</span>
                </h1>
                <p className="text-lg text-zinc-500">
                  Scan the QR code at the entrance to log your visit instantly. 
                  Contactless, fast, and secure.
                </p>
              </div>

              {!user && (
                <div className="mb-8 p-6 bg-indigo-50 rounded-3xl border border-indigo-100">
                  <p className="text-indigo-900 font-medium mb-4 text-center">Sign in to start using LibGate-QR</p>
                  
                  {typeof window !== "undefined" && window.self !== window.top && (
                    <div className="mb-4 p-4 bg-indigo-600 text-white rounded-2xl shadow-lg animate-pulse text-left">
                      <p className="text-xs font-bold mb-1">PRO TIP: Preview Pane / Iframe Detected</p>
                      <p className="text-[10px] leading-relaxed">
                        OAuth logins (Google Sign In) will not proceed inside this preview frame due to browser security.
                        <a href={window.location.href} target="_blank" className="underline font-black ml-1">Open in NEW TAB to sign in →</a>
                      </p>
                    </div>
                  )}

                  <div className="mb-4">
                    {errorMessage()}
                  </div>

                  <div className="flex flex-col gap-3">
                    {!error && (
                      <button 
                        onClick={signInWithGoogle}
                        className="px-8 py-3 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100 flex items-center justify-center gap-2"
                      >
                        Sign In with Google
                      </button>
                    )}
                    
                    <button 
                      onClick={continueAsDemo}
                      className={cn(
                        "px-8 py-3 rounded-2xl font-bold transition-all flex items-center justify-center gap-2",
                        error 
                          ? "bg-zinc-900 text-white shadow-xl scale-105" 
                          : "bg-white border border-indigo-200 text-indigo-600 hover:bg-indigo-50"
                      )}
                    >
                      <UserIcon size={18} />
                      {error ? "Bypass Login (Enter Demo Mode)" : "Try Demo Mode"}
                    </button>

                    {error && (
                      <button 
                        onClick={signInWithGoogle}
                        className="text-xs font-bold text-indigo-600 hover:underline py-2"
                      >
                        Try Google Login Again
                      </button>
                    )}
                  </div>
                  
                  {error?.includes("provider is not enabled") && (
                    <p className="mt-4 text-[10px] text-zinc-400 text-center uppercase tracking-widest font-black">
                      Dev Note: Configure Google Auth in Supabase Settings
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-12">
                <button
                  disabled={!user}
                  onClick={() => setView("scanner")}
                  className="group relative p-8 bg-indigo-600 text-white rounded-3xl text-left overflow-hidden shadow-2xl shadow-indigo-200 transition-all hover:scale-[1.02] hover:shadow-indigo-300 disabled:opacity-50 disabled:grayscale disabled:hover:scale-100"
                  id="scan-entry-btn"
                >
                  <div className="relative z-10">
                    <ScanQrCode size={48} className="mb-4 opacity-80" />
                    <h3 className="text-2xl font-bold mb-2">Scan Entry</h3>
                    <p className="text-indigo-100/80 text-sm">Scan the station QR code to check-in</p>
                  </div>
                  <div className="absolute -right-4 -bottom-4 w-32 h-32 bg-white/10 rounded-full blur-2xl group-hover:scale-150 transition-transform" />
                </button>

                <div className="grid grid-rows-2 gap-4">
                  {isAdmin ? (
                    <div className="grid grid-cols-2 gap-4">
                      <button
                        onClick={() => setView("admin")}
                        className="group relative p-6 bg-white border-2 border-zinc-200 text-zinc-900 rounded-3xl text-left overflow-hidden transition-all hover:scale-[1.02] hover:border-indigo-200 hover:shadow-xl hover:shadow-zinc-100"
                      >
                        <div className="relative z-10">
                          <LayoutDashboard size={32} className="mb-2 text-indigo-600" />
                          <h3 className="text-xl font-bold">Dashboard</h3>
                        </div>
                        <ChevronRight className="absolute right-4 top-1/2 -translate-y-1/2 text-zinc-300" />
                      </button>
                      <button
                        onClick={() => {
                          setView("admin");
                          setAdminTab("qr");
                        }}
                        className="group relative p-6 bg-zinc-900 text-white rounded-3xl text-left overflow-hidden transition-all hover:scale-[1.02] hover:shadow-xl shadow-indigo-100"
                      >
                        <div className="relative z-10">
                          <QrCode size={32} className="mb-2 text-indigo-400" />
                          <h3 className="text-xl font-bold">QR Station</h3>
                        </div>
                        <ChevronRight className="absolute right-4 top-1/2 -translate-y-1/2 text-indigo-500" />
                      </button>
                    </div>
                  ) : (
                    <button
                      disabled={!user}
                      onClick={() => setView("history")}
                      className="group relative p-6 bg-white border-2 border-zinc-200 text-zinc-900 rounded-3xl text-left overflow-hidden transition-all hover:scale-[1.02] hover:border-indigo-200 hover:shadow-xl hover:shadow-zinc-100 disabled:opacity-50"
                    >
                      <div className="relative z-10">
                        <History size={32} className="mb-2 text-indigo-600" />
                        <h3 className="text-xl font-bold">My Visit History</h3>
                      </div>
                      <ChevronRight className="absolute right-4 top-1/2 -translate-y-1/2 text-zinc-300" />
                    </button>
                  )}
                  
                  <div className="p-6 bg-zinc-50 rounded-3xl border border-zinc-100 flex items-center gap-4">
                    <div className="w-10 h-10 bg-green-100 text-green-600 rounded-full flex items-center justify-center">
                      <Clock size={20} />
                    </div>
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400">Current Occupancy</p>
                      <p className="font-bold text-zinc-700">Healthy (24%)</p>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {view === "profile-setup" && (
            <motion.div 
              key="profile-setup" 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="max-w-md mx-auto bg-white p-8 rounded-3xl border border-zinc-200 shadow-xl"
            >
              <div className="mb-8">
                <h2 className="text-3xl font-bold">Complete your Profile</h2>
                <p className="text-zinc-500">We need a few more details to set up your account.</p>
              </div>
              <form onSubmit={handleProfileSetup} className="space-y-6">
                <div>
                  <label className="block text-sm font-bold mb-2 uppercase tracking-tight">Student Number</label>
                  <input 
                    required
                    value={setupId}
                    onChange={e => setSetupId(e.target.value)}
                    placeholder="e.g. 2024-00123"
                    className="w-full px-4 py-3 rounded-xl border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all font-mono"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2 uppercase tracking-tight">Full Name</label>
                  <input 
                    required
                    value={setupName}
                    onChange={e => setSetupName(e.target.value)}
                    placeholder="Enter your registered name"
                    className="w-full px-4 py-3 rounded-xl border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                  />
                </div>
                {error && <p className="text-red-500 text-sm">{error}</p>}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-bold text-lg hover:bg-indigo-700 transition-all disabled:opacity-50"
                >
                  {loading ? "Saving..." : "Save Profile"}
                </button>
              </form>
            </motion.div>
          )}

          {view === "scanner" && (
            <motion.div 
              key="scanner"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="max-w-md mx-auto"
              id="scanner-view"
            >
              <div className="mb-6 flex items-center justify-between">
                <h2 className="text-2xl font-bold">Scan QR Code</h2>
                <button onClick={() => setView("home")} className="text-sm font-medium text-zinc-500 hover:text-zinc-900">Cancel</button>
              </div>
              <Scanner onScanSuccess={handleScanSuccess} />
              
              <div className="mt-8 p-4 bg-zinc-100 rounded-2xl flex items-start gap-3">
                <AlertCircle className="text-zinc-400 shrink-0 mt-0.5" size={20} />
                <p className="text-xs text-zinc-500 leading-relaxed">
                  Make sure you permit camera access. Scan the sticker located at each library section entrance.
                </p>
              </div>
            </motion.div>
          )}

          {view === "details" && (
            <motion.div 
              key="details"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="max-w-md mx-auto bg-white p-8 rounded-3xl border border-zinc-200 shadow-xl"
              id="details-form"
            >
              <div className="mb-8">
                <span className="inline-block px-3 py-1 bg-indigo-50 text-indigo-600 text-xs font-bold uppercase tracking-wider rounded-lg mb-2">
                  Check-in Confirmation
                </span>
                <h2 className="text-3xl font-bold">Visit Purpose</h2>
                <p className="text-zinc-500">Section: <span className="font-semibold text-zinc-900">{scannedSectionId}</span></p>
              </div>

              <div className="mb-6 p-4 bg-zinc-50 rounded-2xl border border-zinc-100 flex items-center gap-4">
                <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center border border-zinc-200 text-zinc-400">
                  <UserIcon size={24} />
                </div>
                <div>
                  <p className="font-bold text-zinc-900">{studentProfile?.fullName || user?.user_metadata?.full_name}</p>
                  <p className="text-xs text-zinc-400 font-mono">{studentProfile?.student_id}</p>
                </div>
              </div>

              <form onSubmit={handleCheckIn} className="space-y-6">
                <div>
                  <label className="block text-sm font-bold mb-2 uppercase tracking-tight">Purpose of Visit</label>
                  <textarea 
                    required
                    value={purpose}
                    onChange={e => setPurpose(e.target.value)}
                    placeholder="Briefly state why you're visiting (e.g., studying for finals, research, group project)"
                    className="w-full px-4 py-3 rounded-xl border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all min-h-[100px]"
                  />
                </div>
                
                {error && <p className="text-red-500 text-sm font-medium">{error}</p>}
                
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-bold text-lg hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100 disabled:opacity-50"
                  id="confirm-checkin-btn"
                >
                  {loading ? "Processing..." : "Confirm Check-in"}
                </button>
              </form>
            </motion.div>
          )}

          {view === "success" && (
            <motion.div 
              key="success"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="max-w-md mx-auto text-center py-12"
              id="success-view"
            >
              <div className="w-24 h-24 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-6">
                <CheckCircle2 size={48} />
              </div>
              <h2 className="text-4xl font-extrabold mb-4">Checked In!</h2>
              <p className="text-zinc-500 mb-8">Enjoy your study session at {scannedSectionId}. Please remember to checkout when you leave.</p>
              <div className="flex flex-col gap-3">
                <button
                  onClick={() => setView("history")}
                  className="w-full py-3 bg-zinc-900 text-white rounded-2xl font-bold hover:bg-zinc-800 transition-all"
                >
                  View My History
                </button>
                <button
                  onClick={() => setView("home")}
                  className="w-full py-3 bg-white border border-zinc-200 text-zinc-900 rounded-2xl font-bold hover:bg-zinc-50 transition-all"
                >
                  Back to Home
                </button>
              </div>
            </motion.div>
          )}

          {view === "history" && (
            <motion.div 
              key="history"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-6"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-3xl font-black">My Visit History</h1>
                  <p className="text-zinc-500">Track your library usage trends.</p>
                </div>
                <button 
                  onClick={() => setView("home")}
                  className="text-sm font-bold text-zinc-500 hover:text-zinc-900"
                >
                  Back
                </button>
              </div>

              {error && (
                <div className="p-4 bg-red-50 border border-red-200 text-red-600 rounded-2xl font-bold text-xs animate-shake text-left">
                  ⚠️ {error}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {userLogs.map(log => (
                  <div key={log.id} className="bg-white p-6 rounded-3xl border border-zinc-200 shadow-sm relative overflow-hidden group">
                    <div className="relative z-10">
                      <div className="flex items-center justify-between mb-4">
                        <span className="px-3 py-1 bg-zinc-100 text-zinc-700 text-[10px] font-black uppercase tracking-widest rounded-lg">
                          {log.section_id}
                        </span>
                        {log.status === "active" ? (
                          <span className="flex items-center gap-1 text-indigo-600 text-[10px] font-black uppercase tracking-widest">
                            <div className="w-1.5 h-1.5 bg-indigo-600 rounded-full animate-pulse" /> Active
                          </span>
                        ) : (
                          <span className="text-zinc-400 text-[10px] font-black uppercase tracking-widest">Completed</span>
                        )}
                      </div>
                      <div className="mb-4">
                        <p className="text-sm text-zinc-400 font-bold uppercase tracking-tighter mb-1">Purpose</p>
                        <p className="text-zinc-800 font-medium italic">"{log.purpose}"</p>
                      </div>
                      <div className="flex items-center gap-6 mt-6 pt-4 border-t border-zinc-50">
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-0.5">Check-in</p>
                          <p className="text-xs font-bold">{formatDate(log.check_in_at)}</p>
                        </div>
                        {log.check_out_at && (
                          <div>
                            <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-0.5">Check-out</p>
                            <p className="text-xs font-bold">{formatDate(log.check_out_at)}</p>
                          </div>
                        )}
                      </div>
                      
                      {log.status === "active" && (
                        <button 
                          onClick={() => handleCheckOut(log.id)}
                          className="w-full mt-6 py-2 bg-zinc-900 text-white rounded-xl text-xs font-bold hover:bg-red-600 transition-colors"
                        >
                          Check out Now
                        </button>
                      )}
                    </div>
                    {log.status === "active" && (
                      <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-50 rounded-full -mr-16 -mt-16 group-hover:scale-110 transition-transform" />
                    )}
                  </div>
                ))}
              </div>
              
              {userLogs.length === 0 && (
                <div className="text-center py-24 bg-zinc-50 rounded-[40px] border-2 border-dashed border-zinc-200">
                  <Clock size={48} className="mx-auto text-zinc-300 mb-4" />
                  <p className="text-zinc-400 font-medium">No visit history yet. Scan a QR code to get started!</p>
                </div>
              )}
            </motion.div>
          )}

          {view === "admin" && isAdmin && (
            <motion.div 
              key="admin"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-8"
              id="admin-dashboard"
            >
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-4xl font-black tracking-tight">Admin Dashboard</h1>
                  <p className="text-zinc-500">Real-time facility utilization and analytics.</p>
                </div>
                <div className="flex gap-2">
                  <button 
                    onClick={fetchAIAnalytics}
                    className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-bold shadow-lg shadow-indigo-100 hover:bg-indigo-700 transition-all flex items-center gap-2"
                  >
                    Generate AI Insights
                  </button>
                  <button 
                    onClick={() => setView("home")}
                    className="px-4 py-2 bg-white border border-zinc-200 rounded-xl text-sm font-bold hover:bg-zinc-50 transition-all"
                  >
                    Home
                  </button>
                </div>
              </div>

              {dbStatus === "missing-tables" && !isDemo && (
                <div className="bg-red-50 border-2 border-red-200 p-6 rounded-[32px] space-y-4">
                  <div className="flex items-center gap-3">
                    <AlertCircle className="text-red-500" size={24} />
                    <div>
                      <h3 className="text-red-900 font-bold">Database Tables Missing</h3>
                      <p className="text-xs text-red-600">The "logs" table was not found in your Supabase project.</p>
                    </div>
                  </div>
                  <div className="bg-white p-4 rounded-2xl border border-red-100">
                    <p className="text-[11px] text-zinc-600 mb-3">Copy the SQL below and run it in your Supabase SQL Editor to fix this:</p>
                    <div className="relative group">
                      <pre className="p-3 bg-zinc-900 text-zinc-400 rounded-xl font-mono text-[9px] max-h-40 overflow-y-auto">
                        {SQL_SETUP_SCRIPT}
                      </pre>
                      <button 
                        onClick={() => navigator.clipboard.writeText(SQL_SETUP_SCRIPT)}
                        className="absolute top-2 right-2 p-1.5 bg-white/10 hover:bg-white/20 text-white text-[8px] font-bold rounded uppercase border border-white/5"
                      >
                        Copy SQL
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Stats Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                <div className="bg-white p-6 rounded-3xl border border-zinc-200 shadow-sm transition-all hover:shadow-md">
                  <div className="flex items-center gap-4 mb-2">
                    <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center">
                      <Users size={20} />
                    </div>
                    <span className="text-sm font-bold text-zinc-400 uppercase tracking-widest">Active Students</span>
                  </div>
                  <div className="text-4xl font-black">{activeLogs.length}</div>
                </div>
                <div className="bg-white p-6 rounded-3xl border border-zinc-200 shadow-sm transition-all hover:shadow-md">
                  <div className="flex items-center gap-4 mb-2">
                    <div className="w-10 h-10 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center">
                      <Clock size={20} />
                    </div>
                    <span className="text-sm font-bold text-zinc-400 uppercase tracking-widest">Log Count</span>
                  </div>
                  <div className="text-4xl font-black">{allLogs.length}</div>
                </div>
                <div className="bg-white p-6 rounded-3xl border border-zinc-200 shadow-sm transition-all hover:shadow-md">
                  <div className="flex items-center gap-4 mb-2">
                    <div className="w-10 h-10 bg-green-50 text-green-600 rounded-xl flex items-center justify-center">
                      <MapPin size={20} />
                    </div>
                    <span className="text-sm font-bold text-zinc-400 uppercase tracking-widest">Fullest Section</span>
                  </div>
                  <div className="text-2xl font-black truncate">Main Hall</div>
                </div>
              </div>

              {/* Charts and AI */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="bg-white p-8 rounded-3xl border border-zinc-200 shadow-sm">
                  <h3 className="text-xl font-bold mb-6">Recent Activity Trends</h3>
                  <div className="h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={[
                        { name: 'Mon', count: 120 },
                        { name: 'Tue', count: 150 },
                        { name: 'Wed', count: 200 },
                        { name: 'Thu', count: 180 },
                        { name: 'Fri', count: 90 },
                      ]}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="name" axisLine={false} tickLine={false} dy={10} />
                        <YAxis axisLine={false} tickLine={false} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-zinc-900 text-white p-8 rounded-3xl shadow-xl overflow-hidden relative">
                  <div className="relative z-10">
                    <div className="flex items-center gap-3 mb-6">
                      <div className="w-8 h-8 bg-indigo-500 rounded-lg flex items-center justify-center">
                        <AlertCircle size={16} />
                      </div>
                      <h3 className="text-xl font-bold">AI Usage Analytics</h3>
                    </div>

                    {analytics ? (
                      <div className="space-y-6">
                        <div>
                          <p className="text-indigo-300 text-xs font-bold uppercase tracking-widest mb-2">Summary</p>
                          <p className="text-zinc-300 leading-relaxed">{analytics.summary}</p>
                        </div>
                        <div className="p-4 bg-white/5 rounded-2xl border border-white/10">
                          <p className="text-indigo-300 text-xs font-bold uppercase tracking-widest mb-2">Demand Hotspot</p>
                          <p className="text-xl font-bold text-white">{analytics.hotspot}</p>
                        </div>
                        <div>
                          <p className="text-indigo-300 text-xs font-bold uppercase tracking-widest mb-2">Recommendations</p>
                          <ul className="space-y-2">
                            {analytics.recommendations?.map((r: string, i: number) => (
                              <li key={i} className="flex items-center gap-3 text-sm text-zinc-400">
                                <div className="w-1 h-1 bg-indigo-500 rounded-full" />
                                {r}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    ) : (
                      <div className="text-center py-12">
                        <p className="text-zinc-500">No AI data generated yet. Click the button above to analyze purposes.</p>
                      </div>
                    )}
                  </div>
                  <div className="absolute -right-20 -bottom-20 w-64 h-64 bg-indigo-600/20 rounded-full blur-3xl" />
                </div>
              </div>

              {/* Dashboard Tabs Navigation */}
              <div className="flex border-b border-zinc-200">
                <button 
                  onClick={() => setAdminTab("active")}
                  className={cn(
                    "px-6 py-4 text-sm font-bold border-b-2 transition-all",
                    adminTab === "active" ? "border-indigo-600 text-indigo-600" : "border-transparent text-zinc-400 hover:text-zinc-600"
                  )}
                >
                  Active Now ({activeLogs.length})
                </button>
                <button 
                  onClick={() => setAdminTab("history")}
                  className={cn(
                    "px-6 py-4 text-sm font-bold border-b-2 transition-all",
                    adminTab === "history" ? "border-indigo-600 text-indigo-600" : "border-transparent text-zinc-400 hover:text-zinc-600"
                  )}
                >
                  Full History
                </button>
                <button 
                  onClick={() => setAdminTab("qr")}
                  className={cn(
                    "px-6 py-4 text-sm font-bold border-b-2 transition-all",
                    adminTab === "qr" ? "border-indigo-600 text-indigo-600" : "border-transparent text-zinc-400 hover:text-zinc-600"
                  )}
                >
                  QR Station
                </button>
              </div>

              {adminTab === "qr" ? (
                <div className="bg-white p-12 rounded-3xl border border-zinc-200 text-center flex flex-col items-center">
                  <h3 className="text-2xl font-black mb-2">Library Entry Station</h3>
                  <p className="text-zinc-500 mb-8 max-w-sm">Students: Scan this code with your mobile device to check in to the Main Hall.</p>
                  <div className="p-8 bg-white rounded-3xl shadow-2xl shadow-indigo-100 border border-zinc-50 relative group">
                    <QRCodeSVG 
                      value="Main Hall" 
                      size={256}
                      level="H"
                      includeMargin={true}
                    />
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-white/90 rounded-3xl">
                      <p className="font-bold text-indigo-600 text-sm">Main Hall QR Code</p>
                    </div>
                  </div>
                  <div className="mt-8 flex items-center gap-2 text-indigo-600 font-bold bg-indigo-50 px-4 py-2 rounded-full">
                    <QrCode size={18} />
                    <span className="text-sm tracking-widest uppercase font-black">Live Scan Point</span>
                  </div>
                </div>
              ) : (
                <div className="bg-white rounded-3xl border border-zinc-200 overflow-hidden shadow-sm">
                  <div className="p-6 border-b border-zinc-100 flex items-center justify-between">
                    <h3 className="text-lg font-bold">{adminTab === "active" ? "Currently in Library" : "Recent Entry Logs"}</h3>
                    <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-1 rounded-full uppercase tracking-tighter">Live Updates</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="bg-zinc-50/50 text-xs uppercase tracking-widest text-zinc-400 border-b border-zinc-100">
                          <th className="px-6 py-4 font-bold">Student</th>
                          <th className="px-6 py-4 font-bold">Section</th>
                          <th className="px-6 py-4 font-bold">Check-in</th>
                          <th className="px-6 py-4 font-bold">Purpose</th>
                          <th className="px-6 py-4 font-bold">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {(adminTab === "active" ? activeLogs : allLogs).map(log => (
                          <tr key={log.id} className="hover:bg-zinc-50/50 transition-colors">
                            <td className="px-6 py-4">
                              <div className="font-bold text-zinc-900">{log.student_name}</div>
                              <div className="text-xs text-zinc-400 font-mono italic">ID: {log.student_id}</div>
                            </td>
                            <td className="px-6 py-4">
                              <span className="px-2 py-1 bg-zinc-100 text-zinc-700 text-xs font-bold rounded-md">
                                {log.section_id}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-sm text-zinc-500">
                              {formatDate(log.check_in_at)}
                            </td>
                            <td className="px-6 py-4 max-w-xs truncate text-sm italic text-zinc-500">
                              "{log.purpose}"
                            </td>
                            <td className="px-6 py-4">
                              {log.status === "active" ? (
                                <button 
                                  onClick={() => handleCheckOut(log.id)}
                                  className="px-3 py-1 bg-zinc-900 text-white text-xs font-bold rounded-lg hover:bg-red-600 transition-colors"
                                >
                                  Checkout
                                </button>
                              ) : (
                                <span className="text-xs font-bold text-green-600 flex items-center gap-1">
                                  <CheckCircle2 size={14} /> Completed
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}

