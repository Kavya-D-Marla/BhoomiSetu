/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AlertTriangle, LogOut, RotateCcw } from 'lucide-react';
import { DashboardShell } from './components/DashboardShell';
import { LoginScreen } from './components/LoginScreen';
import { PendingApprovalView } from './components/PendingApprovalView';
import { useAuth } from './context/AuthContext';

export default function App() {
  const { authReady, currentUser, userProfile, loading, error, refreshProfile, signOutUser } = useAuth();

  if (!authReady || loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg px-6 py-5 text-center space-y-2 max-w-sm w-full">
          <div className="font-display text-sm font-semibold text-slate-900">
            BhoomiSetu
          </div>
          <div className="text-xs text-slate-500">Initializing local demo session &amp; officer role profile...</div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <LoginScreen />;
  }

  if (!userProfile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-lg w-full space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h1 className="font-display text-lg font-semibold text-slate-900">
                Officer Profile Unavailable
              </h1>
              <p className="text-sm text-slate-600">
                Unable to load the selected demo officer profile from local storage.
              </p>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800 break-words">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Retry Profile Load</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-100 rounded-md"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (userProfile.status !== 'active') {
    return <PendingApprovalView />;
  }

  return <DashboardShell />;
}
