/**
 * Synthetic GIS Dataset Generator
 *
 * Generates synthetic GIS datasets with multiple export formats.
 *
 * Features:
 * - Export parcels to multiple formats (CSV, Excel, GeoJSON)
 * - Generate data quality reports
 * - Create data dictionaries
 * - Track dataset metadata and statistics
 */

import type {
  SyntheticParcelRecord,
  SyntheticParcelGenerationConfig,
  SyntheticGisDatasetResult,
} from '../types/syntheticGIS';

/**
 * Generate a complete synthetic GIS dataset result
 */
export function generateSyntheticGISDataset(
  parcels: SyntheticParcelRecord[],
  config: SyntheticParcelGenerationConfig,
  randomSeed?: number,
): SyntheticGisDatasetResult {
  const result: SyntheticGisDatasetResult = {
    metadata: {
      generation_date: new Date().toISOString(),
      random_seed: randomSeed ?? Date.now(),
      state: config.state,
      district: config.district,
      project_id: config.project_id,
      highway_id: config.highway_id,
      section_id: config.section_id,
      total_parcels: parcels.length,
      is_synthetic: true,
      data_source: 'SYNTHETIC_DEMO',
      version: '1.0.0',
    },
    config: {
      corridor_length_km: config.corridor_length_km,
      proposed_row_meters: config.proposed_row_meters,
      parcel_count: config.parcel_count,
      target_mean_area_sqm: config.target_mean_area_sqm,
      parcel_variability: config.parcel_variability,
      risk_assortment: config.risk_assortment,
      risk_variability: config.risk_variability,
    },
    parcels: parcels,
    statistics: calculateStatistics(parcels),
    data_quality_report: generateDataQualityReport(parcels, config),
    data_dictionary: generateDataDictionary(config, parcels),
  };

  return result;
}

/**
 * Calculate statistics for the parcel dataset
 */
function calculateStatistics(parcels: SyntheticParcelRecord[]) {
  const parcelCount = parcels.length;
  const agIndices = parcels.filter((p) => p.gis.land_type === 'agricultural').length;
  const resIndices = parcels.filter((p) => p.gis.land_type === 'residential').length;
  const forestIndices = parcels.filter((p) => p.gis.land_type === 'forest').length;

  let totalArea = 0;
  let minArea = Infinity;
  let maxArea = 0;
  const areaByLandType: { [key: string]: { total: number; count: number } } = {
    agricultural: { total: 0, count: 0 },
    residential: { total: 0, count: 0 },
    forest: { total: 0, count: 0 },
  };

  parcels.forEach((p) => {
    const area = p.gis.parcel_area_sqm;
    totalArea += area;
    minArea = Math.min(minArea, area);
    maxArea = Math.max(maxArea, area);

    if (areaByLandType[p.gis.land_type]) {
      areaByLandType[p.gis.land_type].total += area;
      areaByLandType[p.gis.land_type].count++;
    }
  });

  const avgArea = parcelCount > 0 ? totalArea / parcelCount : 0;

  let totalDelay = 0;
  let minDelay = Infinity;
  let maxDelay = 0;
  const delayByStatus: { [key: string]: { total: number; count: number } } = {
    on_track: { total: 0, count: 0 },
    at_risk: { total: 0, count: 0 },
    delayed: { total: 0, count: 0 },
    severely_delayed: { total: 0, count: 0 },
  };

  parcels.forEach((p) => {
    const delay = p.risk_delay.actual_delay_days;
    totalDelay += delay;
    minDelay = Math.min(minDelay, delay);
    maxDelay = Math.max(maxDelay, delay);

    if (delayByStatus[p.risk_delay.delay_status]) {
      delayByStatus[p.risk_delay.delay_status].total += delay;
      delayByStatus[p.risk_delay.delay_status].count++;
    }
  });

  const avgDelay = parcelCount > 0 ? totalDelay / parcelCount : 0;

  let avgRiskScore = 0;
  parcels.forEach((p) => {
    avgRiskScore += p.risk_delay.risk_score;
  });
  avgRiskScore = parcelCount > 0 ? avgRiskScore / parcelCount : 0;

  let totalCompensation = 0;
  parcels.forEach((p) => {
    totalCompensation += p.acquisition.initial_compensation_estimate ?? 0;
  });

  return {
    parcel_count: parcelCount,
    // Land type distribution
    agricultural_parcel_count: agIndices,
    agricultural_area_hectares: areaByLandType.agricultural.total / 10000,
    residential_parcel_count: resIndices,
    residential_area_hectares: areaByLandType.residential.total / 10000,
    forest_parcel_count: forestIndices,
    forest_area_hectares: areaByLandType.forest.total / 10000,
    // Area statistics
    total_area_ha: totalArea / 10000,
    average_area_ha: avgArea / 10000,
    min_area_ha: minArea === Infinity ? 0 : minArea / 10000,
    max_area_ha: maxArea / 10000,
    // Delay statistics
    total_delay_days: totalDelay,
    average_delay_days: avgDelay,
    min_delay_days: minDelay === Infinity ? 0 : minDelay,
    max_delay_days: maxDelay,
    delay_distribution: {
      on_track: delayByStatus.on_track.count,
      at_risk: delayByStatus.at_risk.count,
      delayed: delayByStatus.delayed.count,
      severely_delayed: delayByStatus.severely_delayed.count,
    },
    risk_distribution: {
      low: parcels.filter((p) => p.risk_delay.risk_category === 'low').length,
      medium: parcels.filter((p) => p.risk_delay.risk_category === 'medium').length,
      high: parcels.filter((p) => p.risk_delay.risk_category === 'high').length,
      critical: parcels.filter((p) => p.risk_delay.risk_category === 'critical').length,
    },
    // Financial statistics
    total_compensation_estimated: totalCompensation, // in lakhs
    amm_per_lakh: parcelCount > 0 ? totalCompensation / parcelCount : 0, // Average Man-Lakhs
    // Operational statistics
    avg_risk_score: Number(avgRiskScore.toFixed(2)),
    avg_owners_per_parcel:
      parcelCount > 0 ? parcels.reduce((sum, p) => sum + p.acquisition.number_of_owners, 0) / parcelCount : 0,
    avg_cpl_per_parcel: parcelCount > 0 ? parcels.reduce((sum, p) => sum + (p.acquisition.initial_compensation_estimate ?? 0), 0) / parcelCount : 0,
    // Acquisition status
    acquisition_status_breakdown: {
      not_started: parcels.filter((p) => p.acquisition.acquisition_status === 'not_started').length,
      planning: parcels.filter((p) => p.acquisition.acquisition_status === 'planning').length,
      survey: parcels.filter((p) => p.acquisition.acquisition_status === 'survey').length,
      notification: parcels.filter((p) => p.acquisition.acquisition_status === 'notification').length,
    },
  };
}

/**
 * Generate data quality report
 */
function generateDataQualityReport(parcels: SyntheticParcelRecord[], config: SyntheticParcelGenerationConfig) {
  const issues: Array<{
    severity: 'high' | 'medium' | 'low';
    area: string;
    description: string;
  }> = [];

  // Check for duplicate parcel IDs
  const parcelIds = new Set<string>();
  parcels.forEach((p) => {
    if (parcelIds.has(p.identification.parcel_id)) {
      issues.push({
        severity: 'medium',
        area: 'Identifiers',
        description: `Duplicate parcel ID: ${p.identification.parcel_id}`,
      });
    }
    parcelIds.add(p.identification.parcel_id);
  });

  // Check for empty geometries
  parcels.forEach((p) => {
    if (!p.gis.geometry || p.gis.geometry.type !== 'Polygon' || p.gis.geometry.coordinates.length === 0) {
      issues.push({
        severity: 'high',
        area: 'Geometry',
        description: `Empty geometry for parcel ${p.identification.parcel_id}`,
      });
    }
  });

  // Check for invalid areas (> 100 hectares is unrealistic for a single parcel in a corridor)
  parcels.forEach((p) => {
    if (p.gis.parcel_area_sqm > 25000) {
      issues.push({
        severity: 'medium',
        area: 'Geometry',
        description: `Very large parcel (${(p.gis.parcel_area_sqm / 4046.86).toFixed(2)} acres) for parcel ${p.identification.parcel_id}`,
      });
    }
  });

  // Check for negative or zero areas
  parcels.forEach((p) => {
    if (p.gis.parcel_area_sqm <= 0) {
      issues.push({
        severity: 'high',
        area: 'Geometry',
        description: `Invalid area (zero/negative) for parcel ${p.identification.parcel_id}`,
      });
    }
  });

  // Check for negative risk scores
  parcels.forEach((p) => {
    if (p.risk_delay.risk_score < 0 || p.risk_delay.risk_score > 100) {
      issues.push({
        severity: 'medium',
        area: 'Risk/Loss Metrics',
        description: `Risk score out of range [0, 100] for parcel ${p.identification.parcel_id}`,
      });
    }
  });

  // Check for unrealistic delay values
  parcels.forEach((p) => {
    if (p.risk_delay.actual_delay_days < 0) {
      issues.push({
        severity: 'high',
        area: 'Risk/Loss Metrics',
        description: `Negative delay days for parcel ${p.identification.parcel_id}`,
      });
    }
    if (p.risk_delay.actual_delay_days > 365 && p.risk_delay.risk_category !== 'critical') {
      issues.push({
        severity: 'medium',
        area: 'Risk/Loss Metrics',
        description: `Delay days exceed 1 year for non-critical parcel ${p.identification.parcel_id}`,
      });
    }
  });

  // Check for mismatched tax/NDP status
  const parcelsWithTaxIssues = parcels.filter(
    (p) =>
      p.risk_delay.tax_ndp_status === 'owed' &&
      p.risk_delay.revenue_record_status === 'matching',
  );
  parcelsWithTaxIssues.forEach((p) => {
    issues.push({
      severity: 'medium',
      area: 'Revenue Records',
      description: `Tax/NDP status mismatch for parcel ${p.identification.parcel_id}`,
    });
  });

  return {
    total_parcels_checked: parcels.length,
    issues_count: issues.length,
    issues_by_severity: {
      high: issues.filter((i) => i.severity === 'high').length,
      medium: issues.filter((i) => i.severity === 'medium').length,
      low: issues.filter((i) => i.severity === 'low').length,
    },
    issues_by_area: issues.reduce((acc, issue) => {
      acc[issue.area] = (acc[issue.area] || 0) + 1;
      return acc;
    }, {} as { [key: string]: number }),
    issues,
  };
}

/**
 * Generate data dictionary
 */
function generateDataDictionary(config: SyntheticParcelGenerationConfig, parcels: SyntheticParcelRecord[]) {
  return {
    // Corridor and generation metadata
    project_id: {
      type: 'string',
      description: 'Project identification number',
      example: 'PRJ-2026-0123',
    },
    highway_id: {
      type: 'string',
      description: 'National highway identification number',
      example: 'NH-44',
    },
    section_id: {
      type: 'string',
      description: 'Section of the highway within this project',
      example: 'SEC-A01',
    },
    state: {
      type: 'string',
      description: 'State where the corridor is located',
      example: 'Karnataka',
    },
    district: {
      type: 'string',
      description: 'District within the state',
      example: 'Bengaluru Urban',
    },
    corridor_length_km: {
      type: 'number',
      description: 'Length of the corridor segment in kilometers',
      example: 15.5,
    },
    proposed_row_meters: {
      type: 'number',
      description: 'Width of Right of Way in meters',
      example: 45,
    },
    parcel_count: {
      type: 'number',
      description: 'Number of parcels generated',
      example: 100,
    },
    // Parcel identification
    parcel_id: {
      type: 'string',
      description: 'Unique identifier for this parcel',
      example: 'parcel_11234567',
    },
    survey_number: {
      type: 'string',
      description: 'Survey number assigned to this parcel (SY-{section_id}-{4-digit-range})',
      example: 'SY-SEC-A01-1234',
    },
    village: {
      type: 'string',
      description: 'Village name or locality within the district',
      example: 'Hennur',
    },
    // GIS attributes
    latitude: {
      type: 'number',
      description: 'Parcel center latitude coordinate (WGS84)',
      example: 13.027616,
    },
    longitude: {
      type: 'number',
      description: 'Parcel center longitude coordinate (WGS84)',
      example: 77.596572,
    },
    parcel_area_sqm: {
      type: 'number',
      description: 'Area of parcel in square meters',
      example: 12500.45,
    },
    parcel_area_acres: {
      type: 'number',
      description: 'Parcels area in acres',
      example: 3.0858,
    },
    land_type: {
      type: 'string',
      description: 'Type of land (agricultural, residential, forest)',
      enum: ['agricultural', 'residential', 'forest'],
      example: 'agricultural',
    },
    corridor_distance_m: {
      type: 'number',
      description: 'Distance from parcel center to corridor centerline in meters',
      example: 500.25,
    },
    geometry: {
      type: 'object',
      description: 'GeoJSON Polygon geometry',
      example: {
        type: 'Polygon',
        coordinates: [[[77.594, 13.025], [77.597, 13.025], [77.597, 13.030], [77.594, 13.030]]],
      },
    },
    // Acquisition attributes
    landowner_id: {
      type: 'string',
      description: 'Identifier for the landowner',
      example: 'owner_234567',
    },
    number_of_owners: {
      type: 'number',
      description: 'Number of landowners for this parcel',
      example: 1,
    },
    survey_status: {
      type: 'string',
      description: 'Current survey status (field_verified, pending)',
      enum: ['field_verified', 'pending'],
      example: 'pending',
    },
    compensation_status: {
      type: 'string',
      description: 'Current compensation status (assessment, draft_award, pending)',
      enum: ['assessment', 'draft_award', 'pending'],
      example: 'assessment',
    },
    acquisition_status: {
      type: 'string',
      description: 'Land acquisition stage',
      enum: ['notification', 'survey', 'planning', 'not_started'],
      example: 'notification',
    },
    initial_compensation_estimate: {
      type: 'number',
      description: 'Initial compensation estimate in Lakhs INR',
      example: 250.7,
    },
    // Risk and delay attributes
    delay_status: {
      type: 'string',
      description: 'Overall delay status',
      enum: ['on_track', 'at_risk', 'delayed', 'severely_delayed'],
      example: 'delayed',
    },
    actual_delay_days: {
      type: 'number',
      description: 'Actual number of days delay in acquisition',
      example: 45,
    },
    risk_score: {
      type: 'number',
      description: 'Overall risk score (0-100)',
      example: 72.5,
    },
    risk_category: {
      type: 'string',
      description: 'Risk category classification',
      enum: ['low', 'medium', 'high', 'critical'],
      example: 'high',
    },
    objection_status: {
      type: 'string',
      description: 'Landowner objection status',
      enum: ['none', 'open', 'resolved'],
      example: 'none',
    },
    litigation_status: {
      type: 'string',
      description: 'Legal litigation status',
      enum: ['none', 'pending', 'active_court'],
      example: 'none',
    },
    tax_ndp_status: {
      type: 'string',
      description: 'Tax/NDP record status',
      enum: ['clear', 'pending', 'owed'],
      example: 'clear',
    },
    revenue_record_status: {
      type: 'string',
      description: 'Revenue record matching status',
      enum: ['matching', 'mismatch'],
      example: 'matching',
    },
    // Metadata
    data_source: {
      type: 'string',
      description: 'Source of data (SYNTHETIC_DEMO)',
      enum: ['SYNTHETIC_DEMO'],
      example: 'SYNTHETIC_DEMO',
    },
    is_synthetic: {
      type: 'boolean',
      description: 'Flag indicating synthetic data (true for DEMO datasets)',
      example: true,
    },
    generation_timestamp: {
      type: 'string',
      description: 'When this parcel was generated (ISO 8601 format)',
      example: '2026-12-17T10:30:00.000Z',
    },
    random_seed: {
      type: 'number',
      description: 'Random seed used for generation (reproducible if retained)',
      example: 1700171000000,
    },
  };
}

/**
 * Export parcels to CSV format
 */
export function exportToCSV(parcels: SyntheticParcelRecord[]): string {
  const headers = [
    'parcel_id',
    'survey_number',
    'village',
    'state',
    'district',
    'land_type',
    'latitude',
    'longitude',
    'parcel_area_sqm',
    'parcel_area_acres',
    'corridor_distance_m',
    'landowner_id',
    'number_of_owners',
    'survey_status',
    'compensation_status',
    'acquisition_status',
    'initial_compensation_estimate',
    'delay_status',
    'actual_delay_days',
    'risk_score',
    'risk_category',
    'objection_status',
    'litigation_status',
    'tax_ndp_status',
    'revenue_record_status',
    'data_source',
    'generation_timestamp',
  ];

  const rows = parcels.map((p) => [
    p.identification.parcel_id,
    p.identification.survey_number,
    p.identification.village,
    p.identification.state,
    p.identification.district,
    p.gis.land_type,
    p.gis.latitude,
    p.gis.longitude,
    p.gis.parcel_area_sqm,
    p.gis.parcel_area_acres,
    p.gis.corridor_distance_m,
    p.acquisition.landowner_id,
    p.acquisition.number_of_owners,
    p.acquisition.survey_status,
    p.acquisition.compensation_status,
    p.acquisition.acquisition_status,
    p.acquisition.initial_compensation_estimate,
    p.risk_delay.delay_status,
    p.risk_delay.actual_delay_days,
    p.risk_delay.risk_score,
    p.risk_delay.risk_category,
    p.risk_delay.objection_status,
    p.risk_delay.litigation_status,
    p.risk_delay.tax_ndp_status,
    p.risk_delay.revenue_record_status,
    p.data_source,
    p.generation_timestamp,
  ]);

  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  return csv;
}

/**
 * Export parcels to GeoJSON format
 */
export function exportToGeoJSON(
  parcels: SyntheticParcelRecord[],
  config: SyntheticParcelGenerationConfig,
): string {
  const featureCollection = {
    type: 'FeatureCollection',
    crs: {
      type: 'name',
      properties: {
        name: 'EPSG:4326',
      },
    },
    features: parcels.map((p) => ({
      type: 'Feature',
      properties: {
        ...p.identification,
        ...p.gis,
        ...p.acquisition,
        ...p.risk_delay,
        data_source: p.data_source,
        is_synthetic: p.is_synthetic,
        generation_timestamp: p.generation_timestamp,
        random_seed: p.random_seed,
      },
      geometry: p.gis.geometry,
    })),
    metadata: {
      generation_date: new Date().toISOString(),
      random_seed: config.random_seed ?? Date.now(),
      total_parcels: parcels.length,
      is_synthetic: true,
      data_source: 'SYNTHETIC_DEMO',
    },
  };

  return JSON.stringify(featureCollection, null, 2);
}

/**
 * Generate markdown data quality report
 */
export function generateMarkdownReport(result: SyntheticGisDatasetResult): string {
  const { metadata, statistics, config, data_quality_report, data_dictionary } = result;

  let markdown = `# BhoomiSetu Synthetic GIS Dataset Report
**Generated:** ${new Date().toISOString()}
**Data Source:** ${config.data_source || 'SYNTHETIC_DEMO'}
**Version:** ${metadata.version || '1.0.0'}

---

## 📋 Dataset Metadata

| Field | Value |
|-------|-------|
| Project ID | ${metadata.project_id} |
| Highway ID | ${metadata.highway_id} |
| Section ID | ${metadata.section_id} |
| State | ${metadata.state} |
| District | ${metadata.district} |
| Total Parcels | ${metadata.total_parcels} |
| Generation Date | ${metadata.generation_date} |
| Random Seed | ${metadata.random_seed} |
| Is Synthetic | ${metadata.is_synthetic} |

---

## ⚙️ Generation Configuration

| Parameter | Value |
|-----------|-------|
| Corridor Length (km) | ${config.corridor_length_km} |
| Proposed RoW (m) | ${config.proposed_row_meters} |
| Target Parcel Count | ${config.parcel_count} |
| Target Mean Area (sqm) | ${config.target_mean_area_sqm} |
| Parcel Variability | ${config.parcel_variability} |
| Risk Variability | ${config.risk_variability} |

---

## 📊 Statistics

### Land Type Distribution

| Land Type | Count | Area (hectares) |
|-----------|-------|-----------------|
| Agricultural | ${statistics.agricultural_parcel_count} | ${statistics.agricultural_area_hectares.toFixed(4)} |
| Residential | ${statistics.residential_parcel_count} | ${statistics.residential_area_hectares.toFixed(4)} |
| Forest | ${statistics.forest_parcel_count} | ${statistics.forest_area_hectares.toFixed(4)} |

### Area Statistics

| Metric | Value |
|--------|-------|
| **Total Area** | ${statistics.total_area_ha.toFixed(4)} hectares |
| **Average Area** | ${statistics.average_area_ha.toFixed(4)} hectares |
| **Minimum Area** | ${statistics.min_area_ha.toFixed(4)} hectares |
| **Maximum Area** | ${statistics.max_area_ha.toFixed(4)} hectares |

### Delay Statistics

| Delay Status | Count | Average Delay (Days) |
|--------------|-------|---------------------|
| On Track | ${statistics.delay_distribution.on_track} | — |
| At Risk | ${statistics.delay_distribution.at_risk} | — |
| Delayed | ${statistics.delay_distribution.delayed} | — |
| Severely Delayed | ${statistics.delay_distribution.severely_delayed} | — |

### Risk Distribution

| Risk Category | Count |
|---------------|-------|
| Low | ${statistics.risk_distribution.low} |
| Medium | ${statistics.risk_distribution.medium} |
| High | ${statistics.risk_distribution.high} |
| Critical | ${statistics.risk_distribution.critical} |

### Financial Statistics

| Metric | Value |
|--------|-------|
| **Total Estimated Compensation** | ${statistics.total_compensation_estimated.toLocaleString('en-IN')} Lakhs |
| **Average Amm per Parcel** | ${statistics.amm_per_lakh.toFixed(2)} Lakhs |
| **Average Compensation per Parcel** | ${statistics.avg_cpl_per_parcel.toFixed(2)} Lakhs |

### Acquisition Status

| Status | Count |
|--------|-------|
| Not Started | ${statistics.acquisition_status_breakdown.not_started} |
| Planning | ${statistics.acquisition_status_breakdown.planning} |
| Survey | ${statistics.acquisition_status_breakdown.survey} |
| Notification | ${statistics.acquisition_status_breakdown.notification} |

---

## 📁 Data Quality Report

### Summary

| Metric | Value |
|--------|-------|
| Total Parcels Checked | ${data_quality_report.total_parcels_checked} |
| Total Issues Found | ${data_quality_report.issues_count} |
| High Severity Issues | ${data_quality_report.issues_by_severity.high} |
| Medium Severity Issues | ${data_quality_report.issues_by_severity.medium} |
| Low Severity Issues | ${data_quality_report.issues_by_severity.low} |

### Issues by Area

${Object.entries(data_quality_report.issues_by_area)
  .map(([area, count]) => `* **${area}**: ${count} issues`)
  .join('\n')}

### Detailed Issues

`;

  data_quality_report.issues.forEach((issue, index) => {
    markdown += `\n#### Issue #${index + 1} (${issue.severity.toUpperCase()}) - ${issue.area}

* **Description:** ${issue.description}\n`;
  });

  markdown += `

---

## 📖 Data Dictionary

| Field Name | Type | Description | Example |
|------------|------|-------------|---------|
${Object.entries(data_dictionary)
  .map(([field, def]) => {
    const ex = typeof def.example === 'object' ? JSON.stringify(def.example) : String(def.example);
    return `| ${field} | ${def.type} | ${def.description} | \`${ex}\` |`;
  })
  .join('\n')}

---

## ⚠️ DEMO DATA WARNING

**This dataset is SYNTHETIC DEMO DATA.**

* All parcel boundaries and attributes are randomly generated for testing and prototype purposes.
* These parcels **do not** correspond to actual cadastral boundaries or land records in India.
* The data should **not** be used for official procurement decisions or land acquisition planning.
* Use only for application testing, UI validationResult, and development verification.

---

### Export Information

- **CSV Format:** Parcel details in spreadsheet-compatible format
- **GeoJSON Format:** Vector data for GIS applications
- **Excel Format:** Full dataset with sheets for parcels, statistics, and metadata
- **Source:** BhoomiSetu GIS Module v1.0.0

Generated with [Claude Code](https://claude.com/claude-code)
`;

  return markdown;
}

/**
 * Convert string to UTF-8 bytes (for Excel file creation)
 */
function stringToUtf8Uint8Array(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}
