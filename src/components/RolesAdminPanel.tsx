import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Database, KeyRound, Save, ShieldCheck, Sliders, X } from 'lucide-react';
import {
  PERMISSION_ACTIONS,
  RBAC_MODULES,
  REQUESTABLE_ROLES,
  USER_ROLES,
  sanitizeRoleMatrixForRole,
  type AcquisitionProject,
  type KarnatakaDistrictInfo,
  type OfficerDirectoryEntry,
  type PermissionAction,
  type RbacModule,
  type RoleApprovalStatus,
  type RolePermissionMatrix,
  type RolePermissionRecord,
  type RoleRequest,
  type UserRole,
  type UserStatus,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  adminUpdateOfficerAccess,
  getDemoSeedStatus,
  gisService,
  listOfficers,
  listRolePermissions,
  listRoleRequests,
  resetSyntheticKarnatakaDemoData,
  reviewRoleRequest,
  saveRolePermissions,
  submitRoleRequest,
  updateOwnOfficerProfile,
} from '../services';

function formatLoginDate(iso?: string): string {
  if (!iso) return 'Not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not recorded';
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function RolesAdminPanel({
  projects,
  onDemoSeeded,
}: {
  projects: AcquisitionProject[];
  onDemoSeeded: () => Promise<void>;
}) {
  const { currentUser, userProfile, privateInfo, refreshProfile } = useAuth();
  const isAdmin = userProfile?.role === 'System Administrator';

  const [officers, setOfficers] = useState<OfficerDirectoryEntry[]>([]);
  const [roleRequests, setRoleRequests] = useState<RoleRequest[]>([]);
  const [rolePermissionRows, setRolePermissionRows] = useState<RolePermissionRecord[]>([]);
  const [districts, setDistricts] = useState<KarnatakaDistrictInfo[]>([]);
  const [demoSeeded, setDemoSeeded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Selected officer editor (Admin Section A)
  const [editingOfficer, setEditingOfficer] = useState<OfficerDirectoryEntry | null>(null);
  const [editRole, setEditRole] = useState<UserRole>('Auditor / Read-Only Officer');
  const [editStatus, setEditStatus] = useState<UserStatus>('pending');
  const [editApprovalStatus, setEditApprovalStatus] = useState<RoleApprovalStatus>('pending');
  const [editPrimaryDistrict, setEditPrimaryDistrict] = useState('Bengaluru Urban');
  const [editDistricts, setEditDistricts] = useState<string[]>([]);
  const [editProjects, setEditProjects] = useState<string[]>([]);
  const [editWideAccess, setEditWideAccess] = useState(false);
  const [savingAccess, setSavingAccess] = useState(false);

  // Permission Matrix Editor (Section B)
  const [selectedMatrixRole, setSelectedMatrixRole] = useState<UserRole>('Project Planning Officer');
  const [draftMatrix, setDraftMatrix] = useState<RolePermissionMatrix | null>(null);
  const [savingMatrix, setSavingMatrix] = useState(false);

  // Own profile edit state
  const [displayName, setDisplayName] = useState(userProfile?.displayName || '');
  const [designation, setDesignation] = useState(userProfile?.designation || '');
  const [assignedDistrict, setAssignedDistrict] = useState(userProfile?.assignedDistrict || '');
  const [phone, setPhone] = useState(privateInfo?.phone || '');
  const [officeLocation, setOfficeLocation] = useState(privateInfo?.officeLocation || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Non-admin role request form
  const [reqRole, setReqRole] = useState<Exclude<UserRole, 'System Administrator'>>(
    'Project Planning Officer',
  );
  const [reqDistrict, setReqDistrict] = useState(userProfile?.assignedDistrict || 'Bengaluru Urban');
  const [reqJustification, setReqJustification] = useState('');

  const loadData = useCallback(async () => {
    if (!currentUser || !userProfile) return;
    setLoading(true);
    try {
      const [officerRows, requestRows, permRows, seededFlag, districtRows] = await Promise.all([
        listOfficers(isAdmin),
        listRoleRequests(currentUser.uid, isAdmin),
        listRolePermissions(),
        getDemoSeedStatus(),
        gisService.getKarnatakaDistricts().catch(() => []),
      ]);
      setOfficers(officerRows);
      setRoleRequests(requestRows);
      setRolePermissionRows(permRows);
      setDemoSeeded(seededFlag);
      setDistricts(districtRows);

      const selectedPerm = permRows.find((r) => r.role === selectedMatrixRole);
      if (selectedPerm) {
        setDraftMatrix(selectedPerm.permissions);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load governance records.',
      });
    } finally {
      setLoading(false);
    }
  }, [currentUser, userProfile, isAdmin, selectedMatrixRole]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const match = rolePermissionRows.find((r) => r.role === selectedMatrixRole);
    if (match) {
      setDraftMatrix(match.permissions);
    }
  }, [selectedMatrixRole, rolePermissionRows]);

  function openOfficerEditor(officer: OfficerDirectoryEntry) {
    setEditingOfficer(officer);
    setEditRole(officer.role);
    setEditStatus(officer.status);
    setEditApprovalStatus(
      officer.roleApprovalStatus || (officer.status === 'active' ? 'approved' : 'pending'),
    );
    setEditPrimaryDistrict(officer.assignedDistrict || 'Bengaluru Urban');
    setEditDistricts(
      officer.assignedDistricts && officer.assignedDistricts.length > 0
        ? officer.assignedDistricts
        : [officer.assignedDistrict || 'Bengaluru Urban'],
    );
    setEditProjects(officer.assignedProjects || []);
    setEditWideAccess(Boolean(officer.wideAccess));
  }

  function toggleDistrictSelection(distName: string) {
    setEditDistricts((prev) =>
      prev.includes(distName) ? prev.filter((d) => d !== distName) : [...prev, distName],
    );
  }

  function toggleProjectAssignment(projectId: string) {
    setEditProjects((prev) =>
      prev.includes(projectId) ? prev.filter((p) => p !== projectId) : [...prev, projectId],
    );
  }

  async function handleSaveOfficerAccess(e: FormEvent) {
    e.preventDefault();
    if (!userProfile || !editingOfficer || !isAdmin) return;
    setSavingAccess(true);
    setFeedback(null);
    try {
      await adminUpdateOfficerAccess(
        editingOfficer.uid,
        editingOfficer,
        {
          role: editRole,
          status: editStatus,
          roleApprovalStatus: editApprovalStatus,
          assignedDistrict: editPrimaryDistrict,
          assignedDistricts: editDistricts,
          assignedProjects: editProjects,
          wideAccess: editWideAccess,
        },
        userProfile,
      );
      setEditingOfficer(null);
      await loadData();
      if (editingOfficer.uid === userProfile.uid) {
        await refreshProfile();
      }
      setFeedback({
        type: 'success',
        text: `Updated role, district scope, and project assignments for ${editingOfficer.displayName}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update officer access.',
      });
    } finally {
      setSavingAccess(false);
    }
  }

  function handleTogglePermission(moduleId: RbacModule, actionId: PermissionAction) {
    if (!draftMatrix || !isAdmin) return;
    const next: RolePermissionMatrix = {
      ...draftMatrix,
      [moduleId]: {
        ...draftMatrix[moduleId],
        [actionId]: !draftMatrix[moduleId][actionId],
      },
    };
    setDraftMatrix(sanitizeRoleMatrixForRole(selectedMatrixRole, next));
  }

  async function handleSavePermissionMatrix() {
    if (!userProfile || !draftMatrix || !isAdmin) return;
    setSavingMatrix(true);
    setFeedback(null);
    try {
      const saved = await saveRolePermissions(selectedMatrixRole, draftMatrix, userProfile);
      setDraftMatrix(saved);
      await loadData();
      await refreshProfile();
      setFeedback({
        type: 'success',
        text: `Saved modular permission matrix for "${selectedMatrixRole}" and recorded audit entry.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save module permission matrix.',
      });
    } finally {
      setSavingMatrix(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!currentUser) return;
    setSavingProfile(true);
    setFeedback(null);
    try {
      await updateOwnOfficerProfile(currentUser.uid, {
        displayName,
        designation,
        assignedDistrict,
        phone,
        officeLocation,
      });
      await refreshProfile();
      await loadData();
      setFeedback({ type: 'success', text: 'Officer profile and isolated contact details saved.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save officer profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleReviewRequest(req: RoleRequest, decision: 'approved' | 'rejected') {
    if (!userProfile || !isAdmin) return;
    setFeedback(null);
    try {
      await reviewRoleRequest(req, decision, userProfile);
      await loadData();
      setFeedback({
        type: 'success',
        text: `Role request for ${req.requesterName} marked ${decision}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to process role request.',
      });
    }
  }

  async function handleSeedDemo() {
    if (!userProfile || !isAdmin) return;
    setSeeding(true);
    setFeedback(null);
    try {
      await resetSyntheticKarnatakaDemoData(userProfile);
      setDemoSeeded(true);
      await onDemoSeeded();
      await loadData();
      setFeedback({
        type: 'success',
        text: 'Reset local store to the 3 synthetic Karnataka demonstration corridors and baseline parcels.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to reset synthetic demonstration data.',
      });
    } finally {
      setSeeding(false);
    }
  }

  async function handleSubmitRoleRequest(e: FormEvent) {
    e.preventDefault();
    if (!currentUser || !userProfile) return;
    setFeedback(null);
    try {
      await submitRoleRequest(
        currentUser.uid,
        userProfile.displayName,
        reqRole,
        reqDistrict,
        reqJustification,
      );
      setReqJustification('');
      await loadData();
      setFeedback({ type: 'success', text: 'Role change request submitted to System Administrator.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit role request.',
      });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-semibold text-slate-900">
          Government RBAC, Officer Jurisdictions &amp; Permission Governance
        </h2>
        <p className="text-sm text-slate-600">
          Manage 8 functional officer roles, district &amp; project-level access boundaries, approval workflows,
          and module permission matrices.
        </p>
      </div>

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

      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Database className="w-4 h-4 text-emerald-800" />
              <span>Synthetic Academic Demonstration Dataset</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Optionally initialize 3 synthetic Karnataka road/highway projects (Mandya NH-275, Dharwad SH-28,
              Hassan NH-75) and 5 synthetic GIS candidate parcels. All records are tagged{' '}
              <span className="font-mono">isSyntheticDemo: true</span>.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedDemo()}
            className="px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:bg-slate-300 disabled:text-slate-600 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {seeding
              ? 'Resetting...'
              : demoSeeded
                ? 'Reset Synthetic Demo Data'
                : 'Initialize Synthetic Demo Data'}
          </button>
        </div>
      )}

      {/* A. Role Management Directory Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-800" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Officer Role &amp; Jurisdiction Roster
            </h3>
          </div>
          <span className="text-xs text-slate-500">
            {officers.length} officer account(s) visible in scope
          </span>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : officers.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No officer records found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4">Officer Name</th>
                  <th className="py-2.5 px-3">Email</th>
                  <th className="py-2.5 px-3">Assigned Role</th>
                  <th className="py-2.5 px-3">Assigned District(s)</th>
                  <th className="py-2.5 px-3">Assigned Projects</th>
                  <th className="py-2.5 px-3">Account Status</th>
                  <th className="py-2.5 px-3">Role Approval</th>
                  <th className="py-2.5 px-3">Last Login</th>
                  {isAdmin && <th className="py-2.5 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {officers.map((officer) => {
                  const districtList =
                    officer.assignedDistricts && officer.assignedDistricts.length > 0
                      ? officer.assignedDistricts
                      : [officer.assignedDistrict];
                  const assignedProjCount = officer.assignedProjects?.length || 0;
                  return (
                    <tr key={officer.uid} className="hover:bg-slate-50 align-top">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{officer.displayName}</div>
                        <div className="text-slate-500">{officer.designation}</div>
                      </td>
                      <td className="py-3 px-3 text-slate-600 font-mono">
                        {officer.email || 'Private PII'}
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-900">{officer.role}</td>
                      <td className="py-3 px-3 text-slate-700">
                        {officer.wideAccess ? (
                          <span className="font-medium text-emerald-800">All Karnataka (Wide Access)</span>
                        ) : (
                          <span>{districtList.join(', ')}</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-700 font-mono tabular-nums">
                        {officer.wideAccess
                          ? 'All Projects'
                          : assignedProjCount > 0
                            ? `${assignedProjCount} project(s)`
                            : 'District Scope'}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`font-medium capitalize ${
                            officer.status === 'active'
                              ? 'text-emerald-700'
                              : officer.status === 'pending'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }`}
                        >
                          {officer.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 capitalize text-slate-700">
                        {officer.roleApprovalStatus || 'pending'}
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {formatLoginDate(officer.lastLoginAt)}
                      </td>
                      {isAdmin && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openOfficerEditor(officer)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 rounded"
                          >
                            <Sliders className="w-3 h-3" />
                            <span>Configure</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Admin Officer Scope & Role Editor Drawer/Card */}
      {isAdmin && editingOfficer && (
        <form
          onSubmit={(e) => void handleSaveOfficerAccess(e)}
          className="bg-white border border-emerald-300 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Configure Role &amp; Jurisdiction Scope — {editingOfficer.displayName}
              </h3>
              <p className="text-xs text-slate-500">
                UID: <span className="font-mono">{editingOfficer.uid}</span> · Email:{' '}
                <span className="font-mono">{editingOfficer.email || 'Protected'}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingOfficer(null)}
              className="text-xs text-slate-600 hover:text-slate-900"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label htmlFor="edit-role" className="block text-xs font-medium text-slate-700 mb-1">
                Assigned Role
              </label>
              <select
                id="edit-role"
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
              >
                {USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="edit-status" className="block text-xs font-medium text-slate-700 mb-1">
                Account Status
              </label>
              <select
                id="edit-status"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as UserStatus)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
              >
                <option value="active">active</option>
                <option value="pending">pending</option>
                <option value="suspended">suspended</option>
              </select>
            </div>

            <div>
              <label htmlFor="edit-appr" className="block text-xs font-medium text-slate-700 mb-1">
                Role Approval Status
              </label>
              <select
                id="edit-appr"
                value={editApprovalStatus}
                onChange={(e) => setEditApprovalStatus(e.target.value as RoleApprovalStatus)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
              >
                <option value="approved">approved</option>
                <option value="pending">pending</option>
                <option value="rejected">rejected</option>
              </select>
            </div>

            <div>
              <label htmlFor="edit-primary-dist" className="block text-xs font-medium text-slate-700 mb-1">
                Primary District
              </label>
              <select
                id="edit-primary-dist"
                value={editPrimaryDistrict}
                onChange={(e) => {
                  const val = e.target.value;
                  setEditPrimaryDistrict(val);
                  if (!editDistricts.includes(val)) {
                    setEditDistricts((prev) => [val, ...prev]);
                  }
                }}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
              >
                {(districts.length > 0
                  ? districts.map((d) => d.name)
                  : ['Bengaluru Urban', 'Mandya', 'Dharwad', 'Hassan', 'Mysuru', 'Belagavi']
                ).map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              id="edit-wide-access"
              type="checkbox"
              checked={editRole === 'System Administrator' || editWideAccess}
              disabled={editRole === 'System Administrator'}
              onChange={(e) => setEditWideAccess(e.target.checked)}
              className="rounded border-slate-300 text-emerald-800"
            />
            <label htmlFor="edit-wide-access" className="text-xs font-medium text-slate-800">
              Grant State-Wide Karnataka Access (bypass single-district isolation; mandatory for System Administrator)
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-slate-200 rounded-md p-3">
              <div className="text-xs font-medium text-slate-700 mb-2">
                Assigned Karnataka Districts ({editDistricts.length} selected)
              </div>
              <div className="max-h-36 overflow-y-auto grid grid-cols-2 gap-1.5 text-xs">
                {(districts.length > 0
                  ? districts.map((d) => d.name)
                  : ['Bengaluru Urban', 'Bengaluru Rural', 'Mandya', 'Mysuru', 'Dharwad', 'Hassan', 'Belagavi']
                ).map((distName) => (
                  <label key={distName} className="inline-flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={editDistricts.includes(distName)}
                      onChange={() => toggleDistrictSelection(distName)}
                      className="rounded border-slate-300 text-emerald-800"
                    />
                    <span className="truncate">{distName}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="border border-slate-200 rounded-md p-3">
              <div className="text-xs font-medium text-slate-700 mb-2">
                Explicitly Assigned Corridor Projects ({editProjects.length} selected)
              </div>
              {projects.length === 0 ? (
                <p className="text-xs text-slate-500">No corridor projects created yet.</p>
              ) : (
                <div className="max-h-36 overflow-y-auto space-y-1.5 text-xs">
                  {projects.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-slate-700">
                      <input
                        type="checkbox"
                        checked={editProjects.includes(p.id)}
                        onChange={() => toggleProjectAssignment(p.id)}
                        className="rounded border-slate-300 text-emerald-800"
                      />
                      <span className="font-mono text-slate-900">{p.projectCode}</span>
                      <span className="truncate text-slate-600">
                        {p.primaryDistrict} — {p.title}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setEditingOfficer(null)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingAccess}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingAccess ? 'Saving...' : 'Save Role & Jurisdiction Scope'}</span>
            </button>
          </div>
        </form>
      )}

      {/* B. Granular Module Permission Matrix Editor */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-emerald-800" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Granular Role &amp; Module Permission Matrix
              </h3>
              <p className="text-xs text-slate-500">
                Configure Create, Read, Update, Delete, Verify, Approve, Reject, Export &amp; Send Comms per
                module. Immutable safeguards block Auditor edits and AI Analyst legal/finance writes.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Select Role Permission Matrix"
              value={selectedMatrixRole}
              onChange={(e) => setSelectedMatrixRole(e.target.value as UserRole)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md"
            >
              {USER_ROLES.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
            {isAdmin && (
              <button
                type="button"
                disabled={savingMatrix || !draftMatrix}
                onClick={() => void handleSavePermissionMatrix()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingMatrix ? 'Saving Matrix...' : 'Save Role Permissions'}</span>
              </button>
            )}
          </div>
        </div>

        {draftMatrix && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4">System Module</th>
                  {PERMISSION_ACTIONS.map((act) => (
                    <th key={act.id} className="py-2.5 px-2.5 text-center whitespace-nowrap">
                      {act.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {RBAC_MODULES.map((mod) => (
                  <tr key={mod.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{mod.label}</div>
                      <div className="text-slate-500">{mod.description}</div>
                    </td>
                    {PERMISSION_ACTIONS.map((act) => {
                      const checked = Boolean(draftMatrix[mod.id]?.[act.id]);
                      const isLockedInvariant =
                        selectedMatrixRole === 'Auditor / Read-Only Officer' &&
                        act.id !== 'read' &&
                        act.id !== 'export' ||
                        (selectedMatrixRole === 'AI and Data Analyst' &&
                          ['legal', 'compensation', 'acquisition', 'documents', 'parcels', 'projects'].includes(
                            mod.id,
                          ) &&
                          act.id !== 'read' &&
                          act.id !== 'export') ||
                        (mod.id === 'audit_reports' && (act.id === 'update' || act.id === 'delete'));

                      return (
                        <td key={act.id} className="py-2.5 px-2.5 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${selectedMatrixRole} ${mod.label} ${act.label}`}
                            checked={checked}
                            disabled={!isAdmin || isLockedInvariant}
                            onChange={() => handleTogglePermission(mod.id, act.id)}
                            className="rounded border-slate-300 text-emerald-800 disabled:opacity-50"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Own Profile + PII Editor */}
        <form
          onSubmit={(e) => void handleSaveProfile(e)}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Your Officer Profile &amp; Private Contact
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Email, phone, and office details are stored locally in the demo officer directory.
            </p>
          </div>

          <div>
            <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700 mb-1">
              Display Name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              minLength={2}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label htmlFor="prof-desig" className="block text-xs font-medium text-slate-700 mb-1">
              Designation
            </label>
            <input
              id="prof-desig"
              type="text"
              required
              minLength={2}
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label htmlFor="prof-dist" className="block text-xs font-medium text-slate-700 mb-1">
              Assigned District
            </label>
            <input
              id="prof-dist"
              type="text"
              required
              minLength={2}
              value={assignedDistrict}
              onChange={(e) => setAssignedDistrict(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label htmlFor="prof-email" className="block text-xs font-medium text-slate-700 mb-1">
              Verified Email (Read-only)
            </label>
            <input
              id="prof-email"
              type="text"
              disabled
              value={privateInfo?.email || ''}
              className="w-full px-3 py-2 text-sm bg-slate-100 text-slate-600 border border-slate-200 rounded-md"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="prof-phone" className="block text-xs font-medium text-slate-700 mb-1">
                Official Phone (Private)
              </label>
              <input
                id="prof-phone"
                type="text"
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="prof-office" className="block text-xs font-medium text-slate-700 mb-1">
                Office Location (Private)
              </label>
              <input
                id="prof-office"
                type="text"
                maxLength={160}
                value={officeLocation}
                onChange={(e) => setOfficeLocation(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md"
          >
            <Save className="w-4 h-4" />
            <span>{savingProfile ? 'Saving...' : 'Save Officer Profile'}</span>
          </button>
        </form>

        {/* E. Approval Workflow Queue / Role Request Submission */}
        <div className="lg:col-span-7 space-y-6">
          {isAdmin ? (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Incoming Role Approval Queue
                </h3>
                <span className="text-xs text-slate-500">Self-approval blocked</span>
              </div>
              {roleRequests.length === 0 ? (
                <div className="p-5 text-sm text-slate-500">No role requests queued.</div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {roleRequests.map((req) => {
                    const isSelfRequest = req.uid === userProfile?.uid;
                    return (
                      <div key={req.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                        <div className="space-y-0.5">
                          <div className="text-sm font-medium text-slate-900">
                            {req.requesterName} → {req.requestedRole}
                          </div>
                          <div className="text-xs text-slate-500">
                            {req.district} · Status: {req.status}
                          </div>
                          <div className="text-xs text-slate-600">{req.justification}</div>
                          {isSelfRequest && req.status === 'pending' && (
                            <div className="text-xs text-rose-700 font-medium">
                              Self-approval policy: another System Administrator must review this request.
                            </div>
                          )}
                        </div>

                        {req.status === 'pending' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isSelfRequest}
                              onClick={() => void handleReviewRequest(req, 'approved')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-40 rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              disabled={isSelfRequest}
                              onClick={() => void handleReviewRequest(req, 'rejected')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50 disabled:opacity-40 rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ) : (
            <form
              onSubmit={(e) => void handleSubmitRoleRequest(e)}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
            >
              <h3 className="font-display text-base font-semibold text-slate-900">
                Request Role or District Reassignment
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  aria-label="Requested Role"
                  value={reqRole}
                  onChange={(e) =>
                    setReqRole(e.target.value as Exclude<UserRole, 'System Administrator'>)
                  }
                  className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  {REQUESTABLE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={reqDistrict}
                  onChange={(e) => setReqDistrict(e.target.value)}
                  placeholder="Target District"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <textarea
                required
                minLength={5}
                maxLength={500}
                rows={2}
                value={reqJustification}
                onChange={(e) => setReqJustification(e.target.value)}
                placeholder="Reason for role or jurisdiction change..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
              >
                Submit Role Request
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
