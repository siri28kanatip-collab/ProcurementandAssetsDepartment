import React, { useState, useEffect, useCallback } from 'react';
import { ProjectItem, AuthUser } from './types/project';
import {
  PROJECTS_COLLECTION,
  subscribeToProjects,
  fetchProjects,
  saveProject,
  removeProject,
  bulkSaveProjects,
  pushProjectsToFirebase,
} from './services/api';
import { useFirebase } from './components/FirebaseProvider';
import { LoginScreen } from './components/LoginModal';
import { SummaryReport } from './components/SummaryReport';
import { ProjectTableView } from './components/ProjectTableView';
import { ProjectFormModal } from './components/ProjectFormModal';
import { ExcelManagerModal } from './components/ExcelManagerModal';
import { ExcelManagerPage } from './components/ExcelManagerPage';
import { OfficialMemoReport } from './components/OfficialMemoReport';
import {
  Building2,
  FileSpreadsheet,
  FileText,
  PieChart,
  ListOrdered,
  LogOut,
  RefreshCw,
  Database,
  CheckCircle2,
  Cloud,
  CloudUpload,
  AlertCircle,
  X,
} from 'lucide-react';

export default function App() {
  const {
    firebaseUser,
    isAuthReady,
    isSigningIn,
    authError,
    signInWithGoogle,
    signOutGoogle,
    clearAuthError,
  } = useFirebase();

  // Current authenticated role state (from sessionStorage)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => {
    try {
      const saved = sessionStorage.getItem('mhk_auth_user');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return null;
  });

  // Active navigation view: 'summary' | 'projects' | 'excel' | 'memo'
  const [activeView, setActiveView] = useState<'summary' | 'projects' | 'excel' | 'memo'>('summary');

  // Selected fiscal year: '2570' | 'ก่อนปี 2570' | 'all'
  const [selectedFiscalYear, setSelectedFiscalYear] = useState<'2570' | 'ก่อนปี 2570' | 'all'>('2570');

  // Projects list state
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isPushingCloud, setIsPushingCloud] = useState<boolean>(false);
  const [lastSyncTime, setLastSyncTime] = useState<string>('');
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const [showFirebaseBanner, setShowFirebaseBanner] = useState<boolean>(true);

  // Modals
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectItem | null>(null);
  const [isExcelModalOpen, setIsExcelModalOpen] = useState(false);

  // Notification Toast
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);

  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  };

  const canEdit = currentUser?.role === 'officer';
  const isExecutive = currentUser?.role === 'executive';

  const hasVerifiedFirebaseAuth = Boolean(
    isAuthReady && firebaseUser && firebaseUser.emailVerified
  );

  // Load projects manually or when Firebase Auth is not yet connected
  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    else setIsSyncing(true);

    try {
      const data = await fetchProjects(hasVerifiedFirebaseAuth ? firebaseUser : null);
      setProjects(data);
      const timeStr = new Date().toLocaleTimeString('th-TH', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setLastSyncTime(timeStr);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setIsLoading(false);
      setIsSyncing(false);
    }
  }, [hasVerifiedFirebaseAuth, firebaseUser]);

  // Attach real-time Firestore onSnapshot listener ONLY when Firebase Auth is ready & verified;
  // otherwise load via server/local storage immediately so users never need Google Login on the Login screen
  useEffect(() => {
    if (!currentUser) return;

    if (hasVerifiedFirebaseAuth && firebaseUser) {
      setIsLoading(true);
      const unsubscribe = subscribeToProjects(
        firebaseUser,
        (items) => {
          setProjects(items);
          const timeStr = new Date().toLocaleTimeString('th-TH', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          setLastSyncTime(timeStr);
          setIsLoading(false);
          setIsSyncing(false);
        },
        (err) => {
          setIsLoading(false);
          setFatalError(err);
        },
        !isExecutive
      );
      return () => unsubscribe();
    }

    if (isAuthReady) {
      loadData(false);
      const interval = setInterval(() => {
        loadData(true);
      }, 15000);
      return () => clearInterval(interval);
    }
  }, [currentUser, isAuthReady, hasVerifiedFirebaseAuth, firebaseUser, isExecutive, loadData]);

  // Connect Google account for Firebase Cloud persistence inside the app
  const handleConnectFirebase = async () => {
    clearAuthError();
    const user = await signInWithGoogle();
    if (user && user.emailVerified) {
      showToast(`เชื่อมต่อ Firebase (${PROJECTS_COLLECTION}) ด้วยบัญชี ${user.email} สำเร็จ`);
    } else if (user && !user.emailVerified) {
      showToast('บัญชี Google นี้ยังไม่ได้ยืนยันอีเมล กรุณาใช้บัญชีที่ยืนยันแล้ว', 'error');
    }
  };

  // Explicitly push current local/loaded dataset into Firebase Firestore
  const handlePushToFirebase = async () => {
    if (isExecutive || !hasVerifiedFirebaseAuth || projects.length === 0) return;
    setIsPushingCloud(true);
    try {
      const updated = await pushProjectsToFirebase(projects);
      setProjects(updated);
      showToast(`บันทึกข้อมูลทั้งหมด (${updated.length} โครงการ) ลงฐานข้อมูล Firebase เรียบร้อยแล้ว`);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setIsPushingCloud(false);
    }
  };

  // Handle Logout
  const handleLogout = () => {
    sessionStorage.removeItem('mhk_auth_user');
    setCurrentUser(null);
    setProjects([]);
    setActiveView('summary');
  };

  // Handle Project Save (Create / Update)
  const handleSaveProject = async (project: ProjectItem, isNew: boolean) => {
    if (!canEdit) return;
    try {
      if (isNew) {
        setProjects((prev) => [project, ...prev]);
        showToast(
          hasVerifiedFirebaseAuth
            ? `บันทึกโครงการ "${project.name}" ลงฐานข้อมูล Firebase เรียบร้อยแล้ว`
            : `บันทึกโครงการ "${project.name}" เรียบร้อยแล้ว`
        );
      } else {
        setProjects((prev) => prev.map((p) => (p.id === project.id ? project : p)));
        showToast(
          hasVerifiedFirebaseAuth
            ? `แก้ไขข้อมูลโครงการ "${project.name}" บน Firebase เรียบร้อยแล้ว`
            : `แก้ไขข้อมูลโครงการ "${project.name}" เรียบร้อยแล้ว`
        );
      }
      await saveProject(project, isNew, editingProject);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  // Handle Project Delete
  const handleDeleteProject = async (id: string, name: string) => {
    if (!canEdit) return;
    if (window.confirm(`คุณแน่ใจหรือไม่ว่าต้องการลบโครงการ:\n"${name}"\nออกจากฐานข้อมูล?`)) {
      try {
        setProjects((prev) => prev.filter((p) => p.id !== id));
        showToast(`ลบโครงการ "${name}" เรียบร้อยแล้ว`);
        await removeProject(id);
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  // Handle Bulk Excel Import
  const handleImportComplete = async (importedProjects: ProjectItem[], mode: 'append' | 'replace') => {
    if (isExecutive || !currentUser) return;
    try {
      const updated = await bulkSaveProjects(importedProjects, mode);
      setProjects(updated);
      showToast(
        mode === 'replace'
          ? `แทนที่ฐานข้อมูลด้วยไฟล์ Excel เรียบร้อยแล้ว (${updated.length} รายการ)`
          : `นำเข้าข้อมูลต่อท้ายเรียบร้อยแล้ว (${importedProjects.length} รายการ)`
      );
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  // Ensure Executive cannot remain on restricted views
  useEffect(() => {
    if (isExecutive && (activeView === 'excel' || activeView === 'memo')) {
      setActiveView('summary');
    }
  }, [isExecutive, activeView]);

  if (fatalError) {
    throw fatalError;
  }

  // IF NOT AUTHENTICATED -> SHOW CLEAN LOGIN SCREEN (NO GOOGLE REQUIREMENT)
  if (!currentUser) {
    return (
      <LoginScreen
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          setActiveView('summary');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-800">
      {/* Toast alert */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-xl flex items-center gap-2.5 text-xs animate-bounce">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Top Header Bar */}
      <header className="bg-slate-900 text-white border-b border-slate-800 shadow-sm sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 gap-4">
            {/* Brand Zone */}
            <div className="flex items-center gap-3 shrink-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight text-white flex items-center gap-2">
                  <span>เทศบาลเมืองมหาสารคาม</span>
                  <span className="text-[11px] font-normal text-amber-300/80 bg-slate-800 px-2 py-0.5 rounded">
                    ปี ๒๕๗๐
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  ฝ่ายพัสดุและทรัพย์สิน กองคลัง
                </div>
              </div>
            </div>

            {/* Navigation Switcher */}
            <nav className="hidden md:flex items-center gap-1 bg-slate-800/80 p-1 rounded-xl border border-slate-700/60 text-xs">
              <button
                onClick={() => setActiveView('summary')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  activeView === 'summary'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
                }`}
              >
                <PieChart className="w-3.5 h-3.5" />
                <span>รายงานสรุป ๖ แหล่งเงิน</span>
              </button>

              <button
                onClick={() => setActiveView('projects')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  activeView === 'projects'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
                }`}
              >
                <ListOrdered className="w-3.5 h-3.5" />
                <span>บัญชีรายการงบลงทุน</span>
              </button>

              {!isExecutive && (
                <>
                  <button
                    onClick={() => setActiveView('excel')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                      activeView === 'excel'
                        ? 'bg-emerald-600 text-white shadow-xs font-semibold'
                        : 'text-emerald-400 hover:text-white hover:bg-slate-700/50'
                    }`}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>ระบบดาวน์โหลดและนำเข้า Excel (.xlsx)</span>
                  </button>

                  <button
                    onClick={() => setActiveView('memo')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                      activeView === 'memo'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>บันทึกข้อความราชการ</span>
                  </button>
                </>
              )}
            </nav>

            {/* Right Action & User Profile Zone */}
            <div className="flex items-center gap-3 shrink-0">
              {/* User Role Badge */}
              <div className="flex items-center gap-2">
                <div className="text-right hidden sm:block">
                  <div className="text-xs font-semibold text-white">
                    {currentUser.username}
                  </div>
                  <div className="text-[10px] text-amber-300/90 truncate max-w-[140px]">
                    {currentUser.displayName}
                  </div>
                </div>

                <div className="w-8 h-8 rounded-lg bg-indigo-900/60 border border-indigo-700/60 flex items-center justify-center text-indigo-300 text-xs font-bold">
                  {currentUser.role === 'officer' ? 'US' : currentUser.role === 'director' ? 'DIR' : 'EXE'}
                </div>

                {/* Logout Button */}
                <button
                  onClick={handleLogout}
                  className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-slate-800 rounded-lg transition cursor-pointer"
                  title="ออกจากระบบ (กลับหน้า Login)"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile Navigation bar */}
        <div className="md:hidden flex items-center justify-around border-t border-slate-800 bg-slate-900/95 py-2 px-2 text-xs">
          <button
            onClick={() => setActiveView('summary')}
            className={`flex items-center gap-1 px-2 py-1 rounded-md ${
              activeView === 'summary' ? 'bg-indigo-600 text-white' : 'text-slate-400'
            }`}
          >
            <PieChart className="w-3.5 h-3.5" />
            <span>รายงานสรุป</span>
          </button>
          <button
            onClick={() => setActiveView('projects')}
            className={`flex items-center gap-1 px-2 py-1 rounded-md ${
              activeView === 'projects' ? 'bg-indigo-600 text-white' : 'text-slate-400'
            }`}
          >
            <ListOrdered className="w-3.5 h-3.5" />
            <span>บัญชีโครงการ</span>
          </button>
          {!isExecutive && (
            <>
              <button
                onClick={() => setActiveView('excel')}
                className={`flex items-center gap-1 px-2 py-1 rounded-md ${
                  activeView === 'excel' ? 'bg-emerald-600 text-white' : 'text-emerald-400 font-medium'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>ระบบ Excel</span>
              </button>
              <button
                onClick={() => setActiveView('memo')}
                className={`flex items-center gap-1 px-2 py-1 rounded-md ${
                  activeView === 'memo' ? 'bg-indigo-600 text-white' : 'text-slate-400'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>บันทึกข้อความ</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Sub-bar: Firebase database connection & quick refresh */}
      <div className="no-print bg-white border-b border-slate-200 py-1.5 px-4 sm:px-6 lg:px-8 text-[11px] text-slate-500">
        <div className="max-w-7xl mx-auto flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Database
              className={`w-3.5 h-3.5 ${hasVerifiedFirebaseAuth ? 'text-emerald-600' : 'text-amber-600'}`}
            />
            <span className="font-medium text-slate-700">
              ฐานข้อมูล {PROJECTS_COLLECTION}:
            </span>
            {hasVerifiedFirebaseAuth ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                <span>เชื่อมต่อ Firebase Cloud แล้ว ({projects.length} โครงการ)</span>
                <span className="text-slate-400 font-normal">· {firebaseUser?.email}</span>
              </span>
            ) : (
              <span className="text-amber-700 font-medium">
                บันทึกชั่วคราวในเครื่อง ({projects.length} โครงการ · ยังไม่เชื่อมต่อ Firebase Cloud)
              </span>
            )}
            {isSyncing && (
              <span className="text-indigo-600 flex items-center gap-1 font-medium">
                <RefreshCw className="w-3 h-3 animate-spin" />
                กำลังซิงค์ข้อมูล...
              </span>
            )}
            {!isSyncing && lastSyncTime && (
              <span className="text-slate-400">· อัปเดตล่าสุด {lastSyncTime}</span>
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-slate-600">
              ผู้ใช้งาน: <strong className="text-slate-900">{currentUser.displayName}</strong>
            </span>
            {isAuthReady && (
              hasVerifiedFirebaseAuth ? (
                <>
                  {!isExecutive && (
                    <button
                      onClick={handlePushToFirebase}
                      disabled={isPushingCloud || projects.length === 0}
                      className="text-emerald-700 hover:text-emerald-800 font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      title="บันทึกข้อมูลทั้งหมดในหน้านี้ขึ้นฐานข้อมูล Firebase"
                    >
                      <CloudUpload className="w-3 h-3" />
                      <span>{isPushingCloud ? 'กำลังบันทึก...' : 'อัปเดตขึ้น Firebase'}</span>
                    </button>
                  )}
                  <button
                    onClick={() => signOutGoogle()}
                    className="text-slate-400 hover:text-slate-600 transition cursor-pointer"
                    title="ตัดการเชื่อมต่อบัญชี Google"
                  >
                    ตัดการเชื่อมต่อ Google
                  </button>
                </>
              ) : (
                <button
                  onClick={handleConnectFirebase}
                  disabled={isSigningIn}
                  className="px-2.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="เชื่อมต่อบัญชี Google เพื่อจัดเก็บฐานข้อมูลบน Firebase Cloud"
                >
                  <Cloud className="w-3 h-3" />
                  <span>{isSigningIn ? 'กำลังเชื่อมต่อ...' : 'เชื่อมต่อ Firebase'}</span>
                </button>
              )
            )}
            <button
              onClick={() => loadData(false)}
              className="hover:text-indigo-600 transition flex items-center gap-1 cursor-pointer"
              title="ดึงข้อมูลล่าสุดจากฐานข้อมูล"
            >
              <RefreshCw className="w-3 h-3" />
              <span>รีเฟรช</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Container Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Optional Firebase Persistence Banner when not yet connected to Google Cloud */}
        {isAuthReady && !hasVerifiedFirebaseAuth && showFirebaseBanner && !isExecutive && (
          <div className="no-print bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-amber-100 text-amber-700 shrink-0">
                <Cloud className="w-5 h-5" />
              </div>
              <div className="text-xs">
                <p className="font-bold text-amber-950">
                  เชื่อมต่อ Firebase เพื่อเก็บฐานข้อมูล {PROJECTS_COLLECTION} ไว้ถาวร
                </p>
                <p className="text-amber-800 mt-0.5">
                  เชื่อมต่อบัญชี Google เพื่อซิงค์และสำรองข้อมูลโครงการทั้งหมดลง Cloud Firestore อัตโนมัติ (ใช้งานข้ามเครื่องและไม่สูญหาย)
                </p>
                {authError && (
                  <p className="mt-1.5 text-red-700 font-medium flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{authError}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <button
                onClick={handleConnectFirebase}
                disabled={isSigningIn}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>{isSigningIn ? 'กำลังเชื่อมต่อ...' : 'เชื่อมต่อ Firebase ทันที'}</span>
              </button>
              <button
                onClick={() => setShowFirebaseBanner(false)}
                className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg transition cursor-pointer"
                title="ซ่อนแจ้งเตือน"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="min-h-[400px] flex flex-col items-center justify-center gap-3">
            <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin" />
            <p className="text-xs font-medium text-slate-600">
              กำลังเชื่อมต่อฐานข้อมูล ({PROJECTS_COLLECTION})...
            </p>
          </div>
        ) : (
          <>
            {/* View 1: Summary Report */}
            {activeView === 'summary' && (
              <SummaryReport
                projects={projects}
                selectedFiscalYear={selectedFiscalYear}
                onSelectFiscalYear={(fy) => setSelectedFiscalYear(fy)}
                onFilterBySource={() => {
                  setActiveView('projects');
                }}
                showExcelExport={!isExecutive}
              />
            )}

            {/* View 2: Project Table View */}
            {activeView === 'projects' && (
              <ProjectTableView
                projects={projects}
                currentUser={currentUser}
                selectedFiscalYear={selectedFiscalYear}
                onSelectFiscalYear={(fy) => setSelectedFiscalYear(fy)}
                onAddNewProject={() => {
                  if (!canEdit) return;
                  setEditingProject(null);
                  setIsFormModalOpen(true);
                }}
                onEditProject={(p) => {
                  setEditingProject(p);
                  setIsFormModalOpen(true);
                }}
                onDeleteProject={handleDeleteProject}
                onOpenExcelModal={() => setActiveView('excel')}
              />
            )}

            {/* View 3: Dedicated Excel Manager Page */}
            {!isExecutive && activeView === 'excel' && (
              <ExcelManagerPage
                projects={projects}
                onImportComplete={handleImportComplete}
                onNavigateToProjects={() => setActiveView('projects')}
              />
            )}

            {/* View 4: Official Memorandum Report */}
            {!isExecutive && activeView === 'memo' && (
              <OfficialMemoReport
                projects={projects}
                selectedFiscalYear={selectedFiscalYear}
                onBack={() => setActiveView('projects')}
              />
            )}
          </>
        )}
      </main>

      {/* Project Form Modal (Daily entry / edit) */}
      <ProjectFormModal
        isOpen={isFormModalOpen}
        onClose={() => {
          setIsFormModalOpen(false);
          setEditingProject(null);
        }}
        onSave={handleSaveProject}
        initialProject={editingProject}
        currentUser={currentUser}
      />

      {/* Excel Import / Export Modal */}
      {!isExecutive && (
        <ExcelManagerModal
          isOpen={isExcelModalOpen}
          onClose={() => setIsExcelModalOpen(false)}
          projects={projects}
          onImportComplete={handleImportComplete}
          selectedFiscalYear={selectedFiscalYear}
        />
      )}

      {/* Footer */}
      <footer className="no-print bg-white border-t border-slate-200 py-4 px-4 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto">
          © ๒๕๗๐ ฝ่ายพัสดุและทรัพย์สิน กองคลัง เทศบาลเมืองมหาสารคาม จังหวัดมหาสารคาม
        </div>
      </footer>
    </div>
  );
}
