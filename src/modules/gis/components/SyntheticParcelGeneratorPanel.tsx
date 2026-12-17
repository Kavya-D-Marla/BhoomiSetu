/**
 * Synthetic Parcel Generator Panel
 *
 * UI component for generating and visualizing synthetic GIS parcels.
 * DEMO DATA ONLY - for testing and prototyping purposes.
 */

import { useState } from "react";
import { Shuffle, FileSpreadsheet, Copy, Download } from "lucide-react";
import { DemoDataBadge } from "../../../components/DemoDataBadge";
import { generateSyntheticParcels } from "../services/syntheticParcelGenerator";
import {
  generateSyntheticGISDataset,
  exportToCSV,
  exportToGeoJSON,
  generateMarkdownReport,
} from "../services/syntheticGISDatasetGenerator";
import type {
  SyntheticParcelGenerationConfig,
  SyntheticParcelRecord,
  SyntheticGisDatasetResult,
  LatLngPoint,
} from "../types/syntheticGIS";

interface SyntheticParcelGeneratorPanelProps {
  mapCenter?: LatLngPoint;
  onParcelGenerated?: (parcels: SyntheticParcelRecord[]) => void;
  heightClass?: string;
}

type Tab = "generate" | "view" | "export";

export function SyntheticParcelGeneratorPanel({
  mapCenter = { lat: 15.317, lng: 75.713 }, // Default to Bengaluru center
  onParcelGenerated,
  heightClass = "h-auto",
}: SyntheticParcelGeneratorPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>("generate");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Generation configuration form state
  const [config, setConfig] = useState<SyntheticParcelGenerationConfig>({
    project_id: "PRJ-DEMO-2026",
    highway_id: "NH-44",
    section_id: "SEC-A01",
    state: "",
    district: "",
    village: "",
    corridor_center: mapCenter,
    corridor_length_km: 5.0,
    proposed_row_meters: 45,
    parcel_count: 100,
    target_mean_area_sqm: 15000, // ~3.7 acres
    parcel_variability: 0.5, // Variability factor (0-1)
    risk_assortment: { low: 0.5, medium: 0.3, high: 0.15, critical: 0.05 },
    risk_variability: 0.2, // 0.2 means risk scores vary by ±20% from base
    random_seed: Date.now(),
  });

  // Generated data state
  const [generatedParcels, setGeneratedParcels] = useState<SyntheticParcelRecord[]>([]);
  const [datasetResult, setDatasetResult] = useState<SyntheticGisDatasetResult | null>(null);

  // Export URLs/state
  const [csvDownload, setCsvDownload] = useState<string>("");
  const [geoJsonDownload, setGeoJsonDownload] = useState<string>("");
  const [markdownDownload, setMarkdownDownload] = useState<string>("");

  // Populate states from India catalog (would need to import the catalog)
  // For now, using fallback options
  const indianStates = [
    "Karnataka",
    "Tamil Nadu",
    "Andhra Pradesh",
    "Telangana",
    "Maharashtra",
    "Gujarat",
    "Rajasthan",
    "Madhya Pradesh",
    "Uttar Pradesh",
    "Bihar",
  ];

  const indianDistricts: { [key: string]: string[] } = {
    Karnataka: ["Bengaluru Urban", "Dakshina Kannada", "Udupi", "Yadgir"],
    "Tamil Nadu": ["Chennai", "Kanchipuram", "Coimbatore"],
    "Andhra Pradesh": ["Visakhapatnam", "Vijayawada", "Tirupati"],
    Telangana: ["Hyderabad", "Warangal", "Karimnagar"],
    Maharashtra: ["Mumbai", "Pune", "Nagpur"],
    Gujarat: ["Ahmedabad", "Surat", "Vadodara"],
    Rajasthan: ["Jaipur", "Jodhpur", "Udaipur"],
    "Madhya Pradesh": ["Bhopal", "Indore", "Gwalior"],
    "Uttar Pradesh": ["Lucknow", "Kanpur", "Varanasi"],
    Bihar: ["Patna", "Gaya", "Bhagalpur"],
  };

  const statesByDistrict: { [district: string]: string } = {};

  Object.entries(indianDistricts).forEach(([state, districts]) => {
    districts.forEach((district) => {
      statesByDistrict[district] = state;
    });
  });

  function handleConfigChange<K extends keyof SyntheticParcelGenerationConfig>(
    field: K,
    value: SyntheticParcelGenerationConfig[K],
  ) {
    setConfig((prev) => ({ ...prev, [field]: value }));

    // Auto-update state when district changes
    if (field === "district" && typeof value === "string") {
      const state = statesByDistrict[value] || "";
      setConfig((prev) => ({ ...prev, state }));
    }
  }

  async function handleGenerate() {
    setLoading(true);
    setError(null);

    try {
      // Call the generation service
      const parcels = generateSyntheticParcels(
        config,
        config.random_seed !== null ? config.random_seed : undefined
      );

      if (onParcelGenerated) {
        onParcelGenerated(parcels);
      }

      setGeneratedParcels(parcels);

      // Generate dataset result
      const result = generateSyntheticGISDataset(
        parcels,
        config,
        config.random_seed !== null ? config.random_seed : undefined
      );
      setDatasetResult(result);

      // Generate exports
      setCsvDownload(exportToCSV(parcels));
      setGeoJsonDownload(exportToGeoJSON(parcels, config));
      setMarkdownDownload(generateMarkdownReport(result));

      // Switch to view tab
      setActiveTab("view");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate synthetic parcels");
    } finally {
      setLoading(false);
    }
  }

  function handleExport(format: "csv" | "geojson" | "markdown") {
    switch (format) {
      case "csv":
        downloadFile(csvDownload, `synthetic-parcels-${config.project_id}-oro-${Date.now()}.csv`, "text/csv");
        break;
      case "geojson":
        downloadFile(geoJsonDownload, `synthetic-parcels-${config.project_id}-oro-${Date.now()}.geojson`, "application/json");
        break;
      case "markdown":
        downloadFile(markdownDownload, `synthetic-parcels-report-${config.project_id}-oro-${Date.now()}.md`, "text/markdown");
        break;
    }
  }

  function downloadFile(content: string, filename: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className={`bg-white border border-slate-200 rounded-lg ${heightClass}`}>
      {/* Badge */}
      <div className="px-4 py-3 bg-emerald-50 border-b border-emerald-100 rounded-t-lg flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Shuffle className="w-4 h-4 text-emerald-800" />
          <h3 className="font-display text-sm font-semibold text-emerald-900">
            Synthetic Parcel Generator
          </h3>
          <DemoDataBadge />
        </div>
        <span className="text-xs text-emerald-800 bg-emerald-100 px-2 py-1 rounded">
          DEMO MODE · Local Storage
        </span>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200">
        <button
          onClick={() => setActiveTab("generate")}
          className={`px-4 py-2 text-xs font-medium border-b-2 transition-colors ${
            activeTab === "generate"
              ? "border-emerald-800 text-emerald-800"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          Generate
        </button>
        <button
          onClick={() => setActiveTab("view")}
          className={`px-4 py-2 text-xs font-medium border-b-2 transition-colors ${
            activeTab === "view"
              ? "border-emerald-800 text-emerald-800"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          View ({generatedParcels.length})
        </button>
        <button
          onClick={() => setActiveTab("export")}
          className={`px-4 py-2 text-xs font-medium border-b-2 transition-colors ${
            activeTab === "export"
              ? "border-emerald-800 text-emerald-800"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          Export ({generatedParcels.length})
        </button>
      </div>

      {/* Content */}
      <div className="p-4">
        {error && (
          <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
            {error}
          </div>
        )}

        {activeTab === "generate" && (
          <div className="space-y-4">
            {/* Project and Corridor Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Project ID
                </label>
                <input
                  type="text"
                  value={config.project_id}
                  onChange={(e) => handleConfigChange("project_id", e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Highway ID
                </label>
                <input
                  type="text"
                  value={config.highway_id}
                  onChange={(e) => handleConfigChange("highway_id", e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Section ID
                </label>
                <input
                  type="text"
                  value={config.section_id}
                  onChange={(e) => handleConfigChange("section_id", e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Random Seed
                </label>
                <input
                  type="number"
                  value={config.random_seed ?? ""}
                  onChange={(e) =>
                    handleConfigChange(
                      "random_seed",
                      e.target.value === "" ? null : Number(e.target.value)
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
            </div>

            {/* State and District */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  State
                </label>
                <select
                  value={config.state}
                  onChange={(e) => handleConfigChange("state", e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  <option value="">Select State</option>
                  {indianStates.map((state) => (
                    <option key={state} value={state}>
                      {state}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  District
                </label>
                <select
                  value={config.district}
                  onChange={(e) => handleConfigChange("district", e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700 disabled:opacity-50"
                  disabled={!config.state}
                >
                  <option value="">Select District</option>
                  {config.state &&
                    indianDistricts[config.state]?.map((district) => (
                      <option key={district} value={district}>
                        {district}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {/* Village */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Village (Optional)
              </label>
              <input
                type="text"
                value={config.village}
                onChange={(e) => handleConfigChange("village", e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            {/* Corridor Configuration */}
            <div className="space-y-3 pt-3 border-t border-slate-200">
              <h4 className="text-xs font-semibold text-slate-900">Corridor Configuration</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Center Latitude
                  </label>
                  <input
                    type="number"
                    step="0.000001"
                    value={config.corridor_center.lat}
                    onChange={(e) => handleConfigChange("corridor_center", { ...config.corridor_center, lat: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Center Longitude
                  </label>
                  <input
                    type="number"
                    step="0.000001"
                    value={config.corridor_center.lng}
                    onChange={(e) => handleConfigChange("corridor_center", { ...config.corridor_center, lng: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Corridor Length (km)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.5"
                    max="100"
                    value={config.corridor_length_km}
                    onChange={(e) => handleConfigChange("corridor_length_km", Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Proposed RoW (meters)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="10"
                    max="200"
                    value={config.proposed_row_meters}
                    onChange={(e) => handleConfigChange("proposed_row_meters", Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              </div>
            </div>

            {/* Parcel Configuration */}
            <div className="space-y-3 pt-3 border-t border-slate-200">
              <h4 className="text-xs font-semibold text-slate-900">Parcel Generation</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Parcel Count
                  </label>
                  <input
                    type="number"
                    step="10"
                    min="10"
                    max="500"
                    value={config.parcel_count}
                    onChange={(e) => handleConfigChange("parcel_count", Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Target Mean Area (sqm)
                  </label>
                  <input
                    type="number"
                    step="1000"
                    min="1000"
                    max="100000"
                    value={config.target_mean_area_sqm}
                    onChange={(e) => handleConfigChange("target_mean_area_sqm", Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Parcel Variability
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="1"
                    value={config.parcel_variability}
                    onChange={(e) => handleConfigChange("parcel_variability", Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Risk Variability
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="1"
                    value={config.risk_variability}
                    onChange={(e) => handleConfigChange("risk_variability", Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              </div>
            </div>

            {/* Risk Assortment */}
            <div className="space-y-3 pt-3 border-t border-slate-200">
              <h4 className="text-xs font-semibold text-slate-900">Risk Distribution (%)</h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>Low</span>
                    <span>{Math.round((config.risk_assortment.low ?? 0.5) * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={(config.risk_assortment.low ?? 0.5) * 100}
                    onChange={(e) =>
                      handleConfigChange("risk_assortment", {
                        ...config.risk_assortment,
                        low: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>
                <div>
                  <label className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>Medium</span>
                    <span>{Math.round((config.risk_assortment.medium ?? 0.3) * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={(config.risk_assortment.medium ?? 0.3) * 100}
                    onChange={(e) =>
                      handleConfigChange("risk_assortment", {
                        ...config.risk_assortment,
                        medium: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>
                <div>
                  <label className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>High</span>
                    <span>{Math.round((config.risk_assortment.high ?? 0.15) * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={(config.risk_assortment.high ?? 0.15) * 100}
                    onChange={(e) =>
                      handleConfigChange("risk_assortment", {
                        ...config.risk_assortment,
                        high: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>
                <div>
                  <label className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>Critical</span>
                    <span>{Math.round((config.risk_assortment.critical ?? 0.05) * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={(config.risk_assortment.critical ?? 0.05) * 100}
                    onChange={(e) =>
                      handleConfigChange("risk_assortment", {
                        ...config.risk_assortment,
                        critical: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>
              </div>
              <p className="text-xs text-slate-500">
                Note: Risk variability applies as a multiplier to base risk scores
              </p>
            </div>

            {/* Generate Button */}
            <div className="pt-3">
              <button
                onClick={() => void handleGenerate()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 disabled:cursor-not-allowed rounded-md"
              >
                {loading ? (
                  <>
                    <FileSpreadsheet className="w-4 h-4 animate-spin" />
                    Generating...
                  </>
                ) : (
                  <>
                    <Shuffle className="w-4 h-4" />
                    Generate Synthetic Parcels
                  </>
                )}
              </button>
            </div>

            <p className="text-xs text-slate-500">
              This generates DEMO DATA for testing and UI validation. Not official cadastral data.
            </p>
          </div>
        )}

        {activeTab === "view" && datasetResult && (
          <div className="space-y-4">
            {/* Statistics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                <span className="text-slate-500 block">Total Parcels</span>
                <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {datasetResult.statistics.parcel_count}
                </span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                <span className="text-slate-500 block">Total Area</span>
                <span className="font-mono text-sm font-semibold text-emerald-800 tabular-nums">
                  {datasetResult.statistics.total_area_ha.toFixed(2)} ha
                </span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                <span className="text-slate-500 block">Average Area</span>
                <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {datasetResult.statistics.average_area_ha.toFixed(2)} ha
                </span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                <span className="text-slate-500 block">Avg Delay</span>
                <span className="font-mono text-sm font-semibold text-rose-800 tabular-nums">
                  {Math.round(datasetResult.statistics.average_delay_days)} days
                </span>
              </div>
            </div>

            {/* Data Quality */}
            {datasetResult.data_quality_report.issues_count > 0 && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs">
                <span className="font-semibold text-slate-900">
                  Data Quality: {datasetResult.data_quality_report.issues_count} issues
                </span>
              </div>
            )}

            {/* Parcel List Table (Summary) */}
            <div className="max-h-64 overflow-auto border border-slate-200 rounded">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 sticky top-0">
                  <tr>
                    <th className="px-2 py-1.5 text-left text-slate-600 font-medium">Parcel ID</th>
                    <th className="px-2 py-1.5 text-left text-slate-600 font-medium">Survey No.</th>
                    <th className="px-2 py-1.5 text-left text-slate-600 font-medium">Area (ha)</th>
                    <th className="px-2 py-1.5 text-left text-slate-600 font-medium">Risk</th>
                    <th className="px-2 py-1.5 text-left text-slate-600 font-medium">Delay</th>
                  </tr>
                </thead>
                <tbody>
                  {generatedParcels.slice(0, 50).map((parcel, index) => (
                    <tr
                      key={parcel.identification.parcel_id}
                      className="border-t border-slate-100 hover:bg-slate-50"
                      style={{ animationDelay: `${index * 5}ms` }}
                    >
                      <td className="px-2 py-1.5 font-mono text-slate-900">
                        {parcel.identification.parcel_id}
                      </td>
                      <td className="px-2 py-1.5 text-slate-600">
                        {parcel.identification.survey_number}
                      </td>
                      <td className="px-2 py-1.5 text-slate-600">
                        {(parcel.gis.parcel_area_sqm / 10000).toFixed(4)}
                      </td>
                      <td className="px-2 py-1.5">
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 text-xs font-medium rounded ${
                            parcel.risk_delay.risk_category === "critical"
                              ? "bg-rose-100 text-rose-800"
                              : parcel.risk_delay.risk_category === "high"
                                ? "bg-amber-100 text-amber-800"
                                : parcel.risk_delay.risk_category === "medium"
                                  ? "bg-blue-100 text-blue-800"
                                  : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {parcel.risk_delay.risk_category}
                        </span>
                      </td>
                      <td className="px-2 py-1.5">
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 text-xs font-medium rounded ${
                            parcel.risk_delay.delay_status === "severely_delayed"
                              ? "bg-rose-100 text-rose-800"
                              : parcel.risk_delay.delay_status === "delayed"
                                ? "bg-amber-100 text-amber-800"
                                : parcel.risk_delay.delay_status === "at_risk"
                                  ? "bg-yellow-100 text-yellow-800"
                                  : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {parcel.risk_delay.delay_status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {generatedParcels.length > 50 && (
                <div className="px-2 py-1.5 text-xs text-slate-500 text-center border-t border-slate-200">
                  ... and {generatedParcels.length - 50} more parcels
                </div>
              )}
            </div>

            <p className="text-xs text-slate-500">
              Showing first 50 parcels. Export for full dataset.
            </p>
          </div>
        )}

        {activeTab === "export" && datasetResult && (
          <div className="space-y-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs">
              <p className="text-slate-600">
                Export options for {datasetResult.metadata.total_parcels} parcels generated
              </p>
            </div>

            <button
              onClick={() => csvDownload && csvDownload.length > 0 && handleExport("csv")}
              disabled={!csvDownload}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 disabled:cursor-not-allowed rounded-md"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Export to CSV
            </button>

            <button
              onClick={() => geoJsonDownload && geoJsonDownload.length > 0 && handleExport("geojson")}
              disabled={!geoJsonDownload}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 disabled:cursor-not-allowed rounded-md"
            >
              <Download className="w-4 h-4" />
              Export to GeoJSON
            </button>

            <button
              onClick={() => markdownDownload && markdownDownload.length > 0 && handleExport("markdown")}
              disabled={!markdownDownload}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 disabled:cursor-not-allowed rounded-md"
            >
              <Copy className="w-4 h-4" />
              Export Data Dictionary & Report (Markdown)
            </button>

            {datasetResult.data_quality_report.issues_count > 0 && (
              <div className="p-3 bg-slate-50 border border-amber-200 rounded text-xs text-slate-700">
                <p className="font-semibold text-slate-900 mb-1">
                  Quality Issues: {datasetResult.data_quality_report.issues_count}
                </p>
                <p className="text-slate-600">
                  See report for details on any issues detected.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
