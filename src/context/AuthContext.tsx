import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_SUMMARIES,
  buildCapabilitiesFromPermissions,
  hasModulePermission,
  type Officer,
  type PermissionAction,
  type RbacModule,
  type RoleCapabilityMatrix,
  type RolePermissionMatrix,
  type UserPrivateInfo,
  type UserRole,
} from '../types';
import {
  getOfficerByUid,
  getRolePermissionMatrix,
  recordAuditLog,
  submitRoleRequest,
} from '../services/dataService';
import { getMockStore, generateDemoId, persistMockStore } from '../services/mockStore';

const SESSION_UID_KEY = 'bhoomisetu_demo_session_uid_v1';

interface RegisterOfficerInput {
  displayName: string;
  email: string;
  designation: string;
  assignedDistrict: string;
  requestedRole: Exclude<UserRole, 'System Administrator'>;
  justification: string;
}

interface AuthContextValue {
  authReady: boolean;
  currentUser: Officer | null;
  userProfile: Officer | null;
  privateInfo: UserPrivateInfo | null;
  permissions: RolePermissionMatrix | null;
  capabilities: RoleCapabilityMatrix | null;
  can: (module: RbacModule, action: PermissionAction) => boolean;
  loading: boolean;
  signingIn: boolean;
  error: string | null;
  isDemoMode: boolean;
  signInAsDemoRole: (role: UserRole) => Promise<void>;
  signInWithEmail: (email: string) => Promise<void>;
  registerDemoOfficer: (input: RegisterOfficerInput) => Promise<void>;
  signOutUser: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<Officer | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [permissions, setPermissions] = useState<RolePermissionMatrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOfficerSession = useCallback(async (uid: string | null) => {
    setLoading(true);
    setError(null);
    try {
      if (!uid) {
        setUserProfile(null);
        setPrivateInfo(null);
        setPermissions(null);
        return;
      }

      const result = await getOfficerByUid(uid);
      if (!result) {
        window.localStorage.removeItem(SESSION_UID_KEY);
        setUserProfile(null);
        setPrivateInfo(null);
        setPermissions(null);
        return;
      }

      setUserProfile(result.profile);
      setPrivateInfo(result.privateInfo);

      if (result.profile.status === 'active') {
        const matrix = await getRolePermissionMatrix(result.profile.role);
        setPermissions(matrix);
      } else {
        setPermissions(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize demo officer session.');
    } finally {
      setLoading(false);
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    let savedUid: string | null = null;
    try {
      savedUid = window.localStorage.getItem(SESSION_UID_KEY);
    } catch {
      savedUid = null;
    }
    void loadOfficerSession(savedUid);
  }, [loadOfficerSession]);

  const activateUid = useCallback(
    async (uid: string) => {
      try {
        window.localStorage.setItem(SESSION_UID_KEY, uid);
      } catch {
        // Ignore storage error
      }
      await loadOfficerSession(uid);
    },
    [loadOfficerSession],
  );

  const signInAsDemoRole = useCallback(
    async (role: UserRole) => {
      setSigningIn(true);
      setError(null);
      try {
        const store = getMockStore();
        const match =
          store.officers.find((o) => o.role === role && o.status === 'active') ||
          store.officers.find((o) => o.role === role);
        if (!match) {
          throw new Error(`No demo officer persona configured for role "${role}".`);
        }
        match.lastLoginAt = new Date().toISOString();
        persistMockStore();
        await activateUid(match.uid);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Demo sign-in failed.');
      } finally {
        setSigningIn(false);
      }
    },
    [activateUid],
  );

  const signInWithEmail = useCallback(
    async (email: string) => {
      setSigningIn(true);
      setError(null);
      try {
        const cleanEmail = email.trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes('@')) {
          throw new Error('Enter a valid officer email address.');
        }
        const store = getMockStore();
        const match = store.officers.find(
          (o) => (o.email || '').toLowerCase() === cleanEmail,
        );
        if (!match) {
          throw new Error(
            'No local demo officer found for that email. Use a quick demo role button or register a new demo officer.',
          );
        }
        match.lastLoginAt = new Date().toISOString();
        persistMockStore();
        await activateUid(match.uid);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Sign-in failed.');
      } finally {
        setSigningIn(false);
      }
    },
    [activateUid],
  );

  const registerDemoOfficer = useCallback(
    async (input: RegisterOfficerInput) => {
      setSigningIn(true);
      setError(null);
      try {
        const cleanName = input.displayName.trim();
        const cleanEmail = input.email.trim().toLowerCase();
        const cleanDistrict = input.assignedDistrict.trim();
        const cleanDesignation = input.designation.trim() || 'Officer Account (Pending Verification)';
        if (cleanName.length < 2 || !cleanEmail.includes('@') || cleanDistrict.length < 2) {
          throw new Error('Name, valid email, and Karnataka district are required.');
        }

        const store = getMockStore();
        if (store.officers.some((o) => (o.email || '').toLowerCase() === cleanEmail)) {
          throw new Error('An officer account with this email already exists in the local demo store.');
        }

        const uid = generateDemoId('usr');
        const nowIso = new Date().toISOString();
        const newOfficer: Officer = {
          uid,
          displayName: cleanName,
          email: cleanEmail,
          role: 'Auditor / Read-Only Officer',
          designation: cleanDesignation,
          assignedDistrict: cleanDistrict,
          assignedDistricts: [cleanDistrict],
          assignedProjects: [],
          wideAccess: false,
          status: 'pending',
          roleApprovalStatus: 'pending',
          lastLoginAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        store.officers.push(newOfficer);
        persistMockStore();

        await submitRoleRequest(
          uid,
          cleanName,
          input.requestedRole,
          cleanDistrict,
          input.justification || `Registered in demo mode requesting ${input.requestedRole}`,
        );
        await recordAuditLog(
          newOfficer,
          'DEMO_OFFICER_REGISTERED',
          `users/${uid}`,
          `Registered demo officer ${cleanName} (${cleanEmail}) pending administrator activation.`,
        );

        await activateUid(uid);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Registration failed.');
        throw err;
      } finally {
        setSigningIn(false);
      }
    },
    [activateUid],
  );

  const signOutUser = useCallback(async () => {
    setError(null);
    try {
      window.localStorage.removeItem(SESSION_UID_KEY);
    } catch {
      // Ignore
    }
    setUserProfile(null);
    setPrivateInfo(null);
    setPermissions(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadOfficerSession(userProfile?.uid ?? null);
  }, [loadOfficerSession, userProfile?.uid]);

  const effectivePermissions = useMemo(() => {
    if (!userProfile || userProfile.status !== 'active') return null;
    return permissions ?? DEFAULT_ROLE_PERMISSIONS[userProfile.role];
  }, [permissions, userProfile]);

  const capabilities = useMemo(() => {
    if (!userProfile || userProfile.status !== 'active' || !effectivePermissions) return null;
    const caps = buildCapabilitiesFromPermissions(userProfile.role, effectivePermissions);
    caps.summary = ROLE_SUMMARIES[userProfile.role];
    return caps;
  }, [effectivePermissions, userProfile]);

  const can = useCallback(
    (module: RbacModule, action: PermissionAction) => {
      return hasModulePermission(effectivePermissions, module, action);
    },
    [effectivePermissions],
  );

  const value: AuthContextValue = {
    authReady,
    currentUser: userProfile,
    userProfile,
    privateInfo,
    permissions: effectivePermissions,
    capabilities,
    can,
    loading,
    signingIn,
    error,
    isDemoMode: true,
    signInAsDemoRole,
    signInWithEmail,
    registerDemoOfficer,
    signOutUser,
    refreshProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
