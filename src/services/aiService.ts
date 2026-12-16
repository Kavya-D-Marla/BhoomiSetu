import {
  createDemoSuccessResponse,
  type AIAnalysisResult,
  type ApiResponse,
  type Document,
  type Parcel,
} from '../types';
import type { IAiService } from './contracts';
import { getMockStore } from './mockStore';

/**
 * Module 3 – AI Intelligence Service Adapter (DEMO MOCK IMPLEMENTATION)
 * Branch owner: `feature/ai`
 *
 * Replace these methods with Document OCR, RAG, or LLM API calls
 * without rewriting UI components in `src/modules/ai`.
 */
export const aiService: IAiService = {
  async getStatus() {
    return {
      provider: 'demo_mock' as const,
      configured: false,
      isDemoData: true,
      notice:
        'DEMO DATA MODE: External LLM / OCR pipeline is not connected. Showing simulated document intelligence, OCR extraction, and advisory recommendations.',
    };
  },

  async analyzeDocument(
    projectId: string,
    document: Document,
    linkedParcel?: Parcel | null,
  ): Promise<ApiResponse<AIAnalysisResult>> {
    const ocrFields: AIAnalysisResult['ocrFields'] = [
      {
        field: 'Document Reference',
        extractedValue: document.referenceNumber,
        registryValue: document.referenceNumber,
        matchesRegistry: true,
        confidence: document.ocrConfidence ?? 0.92,
      },
      {
        field: 'Survey Number',
        extractedValue: linkedParcel?.surveyNumber || 'Not linked in registry',
        registryValue: linkedParcel?.surveyNumber || 'Corridor-level',
        matchesRegistry: Boolean(linkedParcel),
        confidence: 0.94,
      },
      {
        field: 'Affected / Recorded Extent',
        extractedValue: linkedParcel
          ? `${linkedParcel.affectedAreaSqM.toLocaleString()} sq.m`
          : 'N/A',
        registryValue: linkedParcel
          ? `${(linkedParcel.verifiedMeasurementSqM ?? linkedParcel.affectedAreaSqM).toLocaleString()} sq.m`
          : 'N/A',
        matchesRegistry: linkedParcel ? !linkedParcel.boundaryMismatchFlag : true,
        confidence: linkedParcel?.boundaryMismatchFlag ? 0.81 : 0.95,
      },
      {
        field: 'Land Classification',
        extractedValue: linkedParcel?.landType || document.documentType,
        registryValue: linkedParcel?.landType || document.documentType,
        matchesRegistry: true,
        confidence: 0.91,
      },
    ];

    const verificationChecks: AIAnalysisResult['verificationChecks'] = [
      {
        checkName: 'Folio & Reference Integrity',
        status: 'passed',
        detail: `Reference ${document.referenceNumber} conforms to BhoomiSetu Karnataka document index format.`,
      },
      {
        checkName: 'Parcel Area & Boundary Cross-Check',
        status: linkedParcel?.boundaryMismatchFlag ? 'requires_officer_review' : 'passed',
        detail: linkedParcel?.boundaryMismatchFlag
          ? `Boundary mismatch flagged on ${linkedParcel.surveyNumber}; officer review required before award confirmation.`
          : 'No measurement discrepancy detected between extracted fields and parcel registry.',
      },
      {
        checkName: 'Statutory Approval Gate',
        status: document.verificationStatus === 'verified' ? 'passed' : 'warning',
        detail:
          document.verificationStatus === 'verified'
            ? 'Document already verified by authorized officer.'
            : 'Pending human officer verification in Documents tab.',
      },
    ];

    return createDemoSuccessResponse(
      {
        id: `ai_doc_${document.id}`,
        projectId,
        documentId: document.id,
        queryText: `Document Intelligence & OCR scan for ${document.title}`,
        summary:
          document.ocrExtractedText ||
          `DEMO OCR SUMMARY: Parsed ${document.title} (${document.referenceNumber}) with ${(
            (document.ocrConfidence ?? 0.9) * 100
          ).toFixed(0)}% simulated confidence.`,
        ocrFields,
        verificationChecks,
        recommendations: [
          {
            id: 'rec_doc_1',
            priority: linkedParcel?.boundaryMismatchFlag ? 'high' : 'medium',
            category: 'survey',
            title: linkedParcel?.boundaryMismatchFlag
              ? 'Schedule Joint Phodi / Tippan Reconciliation'
              : 'Attach Verified Document to Compensation Dossier',
            rationale: linkedParcel?.boundaryMismatchFlag
              ? `Parcel ${linkedParcel.surveyNumber} exhibits a flagged boundary variance that can delay award finalization.`
              : 'Verified document metadata can proceed to statutory acquisition review.',
            humanApprovalRequired: true,
          },
        ],
        isDemoData: true,
        disclaimer:
          'DEMO DATA: Simulated OCR & verification assistance output. Official verification must be performed by an authorized officer.',
        generatedAt: new Date().toISOString(),
      },
      'DEMO DATA: Document intelligence output is simulated.',
    );
  },

  async runNaturalLanguageQuery(
    projectId: string,
    queryText: string,
  ): Promise<ApiResponse<AIAnalysisResult>> {
    const store = getMockStore();
    const project = store.projects.find((p) => p.id === projectId) || store.projects[0];
    const parcels = store.parcels.filter((p) => p.projectId === project?.id);
    const objections = store.objections.filter((o) => o.projectId === project?.id);
    const legalCases = store.legalCases.filter((l) => l.projectId === project?.id);
    const docs = store.documents.filter((d) => d.projectId === project?.id);

    const q = queryText.toLowerCase();
    const mismatches = parcels.filter((p) => p.boundaryMismatchFlag);
    const activeStays = legalCases.filter((l) => l.stayOrderActive);
    const pendingDocs = docs.filter((d) => d.verificationStatus !== 'verified');

    let summary = '';
    if (q.includes('delay') || q.includes('risk') || q.includes('bottleneck')) {
      summary = `DEMO ASSISTANT (${project?.projectCode}): Identified ${mismatches.length} parcel boundary mismatch(es), ${objections.filter((o) => o.status !== 'resolved').length} open objection(s), and ${activeStays.length} active court stay order(s). Primary schedule risk: ${activeStays.length > 0 ? activeStays[0].caseNumber : mismatches[0]?.surveyNumber || 'routine survey progression'}.`;
    } else if (q.includes('document') || q.includes('ocr') || q.includes('verify')) {
      summary = `DEMO ASSISTANT (${project?.projectCode}): ${docs.length} document(s) registered; ${pendingDocs.length} pending officer verification. ${pendingDocs.map((d) => d.referenceNumber).join(', ') || 'All current files verified.'}`;
    } else if (q.includes('legal') || q.includes('stay') || q.includes('court')) {
      summary = `DEMO ASSISTANT (${project?.projectCode}): ${legalCases.length} legal case(s) logged (${activeStays.length} active stay order). ${legalCases.map((l) => `${l.caseNumber}: ${l.clearanceStatus}`).join(' | ') || 'No active litigation.'}`;
    } else {
      summary = `DEMO ASSISTANT (${project?.projectCode}): Corridor covers ${project?.totalLengthKm} km in ${project?.primaryDistrict} (${project?.proposedRowMeters}m proposed RoW), with ${parcels.length} parcel(s), ${objections.length} objection(s), and ${docs.length} document(s) in the local demo store.`;
    }

    const recommendations = await this.getProjectRecommendations(project?.id || projectId);

    return createDemoSuccessResponse(
      {
        id: `ai_nlq_${Date.now().toString(36)}`,
        projectId: project?.id || projectId,
        queryText,
        summary,
        ocrFields: [],
        verificationChecks: [
          {
            checkName: 'Grounding Against Local Demo Store',
            status: 'passed',
            detail: `Synthesized from ${parcels.length} parcels, ${docs.length} documents, ${objections.length} objections, and ${legalCases.length} legal records.`,
          },
        ],
        recommendations: recommendations.data || [],
        isDemoData: true,
        disclaimer:
          'DEMO DATA: Simulated natural language response grounded on mock records. Connect an LLM/RAG endpoint in src/services/aiService.ts for production use.',
        generatedAt: new Date().toISOString(),
      },
      'DEMO DATA: Natural language query response is simulated.',
    );
  },

  async getProjectRecommendations(
    projectId: string,
  ): Promise<ApiResponse<AIAnalysisResult['recommendations']>> {
    const store = getMockStore();
    const parcels = store.parcels.filter((p) => p.projectId === projectId);
    const legalCases = store.legalCases.filter((l) => l.projectId === projectId);
    const docs = store.documents.filter((d) => d.projectId === projectId);
    const objections = store.objections.filter((o) => o.projectId === projectId);

    const recs: AIAnalysisResult['recommendations'] = [];

    if (legalCases.some((l) => l.stayOrderActive)) {
      recs.push({
        id: 'rec_legal_stay',
        priority: 'high',
        category: 'legal',
        title: 'File Compliance Affidavit for Active Stay Order',
        rationale:
          'Active court stay orders halt parcel possession. Coordinate Legal Officer & Forest/Revenue teams to submit joint clearance status.',
        humanApprovalRequired: true,
      });
    }

    if (parcels.some((p) => p.boundaryMismatchFlag)) {
      recs.push({
        id: 'rec_survey_mismatch',
        priority: 'high',
        category: 'survey',
        title: 'Resolve Flagged Tippan / Village Map Boundary Mismatches',
        rationale:
          'Conduct joint measurement verification on mismatched parcels before locking final compensation awards.',
        humanApprovalRequired: true,
      });
    }

    if (docs.some((d) => d.verificationStatus === 'pending_verification')) {
      recs.push({
        id: 'rec_doc_verify',
        priority: 'medium',
        category: 'compensation',
        title: 'Complete Pending RTC & Sketch Document Verification',
        rationale:
          'Unverified title/sketch attachments delay RFCTLARR award approval.',
        humanApprovalRequired: true,
      });
    }

    if (objections.some((o) => o.status === 'open' || o.status === 'under_review')) {
      recs.push({
        id: 'rec_stakeholder_hearing',
        priority: 'medium',
        category: 'stakeholder',
        title: 'Convene Statutory Sec 15 Objection Hearing',
        rationale:
          'Early landowner hearing resolution reduces downstream litigation referrals.',
        humanApprovalRequired: true,
      });
    }

    if (recs.length === 0) {
      recs.push({
        id: 'rec_routine_track',
        priority: 'low',
        category: 'survey',
        title: 'Proceed to Next Statutory Acquisition Milestone',
        rationale: 'No high-severity blockers detected in current mock corridor records.',
        humanApprovalRequired: true,
      });
    }

    return createDemoSuccessResponse(
      recs,
      'DEMO DATA: Advisory recommendations generated from mock rules.',
    );
  },
};
