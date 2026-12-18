import assert from 'node:assert/strict';
import { createServer } from 'vite';

global.window = { localStorage: { getItem: () => null, setItem: () => {} }, setTimeout };
const vite = await createServer({
  configFile: false, envFile: false, server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { generateRoadParcelDivision } = await vite.ssrLoadModule('/src/modules/gis/services/roadParcelDivisionService.ts');
  const { mlService } = await vite.ssrLoadModule('/src/services/mlService.ts');
  const alignmentPoints = [{ lat: 13, lng: 77 }, { lat: 13.01, lng: 77 }];
  const { parcels } = generateRoadParcelDivision({
    alignmentPoints, startPoint: { point: alignmentPoints[0] }, endPoint: { point: alignmentPoints[1] },
    district: 'Bengaluru Rural', highwayNumber: 'TEST', proposedRowMeters: 60,
    sidesToDivide: 'both', parcelSpacingMeters: 100, randomSeed: 42, waypoints: [],
  });
  assert.ok(parcels.length > 1);
  const { buildHighwayMlFeatures } = await vite.ssrLoadModule('/src/utils/highwayMlFeatures.ts');
  const { listAllProjectsUnscoped } = await vite.ssrLoadModule('/src/services/dataService.ts');
  const [project] = await listAllProjectsUnscoped();
  const features = buildHighwayMlFeatures({ project, parcels, corridor: null, landowners: [], objections: [], legalCases: [], compensationRecords: [] });
  const { data } = await mlService.predictHighwayDelay(project.id, project.projectCode, features, 'manual', parcels);
  console.log(data.notice, data.predictedDelayDays);
  assert.equal(data.provider, 'fastapi');
  assert.ok(data.endpointUrl.endsWith('/api/ml/parcels'));
  assert.ok(Number.isInteger(data.predictedDelayDays));
  assert.equal((await mlService.getLatestHighwayPrediction(project.id)).id, data.id);
} finally {
  await vite.close();
}
