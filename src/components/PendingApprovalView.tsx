import { useEffect, useState, type FormEvent } from 'react';
import { Clock, LogOut, Send, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { listRoleRequests, submitRoleRequest } from '../services';
import { REQUESTABLE_ROLES, type RoleRequest, type UserRole } from '../types';

export function PendingApprovalView() {
  const {
    currentUser,
    userProfile,
    privateInfo,
    refreshProfile,
    signInAsDemoRole,
    signOutUser,
  } = useAuth();
  const [requests, setRequests] = useState<RoleRequest[]>([]);
  const [loadingReqs, setLoadingReqs] = useState(true);
  const [requestedRole, setRequestedRole] = useState<Exclude<UserRole, 'System Administrator'>>(
    'Survey and GIS Officer',
  );
  const [district, setDistrict] = useState(userProfile?.assignedDistrict || 'Bengaluru Urban');
  const [justification, setJustification] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    setLoadingReqs(true);
    listRoleRequests(currentUser.uid, false)
      .then((rows) => {
        if (active) setRequests(rows);
      })
      .catch((err) => {
        if (active) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load your role requests.',
          });
        }
      })
      .finally(() => {
        if (active) setLoadingReqs(false);
      });
    return () => {
      active = false;
    };
  }, [currentUser]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!currentUser || !userProfile) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await submitRoleRequest(
        currentUser.uid,
        userProfile.displayName,
        requestedRole,
        district,
        justification,
      );
      const updated = await listRoleRequests(currentUser.uid, false);
      setRequests(updated);
      setJustification('');
      setFeedback({
        type: 'success',
        text: 'Role assignment request submitted for System Administrator approval.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to submit role request.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const isSuspended = userProfile?.status === 'suspended';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-6">
        <span className="font-display text-lg font-bold text-slate-900 whitespace-nowrap shrink-0">
          BhoomiSetu
        </span>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void signInAsDemoRole('System Administrator')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Switch to Demo Admin to Approve</span>
          </button>
          <button
            type="button"
            onClick={() => void refreshProfile()}
            className="px-3 py-1.5 text-sm font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Refresh Status
          </button>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <main className="max-w-4xl w-full mx-auto px-6 py-10 space-y-6">
        <div className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-start gap-3">
            {isSuspended ? (
              <ShieldAlert className="w-5 h-5 text-rose-700 mt-0.5 shrink-0" />
            ) : (
              <Clock className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
            )}
            <div className="space-y-1">
              <h1 className="font-display text-xl font-semibold text-slate-900">
                {isSuspended ? 'Account Access Suspended' : 'Officer Account Pending Role Activation'}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {isSuspended
                  ? 'Your officer profile is currently suspended. Contact a System Administrator to restore access.'
                  : 'New accounts start in pending review with default read-only classification until a System Administrator approves your functional officer role and district jurisdiction.'}
              </p>
              <div className="pt-2 text-xs text-slate-500 flex flex-wrap items-center gap-2">
                <span>Account: {userProfile?.displayName}</span>
                <span aria-hidden="true">·</span>
                <span>Email: {privateInfo?.email}</span>
                <span aria-hidden="true">·</span>
                <span>Account Status: {userProfile?.status}</span>
                <span aria-hidden="true">·</span>
                <span>Approval: {userProfile?.roleApprovalStatus || 'pending'}</span>
              </div>
            </div>
          </div>
        </div>

        {!isSuspended && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-4"
            >
              <h2 className="font-display text-base font-semibold text-slate-900">
                Request Operational Role Assignment
              </h2>

              {feedback && (
                <div
                  className={`p-3 rounded-md text-sm border ${
                    feedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <div>
                <label htmlFor="req-role" className="block text-xs font-medium text-slate-700 mb-1">
                  Requested Functional Role
                </label>
                <select
                  id="req-role"
                  value={requestedRole}
                  onChange={(e) =>
                    setRequestedRole(e.target.value as Exclude<UserRole, 'System Administrator'>)
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  {REQUESTABLE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="req-district" className="block text-xs font-medium text-slate-700 mb-1">
                  Assigned Karnataka District
                </label>
                <input
                  id="req-district"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <div>
                <label htmlFor="req-just" className="block text-xs font-medium text-slate-700 mb-1">
                  Department &amp; Corridor Justification
                </label>
                <textarea
                  id="req-just"
                  required
                  minLength={5}
                  maxLength={500}
                  rows={3}
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                  placeholder="Specify your engineering division, highway corridor, or academic evaluation role."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md transition-colors"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'Submitting...' : 'Submit Role Request'}</span>
              </button>
            </form>

            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6">
              <h2 className="font-display text-base font-semibold text-slate-900 mb-4">
                Your Submitted Requests
              </h2>
              {loadingReqs ? (
                <div className="space-y-3">
                  <div className="h-12 bg-slate-100 rounded animate-pulse" />
                  <div className="h-12 bg-slate-100 rounded animate-pulse" />
                </div>
              ) : requests.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No role requests submitted yet. Complete the form to request activation.
                </p>
              ) : (
                <div className="divide-y divide-slate-200">
                  {requests.map((req) => (
                    <div key={req.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900">{req.requestedRole}</span>
                        <span
                          className={`text-xs font-medium capitalize ${
                            req.status === 'approved'
                              ? 'text-emerald-700'
                              : req.status === 'rejected'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{req.district}</p>
                      <p className="text-xs text-slate-500">{req.justification}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
