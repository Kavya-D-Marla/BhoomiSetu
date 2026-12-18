import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Compass,
  Cpu,
  FileText,
  FolderKanban,
  Gavel,
  GitBranch,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AiModule } from '../modules/ai';
import { GisModule, type GisTab } from '../modules/gis';
import { MlPredictionModule } from '../modules/ml-prediction';
import { gisService, listProjectParcels, listProjects } from '../services';
import {
  ROLE_SUMMARIES,
  STAGE_LABELS,
  type KarnatakaDistrictInfo,
  type Parcel,
  type Project,
  type RbacModule,
  type UserRole,
} from '../types';
import { AcquisitionPanel } from './AcquisitionPanel';
import { ArchitectureAuditPanel } from './ArchitectureAuditPanel';
import { CompensationPanel } from './CompensationPanel';
import { DemoDataBadge } from './DemoDataBadge';
import { DocumentsPanel } from './DocumentsPanel';
import { KarnatakaMap } from './KarnatakaMap';
import { LegalPanel } from './LegalPanel';
import { ParcelsPanel } from './ParcelsPanel';
import { ProjectDetailsPanel } from './ProjectDetailsPanel';
import { ProjectsPanel } from './ProjectsPanel';
import { ReportsAnalyticsPanel } from './ReportsAnalyticsPanel';
import { RiskAnalysisPanel } from './RiskAnalysisPanel';
import { RolesAdminPanel } from './RolesAdminPanel';

type NavSection =
  | 'overview'
  | 'projects'
  | 'project_details'
  | 'gis'
  | 'parcels'
  | 'documents'
  | 'acquisition'
  | 'legal'
  | 'compensation'
  | 'ml_prediction'
  | 'ai_assistant'
  | 'risk_analysis'
  | 'reports'
  | 'roles'
  | 'architecture';

interface NavConfigItem {
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
  module?: RbacModule;
}

const ROLE_PRIMARY_ACTION: Record<
  UserRole,
  { nav: NavSection; ctaLabel: string; focusHeading: string }
> = {
  'System Administrator': {
    nav: 'roles',
    ctaLabel: 'Open Role & Permission Governance',
    focusHeading: 'System Governance, Approvals & Department-Wide Oversight',
  },
  'Project Planning Officer': {
    nav: 'projects',
    ctaLabel: 'Plan Corridors & Alignments',
    focusHeading: 'Road Alignment Planning & Right-of-Way Configuration',
  },
  'Survey and GIS Officer': {
    nav: 'gis',
    ctaLabel: 'Open GIS & Survey Workspace',
    focusHeading: 'Field Measurement Verification & Boundary Mismatch Review',
  },
  'Land Acquisition Officer': {
    nav: 'acquisition',
    ctaLabel: 'Manage Acquisition & Objections',
    focusHeading: 'Acquisition Stages, Landowner Objections & Official Notices',
  },
  'Legal Officer': {
    nav: 'legal',
    ctaLabel: 'Review Legal Cases & Clearances',
    focusHeading: 'Litigation Tracking, Stay Orders & Legal Clearance Decisions',
  },
  'Compensation and Finance Officer': {
    nav: 'compensation',
    ctaLabel: 'Manage Awards & Disbursements',
    focusHeading: 'Compensation Assessment, Payment Approvals & Financial Reports',
  },
  'AI and Data Analyst': {
    nav: 'ml_prediction',
    ctaLabel: 'Open ML Prediction Workbench',
    focusHeading: 'ML Delay Modeling, Risk Analysis & AI Document Intelligence',
  },
  'Auditor / Read-Only Officer': {
    nav: 'architecture',
    ctaLabel: 'Inspect System Audit Logs',
    focusHeading: 'Read-Only Compliance Audit, Progress & Authorized Reports',
  },
};

export function DashboardShell() {
  const { currentUser, userProfile, can, signOutUser } = useAuth();
  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [activeGisTab, setActiveGisTab] = useState<GisTab>('corridor');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [districts, setDistricts] = useState<KarnatakaDistrictInfo[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [parcels, setParcels] = useState<Parcel[]>([]);

  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingParcels, setLoadingParcels] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = userProfile?.role === 'System Administrator';

  const loadProjectsAndDistricts = useCallback(async () => {
    if (!currentUser || !userProfile) return;
    setLoadingProjects(true);
    setError(null);
    try {
      const [projRows, distRows] = await Promise.all([
        listProjects(userProfile),
        gisService.getKarnatakaDistricts(),
      ]);
      setProjects(projRows);
      setDistricts(distRows);
      if (projRows.length > 0 && !projRows.some((p) => p.id === selectedProjectId)) {
        setSelectedProjectId(projRows[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard projects.');
    } finally {
      setLoadingProjects(false);
    }
  }, [currentUser, userProfile, selectedProjectId]);

  const loadParcels = useCallback(async (projectId: string | null) => {
    if (!projectId) {
      setParcels([]);
      return;
    }
    setLoadingParcels(true);
    try {
      const rows = await listProjectParcels(projectId);
      setParcels(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load corridor parcels.');
    } finally {
      setLoadingParcels(false);
    }
  }, []);

  useEffect(() => {
    void loadProjectsAndDistricts();
  }, [loadProjectsAndDistricts]);

  useEffect(() => {
    void loadParcels(selectedProjectId);
  }, [selectedProjectId, loadParcels]);

  const totalLengthKm = projects.reduce((acc, p) => acc + p.totalLengthKm, 0);
  const highRiskCount = projects.filter(
    (p) => p.riskLevel === 'high' || p.riskLevel === 'critical',
  ).length;
  const totalAffectedSqM = parcels.reduce((acc, p) => acc + p.affectedAreaSqM, 0);
  const mismatchCount = parcels.filter((p) => p.boundaryMismatchFlag).length;
  const verifiedParcelCount = parcels.filter(
    (p) => p.intersectionStatus !== 'gis_candidate',
  ).length;

  const allNavItems: NavConfigItem[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'projects', label: 'Corridor Projects', icon: FolderKanban, module: 'projects' },
    { id: 'gis', label: 'GIS Map & Alignment', icon: Compass, module: 'parcels' },
    { id: 'parcels', label: 'GIS Parcels', icon: MapIcon, module: 'parcels' },
    { id: 'documents', label: 'Documents', icon: FileText, module: 'documents' },
    { id: 'acquisition', label: 'Acquisition & Comms', icon: GitBranch, module: 'acquisition' },
    { id: 'legal', label: 'Legal & Disputes', icon: Gavel, module: 'legal' },
    { id: 'compensation', label: 'Compensation', icon: IndianRupee, module: 'compensation' },
    { id: 'ml_prediction', label: 'ML Prediction', icon: Cpu, module: 'ai_analytics' },
    { id: 'ai_assistant', label: 'AI Intelligence', icon: Bot, module: 'ai_analytics' },
    { id: 'risk_analysis', label: 'Risk Analysis', icon: ShieldAlert, module: 'projects' },
    { id: 'reports', label: 'Reports & Analytics', icon: BarChart3, module: 'audit_reports' },
    { id: 'roles', label: 'Roles & Access', icon: Users, module: 'role_management' },
    { id: 'architecture', label: 'Audit & System', icon: Activity, module: 'audit_reports' },
  ];

  const navItems = allNavItems.filter(
    (item) => !item.module || can(item.module, 'read'),
  );

  useEffect(() => {
    if (activeNav === 'project_details') {
      if (!can('projects', 'read')) setActiveNav('overview');
      return;
    }
    const matched = allNavItems.find((i) => i.id === activeNav);
    if (matched?.module && !can(matched.module, 'read')) {
      setActiveNav('overview');
    }
  }, [activeNav, can]);

  const sectionTitle: Record<NavSection, string> = {
    overview: 'Executive Overview',
    projects: 'Corridor Projects & RoW',
    project_details: 'Project Details & Road Alignment',
    gis: 'GIS Module — Map, Corridor & Heatmap',
    parcels: 'GIS Parcel Registry & Survey',
    documents: 'Document Management',
    acquisition: 'Acquisition, Objections & Comms',
    legal: 'Legal Cases & Stay Orders',
    compensation: 'Compensation & Financial Awards',
    ml_prediction: 'ML Prediction Module — Delay & SHAP',
    ai_assistant: 'AI Module — Assistant & Document OCR',
    risk_analysis: 'Risk Analysis Dashboard',
    reports: 'Reports & Analytics',
    roles: 'Roles, Scope & Permissions',
    architecture: 'Audit Trail & Architecture',
  };

  const roleAction = userProfile
    ? ROLE_PRIMARY_ACTION[userProfile.role]
    : ROLE_PRIMARY_ACTION['Auditor / Read-Only Officer'];

  const districtDisplay =
    userProfile?.wideAccess || isAdmin
      ? 'All Karnataka Districts'
      : (userProfile?.assignedDistricts?.length
          ? userProfile.assignedDistricts.join(', ')
          : userProfile?.assignedDistrict) || 'Karnataka';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 shrink-0">
        <div className="px-5 py-4 border-b border-slate-200">
          <div className="flex items-center justify-between gap-2">
            <div className="font-display text-base font-bold text-slate-900 tracking-tight">
              BhoomiSetu
            </div>
            <DemoDataBadge label="DEMO" compact />
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Land Acquisition &amp; Risk</div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Workspace Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              activeNav === item.id || (item.id === 'projects' && activeNav === 'project_details');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-800 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2">
          <div className="text-xs font-medium text-slate-900 truncate">{userProfile?.displayName}</div>
          <div className="text-xs text-slate-600 truncate">{userProfile?.role}</div>
          <div className="text-[11px] text-slate-500 truncate">{districtDisplay}</div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-100 rounded-md transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out / Switch Role</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[80vw] bg-white border-r border-slate-200 flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display text-base font-bold text-slate-900">BhoomiSetu</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active =
                  activeNav === item.id ||
                  (item.id === 'projects' && activeNav === 'project_details');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-colors ${
                      active ? 'bg-emerald-800 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-700 border border-slate-300 rounded-md"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span>BhoomiSetu</span>
              <span className="mx-2">/</span>
              <span className="font-medium text-slate-900">{sectionTitle[activeNav]}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <DemoDataBadge label="DEMO MODE" compact />
            <span className="hidden sm:inline text-xs text-slate-600 whitespace-nowrap">
              {userProfile?.role}
            </span>
            {activeNav !== roleAction.nav && (
              <button
                type="button"
                onClick={() => setActiveNav(roleAction.nav)}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {roleAction.ctaLabel}
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
              {error}
            </div>
          )}

          {activeNav === 'overview' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 max-w-3xl">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                    <ShieldCheck className="w-4 h-4" />
                    <span>{userProfile?.role} Workspace</span>
                  </div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    {roleAction.focusHeading}
                  </h1>
                  <p className="text-sm text-slate-600">
                    {userProfile ? ROLE_SUMMARIES[userProfile.role] : ''} Scope:{' '}
                    <span className="font-medium text-slate-800">{districtDisplay}</span>.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveNav(roleAction.nav)}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md whitespace-nowrap shrink-0"
                >
                  {roleAction.ctaLabel}
                </button>
              </div>

              {/* KPI Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-5">
                  <div className="text-xs font-medium text-slate-500">Scoped Corridor Projects</div>
                  <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
                    {loadingProjects ? '—' : projects.length}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">{districtDisplay}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-5">
                  <div className="text-xs font-medium text-slate-500">Cumulative Alignment Length</div>
                  <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
                    {loadingProjects ? '—' : `${totalLengthKm.toFixed(1)} km`}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">New roads &amp; highway expansions</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-5">
                  <div className="text-xs font-medium text-slate-500">
                    {userProfile?.role === 'Survey and GIS Officer'
                      ? 'Boundary Mismatches Flagged'
                      : 'High / Critical Risk Corridors'}
                  </div>
                  <div className="font-mono text-2xl font-semibold text-amber-700 mt-1 tabular-nums">
                    {userProfile?.role === 'Survey and GIS Officer'
                      ? loadingParcels
                        ? '—'
                        : mismatchCount
                      : loadingProjects
                        ? '—'
                        : highRiskCount}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {userProfile?.role === 'Survey and GIS Officer'
                      ? `${verifiedParcelCount} of ${parcels.length} field-verified`
                      : 'Flagged for planning & legal mitigation'}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-5">
                  <div className="text-xs font-medium text-slate-500">Selected Corridor Parcels</div>
                  <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
                    {loadingParcels ? '—' : parcels.length}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    {totalAffectedSqM.toLocaleString()} sq.m affected
                  </div>
                </div>
              </div>

              <KarnatakaMap
                projects={projects}
                parcels={parcels}
                districts={districts}
                selectedProjectId={selectedProjectId}
                onSelectProject={(id) => setSelectedProjectId(id)}
              />

              {/* Active Corridor Summary */}
              <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Authorized Corridor Projects
                    </h2>
                    <p className="text-xs text-slate-500">
                      Click any corridor to focus the Karnataka GIS map and open role-authorized workflows.
                    </p>
                  </div>
                  {can('projects', 'read') && (
                    <button
                      type="button"
                      onClick={() => setActiveNav('projects')}
                      className="text-xs font-medium text-emerald-800 hover:underline whitespace-nowrap shrink-0"
                    >
                      Open Corridor Registry
                    </button>
                  )}
                </div>

                {loadingProjects ? (
                  <div className="p-5 space-y-3">
                    <div className="h-10 bg-slate-100 rounded animate-pulse" />
                    <div className="h-10 bg-slate-100 rounded animate-pulse" />
                  </div>
                ) : projects.length === 0 ? (
                  <div className="p-8 text-center space-y-3">
                    <p className="text-sm font-medium text-slate-900">
                      No corridor projects in your current scope
                    </p>
                    {can('projects', 'create') && (
                      <button
                        type="button"
                        onClick={() => setActiveNav('projects')}
                        className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
                      >
                        Create Project
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {projects.map((proj) => (
                      <div
                        key={proj.id}
                        onClick={() => setSelectedProjectId(proj.id)}
                        className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 cursor-pointer transition-colors ${
                          proj.id === selectedProjectId ? 'bg-emerald-50/50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-medium text-slate-900">
                            <span className="font-mono text-xs text-slate-500 mr-2">
                              {proj.projectCode}
                            </span>
                            {proj.title}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {proj.primaryDistrict} · {proj.highwayNumber} ·{' '}
                            {STAGE_LABELS[proj.acquisitionStage]}
                            {proj.isSyntheticDemo ? ' · Synthetic Demo' : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono text-slate-800 mr-2 tabular-nums">
                            {proj.totalLengthKm} km
                          </span>
                          {can('projects', 'read') && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedProjectId(proj.id);
                                setActiveNav('project_details');
                              }}
                              className="px-2.5 py-1 font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded whitespace-nowrap shrink-0"
                            >
                              Details &amp; GIS
                            </button>
                          )}
                          {can('parcels', 'read') && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedProjectId(proj.id);
                                setActiveNav('parcels');
                              }}
                              className="px-2.5 py-1 font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 rounded whitespace-nowrap shrink-0"
                            >
                              Inspect Parcels
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {activeNav === 'projects' && can('projects', 'read') && (
            <ProjectsPanel
              projects={projects}
              districts={districts}
              loading={loadingProjects}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              onProjectsChanged={loadProjectsAndDistricts}
              onOpenParcelsForProject={(id) => {
                setSelectedProjectId(id);
                setActiveNav('parcels');
              }}
              onOpenProjectDetails={(id) => {
                setSelectedProjectId(id);
                setActiveNav('project_details');
              }}
            />
          )}

          {activeNav === 'project_details' && can('projects', 'read') && (
            <ProjectDetailsPanel
              projects={projects}
              districts={districts}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              onBackToProjects={() => setActiveNav('projects')}
              onOpenParcels={(id) => {
                setSelectedProjectId(id);
                setActiveNav('parcels');
              }}
              onProjectsChanged={loadProjectsAndDistricts}
            />
          )}

          {activeNav === 'gis' && can('parcels', 'read') && (
            <GisModule
              projects={projects}
              districts={districts}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              parcels={parcels}
              initialTab={activeGisTab}
              onOpenProjectDetails={(id) => {
                setSelectedProjectId(id);
                setActiveNav('project_details');
              }}
              onOpenParcels={(id) => {
                setSelectedProjectId(id);
                setActiveNav('parcels');
              }}
              onProjectsChanged={loadProjectsAndDistricts}
              onParcelsSaved={(savedProjectId) => {
                const projectIdToLoad = savedProjectId || selectedProjectId;
                if (projectIdToLoad) {
                  void loadParcels(projectIdToLoad);
                }
              }}
            />
          )}

          {activeNav === 'parcels' && can('parcels', 'read') && (
            <ParcelsPanel
              projects={projects}
              districts={districts}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              parcels={parcels}
              loadingParcels={loadingParcels}
              onParcelsChanged={() => loadParcels(selectedProjectId)}
              onNavigateToGis={(tab = 'road_division') => {
                setActiveGisTab(tab);
                setActiveNav('gis');
              }}
            />
          )}

          {activeNav === 'documents' && can('documents', 'read') && (
            <DocumentsPanel
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              parcels={parcels}
            />
          )}

          {activeNav === 'acquisition' && can('acquisition', 'read') && (
            <AcquisitionPanel
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              parcels={parcels}
              onProjectsChanged={loadProjectsAndDistricts}
            />
          )}

          {activeNav === 'legal' && can('legal', 'read') && (
            <LegalPanel
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              parcels={parcels}
            />
          )}

          {activeNav === 'compensation' && can('compensation', 'read') && (
            <CompensationPanel
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              parcels={parcels}
            />
          )}

          {activeNav === 'ml_prediction' && can('ai_analytics', 'read') && (
            <MlPredictionModule
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              parcels={parcels}
            />
          )}

          {activeNav === 'ai_assistant' && can('ai_analytics', 'read') && (
            <AiModule
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              parcels={parcels}
            />
          )}

          {activeNav === 'risk_analysis' && can('projects', 'read') && (
            <RiskAnalysisPanel
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={(id) => setSelectedProjectId(id)}
              parcels={parcels}
            />
          )}

          {activeNav === 'reports' && can('audit_reports', 'read') && (
            <ReportsAnalyticsPanel projects={projects} />
          )}

          {activeNav === 'roles' && can('role_management', 'read') && (
            <RolesAdminPanel
              projects={projects}
              onDemoSeeded={loadProjectsAndDistricts}
            />
          )}

          {activeNav === 'architecture' && can('audit_reports', 'read') && (
            <ArchitectureAuditPanel />
          )}
        </main>
      </div>
    </div>
  );
}
