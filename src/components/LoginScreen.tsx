import { useState, type FormEvent } from 'react';
import { ArrowRight, Layers, MapPin, ShieldCheck, UserPlus } from 'lucide-react';
import { KARNATAKA_DISTRICTS } from '../data/karnatakaCatalog';
import { useAuth } from '../context/AuthContext';
import { REQUESTABLE_ROLES, ROLE_SUMMARIES, USER_ROLES, type UserRole } from '../types';
import { DemoDataBadge } from './DemoDataBadge';

export function LoginScreen() {
  const { signInAsDemoRole, signInWithEmail, registerDemoOfficer, signingIn, error } = useAuth();
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [selectedRole, setSelectedRole] = useState<UserRole>('System Administrator');
  const [emailInput, setEmailInput] = useState('admin.demo@bhoomisetu.local');

  // Registration form state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDesignation, setRegDesignation] = useState('');
  const [regDistrict, setRegDistrict] = useState('Mandya');
  const [regRole, setRegRole] = useState<Exclude<UserRole, 'System Administrator'>>(
    'Survey and GIS Officer',
  );
  const [regJustification, setRegJustification] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleDemoEmailLogin(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    await signInWithEmail(emailInput);
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    try {
      await registerDemoOfficer({
        displayName: regName,
        email: regEmail,
        designation: regDesignation,
        assignedDistrict: regDistrict,
        requestedRole: regRole,
        justification: regJustification,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to register demo officer.');
    }
  }

  const combinedError = localError || error;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="bg-white border-b border-slate-200 px-6 lg:px-10 py-4 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            BhoomiSetu
          </span>
          <DemoDataBadge label="FRONTEND DEMO MODE" compact />
        </div>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a href="#roles" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Access Roles
          </a>
          <a href="#safeguards" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Governance Rules
          </a>
        </nav>
        <button
          type="button"
          onClick={() => void signInAsDemoRole(selectedRole)}
          disabled={signingIn}
          className="px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          {signingIn ? 'Signing in...' : 'Quick Demo Sign In'}
        </button>
      </header>

      <main className="max-w-6xl w-full mx-auto px-6 py-10 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <section className="lg:col-span-6 space-y-6">
          <p className="text-xs font-medium text-emerald-800 tracking-wide">
            Academic Civil Engineering Platform · Karnataka State Highway &amp; Road Corridors
          </p>
          <h1 className="font-display text-3xl lg:text-4xl font-bold text-slate-900 tracking-tight leading-tight max-w-2xl">
            AI-Powered GIS-Based Land Acquisition Planning, Risk Assessment and Delay Prediction System
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
            A role-governed workspace for planning new road alignments and highway widening corridors across
            Karnataka districts, verifying survey parcels, tracking statutory acquisition stages, and inspecting
            modular ML, GIS, and AI interfaces.
          </p>

          {combinedError && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
              {combinedError}
            </div>
          )}

          {/* Local Demo Authentication & Registration Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('login');
                    setLocalError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    authTab === 'login'
                      ? 'bg-emerald-800 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Officer Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setLocalError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    authTab === 'register'
                      ? 'bg-emerald-800 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Register Officer
                </button>
              </div>
              <span className="text-[11px] font-mono text-slate-500">No Backend Required</span>
            </div>

            {authTab === 'login' ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="demo-role-select" className="block text-xs font-medium text-slate-700">
                    One-Click Demo Persona (Instant Role Workspace)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <select
                      id="demo-role-select"
                      value={selectedRole}
                      onChange={(e) => setSelectedRole(e.target.value as UserRole)}
                      className="flex-1 min-w-[220px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    >
                      {USER_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void signInAsDemoRole(selectedRole)}
                      disabled={signingIn}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>{signingIn ? 'Entering...' : 'Enter Demo Workspace'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <form onSubmit={(e) => void handleDemoEmailLogin(e)} className="pt-3 border-t border-slate-100 space-y-2">
                  <label htmlFor="demo-email-login" className="block text-xs font-medium text-slate-700">
                    Or Sign In by Demo Officer Email
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      id="demo-email-login"
                      type="email"
                      required
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="admin.demo@bhoomisetu.local"
                      className="flex-1 min-w-[220px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                    <button
                      type="submit"
                      disabled={signingIn}
                      className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                    >
                      Sign In with Email
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Demo emails: <span className="font-mono">admin.demo@bhoomisetu.local</span>,{' '}
                    <span className="font-mono">planner.demo@bhoomisetu.local</span>,{' '}
                    <span className="font-mono">gis.demo@bhoomisetu.local</span>,{' '}
                    <span className="font-mono">ai.demo@bhoomisetu.local</span>
                  </p>
                </form>
              </div>
            ) : (
              <form onSubmit={(e) => void handleRegister(e)} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g. Siddharth Hegde"
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Officer Email</label>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="officer@bhoomisetu.local"
                      className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Designation</label>
                    <input
                      type="text"
                      required
                      value={regDesignation}
                      onChange={(e) => setRegDesignation(e.target.value)}
                      placeholder="Assistant Engineer"
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">District</label>
                    <select
                      value={regDistrict}
                      onChange={(e) => setRegDistrict(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
                    >
                      {KARNATAKA_DISTRICTS.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Requested Role</label>
                    <select
                      value={regRole}
                      onChange={(e) =>
                        setRegRole(e.target.value as Exclude<UserRole, 'System Administrator'>)
                      }
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md"
                    >
                      {REQUESTABLE_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Justification</label>
                    <textarea
                      rows={2}
                      required
                      minLength={5}
                      value={regJustification}
                      onChange={(e) => setRegJustification(e.target.value)}
                      placeholder="Describe your corridor division or module development scope..."
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={signingIn}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{signingIn ? 'Registering...' : 'Register Local Demo Officer'}</span>
                </button>
                <p className="text-[11px] text-slate-500">
                  New registrations start in pending review; sign in as System Administrator to approve them.
                </p>
              </form>
            )}
          </div>

          <div id="safeguards" className="pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-1">
                <MapPin className="w-4 h-4 text-emerald-800 shrink-0" />
                <span>GIS Boundary Discipline</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Spatial intersections are flagged strictly as survey candidates until verified on record.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-1">
                <ShieldCheck className="w-4 h-4 text-emerald-800 shrink-0" />
                <span>8-Role RBAC Isolation</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Frontend RBAC permissions, district scoping, and immutable audit logs run locally in demo mode.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-1">
                <Layers className="w-4 h-4 text-emerald-800 shrink-0" />
                <span>Synthetic Demo Data</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                All corridors, ML predictions, and AI outputs are explicitly badged DEMO DATA.
              </p>
            </div>
          </div>
        </section>

        <aside id="roles" className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-1">
            Government-Style 8-Role Access Control Architecture
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            Select any role on the left to preview its dedicated workspace, or click any role card below to jump straight in.
          </p>
          <div className="divide-y divide-slate-200">
            {USER_ROLES.map((role) => (
              <div
                key={role}
                className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-medium text-slate-900">{role}</div>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{ROLE_SUMMARIES[role]}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void signInAsDemoRole(role)}
                  className="px-2.5 py-1 text-[11px] font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 rounded shrink-0 mt-0.5"
                >
                  Launch
                </button>
              </div>
            ))}
          </div>
        </aside>
      </main>

      <footer className="bg-white border-t border-slate-200 px-6 lg:px-10 py-4 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-4">
        <span>BhoomiSetu · Karnataka Road &amp; Highway Land Acquisition Planning System (Frontend Only)</span>
        <span>Demo Mode · Modular ML Prediction, GIS &amp; AI Integration Ready</span>
      </footer>
    </div>
  );
}
