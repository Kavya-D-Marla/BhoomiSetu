import type {
  AcquisitionStage,
  CompensationRecord,
  Corridor,
  HighwayMlFeatures,
  Landowner,
  LegalCaseRecord,
  ObjectionRecord,
  Parcel,
  Project,
} from '../types';

const SQM_PER_ACRE = 4046.8564224;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

export interface BuildHighwayMlFeaturesInput {
  project: Project;
  corridor?: Corridor | null;
  parcels: Parcel[];
  landowners: Landowner[];
  objections: ObjectionRecord[];
  legalCases: LegalCaseRecord[];
  compensationRecords: CompensationRecord[];
  referenceDate?: Date;
}

export const HIGHWAY_ML_FEATURE_LIST: Array<{
  key: keyof HighwayMlFeatures;
  description: string;
}> = [
  { key: 'districts_covered_count', description: 'Number of districts covered by the highway' },
  { key: 'primary_district', description: 'Main district through which the highway passes' },
  { key: 'total_land_area_acres', description: 'Total land area required in acres' },
  { key: 'total_parcels', description: 'Total number of land parcels' },
  { key: 'total_landowners', description: 'Total number of landowners' },
  { key: 'agricultural_pct', description: 'Agricultural land share (0–1)' },
  { key: 'residential_pct', description: 'Residential land share (0–1)' },
  { key: 'commercial_pct', description: 'Commercial land share (0–1)' },
  { key: 'industrial_pct', description: 'Industrial land share (0–1)' },
  { key: 'mixed_pct', description: 'Mixed-use land share (0–1)' },
  { key: 'ownership_record_issue_count', description: 'Number of land ownership record issues' },
  { key: 'compensation_dispute_count', description: 'Number of compensation disputes' },
  { key: 'alignment_objection_count', description: 'Number of highway alignment objections' },
  { key: 'pending_objections_at_prediction', description: 'Number of objections pending at prediction time' },
  { key: 'pending_court_cases_at_prediction', description: 'Number of pending court cases at prediction time' },
  { key: 'elapsed_days_at_prediction', description: 'Number of days elapsed at prediction time' },
  { key: 'survey_progress_pct_at_prediction', description: 'Percentage of survey completed (0–100)' },
  { key: 'survey_completed_by_prediction', description: 'Whether survey was completed (0 or 1)' },
  { key: 'compensation_progress_pct_at_prediction', description: 'Percentage of compensation progress (0–100)' },
  { key: 'compensation_completed_by_prediction', description: 'Whether compensation was completed (0 or 1)' },
  { key: 'planned_duration_days', description: 'Planned duration of the land acquisition process' },
];

function parseDateSafe(value?: string): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function diffDays(start: Date, end: Date): number {
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / MS_PER_DAY));
}

function estimateSurveyPctFromStage(stage: AcquisitionStage): number {
  switch (stage) {
    case 'planning':
      return 0;
    case 'notification_4_1':
      return 20;
    case 'survey_verification':
      return 60;
    case 'declaration_6_1':
    case 'award_compensation':
    case 'possession_complete':
      return 100;
  }
}

function estimateCompensationPctFromStage(stage: AcquisitionStage): number {
  switch (stage) {
    case 'award_compensation':
      return 65;
    case 'possession_complete':
      return 100;
    default:
      return 0;
  }
}

/**
 * Computes the exact 21-feature Highway_Level ML input vector from project details,
 * mapped corridor geometry, parcels, landowners, objections, legal cases, and compensation records.
 */
export function buildHighwayMlFeatures({
  project,
  corridor,
  parcels,
  landowners,
  objections,
  legalCases,
  compensationRecords,
  referenceDate = new Date(),
}: BuildHighwayMlFeaturesInput): HighwayMlFeatures {
  const distinctDistricts = new Set<string>();
  if (project.primaryDistrict.trim()) {
    distinctDistricts.add(project.primaryDistrict.trim().toLowerCase());
  }
  for (const parcel of parcels) {
    if (parcel.district.trim()) {
      distinctDistricts.add(parcel.district.trim().toLowerCase());
    }
  }
  const districtsCoveredCount = Math.max(
    1,
    project.districtsCoveredCount && project.districtsCoveredCount > 0
      ? Math.round(project.districtsCoveredCount)
      : distinctDistricts.size,
  );

  // Required land area in acres (prefer mapped corridor additional/proposed acres, then parcel sum, then RoW formula)
  const parcelAffectedSqM = parcels.reduce((sum, p) => sum + Math.max(0, p.affectedAreaSqM), 0);
  const corridorAdditionalAcres = corridor?.additionalLandAcres ?? 0;
  const corridorProposedAcres = corridor ? corridor.proposedAreaSqM / SQM_PER_ACRE : 0;
  const effectiveAdditionalWidth = Math.max(
    0,
    project.proposedRowMeters - (project.projectType === 'new_road' ? 0 : project.existingRowMeters),
  );
  const fallbackWidth = effectiveAdditionalWidth > 0 ? effectiveAdditionalWidth : project.proposedRowMeters;
  const formulaAcres = (project.totalLengthKm * 1000 * fallbackWidth) / SQM_PER_ACRE;

  const totalLandAreaAcres = Number(
    (
      corridorAdditionalAcres > 0
        ? corridorAdditionalAcres
        : corridorProposedAcres > 0
          ? corridorProposedAcres
          : parcelAffectedSqM > 0
            ? parcelAffectedSqM / SQM_PER_ACRE
            : formulaAcres
    ).toFixed(2),
  );

  const totalParcels = parcels.length;
  const distinctOwnerKeys = new Set<string>();
  for (const owner of landowners) {
    distinctOwnerKeys.add(owner.id);
  }
  for (const parcel of parcels) {
    if (parcel.landownerId) {
      distinctOwnerKeys.add(parcel.landownerId);
    } else if (parcel.landownerName) {
      distinctOwnerKeys.add(`${parcel.id}:${parcel.landownerName}`);
    }
  }
  const parcelMlOwnerSum = parcels.reduce(
    (sum, p) => sum + Math.max(0, Math.round(p.mlFeatures?.total_landowners ?? 0)),
    0,
  );
  const totalLandowners =
    landowners.length > 0
      ? distinctOwnerKeys.size
      : parcelMlOwnerSum > 0
        ? Math.max(distinctOwnerKeys.size, parcelMlOwnerSum)
        : distinctOwnerKeys.size;

  // Land type shares (0..1 fractions matching Highway_Level)
  const landWeights = {
    agricultural: 0,
    residential: 0,
    commercial: 0,
    industrial: 0,
    mixed: 0,
  };

  if (parcels.length > 0) {
    const useAreaWeight = parcelAffectedSqM > 0;
    for (const parcel of parcels) {
      const weight = useAreaWeight ? Math.max(0, parcel.affectedAreaSqM) : 1;
      if (parcel.landType === 'agricultural') landWeights.agricultural += weight;
      else if (parcel.landType === 'residential') landWeights.residential += weight;
      else if (parcel.landType === 'commercial') landWeights.commercial += weight;
      else if (parcel.landType === 'industrial') landWeights.industrial += weight;
      else landWeights.mixed += weight;
    }
  }

  const totalWeight =
    landWeights.agricultural +
    landWeights.residential +
    landWeights.commercial +
    landWeights.industrial +
    landWeights.mixed;

  const roundShare = (value: number): number =>
    totalWeight > 0 ? Number((value / totalWeight).toFixed(3)) : 0;

  const agriculturalPct = roundShare(landWeights.agricultural);
  const residentialPct = roundShare(landWeights.residential);
  const commercialPct = roundShare(landWeights.commercial);
  const industrialPct = roundShare(landWeights.industrial);
  const mixedPct =
    totalWeight > 0
      ? Number(
          Math.max(0, 1 - (agriculturalPct + residentialPct + commercialPct + industrialPct)).toFixed(3),
        )
      : 0;

  // Issue & objection counts (combine explicit registry records with generated parcel ML attributes)
  const mismatchParcelIds = new Set(
    parcels.filter((p) => p.boundaryMismatchFlag).map((p) => p.id),
  );
  const ownershipObjectionsOutsideMismatch = objections.filter(
    (o) => o.objectionCategory === 'ownership' && (!o.parcelId || !mismatchParcelIds.has(o.parcelId)),
  ).length;
  const parcelMlOwnershipIssues = parcels.reduce(
    (sum, p) => sum + Math.max(0, Math.round(p.mlFeatures?.ownership_record_issue_count ?? 0)),
    0,
  );
  const ownershipRecordIssueCount = Math.max(
    mismatchParcelIds.size + ownershipObjectionsOutsideMismatch,
    parcelMlOwnershipIssues,
  );

  const disputedCompParcelIds = new Set(
    compensationRecords
      .filter((c) => c.paymentStatus === 'disputed')
      .map((c) => c.parcelId || c.id),
  );
  const compLegalOutside = legalCases.filter(
    (l) =>
      l.disputeType === 'compensation_reference' &&
      (!l.parcelId || !disputedCompParcelIds.has(l.parcelId)),
  ).length;
  const valuationObjectionsOutside = objections.filter(
    (o) =>
      o.objectionCategory === 'valuation' &&
      (!o.parcelId || !disputedCompParcelIds.has(o.parcelId)),
  ).length;
  const parcelMlCompDisputes = parcels.reduce(
    (sum, p) => sum + Math.max(0, Math.round(p.mlFeatures?.compensation_dispute_count ?? 0)),
    0,
  );
  const compensationDisputeCount = Math.max(
    disputedCompParcelIds.size + compLegalOutside + valuationObjectionsOutside,
    parcelMlCompDisputes,
  );

  const parcelMlAlignmentObjections = parcels.reduce(
    (sum, p) => sum + Math.max(0, Math.round(p.mlFeatures?.alignment_objection_count ?? 0)),
    0,
  );
  const alignmentObjectionCount = Math.max(
    objections.filter(
      (o) => o.objectionCategory !== 'ownership' && o.objectionCategory !== 'valuation',
    ).length,
    parcelMlAlignmentObjections,
  );

  const parcelMlPendingObjections = parcels.reduce(
    (sum, p) => sum + Math.max(0, Math.round(p.mlFeatures?.pending_objections_at_prediction ?? 0)),
    0,
  );
  const pendingObjectionsAtPrediction = Math.max(
    objections.filter((o) => o.status === 'open' || o.status === 'under_review').length,
    parcelMlPendingObjections,
  );

  const parcelMlCourtCases = parcels.reduce(
    (sum, p) => sum + Math.max(0, Math.round(p.mlFeatures?.pending_court_cases_at_prediction ?? 0)),
    0,
  );
  const pendingCourtCasesAtPrediction = Math.max(
    legalCases.filter((l) => l.clearanceStatus !== 'cleared').length,
    parcelMlCourtCases,
  );

  // Timeline & progress metrics
  const startDate =
    parseDateSafe(project.acquisitionStartDate) ||
    parseDateSafe(project.createdAt) ||
    referenceDate;
  const calendarElapsedDays = diffDays(startDate, referenceDate);
  const parcelsWithElapsed = parcels.filter(
    (p) => typeof p.mlFeatures?.elapsed_days_at_prediction === 'number',
  );
  const elapsedDaysAtPrediction =
    calendarElapsedDays > 0
      ? calendarElapsedDays
      : parcelsWithElapsed.length > 0
        ? Math.round(
            parcelsWithElapsed.reduce(
              (sum, p) => sum + (p.mlFeatures?.elapsed_days_at_prediction ?? 0),
              0,
            ) / parcelsWithElapsed.length,
          )
        : 0;

  const verifiedParcelsCount = parcels.filter(
    (p) => p.intersectionStatus !== 'gis_candidate',
  ).length;
  const parcelsWithSurveyPct = parcels.filter(
    (p) => typeof p.mlFeatures?.survey_progress_pct_at_prediction === 'number',
  );
  const surveyProgressPct =
    parcels.length > 0
      ? verifiedParcelsCount > 0 || parcelsWithSurveyPct.length === 0
        ? Number(((verifiedParcelsCount / parcels.length) * 100).toFixed(1))
        : Number(
            (
              parcelsWithSurveyPct.reduce(
                (sum, p) => sum + (p.mlFeatures?.survey_progress_pct_at_prediction ?? 0),
                0,
              ) / parcelsWithSurveyPct.length
            ).toFixed(1),
          )
      : estimateSurveyPctFromStage(project.acquisitionStage);

  const surveyCompletedByPrediction: 0 | 1 = surveyProgressPct >= 100 ? 1 : 0;

  const parcelsWithCompPct = parcels.filter(
    (p) => typeof p.mlFeatures?.compensation_progress_pct_at_prediction === 'number',
  );
  let compensationProgressPct: number;
  if (compensationRecords.length > 0) {
    const completedComp = compensationRecords.filter(
      (c) => c.paymentStatus === 'approved' || c.paymentStatus === 'disbursed',
    ).length;
    compensationProgressPct = Number(((completedComp / compensationRecords.length) * 100).toFixed(1));
  } else if (parcels.some((p) => p.intersectionStatus === 'acquired')) {
    const acquiredCount = parcels.filter((p) => p.intersectionStatus === 'acquired').length;
    compensationProgressPct = Number(((acquiredCount / parcels.length) * 100).toFixed(1));
  } else if (parcelsWithCompPct.length > 0) {
    compensationProgressPct = Number(
      (
        parcelsWithCompPct.reduce(
          (sum, p) => sum + (p.mlFeatures?.compensation_progress_pct_at_prediction ?? 0),
          0,
        ) / parcelsWithCompPct.length
      ).toFixed(1),
    );
  } else {
    compensationProgressPct = estimateCompensationPctFromStage(project.acquisitionStage);
  }

  const compensationCompletedByPrediction: 0 | 1 = compensationProgressPct >= 100 ? 1 : 0;

  const targetDate = parseDateSafe(project.targetCompletionDate);
  const parcelMlPlannedDays = parcels.reduce(
    (maxDays, p) => Math.max(maxDays, Math.round(p.mlFeatures?.planned_duration_days ?? 0)),
    0,
  );
  const derivedPlannedDays =
    targetDate && targetDate.getTime() > startDate.getTime()
      ? diffDays(startDate, targetDate)
      : parcelMlPlannedDays > 0
        ? parcelMlPlannedDays
        : 365;
  const plannedDurationDays = Math.max(
    1,
    project.plannedDurationDays && project.plannedDurationDays > 0
      ? Math.round(project.plannedDurationDays)
      : derivedPlannedDays,
  );

  return {
    districts_covered_count: districtsCoveredCount,
    primary_district: project.primaryDistrict,
    total_land_area_acres: totalLandAreaAcres,
    total_parcels: totalParcels,
    total_landowners: totalLandowners,
    agricultural_pct: agriculturalPct,
    residential_pct: residentialPct,
    commercial_pct: commercialPct,
    industrial_pct: industrialPct,
    mixed_pct: mixedPct,
    ownership_record_issue_count: ownershipRecordIssueCount,
    compensation_dispute_count: compensationDisputeCount,
    alignment_objection_count: alignmentObjectionCount,
    pending_objections_at_prediction: pendingObjectionsAtPrediction,
    pending_court_cases_at_prediction: pendingCourtCasesAtPrediction,
    elapsed_days_at_prediction: elapsedDaysAtPrediction,
    survey_progress_pct_at_prediction: surveyProgressPct,
    survey_completed_by_prediction: surveyCompletedByPrediction,
    compensation_progress_pct_at_prediction: compensationProgressPct,
    compensation_completed_by_prediction: compensationCompletedByPrediction,
    planned_duration_days: plannedDurationDays,
  };
}
