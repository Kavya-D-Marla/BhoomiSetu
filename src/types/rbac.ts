export type UserRole =
  | 'System Administrator'
  | 'Project Planning Officer'
  | 'Survey and GIS Officer'
  | 'Land Acquisition Officer'
  | 'Legal Officer'
  | 'Compensation and Finance Officer'
  | 'AI and Data Analyst'
  | 'Auditor / Read-Only Officer';

export const USER_ROLES: UserRole[] = [
  'System Administrator',
  'Project Planning Officer',
  'Survey and GIS Officer',
  'Land Acquisition Officer',
  'Legal Officer',
  'Compensation and Finance Officer',
  'AI and Data Analyst',
  'Auditor / Read-Only Officer',
];

export const REQUESTABLE_ROLES: Exclude<UserRole, 'System Administrator'>[] = [
  'Project Planning Officer',
  'Survey and GIS Officer',
  'Land Acquisition Officer',
  'Legal Officer',
  'Compensation and Finance Officer',
  'AI and Data Analyst',
  'Auditor / Read-Only Officer',
];

export type RbacModule =
  | 'projects'
  | 'parcels'
  | 'documents'
  | 'acquisition'
  | 'legal'
  | 'compensation'
  | 'ai_analytics'
  | 'audit_reports'
  | 'role_management';

export const RBAC_MODULES: { id: RbacModule; label: string; description: string }[] = [
  { id: 'projects', label: 'Corridor Projects & GIS Alignment', description: 'Corridor creation, alignments, RoW config & geometry' },
  { id: 'parcels', label: 'GIS Parcels & Field Survey', description: 'Parcel registry, measurements, field verification & boundary mismatches' },
  { id: 'documents', label: 'Document Management', description: 'Survey sketches, RTC/Pahani, notifications & document attachments' },
  { id: 'acquisition', label: 'Acquisition, Objections & Comms', description: 'Stages, landowner objections, notices & possession status' },
  { id: 'legal', label: 'Legal Cases & Clearances', description: 'Court disputes, stay orders, ownership conflicts & legal clearance' },
  { id: 'compensation', label: 'Compensation & Finance', description: 'Compensation assessments, payment approvals & financial disputes' },
  { id: 'ai_analytics', label: 'ML Prediction & AI Intelligence', description: 'Delay prediction, risk analysis, dataset preprocessing & AI assistant' },
  { id: 'audit_reports', label: 'Audit Logs & Reports', description: 'Append-only audit trail inspection & authorized report exports' },
  { id: 'role_management', label: 'Roles & Permission Governance', description: 'Officer accounts, role requests, districts & module permissions' },
];

export type PermissionAction =
  | 'create'
  | 'read'
  | 'update'
  | 'delete'
  | 'verify'
  | 'approve'
  | 'reject'
  | 'export'
  | 'sendNotifications';

export const PERMISSION_ACTIONS: { id: PermissionAction; label: string }[] = [
  { id: 'create', label: 'Create' },
  { id: 'read', label: 'Read' },
  { id: 'update', label: 'Update' },
  { id: 'delete', label: 'Delete' },
  { id: 'verify', label: 'Verify' },
  { id: 'approve', label: 'Approve' },
  { id: 'reject', label: 'Reject' },
  { id: 'export', label: 'Export' },
  { id: 'sendNotifications', label: 'Send Comms' },
];

export type ModulePermissionSet = Record<PermissionAction, boolean>;
export type RolePermissionMatrix = Record<RbacModule, ModulePermissionSet>;

function perm(overrides: Partial<ModulePermissionSet> = {}): ModulePermissionSet {
  return {
    create: false,
    read: false,
    update: false,
    delete: false,
    verify: false,
    approve: false,
    reject: false,
    export: false,
    sendNotifications: false,
    ...overrides,
  };
}

const ALL_PERMS: ModulePermissionSet = perm({
  create: true,
  read: true,
  update: true,
  delete: true,
  verify: true,
  approve: true,
  reject: true,
  export: true,
  sendNotifications: true,
});

export function roleToSlug(role: UserRole): string {
  switch (role) {
    case 'System Administrator':
      return 'system_administrator';
    case 'Project Planning Officer':
      return 'project_planning_officer';
    case 'Survey and GIS Officer':
      return 'survey_and_gis_officer';
    case 'Land Acquisition Officer':
      return 'land_acquisition_officer';
    case 'Legal Officer':
      return 'legal_officer';
    case 'Compensation and Finance Officer':
      return 'compensation_and_finance_officer';
    case 'AI and Data Analyst':
      return 'ai_and_data_analyst';
    case 'Auditor / Read-Only Officer':
      return 'auditor_read_only_officer';
  }
}

export function normalizeUserRole(rawRole: string | undefined | null): UserRole {
  switch (rawRole) {
    case 'Administrator':
    case 'System Administrator':
      return 'System Administrator';
    case 'Project Planning Officer':
      return 'Project Planning Officer';
    case 'Survey Officer':
    case 'Survey and GIS Officer':
      return 'Survey and GIS Officer';
    case 'Land Acquisition Officer':
      return 'Land Acquisition Officer';
    case 'Legal Officer':
      return 'Legal Officer';
    case 'Compensation and Finance Officer':
      return 'Compensation and Finance Officer';
    case 'AI and Data Analyst':
      return 'AI and Data Analyst';
    case 'Auditor / Read-Only Officer':
      return 'Auditor / Read-Only Officer';
    default:
      return 'Auditor / Read-Only Officer';
  }
}

export const ROLE_SUMMARIES: Record<UserRole, string> = {
  'System Administrator':
    'Full system governance: manage officer accounts, approve role requests, configure permissions, manage all projects, and audit system logs.',
  'Project Planning Officer':
    'Create and manage corridor projects, draw road alignments, plan highway expansions, configure RoW dimensions, and generate corridor geometries.',
  'Survey and GIS Officer':
    'Inspect affected parcels, verify boundaries and survey numbers, upload survey sketches, update verified measurements, and flag boundary mismatches.',
  'Land Acquisition Officer':
    'Manage acquisition stages, track landowner records, coordinate document verification, record objections, prepare official notices, and track possession.',
  'Legal Officer':
    'Manage legal records, register court cases and stay orders, review ownership conflicts and statutory objections, and issue legal clearance decisions.',
  'Compensation and Finance Officer':
    'Access verified parcel measurements, record compensation assessments, approve payments, track compensation disputes, and generate financial reports.',
  'AI and Data Analyst':
    'Import approved/synthetic datasets, validate & preprocess data, evaluate ML delay models, and inspect SHAP explanations without altering official legal/finance records.',
  'Auditor / Read-Only Officer':
    'Read-only oversight of assigned projects, acquisition progress, financial summaries, audit logs, and authorized report exports.',
};

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, RolePermissionMatrix> = {
  'System Administrator': {
    projects: { ...ALL_PERMS },
    parcels: { ...ALL_PERMS },
    documents: { ...ALL_PERMS },
    acquisition: { ...ALL_PERMS },
    legal: { ...ALL_PERMS },
    compensation: { ...ALL_PERMS },
    ai_analytics: { ...ALL_PERMS },
    audit_reports: perm({ read: true, export: true }),
    role_management: { ...ALL_PERMS },
  },
  'Project Planning Officer': {
    projects: perm({ create: true, read: true, update: true, export: true }),
    parcels: perm({ create: true, read: true, export: true }),
    documents: perm({ create: true, read: true, export: true }),
    acquisition: perm({ read: true }),
    legal: perm({ read: true }),
    compensation: perm({ read: true }),
    ai_analytics: perm({ read: true }),
    audit_reports: perm({ read: true, export: true }),
    role_management: perm({ read: true }),
  },
  'Survey and GIS Officer': {
    projects: perm({ read: true, export: true }),
    parcels: perm({ create: true, read: true, update: true, verify: true, export: true }),
    documents: perm({ create: true, read: true, verify: true, export: true }),
    acquisition: perm({ read: true }),
    legal: perm({ read: true }),
    compensation: perm(),
    ai_analytics: perm({ read: true }),
    audit_reports: perm({ read: true }),
    role_management: perm({ read: true }),
  },
  'Land Acquisition Officer': {
    projects: perm({ read: true, update: true, export: true }),
    parcels: perm({ create: true, read: true, update: true, export: true }),
    documents: perm({ create: true, read: true, verify: true, approve: true, reject: true, export: true }),
    acquisition: perm({
      create: true,
      read: true,
      update: true,
      verify: true,
      approve: true,
      reject: true,
      export: true,
      sendNotifications: true,
    }),
    legal: perm({ read: true }),
    compensation: perm({ read: true }),
    ai_analytics: perm({ read: true }),
    audit_reports: perm({ read: true, export: true }),
    role_management: perm({ read: true }),
  },
  'Legal Officer': {
    projects: perm({ read: true }),
    parcels: perm({ read: true, update: true }),
    documents: perm({ create: true, read: true, verify: true, approve: true, reject: true, export: true }),
    acquisition: perm({ read: true, update: true, verify: true, approve: true, reject: true }),
    legal: perm({
      create: true,
      read: true,
      update: true,
      verify: true,
      approve: true,
      reject: true,
      export: true,
    }),
    compensation: perm({ read: true }),
    ai_analytics: perm({ read: true }),
    audit_reports: perm({ read: true, export: true }),
    role_management: perm({ read: true }),
  },
  'Compensation and Finance Officer': {
    projects: perm({ read: true }),
    parcels: perm({ read: true }),
    documents: perm({ create: true, read: true, export: true }),
    acquisition: perm({ read: true }),
    legal: perm({ read: true }),
    compensation: perm({
      create: true,
      read: true,
      update: true,
      verify: true,
      approve: true,
      reject: true,
      export: true,
    }),
    ai_analytics: perm({ read: true }),
    audit_reports: perm({ read: true, export: true }),
    role_management: perm({ read: true }),
  },
  'AI and Data Analyst': {
    projects: perm({ read: true }),
    parcels: perm({ read: true }),
    documents: perm({ read: true }),
    acquisition: perm(),
    legal: perm(),
    compensation: perm(),
    ai_analytics: perm({
      create: true,
      read: true,
      update: true,
      verify: true,
      export: true,
    }),
    audit_reports: perm({ read: true, export: true }),
    role_management: perm({ read: true }),
  },
  'Auditor / Read-Only Officer': {
    projects: perm({ read: true, export: true }),
    parcels: perm({ read: true, export: true }),
    documents: perm({ read: true, export: true }),
    acquisition: perm({ read: true, export: true }),
    legal: perm({ read: true, export: true }),
    compensation: perm({ read: true, export: true }),
    ai_analytics: perm({ read: true }),
    audit_reports: perm({ read: true, export: true }),
    role_management: perm({ read: true }),
  },
};

export function hasModulePermission(
  matrix: RolePermissionMatrix | null | undefined,
  module: RbacModule,
  action: PermissionAction,
): boolean {
  if (!matrix) return false;
  return Boolean(matrix[module]?.[action]);
}

export function sanitizeRoleMatrixForRole(
  role: UserRole,
  candidate?: Partial<RolePermissionMatrix> | null,
): RolePermissionMatrix {
  const defaults = DEFAULT_ROLE_PERMISSIONS[role];
  const merged: Partial<RolePermissionMatrix> = {};

  for (const mod of RBAC_MODULES) {
    const defMod = defaults[mod.id];
    const candMod = candidate?.[mod.id];
    merged[mod.id] = {
      create: Boolean(candMod?.create ?? defMod.create),
      read: Boolean(candMod?.read ?? defMod.read),
      update: Boolean(candMod?.update ?? defMod.update),
      delete: Boolean(candMod?.delete ?? defMod.delete),
      verify: Boolean(candMod?.verify ?? defMod.verify),
      approve: Boolean(candMod?.approve ?? defMod.approve),
      reject: Boolean(candMod?.reject ?? defMod.reject),
      export: Boolean(candMod?.export ?? defMod.export),
      sendNotifications: Boolean(candMod?.sendNotifications ?? defMod.sendNotifications),
    };
  }

  const out = merged as RolePermissionMatrix;

  if (role === 'Auditor / Read-Only Officer') {
    for (const mod of RBAC_MODULES) {
      out[mod.id] = {
        ...out[mod.id],
        create: false,
        update: false,
        delete: false,
        verify: false,
        approve: false,
        reject: false,
        sendNotifications: false,
      };
    }
  }

  if (role === 'AI and Data Analyst') {
    for (const mod of ['legal', 'compensation', 'acquisition', 'documents', 'parcels', 'projects'] as const) {
      out[mod] = {
        ...out[mod],
        create: false,
        update: false,
        delete: false,
        verify: false,
        approve: false,
        reject: false,
        sendNotifications: false,
      };
    }
  }

  out.audit_reports = {
    ...out.audit_reports,
    update: false,
    delete: false,
  };

  return out;
}
