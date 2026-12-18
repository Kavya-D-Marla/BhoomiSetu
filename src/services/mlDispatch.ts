import type { ApiResponse, HighwayMlPredictionRecord, HighwayMlTriggerSource } from '../types';
import { buildHighwayMlFeatures } from '../utils/highwayMlFeatures';
import {
  listAllProjectsUnscoped,
  listProjectCompensation,
  listProjectCorridorGeometries,
  listProjectLandowners,
  listProjectLegalCases,
  listProjectObjections,
  listProjectParcels,
} from './dataService';
import { mlService } from './mlService';

/**
 * Collects the latest project, mapped corridor geometry, parcels, landowners,
 * objections, legal cases, and compensation records, builds the exact 21-feature
 * payload, and dispatches it automatically to `mlService.predictHighwayDelay`.
 */
export async function dispatchProjectToMlModel(
  projectId: string,
  triggerSource: HighwayMlTriggerSource,
): Promise<ApiResponse<HighwayMlPredictionRecord>> {
  const [projects, corridors, parcels, landowners, objections, legalCases, compensationRecords] =
    await Promise.all([
      listAllProjectsUnscoped(),
      listProjectCorridorGeometries(projectId),
      listProjectParcels(projectId),
      listProjectLandowners(projectId),
      listProjectObjections(projectId),
      listProjectLegalCases(projectId),
      listProjectCompensation(projectId),
    ]);

  const project = projects.find((p) => p.id === projectId);
  if (!project) {
    throw new Error(`Project ${projectId} not found for ML feature dispatch.`);
  }

  const features = buildHighwayMlFeatures({
    project,
    corridor: corridors[0] || null,
    parcels,
    landowners,
    objections,
    legalCases,
    compensationRecords,
  });

  return mlService.predictHighwayDelay(project.id, project.projectCode, features, triggerSource, parcels);
}
