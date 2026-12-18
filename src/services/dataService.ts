import { checkBackendHealth } from './apiClient';
import { computeAlignmentLengthKm } from '../utils/corridorGeometry';
import {
  DEFAULT_ROLE_PERMISSIONS,
  FIELD_BOUNDS,
  USER_ROLES,
  normalizeUserRole,
  roleToSlug,
  sanitizeRoleMatrixForRole,
  type AcquisitionStage,
  type ArchitectureStatus,
  type AuditLogEntry,
  type CommunicationRecord,
  type CompensationRecord,
  type Corridor,
  type Document,
  type IntersectionStatus,
  type Landowner,
  type LatLngPoint,
  type LegalCaseRecord,
  type ObjectionRecord,
  type Officer,
  type OfficerDirectoryEntry,
  type Parcel,
  type Project,
  type RbacModule,
  type RiskLevel,
  type RoadAlignment,
  type RoadConfigurationRecord,
  type RolePermissionMatrix,
  type RolePermissionRecord,
  type RoleRequest,
  type UserPrivateInfo,
  type UserRole,
  type UserStatus,
} from '../types';
import type {
  CreateDocumentInput,
  CreateParcelInput,
  CreateProjectInput,
  SaveCorridorInput,
  SaveRoadConfigInput,
} from './contracts';
import {
  generateDemoId,
  getMockStore,
  persistMockStore,
  resetMockStore,
} from './mockStore';

function sanitizeText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function canOfficerReadProject(actor: Officer, project: Project): boolean {
  const role = normalizeUserRole(actor.role);
  if (role === 'System Administrator' || actor.wideAccess) return true;
  if (project.ownerId === actor.uid) return true;
  if (actor.assignedProjects?.includes(project.id)) return true;
  const districts = actor.assignedDistricts?.length
    ? actor.assignedDistricts
    : [actor.assignedDistrict];
  return districts.some((d) => d.toLowerCase() === project.primaryDistrict.toLowerCase());
}

export async function recordAuditLog(
  actor: Officer,
  action: string,
  targetPath: string,
  summary: string,
  extra?: { previousValue?: string; newValue?: string },
): Promise<void> {
  const store = getMockStore();
  const entry: AuditLogEntry = {
    id: generateDemoId('aud'),
    actorUid: actor.uid,
    actorName: actor.displayName,
    actorRole: actor.role,
    action: sanitizeText(action, 80),
    targetPath: sanitizeText(targetPath, 160),
    summary: sanitizeText(summary, 400),
    previousValue: extra?.previousValue ? sanitizeText(extra.previousValue, 400) : undefined,
    newValue: extra?.newValue ? sanitizeText(extra.newValue, 400) : undefined,
    createdAt: new Date().toISOString(),
  };
  store.auditLogs.unshift(entry);
  persistMockStore();
}

export async function listOfficers(isAdmin: boolean): Promise<OfficerDirectoryEntry[]> {
  const store = getMockStore();
  const list = isAdmin
    ? store.officers
    : store.officers.filter((o) => o.status === 'active');
  return list.map((o) => ({ ...o }));
}

export async function getOfficerByUid(uid: string): Promise<{
  profile: Officer;
  privateInfo: UserPrivateInfo;
} | null> {
  const store = getMockStore();
  const found = store.officers.find((o) => o.uid === uid);
  if (!found) return null;
  return {
    profile: { ...found },
    privateInfo: {
      uid: found.uid,
      email: found.email || `${found.uid}@bhoomisetu.local`,
      phone: found.phone,
      officeLocation: found.officeLocation,
      updatedAt: found.updatedAt,
    },
  };
}

export async function updateOwnOfficerProfile(
  uid: string,
  updates: {
    displayName: string;
    designation: string;
    assignedDistrict: string;
    phone?: string;
    officeLocation?: string;
  },
): Promise<void> {
  const cleanName = sanitizeText(updates.displayName, FIELD_BOUNDS.maxNameLength);
  const cleanDesignation = sanitizeText(updates.designation, 120);
  const cleanDistrict = sanitizeText(updates.assignedDistrict, FIELD_BOUNDS.maxDistrictLength);

  if (cleanName.length < 2 || cleanDesignation.length < 2 || cleanDistrict.length < 2) {
    throw new Error('Name, designation, and district must each be at least 2 characters.');
  }

  const store = getMockStore();
  const officer = store.officers.find((o) => o.uid === uid);
  if (!officer) throw new Error('Officer profile not found.');

  officer.displayName = cleanName;
  officer.designation = cleanDesignation;
  officer.assignedDistrict = cleanDistrict;
  if (updates.phone !== undefined) officer.phone = sanitizeText(updates.phone, 30);
  if (updates.officeLocation !== undefined) {
    officer.officeLocation = sanitizeText(updates.officeLocation, 160);
  }
  officer.updatedAt = new Date().toISOString();
  persistMockStore();
}

export async function adminUpdateOfficerAccess(
  targetUid: string,
  previousOfficer: Officer,
  updates: {
    role: UserRole;
    status: UserStatus;
    roleApprovalStatus: 'pending' | 'approved' | 'rejected';
    assignedDistrict: string;
    assignedDistricts: string[];
    assignedProjects: string[];
    wideAccess: boolean;
  },
  actor: Officer,
): Promise<void> {
  if (normalizeUserRole(actor.role) !== 'System Administrator') {
    throw new Error('Only a System Administrator can modify officer role or scope assignments.');
  }

  const store = getMockStore();
  const target = store.officers.find((o) => o.uid === targetUid);
  if (!target) throw new Error('Target officer record not found.');

  const cleanDistrict = sanitizeText(updates.assignedDistrict, FIELD_BOUNDS.maxDistrictLength);
  const cleanDistricts = Array.from(
    new Set([cleanDistrict, ...updates.assignedDistricts.map((d) => sanitizeText(d, 80))]),
  )
    .filter((d) => d.length >= 2)
    .slice(0, 35);
  const cleanProjects = Array.from(
    new Set(updates.assignedProjects.filter((p) => FIELD_BOUNDS.idPattern.test(p))),
  ).slice(0, 50);

  target.role = updates.role;
  target.status = updates.status;
  target.roleApprovalStatus = updates.roleApprovalStatus;
  target.assignedDistrict = cleanDistrict;
  target.assignedDistricts = cleanDistricts;
  target.assignedProjects = cleanProjects;
  target.wideAccess = updates.role === 'System Administrator' ? true : Boolean(updates.wideAccess);
  target.updatedAt = new Date().toISOString();
  persistMockStore();

  await recordAuditLog(
    actor,
    'OFFICER_ACCESS_UPDATED',
    `users/${targetUid}`,
    `Updated access for ${previousOfficer.displayName}: ${updates.role} (${updates.status}), districts: ${cleanDistricts.join(', ')}.`,
    {
      previousValue: `${previousOfficer.role} (${previousOfficer.status})`,
      newValue: `${updates.role} (${updates.status})`,
    },
  );
}

export async function getRolePermissionMatrix(role: UserRole): Promise<RolePermissionMatrix> {
  const store = getMockStore();
  const row = store.rolePermissions.find((r) => r.role === role);
  if (!row) return DEFAULT_ROLE_PERMISSIONS[role];
  return sanitizeRoleMatrixForRole(role, row.permissions);
}

export async function listRolePermissions(): Promise<RolePermissionRecord[]> {
  const store = getMockStore();
  return USER_ROLES.map((role) => {
    const existing = store.rolePermissions.find((r) => r.role === role);
    return {
      id: roleToSlug(role),
      role,
      permissions: sanitizeRoleMatrixForRole(role, existing?.permissions),
      updatedBy: existing?.updatedBy,
      updatedAt: existing?.updatedAt,
    };
  });
}

export async function saveRolePermissions(
  role: UserRole,
  matrix: RolePermissionMatrix,
  actor: Officer,
): Promise<RolePermissionMatrix> {
  if (normalizeUserRole(actor.role) !== 'System Administrator') {
    throw new Error('Only a System Administrator can modify module permissions.');
  }

  const sanitized = sanitizeRoleMatrixForRole(role, matrix);
  const store = getMockStore();
  const slug = roleToSlug(role);
  const idx = store.rolePermissions.findIndex((r) => r.role === role);
  const nextRecord: RolePermissionRecord = {
    id: slug,
    role,
    permissions: sanitized,
    updatedBy: actor.uid,
    updatedAt: new Date().toISOString(),
  };

  if (idx >= 0) {
    store.rolePermissions[idx] = nextRecord;
  } else {
    store.rolePermissions.push(nextRecord);
  }
  persistMockStore();

  await recordAuditLog(
    actor,
    'ROLE_PERMISSIONS_UPDATED',
    `rolePermissions/${slug}`,
    `Updated modular RBAC permission matrix for "${role}".`,
  );

  return sanitized;
}

export async function submitRoleRequest(
  uid: string,
  requesterName: string,
  requestedRole: Exclude<UserRole, 'System Administrator'>,
  district: string,
  justification: string,
): Promise<void> {
  const cleanDistrict = sanitizeText(district, FIELD_BOUNDS.maxDistrictLength);
  const cleanJustification = sanitizeText(justification, FIELD_BOUNDS.maxJustificationLength);
  if (cleanDistrict.length < 2 || cleanJustification.length < 5) {
    throw new Error('Please provide a valid district and justification (at least 5 characters).');
  }

  const store = getMockStore();
  store.roleRequests.unshift({
    id: generateDemoId('req'),
    uid,
    requesterName: sanitizeText(requesterName, FIELD_BOUNDS.maxNameLength),
    requestedRole,
    district: cleanDistrict,
    justification: cleanJustification,
    status: 'pending',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  persistMockStore();
}

export async function listRoleRequests(uid: string, isAdmin: boolean): Promise<RoleRequest[]> {
  const store = getMockStore();
  if (isAdmin) return store.roleRequests.map((r) => ({ ...r }));
  return store.roleRequests.filter((r) => r.uid === uid).map((r) => ({ ...r }));
}

export async function reviewRoleRequest(
  requestItem: RoleRequest,
  decision: 'approved' | 'rejected',
  actor: Officer,
): Promise<void> {
  if (normalizeUserRole(actor.role) !== 'System Administrator') {
    throw new Error('Only a System Administrator can review role requests.');
  }
  if (requestItem.uid === actor.uid) {
    throw new Error('Administrators cannot approve or reject their own role requests.');
  }

  const store = getMockStore();
  const req = store.roleRequests.find((r) => r.id === requestItem.id);
  if (!req) throw new Error('Role request not found.');
  req.status = decision;
  req.reviewedBy = actor.uid;
  req.updatedAt = new Date().toISOString();

  if (decision === 'approved') {
    const officer = store.officers.find((o) => o.uid === requestItem.uid);
    if (officer) {
      officer.role = requestItem.requestedRole;
      officer.designation = requestItem.requestedRole;
      officer.assignedDistrict = requestItem.district;
      officer.assignedDistricts = Array.from(
        new Set([...(officer.assignedDistricts || []), requestItem.district]),
      );
      officer.status = 'active';
      officer.roleApprovalStatus = 'approved';
      officer.updatedAt = new Date().toISOString();
    }
  }
  persistMockStore();

  await recordAuditLog(
    actor,
    decision === 'approved' ? 'ROLE_REQUEST_APPROVED' : 'ROLE_REQUEST_REJECTED',
    `roleRequests/${requestItem.id}`,
    `${decision === 'approved' ? 'Approved' : 'Rejected'} ${requestItem.requestedRole} request for ${requestItem.requesterName} (${requestItem.district}).`,
  );
}

export async function listProjects(actor: Officer): Promise<Project[]> {
  const store = getMockStore();
  return store.projects.filter((p) => canOfficerReadProject(actor, p)).map((p) => ({ ...p }));
}

export async function listAllProjectsUnscoped(): Promise<Project[]> {
  return getMockStore().projects.map((p) => ({ ...p }));
}

export async function createProject(input: CreateProjectInput, actor: Officer): Promise<string> {
  const projectCode = sanitizeText(input.projectCode.toUpperCase(), FIELD_BOUNDS.maxCodeLength);
  const title = sanitizeText(input.title, FIELD_BOUNDS.maxTitleLength);
  const corridorName = sanitizeText(input.corridorName, 140);
  const highwayNumber = sanitizeText(input.highwayNumber, 40);
  const primaryDistrict = sanitizeText(input.primaryDistrict, FIELD_BOUNDS.maxDistrictLength);

  if (!FIELD_BOUNDS.projectCodePattern.test(projectCode) || projectCode.length < 3) {
    throw new Error('Project code must use uppercase letters, numbers, hyphens, or underscores (min 3 chars).');
  }
  if (title.length < 3 || corridorName.length < 2 || highwayNumber.length < 2 || primaryDistrict.length < 2) {
    throw new Error('Title, corridor name, highway number, and district are required.');
  }
  const existingRow = input.projectType === 'new_road' ? 0 : Number(input.existingRowMeters);
  const proposedRow = Number(input.proposedRowMeters);
  const lengthKm = Number(input.totalLengthKm);
  if (!Number.isFinite(lengthKm) || lengthKm <= 0 || lengthKm > 2000) {
    throw new Error('Corridor length must be between 0.1 and 2000 km.');
  }
  if (!Number.isFinite(proposedRow) || proposedRow < 1 || proposedRow > 250) {
    throw new Error('Proposed RoW width must be between 1 and 250 meters.');
  }
  if (input.projectType === 'highway_expansion' && proposedRow < existingRow) {
    throw new Error('For highway expansion, proposed RoW cannot be smaller than existing RoW.');
  }

  const store = getMockStore();
  const nowIso = new Date().toISOString();
  const id = generateDemoId('proj');
  const created: Project = {
    id,
    projectCode,
    title,
    projectType: input.projectType,
    state: sanitizeText(input.state || 'Karnataka', 60),
    corridorName,
    highwayNumber,
    primaryDistrict,
    districtsCoveredCount:
      input.districtsCoveredCount && input.districtsCoveredCount > 0
        ? Math.round(input.districtsCoveredCount)
        : 1,
    taluk: input.taluk ? sanitizeText(input.taluk, 80) : undefined,
    village: input.village ? sanitizeText(input.village, 80) : undefined,
    description: input.description ? sanitizeText(input.description, 500) : undefined,
    acquisitionStartDate: input.acquisitionStartDate || nowIso.slice(0, 10),
    targetCompletionDate: input.targetCompletionDate || undefined,
    plannedDurationDays:
      input.plannedDurationDays && input.plannedDurationDays > 0
        ? Math.round(input.plannedDurationDays)
        : undefined,
    responsibleOfficerUid: input.responsibleOfficerUid || actor.uid,
    responsibleOfficerName: input.responsibleOfficerName || actor.displayName,
    totalLengthKm: lengthKm,
    existingRowMeters: existingRow,
    proposedRowMeters: proposedRow,
    acquisitionStage: input.acquisitionStage,
    riskLevel: input.riskLevel,
    visibility: 'department',
    isSyntheticDemo: input.isSyntheticDemo,
    ownerId: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.projects.unshift(created);
  persistMockStore();

  await recordAuditLog(
    actor,
    'PROJECT_CREATED',
    `projects/${id}`,
    `Created corridor project ${projectCode} (${primaryDistrict})`,
    { newValue: `${projectCode} · ${lengthKm} km · RoW ${proposedRow}m` },
  );

  return id;
}

export async function updateProjectDetails(
  projectId: string,
  updates: Partial<CreateProjectInput> & {
    title: string;
    projectType: Project['projectType'];
    corridorName: string;
    highwayNumber: string;
    primaryDistrict: string;
    totalLengthKm: number;
    existingRowMeters: number;
    proposedRowMeters: number;
    acquisitionStage: AcquisitionStage;
    riskLevel: RiskLevel;
  },
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const proj = store.projects.find((p) => p.id === projectId);
  if (!proj) throw new Error('Project not found.');

  proj.title = sanitizeText(updates.title, FIELD_BOUNDS.maxTitleLength);
  proj.projectType = updates.projectType;
  proj.state = updates.state ? sanitizeText(updates.state, 60) : proj.state;
  proj.corridorName = sanitizeText(updates.corridorName, 140);
  proj.highwayNumber = sanitizeText(updates.highwayNumber, 40);
  proj.primaryDistrict = sanitizeText(updates.primaryDistrict, FIELD_BOUNDS.maxDistrictLength);
  if (updates.districtsCoveredCount !== undefined) {
    proj.districtsCoveredCount = Math.max(1, Math.round(updates.districtsCoveredCount));
  }
  proj.taluk = updates.taluk !== undefined ? sanitizeText(updates.taluk, 80) : proj.taluk;
  proj.village = updates.village !== undefined ? sanitizeText(updates.village, 80) : proj.village;
  proj.description = updates.description !== undefined ? sanitizeText(updates.description, 500) : proj.description;
  if (updates.acquisitionStartDate !== undefined) {
    proj.acquisitionStartDate = updates.acquisitionStartDate;
  }
  proj.targetCompletionDate = updates.targetCompletionDate ?? proj.targetCompletionDate;
  if (updates.plannedDurationDays !== undefined) {
    proj.plannedDurationDays = updates.plannedDurationDays > 0 ? Math.round(updates.plannedDurationDays) : undefined;
  }
  proj.responsibleOfficerUid = updates.responsibleOfficerUid ?? proj.responsibleOfficerUid;
  proj.responsibleOfficerName = updates.responsibleOfficerName ?? proj.responsibleOfficerName;
  proj.totalLengthKm = Number(updates.totalLengthKm);
  proj.existingRowMeters = Number(updates.existingRowMeters);
  proj.proposedRowMeters = Number(updates.proposedRowMeters);
  proj.acquisitionStage = updates.acquisitionStage;
  proj.riskLevel = updates.riskLevel;
  proj.updatedAt = new Date().toISOString();
  persistMockStore();

  await recordAuditLog(
    actor,
    'PROJECT_UPDATED',
    `projects/${projectId}`,
    `Updated corridor metadata for ${proj.projectCode}`,
  );
}

export async function updateProjectAcquisitionStage(
  project: Project,
  nextStage: AcquisitionStage,
  nextRisk: RiskLevel,
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const target = store.projects.find((p) => p.id === project.id);
  if (!target) throw new Error('Project not found.');

  const prev = `${target.acquisitionStage} (${target.riskLevel})`;
  target.acquisitionStage = nextStage;
  target.riskLevel = nextRisk;
  target.updatedAt = new Date().toISOString();
  persistMockStore();

  await recordAuditLog(
    actor,
    'PROJECT_STAGE_UPDATED',
    `projects/${project.id}`,
    `Updated ${project.projectCode} stage to ${nextStage} and risk to ${nextRisk}.`,
    { previousValue: prev, newValue: `${nextStage} (${nextRisk})` },
  );
}

export async function listProjectAlignments(projectId: string): Promise<RoadAlignment[]> {
  return getMockStore()
    .alignments.filter((a) => a.projectId === projectId)
    .map((a) => ({ ...a, points: a.points.map((pt) => ({ ...pt })) }));
}

export async function saveProjectAlignment(
  projectId: string,
  payload: {
    alignmentId?: string;
    district?: string;
    name: string;
    points: LatLngPoint[];
    isSyntheticDemo: boolean;
  },
  actor: Officer,
): Promise<{ id: string; lengthKm: number }> {
  if (payload.points.length < 2) {
    throw new Error('At least 2 alignment points are required.');
  }
  const lengthKm = computeAlignmentLengthKm(payload.points);
  const store = getMockStore();
  const nowIso = new Date().toISOString();

  if (payload.alignmentId) {
    const existing = store.alignments.find(
      (a) => a.id === payload.alignmentId && a.projectId === projectId,
    );
    if (existing) {
      existing.name = sanitizeText(payload.name, 120);
      existing.points = payload.points.map((p) => ({ ...p }));
      existing.lengthKm = lengthKm;
      existing.updatedAt = nowIso;
      const proj = store.projects.find((p) => p.id === projectId);
      if (proj) proj.totalLengthKm = lengthKm;
      persistMockStore();
      await recordAuditLog(
        actor,
        'ALIGNMENT_UPDATED',
        `alignments/${existing.id}`,
        `Saved alignment "${existing.name}" (${lengthKm} km, ${payload.points.length} vertices).`,
      );
      return { id: existing.id, lengthKm };
    }
  }

  const id = generateDemoId('align');
  const created: RoadAlignment = {
    id,
    projectId,
    district: payload.district,
    name: sanitizeText(payload.name, 120),
    points: payload.points.map((p) => ({ ...p })),
    lengthKm,
    visibility: 'department',
    isSyntheticDemo: payload.isSyntheticDemo,
    createdBy: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.alignments.unshift(created);
  const proj = store.projects.find((p) => p.id === projectId);
  if (proj) proj.totalLengthKm = lengthKm;
  persistMockStore();

  await recordAuditLog(
    actor,
    'ALIGNMENT_CREATED',
    `alignments/${id}`,
    `Created alignment "${created.name}" (${lengthKm} km, ${payload.points.length} vertices).`,
  );

  return { id, lengthKm };
}

export async function getProjectRoadConfiguration(
  projectId: string,
): Promise<RoadConfigurationRecord | null> {
  const found = getMockStore().roadConfigs.find((r) => r.projectId === projectId);
  return found ? { ...found } : null;
}

export async function saveRoadConfiguration(
  projectId: string,
  payload: SaveRoadConfigInput,
  actor: Officer,
): Promise<string> {
  const store = getMockStore();
  const nowIso = new Date().toISOString();
  const existing = store.roadConfigs.find((r) => r.projectId === projectId);
  const proj = store.projects.find((p) => p.id === projectId);
  if (proj) {
    proj.existingRowMeters = payload.existingRowMeters;
    proj.proposedRowMeters = payload.proposedRowMeters;
    proj.updatedAt = nowIso;
  }

  if (existing) {
    Object.assign(existing, payload, {
      updatedBy: actor.uid,
      updatedAt: nowIso,
    });
    persistMockStore();
    return existing.id;
  }

  const id = generateDemoId('rc');
  store.roadConfigs.push({
    id,
    projectId,
    ...payload,
    visibility: 'department',
    updatedBy: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  persistMockStore();

  await recordAuditLog(
    actor,
    'ROAD_CONFIG_SAVED',
    `roadConfigurations/${id}`,
    `Saved ${payload.lanes}-lane RoW configuration (${payload.proposedRowMeters}m proposed, ${payload.expansionDirection} expansion).`,
  );

  return id;
}

export async function listProjectCorridorGeometries(projectId: string): Promise<Corridor[]> {
  return getMockStore()
    .corridors.filter((c) => c.projectId === projectId)
    .map((c) => ({ ...c }));
}

export async function saveCorridorGeometry(
  payload: SaveCorridorInput,
  actor: Officer,
): Promise<string> {
  const store = getMockStore();
  const nowIso = new Date().toISOString();
  const id = generateDemoId('corr');
  const record: Corridor = {
    ...payload,
    id,
    visibility: 'department',
    createdBy: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.corridors = [
    record,
    ...store.corridors.filter((c) => c.projectId !== payload.projectId),
  ];
  persistMockStore();

  await recordAuditLog(
    actor,
    'CORRIDOR_GENERATED',
    `corridors/${id}`,
    `Generated corridor polygon (${payload.proposedAreaHectares} ha total, ${payload.additionalLandHectares} ha additional land).`,
  );

  return id;
}

export async function listAllParcels(): Promise<Parcel[]> {
  return getMockStore().parcels.map((p) => ({ ...p }));
}

export async function listProjectParcels(projectId: string): Promise<Parcel[]> {
  return getMockStore()
    .parcels.filter((p) => p.projectId === projectId)
    .map((p) => ({ ...p }));
}

export async function listProjectLandowners(projectId: string): Promise<Landowner[]> {
  return getMockStore()
    .landowners.filter((l) => l.projectId === projectId)
    .map((l) => ({ ...l }));
}

export async function createParcel(
  projectId: string,
  input: CreateParcelInput,
  actor: Officer,
): Promise<string> {
  if (input.affectedAreaSqM > input.totalAreaSqM) {
    throw new Error('Affected area cannot exceed total parcel area.');
  }
  if (
    input.lat < FIELD_BOUNDS.indiaLatMin ||
    input.lat > FIELD_BOUNDS.indiaLatMax ||
    input.lng < FIELD_BOUNDS.indiaLngMin ||
    input.lng > FIELD_BOUNDS.indiaLngMax
  ) {
    throw new Error('Coordinates must fall within Indian national geographic bounds (Lat 6.5–37.5, Lng 68–97.5).');
  }

  const store = getMockStore();
  const id = generateDemoId('parcel');
  const nowIso = new Date().toISOString();
  store.parcels.push({
    id,
    projectId,
    parcelNumber: input.parcelNumber ? sanitizeText(input.parcelNumber, 30) : undefined,
    highwayId: input.highwayId ? sanitizeText(input.highwayId, 50) : undefined,
    areaHectares: input.areaHectares !== undefined ? Number(input.areaHectares) : undefined,
    areaAcres: input.areaAcres !== undefined ? Number(input.areaAcres) : undefined,
    mlFeatures: input.mlFeatures,
    surveyNumber: sanitizeText(input.surveyNumber, 60),
    village: sanitizeText(input.village, 80),
    taluk: sanitizeText(input.taluk, 80),
    district: sanitizeText(input.district, 80),
    landType: input.landType,
    totalAreaSqM: Number(input.totalAreaSqM),
    affectedAreaSqM: Number(input.affectedAreaSqM),
    intersectionStatus: input.intersectionStatus,
    boundaryMismatchFlag: input.boundaryMismatchFlag,
    surveyVerificationNotes: input.surveyVerificationNotes ? sanitizeText(input.surveyVerificationNotes, 500) : undefined,
    verifiedMeasurementSqM: input.verifiedMeasurementSqM !== undefined ? Number(input.verifiedMeasurementSqM) : undefined,
    riskScore: input.riskScore ?? (input.landType === 'forest' ? 85 : input.landType === 'commercial' ? 68 : 42),
    lat: Number(input.lat),
    lng: Number(input.lng),
    isSyntheticDemo: input.isSyntheticDemo,
    landownerName: input.landownerName ? sanitizeText(input.landownerName, 100) : undefined,
    polygonRing: input.polygonRing,
    chainageStartM: input.chainageStartM !== undefined ? Number(input.chainageStartM) : undefined,
    chainageEndM: input.chainageEndM !== undefined ? Number(input.chainageEndM) : undefined,
    corridorSide: input.corridorSide,
    estimatedCompensationINR: input.estimatedCompensationINR !== undefined ? Number(input.estimatedCompensationINR) : undefined,
    delayDays: input.delayDays !== undefined ? Number(input.delayDays) : undefined,
    delayStatus: input.delayStatus,
    riskCategory: input.riskCategory,
    createdBy: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  persistMockStore();

  await recordAuditLog(
    actor,
    'PARCEL_CREATED',
    `projects/${projectId}/parcels/${id}`,
    `Recorded GIS candidate parcel Sy. No. ${input.surveyNumber} (${input.village}).`,
  );

  return id;
}

export async function createParcelsBulk(
  projectId: string,
  inputs: CreateParcelInput[],
  actor: Officer,
  options?: { replaceExisting?: boolean },
): Promise<string[]> {
  if (!inputs.length) return [];

  const store = getMockStore();
  const project = store.projects.find((p) => p.id === projectId);
  const nowIso = new Date().toISOString();
  const createdIds: string[] = [];

  // When replaceExisting is true (e.g. regenerating corridor parcels),
  // cleanly remove previously generated parcels for this project to prevent duplicates
  if (options?.replaceExisting) {
    store.parcels = store.parcels.filter((p) => p.projectId !== projectId);
  }

  for (const input of inputs) {
    if (input.totalAreaSqM > 0 && input.affectedAreaSqM > input.totalAreaSqM) {
      throw new Error(`Affected area cannot exceed total parcel area for Sy. No. ${input.surveyNumber}.`);
    }
    if (
      input.lat < FIELD_BOUNDS.indiaLatMin ||
      input.lat > FIELD_BOUNDS.indiaLatMax ||
      input.lng < FIELD_BOUNDS.indiaLngMin ||
      input.lng > FIELD_BOUNDS.indiaLngMax
    ) {
      throw new Error(`Coordinates for Sy. No. ${input.surveyNumber} must fall within Indian national bounds.`);
    }

    const id = generateDemoId('parcel');
    createdIds.push(id);

    store.parcels.push({
      id,
      projectId,
      parcelNumber: input.parcelNumber ? sanitizeText(input.parcelNumber, 30) : undefined,
      highwayId: input.highwayId ? sanitizeText(input.highwayId, 50) : undefined,
      areaHectares: input.areaHectares !== undefined ? Number(input.areaHectares) : undefined,
      areaAcres: input.areaAcres !== undefined ? Number(input.areaAcres) : undefined,
      mlFeatures: input.mlFeatures,
      surveyNumber: sanitizeText(input.surveyNumber, 60),
      village: sanitizeText(input.village, 80),
      taluk: sanitizeText(input.taluk, 80),
      district: sanitizeText(input.district, 80),
      landType: input.landType,
      totalAreaSqM: Number(input.totalAreaSqM),
      affectedAreaSqM: Number(input.affectedAreaSqM),
      intersectionStatus: input.intersectionStatus,
      boundaryMismatchFlag: input.boundaryMismatchFlag,
      surveyVerificationNotes: input.surveyVerificationNotes ? sanitizeText(input.surveyVerificationNotes, 500) : undefined,
      verifiedMeasurementSqM: input.verifiedMeasurementSqM !== undefined ? Number(input.verifiedMeasurementSqM) : undefined,
      riskScore: input.riskScore ?? (input.landType === 'forest' ? 85 : input.landType === 'commercial' ? 68 : 42),
      lat: Number(input.lat),
      lng: Number(input.lng),
      isSyntheticDemo: input.isSyntheticDemo,
      landownerName: input.landownerName ? sanitizeText(input.landownerName, 100) : undefined,
      polygonRing: input.polygonRing,
      chainageStartM: input.chainageStartM !== undefined ? Number(input.chainageStartM) : undefined,
      chainageEndM: input.chainageEndM !== undefined ? Number(input.chainageEndM) : undefined,
      corridorSide: input.corridorSide,
      estimatedCompensationINR: input.estimatedCompensationINR !== undefined ? Number(input.estimatedCompensationINR) : undefined,
      delayDays: input.delayDays !== undefined ? Number(input.delayDays) : undefined,
      delayStatus: input.delayStatus,
      riskCategory: input.riskCategory,
      createdBy: actor.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  persistMockStore();

  await recordAuditLog(
    actor,
    'PARCELS_BULK_CREATED',
    `projects/${projectId}/parcels`,
    `Generated and saved ${createdIds.length} corridor parcels for project ${project?.title ?? projectId}.${options?.replaceExisting ? ' (Replaced prior generated parcels)' : ''}`,
  );

  return createdIds;
}

export async function verifyParcelFieldMeasurements(
  projectId: string,
  parcel: Parcel,
  updates: {
    verifiedMeasurementSqM: number;
    boundaryMismatchFlag: boolean;
    surveyVerificationNotes: string;
    intersectionStatus: IntersectionStatus;
  },
  actor: Officer,
): Promise<void> {
  if (updates.verifiedMeasurementSqM > parcel.totalAreaSqM) {
    throw new Error('Verified measurement cannot exceed total parcel area.');
  }
  const store = getMockStore();
  const target = store.parcels.find((p) => p.id === parcel.id && p.projectId === projectId);
  if (!target) throw new Error('Parcel not found.');

  const prev = `${target.verifiedMeasurementSqM ?? target.affectedAreaSqM} sq.m (${target.intersectionStatus})`;
  target.verifiedMeasurementSqM = updates.verifiedMeasurementSqM;
  target.affectedAreaSqM = updates.verifiedMeasurementSqM;
  target.boundaryMismatchFlag = updates.boundaryMismatchFlag;
  target.surveyVerificationNotes = sanitizeText(updates.surveyVerificationNotes, 400);
  target.intersectionStatus = updates.intersectionStatus;
  target.updatedAt = new Date().toISOString();
  persistMockStore();

  await recordAuditLog(
    actor,
    'PARCEL_SURVEY_VERIFIED',
    `projects/${projectId}/parcels/${parcel.id}`,
    `Verified field measurement for ${parcel.surveyNumber}: ${updates.verifiedMeasurementSqM} sq.m (mismatch=${updates.boundaryMismatchFlag}).`,
    { previousValue: prev, newValue: `${updates.verifiedMeasurementSqM} sq.m (${updates.intersectionStatus})` },
  );
}

export async function updateParcelStatus(
  projectId: string,
  parcelId: string,
  _affectedAreaSqM: number,
  nextStatus: IntersectionStatus,
  actor: Officer,
  previousStatus?: IntersectionStatus,
): Promise<void> {
  const store = getMockStore();
  const target = store.parcels.find((p) => p.id === parcelId && p.projectId === projectId);
  if (!target) throw new Error('Parcel not found.');

  target.intersectionStatus = nextStatus;
  target.updatedAt = new Date().toISOString();
  persistMockStore();

  await recordAuditLog(
    actor,
    'PARCEL_STATUS_UPDATED',
    `projects/${projectId}/parcels/${parcelId}`,
    `Updated parcel ${target.surveyNumber} status to ${nextStatus}.`,
    { previousValue: previousStatus, newValue: nextStatus },
  );
}

export async function listProjectDocuments(projectId: string): Promise<Document[]> {
  return getMockStore()
    .documents.filter((d) => d.projectId === projectId)
    .map((d) => ({ ...d }));
}

export async function createProjectDocument(
  projectId: string,
  input: CreateDocumentInput,
  file: File | null,
  actor: Officer,
): Promise<{ id: string; localAttachmentSaved: boolean }> {
  const store = getMockStore();
  const id = generateDemoId('doc');
  const nowIso = new Date().toISOString();

  const docRecord: Document = {
    id,
    projectId,
    parcelId: input.parcelId || undefined,
    title: sanitizeText(input.title, FIELD_BOUNDS.maxTitleLength),
    documentType: input.documentType,
    referenceNumber: sanitizeText(input.referenceNumber, 80),
    fileName: file?.name,
    fileSizeBytes: file?.size,
    mimeType: file?.type,
    storagePath: file ? `local-demo://projects/${projectId}/documents/${file.name}` : undefined,
    verificationStatus: 'pending_verification',
    ocrConfidence: 0.89,
    ocrExtractedText: `DEMO OCR PREVIEW | Title: ${sanitizeText(input.title, 100)} | Ref: ${sanitizeText(input.referenceNumber, 40)} | Category: ${input.documentType} | File: ${file?.name || 'Metadata-only record'}`,
    isSyntheticDemo: input.isSyntheticDemo,
    uploadedBy: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.documents.unshift(docRecord);
  persistMockStore();

  await recordAuditLog(
    actor,
    'DOCUMENT_REGISTERED',
    `projects/${projectId}/documents/${id}`,
    `Registered document ${docRecord.referenceNumber} (${docRecord.title}).`,
  );

  return { id, localAttachmentSaved: Boolean(file) };
}

export async function verifyProjectDocument(
  projectId: string,
  documentId: string,
  decision: 'verified' | 'rejected',
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const target = store.documents.find((d) => d.id === documentId && d.projectId === projectId);
  if (!target) throw new Error('Document not found.');

  target.verificationStatus = decision;
  target.verifiedBy = actor.uid;
  target.updatedAt = new Date().toISOString();
  persistMockStore();

  await recordAuditLog(
    actor,
    decision === 'verified' ? 'DOCUMENT_VERIFIED' : 'DOCUMENT_REJECTED',
    `projects/${projectId}/documents/${documentId}`,
    `Marked document ${target.referenceNumber} as ${decision}.`,
  );
}

export async function listProjectObjections(projectId: string): Promise<ObjectionRecord[]> {
  return getMockStore()
    .objections.filter((o) => o.projectId === projectId)
    .map((o) => ({ ...o }));
}

export async function createObjection(
  projectId: string,
  input: {
    parcelId?: string;
    landownerName: string;
    objectionCategory: ObjectionRecord['objectionCategory'];
    summary: string;
    isSyntheticDemo: boolean;
  },
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const id = generateDemoId('obj');
  const nowIso = new Date().toISOString();
  store.objections.unshift({
    id,
    projectId,
    parcelId: input.parcelId,
    landownerName: sanitizeText(input.landownerName, 100),
    objectionCategory: input.objectionCategory,
    summary: sanitizeText(input.summary, 400),
    status: 'open',
    isSyntheticDemo: input.isSyntheticDemo,
    createdBy: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  persistMockStore();

  await recordAuditLog(
    actor,
    'OBJECTION_RECORDED',
    `projects/${projectId}/objections/${id}`,
    `Recorded ${input.objectionCategory} objection from ${input.landownerName}.`,
  );
}

export async function updateObjectionStatus(
  projectId: string,
  obj: ObjectionRecord,
  status: ObjectionRecord['status'],
  resolutionNotes: string,
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const target = store.objections.find((o) => o.id === obj.id && o.projectId === projectId);
  if (!target) throw new Error('Objection not found.');

  const prev = target.status;
  target.status = status;
  target.resolutionNotes = sanitizeText(resolutionNotes, 300);
  target.reviewedBy = actor.uid;
  target.updatedAt = new Date().toISOString();
  persistMockStore();

  await recordAuditLog(
    actor,
    'OBJECTION_UPDATED',
    `projects/${projectId}/objections/${obj.id}`,
    `Updated objection by ${obj.landownerName} to ${status}.`,
    { previousValue: prev, newValue: status },
  );
}

export async function listProjectCommunications(projectId: string): Promise<CommunicationRecord[]> {
  return getMockStore()
    .communications.filter((c) => c.projectId === projectId)
    .map((c) => ({ ...c }));
}

export async function createCommunication(
  projectId: string,
  input: {
    parcelId?: string;
    recipientName: string;
    channel: CommunicationRecord['channel'];
    subject: string;
    messageBody: string;
    isSyntheticDemo: boolean;
  },
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const id = generateDemoId('comm');
  const nowIso = new Date().toISOString();
  store.communications.unshift({
    id,
    projectId,
    parcelId: input.parcelId,
    recipientName: sanitizeText(input.recipientName, 100),
    channel: input.channel,
    subject: sanitizeText(input.subject, 160),
    messageBody: sanitizeText(input.messageBody, 600),
    status: 'draft',
    isSyntheticDemo: input.isSyntheticDemo,
    createdBy: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  persistMockStore();

  await recordAuditLog(
    actor,
    'COMMUNICATION_DRAFTED',
    `projects/${projectId}/communications/${id}`,
    `Drafted ${input.channel} notice for ${input.recipientName}.`,
  );
}

export async function approveSendCommunication(
  projectId: string,
  comm: CommunicationRecord,
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const target = store.communications.find((c) => c.id === comm.id && c.projectId === projectId);
  if (!target) throw new Error('Communication draft not found.');

  target.status = 'approved_sent';
  target.approvedBy = actor.uid;
  target.updatedAt = new Date().toISOString();
  persistMockStore();

  await recordAuditLog(
    actor,
    'COMMUNICATION_APPROVED_SENT',
    `projects/${projectId}/communications/${comm.id}`,
    `Human officer (${actor.role}) approved & dispatched notice "${comm.subject}" to ${comm.recipientName} (Demo Mode).`,
    { previousValue: 'draft', newValue: 'approved_sent' },
  );
}

export async function listProjectLegalCases(projectId: string): Promise<LegalCaseRecord[]> {
  return getMockStore()
    .legalCases.filter((l) => l.projectId === projectId)
    .map((l) => ({ ...l }));
}

export async function createLegalCase(
  projectId: string,
  input: {
    parcelId?: string;
    caseNumber: string;
    courtName: string;
    disputeType: LegalCaseRecord['disputeType'];
    stayOrderActive: boolean;
    clearanceStatus: LegalCaseRecord['clearanceStatus'];
    summary: string;
    legalNotes?: string;
    isSyntheticDemo: boolean;
  },
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const id = generateDemoId('leg');
  const nowIso = new Date().toISOString();
  store.legalCases.unshift({
    id,
    projectId,
    parcelId: input.parcelId,
    caseNumber: sanitizeText(input.caseNumber, 60),
    courtName: sanitizeText(input.courtName, 120),
    disputeType: input.disputeType,
    stayOrderActive: input.stayOrderActive,
    clearanceStatus: input.stayOrderActive ? 'blocked_by_stay' : input.clearanceStatus,
    summary: sanitizeText(input.summary, 400),
    legalNotes: input.legalNotes ? sanitizeText(input.legalNotes, 300) : undefined,
    isSyntheticDemo: input.isSyntheticDemo,
    createdBy: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  persistMockStore();

  await recordAuditLog(
    actor,
    'LEGAL_CASE_CREATED',
    `projects/${projectId}/legalCases/${id}`,
    `Registered case ${input.caseNumber} (stayActive=${input.stayOrderActive}).`,
  );
}

export async function updateLegalCase(
  projectId: string,
  legalCase: LegalCaseRecord,
  updates: {
    stayOrderActive: boolean;
    clearanceStatus: LegalCaseRecord['clearanceStatus'];
    legalNotes?: string;
  },
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const target = store.legalCases.find((l) => l.id === legalCase.id && l.projectId === projectId);
  if (!target) throw new Error('Legal case not found.');

  const prev = target.clearanceStatus;
  target.stayOrderActive = updates.stayOrderActive;
  target.clearanceStatus = updates.clearanceStatus;
  target.legalNotes = updates.legalNotes;
  target.decidedBy = actor.uid;
  target.updatedAt = new Date().toISOString();
  persistMockStore();

  await recordAuditLog(
    actor,
    'LEGAL_CASE_UPDATED',
    `projects/${projectId}/legalCases/${legalCase.id}`,
    `Updated legal clearance for ${legalCase.caseNumber} to ${updates.clearanceStatus}.`,
    { previousValue: prev, newValue: updates.clearanceStatus },
  );
}

export async function listProjectCompensation(projectId: string): Promise<CompensationRecord[]> {
  return getMockStore()
    .compensationRecords.filter((c) => c.projectId === projectId)
    .map((c) => ({ ...c }));
}

export async function createCompensationRecord(
  projectId: string,
  input: {
    parcelId?: string;
    surveyNumber: string;
    verifiedAreaSqM: number;
    guidanceValuePerSqM: number;
    assessedAmountInr: number;
    solatiumAndInterestInr: number;
    totalAwardInr: number;
    paymentStatus: CompensationRecord['paymentStatus'];
    isSyntheticDemo: boolean;
  },
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const id = generateDemoId('comp');
  const nowIso = new Date().toISOString();
  store.compensationRecords.unshift({
    id,
    projectId,
    parcelId: input.parcelId,
    surveyNumber: sanitizeText(input.surveyNumber, 60),
    verifiedAreaSqM: input.verifiedAreaSqM,
    guidanceValuePerSqM: input.guidanceValuePerSqM,
    assessedAmountInr: input.assessedAmountInr,
    solatiumAndInterestInr: input.solatiumAndInterestInr,
    totalAwardInr: input.totalAwardInr,
    paymentStatus: input.paymentStatus,
    isSyntheticDemo: input.isSyntheticDemo,
    createdBy: actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  persistMockStore();

  await recordAuditLog(
    actor,
    'COMPENSATION_CREATED',
    `projects/${projectId}/compensationRecords/${id}`,
    `Recorded RFCTLARR compensation award ₹${input.totalAwardInr.toLocaleString('en-IN')} for ${input.surveyNumber}.`,
  );
}

export async function updateCompensationStatus(
  projectId: string,
  rec: CompensationRecord,
  nextStatus: CompensationRecord['paymentStatus'],
  disputeNote: string,
  actor: Officer,
): Promise<void> {
  const store = getMockStore();
  const target = store.compensationRecords.find(
    (c) => c.id === rec.id && c.projectId === projectId,
  );
  if (!target) throw new Error('Compensation record not found.');

  const prev = target.paymentStatus;
  target.paymentStatus = nextStatus;
  target.disputeNote = disputeNote || undefined;
  if (nextStatus === 'approved' || nextStatus === 'disbursed') {
    target.approvedBy = actor.uid;
  }
  target.updatedAt = new Date().toISOString();
  persistMockStore();

  await recordAuditLog(
    actor,
    'COMPENSATION_STATUS_UPDATED',
    `projects/${projectId}/compensationRecords/${rec.id}`,
    `Updated payment status for ${rec.surveyNumber} from ${prev} to ${nextStatus}.`,
    { previousValue: prev, newValue: nextStatus },
  );
}

export async function listAuditLogs(uid: string, canReadAll: boolean): Promise<AuditLogEntry[]> {
  const logs = getMockStore().auditLogs;
  if (canReadAll) return logs.map((l) => ({ ...l }));
  return logs.filter((l) => l.actorUid === uid).map((l) => ({ ...l }));
}

export async function authorizeLocalReportExport(
  actor: Officer,
  module: RbacModule,
  matrix: RolePermissionMatrix,
): Promise<{
  authorized: boolean;
  module: RbacModule;
  authorizedByUid: string;
  authorizedByRole: UserRole;
  exportedAt: string;
}> {
  if (!matrix[module]?.export) {
    throw new Error(`Export denied: role "${actor.role}" lacks export permission for "${module}".`);
  }
  const exportedAt = new Date().toISOString();
  await recordAuditLog(
    actor,
    'REPORT_EXPORTED',
    `reports/${module}`,
    `Authorized frontend CSV/JSON export for module "${module}" (${actor.role}).`,
  );
  return {
    authorized: true,
    module,
    authorizedByUid: actor.uid,
    authorizedByRole: actor.role,
    exportedAt,
  };
}

export async function getArchitectureStatus(): Promise<ArchitectureStatus> {
  const backendOnline = await checkBackendHealth();
  return {
    phase: backendOnline
      ? 'Hybrid Live AI Backend + Local Demo Store (FastAPI Connected on port 8000)'
      : 'Frontend-Only Modular Prototype (Local Demo Store + Pluggable ML / GIS / AI Adapters)',
    services: {
      localDemoAuth: true,
      localMockStore: true,
      documentMockStorage: true,
      postgisSpatialEngine: false,
      fastApiMlService: backendOnline,
      aiAssistantAdapter: backendOnline,
    },
    modes: {
      gisProvider: 'demo_mock',
      mlProvider: backendOnline ? 'fastapi' : 'demo_mock',
      aiProvider: backendOnline ? 'llm_api' : 'demo_mock',
    },
    mlAccuracyClaimed: false,
  };
}

export async function getDemoSeedStatus(): Promise<boolean> {
  return getMockStore().demoSeeded;
}

export async function resetSyntheticKarnatakaDemoData(actor: Officer): Promise<void> {
  if (normalizeUserRole(actor.role) !== 'System Administrator') {
    throw new Error('Only a System Administrator can reset synthetic demonstration data.');
  }
  resetMockStore();
  await recordAuditLog(
    actor,
    'SYNTHETIC_DEMO_RESET',
    'system/demo_seed',
    'Reset local browser store to baseline synthetic Karnataka demonstration dataset.',
  );
}
