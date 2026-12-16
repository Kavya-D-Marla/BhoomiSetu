import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Download, FileCheck2, FileText, Plus, Upload, X } from 'lucide-react';
import {
  DOCUMENT_TYPE_LABELS,
  type AcquisitionProject,
  type DocumentCategory,
  type ParcelRecord,
  type ProjectDocumentRecord,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  createProjectDocument,
  listProjectDocuments,
  verifyProjectDocument,
} from '../services';

interface DocumentsPanelProps {
  projects: AcquisitionProject[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  parcels: ParcelRecord[];
}

export function DocumentsPanel({
  projects,
  selectedProjectId,
  onSelectProject,
  parcels,
}: DocumentsPanelProps) {
  const { userProfile, can } = useAuth();
  const [documents, setDocuments] = useState<ProjectDocumentRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [documentType, setDocumentType] = useState<DocumentCategory>('rtc_pahani');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [parcelId, setParcelId] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const selectedProject = projects.find((p) => p.id === selectedProjectId) || null;

  const canRegisterDoc = can('documents', 'create');
  const canVerifyDoc = can('documents', 'verify') || can('documents', 'approve');
  const canDownloadDoc = can('documents', 'read') || can('documents', 'export');

  const loadDocuments = useCallback(async (projectId: string | null) => {
    if (!projectId) {
      setDocuments([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const rows = await listProjectDocuments(projectId);
      setDocuments(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project documents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments(selectedProjectId);
  }, [selectedProjectId, loadDocuments]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedProject || !userProfile) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await createProjectDocument(
        selectedProject.id,
        {
          parcelId: parcelId || undefined,
          title,
          documentType,
          referenceNumber,
          isSyntheticDemo: selectedProject.isSyntheticDemo,
        },
        selectedFile,
        userProfile,
      );
      setNotice(
        res.localAttachmentSaved
          ? 'Document metadata & attachment preview saved in local demo store.'
          : 'Document metadata registered in local demo store.',
      );
      setTitle('');
      setReferenceNumber('');
      setParcelId('');
      setSelectedFile(null);
      setShowForm(false);
      await loadDocuments(selectedProject.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register document.');
    } finally {
      setSaving(false);
    }
  }

  async function handleVerify(docRecord: ProjectDocumentRecord, decision: 'verified' | 'rejected') {
    if (!selectedProject || !userProfile) return;
    setVerifyingId(docRecord.id);
    setError(null);
    try {
      await verifyProjectDocument(selectedProject.id, docRecord.id, decision, userProfile);
      await loadDocuments(selectedProject.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update document verification status.');
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleDownload(docRecord: ProjectDocumentRecord) {
    setDownloadingId(docRecord.id);
    setError(null);
    try {
      const content = JSON.stringify(
        {
          referenceNumber: docRecord.referenceNumber,
          title: docRecord.title,
          documentType: docRecord.documentType,
          verificationStatus: docRecord.verificationStatus,
          fileName: docRecord.fileName || null,
          ocrExtractedText: docRecord.ocrExtractedText || null,
          isDemoData: true,
        },
        null,
        2,
      );
      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${docRecord.referenceNumber.toLowerCase()}_demo_metadata.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export demo document metadata.');
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Acquisition Document Management &amp; Verification
          </h2>
          <p className="text-sm text-slate-600">
            Register RTC/Pahani extracts, survey sketches, legal orders, and local demo file attachments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select Corridor Project"
            value={selectedProjectId || ''}
            onChange={(e) => onSelectProject(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            {projects.length === 0 ? (
              <option value="">No projects available</option>
            ) : (
              projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectCode} — {p.primaryDistrict}
                </option>
              ))
            )}
          </select>

          {selectedProject && canRegisterDoc && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm ? 'Cancel' : 'Register Document'}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
          {error}
        </div>
      )}

      {notice && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-sm text-amber-800">
          {notice}
        </div>
      )}

      {showForm && canRegisterDoc && selectedProject && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <h3 className="font-display text-base font-semibold text-slate-900">
            Register Document for {selectedProject.projectCode}
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="doc-title" className="block text-xs font-medium text-slate-700 mb-1">
                Document Title
              </label>
              <input
                id="doc-title"
                type="text"
                required
                minLength={3}
                maxLength={160}
                placeholder="RTC Extract for Sy. No. 104/2A (Synthetic Demo)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label htmlFor="doc-type" className="block text-xs font-medium text-slate-700 mb-1">
                Document Category
              </label>
              <select
                id="doc-type"
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value as DocumentCategory)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                {Object.entries(DOCUMENT_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="doc-ref" className="block text-xs font-medium text-slate-700 mb-1">
                Official Reference / Folio Number
              </label>
              <input
                id="doc-ref"
                type="text"
                required
                minLength={2}
                maxLength={80}
                placeholder="SYN-RTC-2026-0041"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label htmlFor="doc-parcel" className="block text-xs font-medium text-slate-700 mb-1">
                Linked Parcel (Optional)
              </label>
              <select
                id="doc-parcel"
                value={parcelId}
                onChange={(e) => setParcelId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="">Corridor-wide (Not linked to a single parcel)</option>
                {parcels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.surveyNumber} — {p.village}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="doc-file" className="block text-xs font-medium text-slate-700 mb-1">
                Attach Document File (Demo Metadata Preview, max 50 MB)
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{selectedFile ? selectedFile.name : 'Choose PDF / Image / Document'}</span>
                  <input
                    id="doc-file"
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.csv,.geojson"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    className="sr-only"
                  />
                </label>
                {selectedFile && (
                  <span className="font-mono text-xs text-slate-500">
                    {(selectedFile.size / 1024).toFixed(1)} KB
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md"
            >
              <FileCheck2 className="w-4 h-4" />
              <span>{saving ? 'Registering...' : 'Save Document Record'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : !selectedProject ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Select or create a corridor project to manage its acquisition documents.
          </div>
        ) : documents.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileText className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-900">
              No acquisition documents registered for {selectedProject.projectCode}
            </p>
            <p className="text-xs text-slate-500">
              Register RTC extracts, survey sketches, or court orders to track verification status.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Reference &amp; Title</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Attachment</th>
                  <th className="py-3 px-4">Verification</th>
                  <th className="py-3 px-4 text-right">Review &amp; Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {documents.map((docItem) => (
                  <tr key={docItem.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {docItem.referenceNumber}
                        {docItem.isSyntheticDemo && (
                          <span className="font-sans font-normal text-amber-700 ml-2">· Synthetic</span>
                        )}
                      </div>
                      <div className="text-sm font-medium text-slate-900 mt-0.5">{docItem.title}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      {DOCUMENT_TYPE_LABELS[docItem.documentType]}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {docItem.storagePath ? (
                        <div className="flex items-center gap-2">
                          <span className="text-emerald-800 font-medium">{docItem.fileName}</span>
                          {canDownloadDoc && (
                            <button
                              type="button"
                              disabled={downloadingId === docItem.id}
                              onClick={() => void handleDownload(docItem)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 border border-slate-300 hover:bg-slate-100 rounded"
                            >
                              <Download className="w-3 h-3" />
                              <span>{downloadingId === docItem.id ? '...' : 'File'}</span>
                            </button>
                          )}
                        </div>
                      ) : docItem.fileName ? (
                        <span className="text-slate-600">{docItem.fileName} (Metadata only)</span>
                      ) : (
                        <span className="text-slate-400">Reference metadata</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span
                        className={
                          docItem.verificationStatus === 'verified'
                            ? 'text-emerald-700'
                            : docItem.verificationStatus === 'rejected'
                              ? 'text-rose-700'
                              : 'text-amber-700'
                        }
                      >
                        {docItem.verificationStatus === 'verified'
                          ? 'Verified'
                          : docItem.verificationStatus === 'rejected'
                            ? 'Rejected'
                            : 'Pending Verification'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {canVerifyDoc && docItem.verificationStatus === 'pending_verification' ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={verifyingId === docItem.id}
                            onClick={() => void handleVerify(docItem, 'verified')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Verify</span>
                          </button>
                          <button
                            type="button"
                            disabled={verifyingId === docItem.id}
                            onClick={() => void handleVerify(docItem, 'rejected')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50 rounded"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
