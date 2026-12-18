/**
 * Road Corridor & Parcel Division Interactive Map Component
 *
 * Renders an interactive Leaflet map displaying:
 * - Selected or Custom National Highway / Expressway corridor (Start to End).
 * - Centerline alignment polyline with chainage milestones (e.g. Ch 0+000, Ch 5+000, etc.).
 * - Proposed Right-of-Way (RoW) corridor buffer boundary polygon.
 * - Contiguous Left-Hand Side (LHS) and Right-Hand Side (RHS) cadastral parcel polygons color-coded by risk category.
 * - Interactive modal inspection on click showing survey number, village, area, landowners, acquisition status, delay, and compensation.
 */

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import L from 'leaflet';
import {
  Sliders,
  Shuffle,
  FileSpreadsheet,
  Download,
  Compass,
  Filter,
  Save,
  CheckCircle,
  AlertCircle,
  Cpu,
  Plus,
  MapPin,
  Trash2,
} from 'lucide-react';
import { ROAD_CORRIDOR_PRESETS } from '../services/roadCorridorPresets';
import { generateRoadParcelDivision } from '../services/roadParcelDivisionService';
import type {
  RoadDivisionConfig,
  DividedCorridorParcel,
  MilestoneMarker,
  RoadTerminalPoint,
} from '../types/roadCorridor';
import type {
  HighwayMlPredictionRecord,
  Project,
  ProjectType,
} from '../../../types';
import { useAuth } from '../../../context/AuthContext';
import {
  createParcelsBulk,
  createProject,
  saveCorridorGeometry,
  saveProjectAlignment,
} from '../../../services/dataService';
import type { CreateParcelInput } from '../../../services/contracts';
import { HIGHWAY_ML_FEATURE_LIST } from '../../../utils/highwayMlFeatures';
import { dispatchProjectToMlModel } from '../../../services/mlDispatch';
import { mlService } from '../../../services/mlService';
import { HighwayMlDispatchCard } from '../../../components/HighwayMlDispatchCard';

interface RoadCorridorParcelMapProps {
  projects?: Project[];
  activeProjectId?: string | null;
  onSelectProject?: (projectId: string) => void;
  onParcelsSaved?: (savedProjectId?: string) => void;
  onProjectsChanged?: () => Promise<void> | void;
}

const SQM_PER_ACRE = 4046.8564224;

function isWithinIndiaBounds(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 6.5 &&
    lat <= 37.5 &&
    lng >= 68 &&
    lng <= 97.5
  );
}

function suggestProjectCode(highwayNumber: string, stretchName: string): string {
  const hw = highwayNumber.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'HW';
  const tag =
    stretchName
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 10) || 'STRETCH';
  const suffix = String(Math.floor(100 + (Date.now() % 900)));
  return `${hw}-${tag}-${suffix}`.slice(0, 28);
}

function escapeHtml(text: string): string {
  return String(text).replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[char] || char;
  });
}

function escapeCsvCell(val: any): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const RoadCorridorParcelMap: React.FC<RoadCorridorParcelMapProps> = ({
  projects = [],
  activeProjectId,
  onSelectProject,
  onParcelsSaved,
  onProjectsChanged,
}) => {
  const { currentUser, userProfile } = useAuth();

  // Stretch mode: preset corridor OR custom user-created highway stretch
  const [stretchMode, setStretchMode] = useState<'preset' | 'custom'>('preset');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(ROAD_CORRIDOR_PRESETS[0].id);

  // Custom highway stretch fields
  const [customStretchName, setCustomStretchName] = useState<string>('Custom NH Stretch (Bengaluru - Tumakuru)');
  const [customHighwayNumber, setCustomHighwayNumber] = useState<string>('NH-48');
  const [customDistrict, setCustomDistrict] = useState<string>('Bengaluru Rural');
  const [customState, setCustomState] = useState<string>('Karnataka');
  const [customStartPoint, setCustomStartPoint] = useState<RoadTerminalPoint>({
    lat: 13.065,
    lng: 77.495,
    label: 'Start Point',
    chainageKm: 0,
  });
  const [customEndPoint, setCustomEndPoint] = useState<RoadTerminalPoint>({
    lat: 13.145,
    lng: 77.385,
    label: 'End Point',
    chainageKm: 14.8,
  });
  const [customWaypoints, setCustomWaypoints] = useState<RoadTerminalPoint[]>([]);
  const [mapPickMode, setMapPickMode] = useState<'none' | 'start' | 'end' | 'waypoint'>('none');

  // Configuration parameters
  const [proposedRowMeters, setProposedRowMeters] = useState<number>(45);
  const [parcelSpacingMeters, setParcelSpacingMeters] = useState<number>(250);
  const [sidesToDivide, setSidesToDivide] = useState<'both' | 'lhs_only' | 'rhs_only'>('both');
  const [boundaryJitter, setBoundaryJitter] = useState<boolean>(true);
  const [randomSeed, setRandomSeed] = useState<number>(42);

  // Filter state
  const [riskFilter, setRiskFilter] = useState<string>('all');
  const [sideFilter, setSideFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Selected parcel for detail drawer
  const [selectedParcel, setSelectedParcel] = useState<DividedCorridorParcel | null>(null);

  // Target project for persistence (existing project OR create new stretch project)
  const [targetProjectMode, setTargetProjectMode] = useState<'existing' | 'new'>(
    projects.length > 0 ? 'existing' : 'new'
  );
  const [targetProjectId, setTargetProjectId] = useState<string>(
    activeProjectId || (projects[0]?.id ?? '')
  );
  const [newProjectCode, setNewProjectCode] = useState<string>(() =>
    suggestProjectCode('NH-48', 'Custom NH Stretch')
  );
  const [newProjectTitle, setNewProjectTitle] = useState<string>('');
  const [newProjectType, setNewProjectType] = useState<ProjectType>('highway_expansion');
  const [newExistingRowMeters, setNewExistingRowMeters] = useState<number>(20);

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [mlDispatching, setMlDispatching] = useState<boolean>(false);
  const [mlPrediction, setMlPrediction] = useState<HighwayMlPredictionRecord | null>(null);
  const [saveMessage, setSaveMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    if (activeProjectId) {
      setTargetProjectId(activeProjectId);
    } else if (projects.length > 0 && !targetProjectId) {
      setTargetProjectId(projects[0].id);
    }
  }, [activeProjectId, projects, targetProjectId]);

  useEffect(() => {
    if (targetProjectMode === 'existing' && projects.length === 0) {
      setTargetProjectMode('new');
    }
  }, [projects.length, targetProjectMode]);

  // Load latest 21-feature ML prediction for the active target project
  useEffect(() => {
    let active = true;
    const loadPrediction = async () => {
      if (targetProjectMode !== 'existing' || !targetProjectId) {
        if (active) setMlPrediction(null);
        return;
      }
      try {
        const latest = await mlService.getLatestHighwayPrediction(targetProjectId);
        if (active) setMlPrediction(latest);
      } catch {
        if (active) setMlPrediction(null);
      }
    };
    void loadPrediction();
    return () => {
      active = false;
    };
  }, [targetProjectId, targetProjectMode]);

  // Leaflet map container ref and instance
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const mapPickModeRef = useRef(mapPickMode);
  mapPickModeRef.current = mapPickMode;

  // Current preset object
  const currentPreset = useMemo(() => {
    return (
      ROAD_CORRIDOR_PRESETS.find((p) => p.id === selectedPresetId) ||
      ROAD_CORRIDOR_PRESETS[0]
    );
  }, [selectedPresetId]);

  // Unified active stretch (either preset or custom)
  const activeStretch = useMemo(() => {
    if (stretchMode === 'custom') {
      return {
        id: 'custom-stretch',
        name: customStretchName.trim() || 'Custom Highway Stretch',
        highwayNumber: customHighwayNumber.trim() || 'NH-CUSTOM',
        district: customDistrict.trim() || 'Bengaluru Rural',
        state: customState.trim() || 'Karnataka',
        startPoint: customStartPoint,
        endPoint: customEndPoint,
        waypoints: customWaypoints,
      };
    }
    return {
      id: currentPreset.id,
      name: currentPreset.name,
      highwayNumber: currentPreset.highwayNumber,
      district: currentPreset.district,
      state: currentPreset.state,
      startPoint: currentPreset.startPoint,
      endPoint: currentPreset.endPoint,
      waypoints: currentPreset.waypoints.map((pt, idx) => ({
        lat: pt.lat,
        lng: pt.lng,
        label: `Waypoint ${idx + 1}`,
        chainageKm: 0,
      })),
    };
  }, [
    stretchMode,
    currentPreset,
    customStretchName,
    customHighwayNumber,
    customDistrict,
    customState,
    customStartPoint,
    customEndPoint,
    customWaypoints,
  ]);

  // Validate coordinates before running parcel subdivision
  const stretchValidationError = useMemo(() => {
    const pts = [activeStretch.startPoint, ...activeStretch.waypoints, activeStretch.endPoint];
    for (const pt of pts) {
      if (!isWithinIndiaBounds(pt.lat, pt.lng)) {
        return `Coordinates (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}) must fall within India bounds (Lat 6.5–37.5, Lng 68–97.5).`;
      }
    }
    const span =
      Math.abs(activeStretch.startPoint.lat - activeStretch.endPoint.lat) +
      Math.abs(activeStretch.startPoint.lng - activeStretch.endPoint.lng);
    if (span < 0.002) {
      return 'Start and End points must be at least ~250m apart to subdivide corridor parcels.';
    }
    return null;
  }, [activeStretch]);

  // Generate division results when config or active stretch changes
  const divisionResult = useMemo(() => {
    const fallbackStart = ROAD_CORRIDOR_PRESETS[0].startPoint;
    const fallbackEnd = ROAD_CORRIDOR_PRESETS[0].endPoint;
    const useFallback = Boolean(stretchValidationError);

    const config: RoadDivisionConfig = {
      projectId: targetProjectMode === 'existing' ? targetProjectId : undefined,
      highwayId: activeStretch.highwayNumber,
      corridorName: activeStretch.name,
      highwayNumber: activeStretch.highwayNumber,
      state: activeStretch.state,
      district: activeStretch.district,
      startPoint: useFallback ? fallbackStart : activeStretch.startPoint,
      endPoint: useFallback ? fallbackEnd : activeStretch.endPoint,
      waypoints: useFallback
        ? ROAD_CORRIDOR_PRESETS[0].waypoints
        : activeStretch.waypoints.map((w) => ({ lat: w.lat, lng: w.lng })),
      proposedRowMeters,
      parcelSpacingMeters,
      sidesToDivide,
      boundaryJitter,
      randomSeed,
    };
    return generateRoadParcelDivision(config);
  }, [
    activeStretch,
    stretchValidationError,
    targetProjectId,
    targetProjectMode,
    proposedRowMeters,
    parcelSpacingMeters,
    sidesToDivide,
    boundaryJitter,
    randomSeed,
  ]);

  // Filtered parcels
  const filteredParcels = useMemo(() => {
    return divisionResult.parcels.filter((p) => {
      if (riskFilter !== 'all' && p.riskCategory !== riskFilter) return false;
      if (sideFilter !== 'all' && p.side !== sideFilter) return false;
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const matchSurvey = p.surveyNumber.toLowerCase().includes(q);
        const matchParcelNum = (p.parcelNumber || '').toLowerCase().includes(q);
        const matchVillage = p.village.toLowerCase().includes(q);
        const matchOwner = p.primaryOwnerName.toLowerCase().includes(q);
        const matchPID = p.parcelId.toLowerCase().includes(q);
        if (!matchSurvey && !matchParcelNum && !matchVillage && !matchOwner && !matchPID) return false;
      }
      return true;
    });
  }, [divisionResult.parcels, riskFilter, sideFilter, searchQuery]);

  // Clear selected parcel when corridor division regenerates
  useEffect(() => {
    setSelectedParcel(null);
  }, [divisionResult]);

  // Initialize Leaflet Map (single-instance mount)
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const centerLat = currentPreset.startPoint.lat;
    const centerLng = currentPreset.startPoint.lng;

    const map = L.map(mapContainerRef.current, {
      center: [centerLat, centerLng],
      zoom: 11,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors | BhoomiSetu GIS',
    }).addTo(map);

    map.on('click', (event: L.LeafletMouseEvent) => {
      const mode = mapPickModeRef.current;
      if (mode === 'none') return;
      const lat = Number(event.latlng.lat.toFixed(5));
      const lng = Number(event.latlng.lng.toFixed(5));
      if (!isWithinIndiaBounds(lat, lng)) {
        setSaveMessage({
          text: 'Clicked point falls outside Indian national bounds (Lat 6.5–37.5, Lng 68–97.5).',
          type: 'error',
        });
        return;
      }
      setStretchMode('custom');
      if (mode === 'start') {
        setCustomStartPoint((prev) => ({ ...prev, lat, lng, label: 'Start Point' }));
        setMapPickMode('end');
      } else if (mode === 'end') {
        setCustomEndPoint((prev) => ({ ...prev, lat, lng, label: 'End Point' }));
        setMapPickMode('none');
      } else if (mode === 'waypoint') {
        setCustomWaypoints((prev) => [
          ...prev,
          { lat, lng, label: `Waypoint ${prev.length + 1}`, chainageKm: 0 },
        ]);
      }
    });

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Update cursor style while picking points on map
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;
    container.style.cursor = mapPickMode === 'none' ? '' : 'crosshair';
  }, [mapPickMode]);

  // Update Map Layers when divisionResult or filteredParcels changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layerGroup = layerGroupRef.current;

    if (!map || !layerGroup) return;

    layerGroup.clearLayers();
    const bounds = L.latLngBounds([]);

    if (!stretchValidationError) {
      // 1. Render Corridor Buffer Polygon (Semi-transparent orange/amber)
      if (divisionResult.corridorBufferPolygon && divisionResult.corridorBufferPolygon.length > 0) {
        const bufferLatLngs: L.LatLngTuple[] = divisionResult.corridorBufferPolygon.map((p) => [p.lat, p.lng]);
        bufferLatLngs.forEach((pt) => bounds.extend(pt));
        const bufferPoly = L.polygon(bufferLatLngs, {
          color: '#f59e0b',
          weight: 2,
          fillColor: '#fef3c7',
          fillOpacity: 0.35,
        });
        bufferPoly.bindPopup(`
          <div style="font-family: system-ui; font-size: 13px;">
            <strong>Corridor RoW Buffer (${escapeHtml(String(divisionResult.proposedRowMeters))}m)</strong><br/>
            Area: ${divisionResult.bufferAreaHectares} Ha (${divisionResult.bufferAreaAcres} Acres)<br/>
            Highway: ${escapeHtml(divisionResult.highwayNumber)}
          </div>
        `);
        layerGroup.addLayer(bufferPoly);
      }

      // 2. Render Centerline Alignment Polyline
      if (divisionResult.alignmentPoints && divisionResult.alignmentPoints.length > 0) {
        const alignmentLatLngs: L.LatLngTuple[] = divisionResult.alignmentPoints.map((p) => [p.lat, p.lng]);
        alignmentLatLngs.forEach((pt) => bounds.extend(pt));
        const centerlinePoly = L.polyline(alignmentLatLngs, {
          color: '#2563eb',
          weight: 4,
          dashArray: '8, 6',
        });
        centerlinePoly.bindPopup(`
          <div style="font-family: system-ui; font-size: 13px;">
            <strong>Centerline Alignment</strong><br/>
            Corridor: ${escapeHtml(divisionResult.corridorName)}<br/>
            Total Length: ${divisionResult.totalLengthKm} km
          </div>
        `);
        layerGroup.addLayer(centerlinePoly);
      }

      // 3. Render Milestones
      divisionResult.milestones.forEach((m: MilestoneMarker) => {
        const milestoneIcon = L.divIcon({
          className: 'custom-milestone-marker',
          html: `<div style="background: #1e40af; color: white; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: bold; white-space: nowrap; border: 1px solid white; box-shadow: 0 1px 3px rgba(0,0,0,0.3);">${escapeHtml(m.label)}</div>`,
          iconSize: [60, 20],
          iconAnchor: [30, 10],
        });
        const marker = L.marker([m.point.lat, m.point.lng], { icon: milestoneIcon });
        marker.bindPopup(`<strong>Milestone: ${escapeHtml(m.label)}</strong><br/>Chainage: ${m.chainageKm} km`);
        layerGroup.addLayer(marker);
        bounds.extend([m.point.lat, m.point.lng]);
      });

      // 4. Render Start / Waypoint / End Terminal Markers in Custom mode
      if (stretchMode === 'custom') {
        const startIcon = L.divIcon({
          className: 'custom-terminal-marker',
          html: `<div style="background:#059669;color:#fff;padding:2px 7px;border-radius:9999px;font-size:10px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 4px rgba(0,0,0,0.35);white-space:nowrap;">START</div>`,
          iconSize: [52, 22],
          iconAnchor: [26, 11],
        });
        const endIcon = L.divIcon({
          className: 'custom-terminal-marker',
          html: `<div style="background:#dc2626;color:#fff;padding:2px 7px;border-radius:9999px;font-size:10px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 4px rgba(0,0,0,0.35);white-space:nowrap;">END</div>`,
          iconSize: [44, 22],
          iconAnchor: [22, 11],
        });
        layerGroup.addLayer(L.marker([activeStretch.startPoint.lat, activeStretch.startPoint.lng], { icon: startIcon }));
        layerGroup.addLayer(L.marker([activeStretch.endPoint.lat, activeStretch.endPoint.lng], { icon: endIcon }));
        activeStretch.waypoints.forEach((wp, idx) => {
          const wpIcon = L.divIcon({
            className: 'custom-terminal-marker',
            html: `<div style="background:#7c3aed;color:#fff;padding:1px 6px;border-radius:9999px;font-size:10px;font-weight:700;border:1.5px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,0.3);white-space:nowrap;">WP${idx + 1}</div>`,
            iconSize: [38, 20],
            iconAnchor: [19, 10],
          });
          layerGroup.addLayer(L.marker([wp.lat, wp.lng], { icon: wpIcon }));
        });
      }

      // 5. Render Parcels
      filteredParcels.forEach((parcel) => {
        const riskColors: Record<string, string> = {
          low: '#10b981', // Emerald green
          medium: '#3b82f6', // Blue
          high: '#f59e0b', // Amber
          critical: '#ef4444', // Red
        };
        const color = riskColors[parcel.riskCategory] || '#6b7280';

        const parcelPoly = L.polygon(parcel.leafletCoordinates, {
          color: color,
          weight: 1.5,
          fillColor: color,
          fillOpacity: 0.5,
        });

        parcelPoly.on('click', () => {
          setSelectedParcel(parcel);
        });

        parcelPoly.bindTooltip(
          `<span class="bhoomisetu-parcel-label-content">${escapeHtml(parcel.parcelNumber || parcel.surveyNumber)}</span>`,
          { direction: 'center', permanent: true, className: 'bhoomisetu-parcel-number-label' }
        );

        layerGroup.addLayer(parcelPoly);
        parcel.leafletCoordinates.forEach((c) => bounds.extend(c));
      });
    }

    // Dynamic fitBounds over alignment and parcels (skip jarring zoom jumps while actively clicking map points)
    if (bounds.isValid() && mapPickMode === 'none') {
      map.fitBounds(bounds.pad(0.08), { maxZoom: 16, animate: false });
    }
    const animId = requestAnimationFrame(() => {
      try { map.invalidateSize(); } catch {}
    });
    return () => {
      cancelAnimationFrame(animId);
    };
  }, [divisionResult, filteredParcels, stretchMode, activeStretch, stretchValidationError, mapPickMode]);

  // Manual 21-feature ML sync trigger from HighwayMlDispatchCard
  const handleManualMlSync = async () => {
    if (!targetProjectId || targetProjectMode !== 'existing') {
      setSaveMessage({
        text: 'Save the highway stretch and parcels to a project first to sync 21 ML features.',
        type: 'error',
      });
      return;
    }
    setMlDispatching(true);
    setSaveMessage(null);
    try {
      const mlRes = await dispatchProjectToMlModel(targetProjectId, 'manual');
      if (mlRes.success && mlRes.data) {
        setMlPrediction(mlRes.data);
        setSaveMessage({
          text: `Synced 21 Highway ML features (${mlRes.data.delayStatus.toUpperCase()} · ${mlRes.data.predictedDelayDays}d predicted delay via ${mlRes.data.provider}).`,
          type: 'success',
        });
      } else {
        const errorText = mlRes.error
          ? typeof mlRes.error === 'string'
            ? mlRes.error
            : mlRes.error.message
          : 'Failed to sync 21 ML features.';
        setSaveMessage({
          text: errorText,
          type: 'error',
        });
      }
    } catch (err: any) {
      setSaveMessage({
        text: err.message || 'Failed to dispatch 21 ML features.',
        type: 'error',
      });
    } finally {
      setMlDispatching(false);
    }
  };

  // Persist stretch alignment, corridor RoW geometry, divided parcels, and auto-dispatch 21 ML features
  const handleSaveParcelsToProject = async () => {
    if (stretchValidationError) {
      setSaveMessage({ text: stretchValidationError, type: 'error' });
      return;
    }
    if (targetProjectMode === 'existing' && !targetProjectId) {
      setSaveMessage({ text: 'Please select a target project or switch to Create New Stretch Project.', type: 'error' });
      return;
    }
    if (!divisionResult.parcels.length) {
      setSaveMessage({ text: 'No parcels available to save.', type: 'error' });
      return;
    }
    const actor = userProfile || currentUser;
    if (!actor) {
      setSaveMessage({ text: 'Officer profile required to save parcels.', type: 'error' });
      return;
    }

    setIsSaving(true);
    setMlDispatching(true);
    setSaveMessage(null);
    try {
      let resolvedProjectId = targetProjectId;
      let resolvedExistingRow =
        projects.find((p) => p.id === targetProjectId)?.existingRowMeters ?? 0;

      if (targetProjectMode === 'new') {
        const sanitizedCode = (
          newProjectCode.trim() || suggestProjectCode(activeStretch.highwayNumber, activeStretch.name)
        )
          .toUpperCase()
          .replace(/[^A-Z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '');
        const resolvedTitle =
          newProjectTitle.trim() || `${activeStretch.highwayNumber} · ${activeStretch.name}`;
        resolvedExistingRow =
          newProjectType === 'new_road' ? 0 : Math.min(Math.max(0, newExistingRowMeters), proposedRowMeters);

        const distinctDistrictsCount = Math.max(
          1,
          new Set(
            [activeStretch.district, ...divisionResult.parcels.map((p) => p.district)]
              .map((d) => d.trim().toLowerCase())
              .filter(Boolean),
          ).size,
        );

        resolvedProjectId = await createProject(
          {
            projectCode: sanitizedCode.length >= 3 ? sanitizedCode : `${sanitizedCode}-GIS`,
            title: resolvedTitle,
            projectType: newProjectType,
            state: activeStretch.state,
            corridorName: activeStretch.name,
            highwayNumber: activeStretch.highwayNumber,
            primaryDistrict: activeStretch.district,
            districtsCoveredCount: distinctDistrictsCount,
            totalLengthKm: Math.max(0.2, Math.min(2000, divisionResult.totalLengthKm)),
            existingRowMeters: resolvedExistingRow,
            proposedRowMeters,
            acquisitionStage: 'survey_verification',
            riskLevel: divisionResult.criticalRiskCount > 0 ? 'high' : 'medium',
            isSyntheticDemo: false,
          },
          actor
        );
      }

      // 1. Save highway stretch centerline alignment
      const alignment = await saveProjectAlignment(
        resolvedProjectId,
        {
          district: activeStretch.district,
          name: activeStretch.name,
          points: divisionResult.alignmentPoints,
          isSyntheticDemo: false,
        },
        actor
      );

      // 2. Save corridor RoW polygon & land-acquisition footprint metrics
      const expansionDirection =
        sidesToDivide === 'lhs_only' ? 'left' : sidesToDivide === 'rhs_only' ? 'right' : 'both';
      const existingAreaSqM = Math.min(
        divisionResult.bufferAreaSqM,
        Math.round(resolvedExistingRow * alignment.lengthKm * 1000)
      );
      const existingAreaHectares = Number((existingAreaSqM / 10000).toFixed(2));
      const additionalLandSqM = Math.max(0, Math.round(divisionResult.bufferAreaSqM - existingAreaSqM));
      const additionalLandHectares = Number((additionalLandSqM / 10000).toFixed(2));
      const additionalLandAcres = Number((additionalLandSqM / SQM_PER_ACRE).toFixed(2));

      await saveCorridorGeometry(
        {
          projectId: resolvedProjectId,
          alignmentId: alignment.id,
          roadConfigId: 'gis_corridor_division',
          expansionDirection,
          leftOffsetMeters: divisionResult.leftOffsetMeters,
          rightOffsetMeters: divisionResult.rightOffsetMeters,
          existingRowMeters: resolvedExistingRow,
          proposedRowMeters: divisionResult.proposedRowMeters,
          alignmentLengthKm: alignment.lengthKm,
          proposedAreaSqM: divisionResult.bufferAreaSqM,
          proposedAreaHectares: divisionResult.bufferAreaHectares,
          existingAreaSqM,
          existingAreaHectares,
          additionalLandSqM,
          additionalLandHectares,
          additionalLandAcres,
          polygonRing: divisionResult.corridorBufferPolygon,
          isDemonstrationOutput: false,
        },
        actor
      );

      // 3. Persist divided parcels with parcel-level ML features
      const inputs: CreateParcelInput[] = divisionResult.parcels.map((p) => ({
        parcelNumber: p.parcelNumber,
        highwayId: p.highwayId || activeStretch.highwayNumber,
        surveyNumber: p.surveyNumber,
        village: p.village,
        taluk: p.district || activeStretch.district || 'Taluk',
        district: p.district || activeStretch.district || activeStretch.state || 'Karnataka',
        landType: p.landType,
        totalAreaSqM: p.areaSqM,
        affectedAreaSqM: p.areaSqM,
        areaHectares: p.areaHectares,
        areaAcres: p.areaAcres,
        intersectionStatus: 'gis_candidate' as const,
        boundaryMismatchFlag: p.boundaryMismatch,
        riskScore: p.riskScore,
        lat: p.centroid.lat,
        lng: p.centroid.lng,
        isSyntheticDemo: false,
        landownerName: p.primaryOwnerName,
        polygonRing: p.leafletCoordinates.map(([lat, lng]) => ({ lat, lng })),
        chainageStartM: Math.round(p.chainageStartKm * 1000),
        chainageEndM: Math.round(p.chainageEndKm * 1000),
        corridorSide: p.side,
        estimatedCompensationINR: p.estimatedCompensationINR,
        delayDays: p.delayDays,
        delayStatus: p.delayStatus,
        riskCategory: p.riskCategory,
        mlFeatures: p.mlFeatures,
      }));

      const savedIds = await createParcelsBulk(resolvedProjectId, inputs, actor, { replaceExisting: true });

      // 4. Automatically dispatch the project's 21 Highway ML Feature values to ML model
      const mlRes = await dispatchProjectToMlModel(resolvedProjectId, 'corridor_generate');
      if (mlRes.success && mlRes.data) {
        setMlPrediction(mlRes.data);
      }

      if (targetProjectMode === 'new') {
        setTargetProjectMode('existing');
        setTargetProjectId(resolvedProjectId);
        setNewProjectCode(suggestProjectCode(activeStretch.highwayNumber, activeStretch.name));
        setNewProjectTitle('');
      }

      await onProjectsChanged?.();
      onSelectProject?.(resolvedProjectId);
      onParcelsSaved?.(resolvedProjectId);

      const mlErrorMsg = mlRes.error
        ? typeof mlRes.error === 'string'
          ? mlRes.error
          : mlRes.error.message
        : 'unknown error';
      const mlSummary =
        mlRes.success && mlRes.data
          ? ` Sent 21 ML feature values -> ${mlRes.data.delayStatus.toUpperCase()} (+${mlRes.data.predictedDelayDays}d via ${mlRes.data.provider}).`
          : ` Warning: ML dispatch failed (${mlErrorMsg}).`;

      setSaveMessage({
        text: `Saved ${savedIds.length} parcels (${divisionResult.parcels[0]?.parcelNumber || 'PCL-001'}–${divisionResult.parcels[divisionResult.parcels.length - 1]?.parcelNumber || 'PCL-end'}) and ${alignment.lengthKm} km corridor.${mlSummary}`,
        type: mlRes.success ? 'success' : 'error',
      });
    } catch (err: any) {
      setSaveMessage({
        text: err.message || 'Failed to save corridor stretch, parcels, or dispatch 21 ML features.',
        type: 'error',
      });
    } finally {
      setIsSaving(false);
      setMlDispatching(false);
    }
  };

  // Export handlers
  const handleExportGeoJSON = () => {
    const featureCollection = {
      type: 'FeatureCollection',
      features: divisionResult.parcels.map((p) => ({
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: p.geoJsonPolygon,
        },
        properties: {
          id: p.id,
          parcelId: p.parcelId,
          parcelNumber: p.parcelNumber,
          projectId: p.projectId || (targetProjectMode === 'existing' ? targetProjectId : ''),
          highwayId: p.highwayId || activeStretch.highwayNumber,
          surveyNumber: p.surveyNumber,
          village: p.village,
          district: p.district || activeStretch.district,
          state: p.state || activeStretch.state,
          side: p.side,
          chainageStart: p.chainageStartFormatted,
          chainageEnd: p.chainageEndFormatted,
          areaSqM: p.areaSqM,
          areaHectares: p.areaHectares,
          areaAcres: p.areaAcres,
          landType: p.landType,
          acquisitionStatus: p.acquisitionStatus,
          riskCategory: p.riskCategory,
          riskScore: p.riskScore,
          delayStatus: p.delayStatus,
          estimatedCompensationINR: p.estimatedCompensationINR,
          numberOfOwners: p.numberOfOwners,
          primaryOwnerName: p.primaryOwnerName,
          mlFeatures: p.mlFeatures,
        },
      })),
    };
    const blob = new Blob([JSON.stringify(featureCollection, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${divisionResult.highwayNumber.replace(/\s+/g, '_')}_Corridor_Parcels.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // RFC 4180 compliant CSV export with all 21 ML Features
  const handleExportCSV = () => {
    const headers = [
      'Parcel Number',
      'Parcel ID',
      'Project ID',
      'Highway ID',
      'Survey Number',
      'Village',
      'District',
      'State',
      'Side',
      'Start Chainage',
      'End Chainage',
      'Area (sq.m)',
      'Area (ha)',
      'Area (acres)',
      'Acquisition Status',
      'Land Type',
      'Risk Category',
      'Risk Score',
      'Delay Status',
      'Owners Count',
      'Primary Owner',
      'Compensation (INR)',
      ...HIGHWAY_ML_FEATURE_LIST.map((f) => `ML: ${f.key}`),
    ];
    const rows = divisionResult.parcels.map((p) => {
      const ml = p.mlFeatures;
      return [
        escapeCsvCell(p.parcelNumber),
        escapeCsvCell(p.parcelId),
        escapeCsvCell(p.projectId || (targetProjectMode === 'existing' ? targetProjectId : '')),
        escapeCsvCell(p.highwayId || activeStretch.highwayNumber),
        escapeCsvCell(p.surveyNumber),
        escapeCsvCell(p.village),
        escapeCsvCell(p.district || activeStretch.district),
        escapeCsvCell(p.state || activeStretch.state),
        escapeCsvCell(p.side),
        escapeCsvCell(p.chainageStartFormatted),
        escapeCsvCell(p.chainageEndFormatted),
        escapeCsvCell(p.areaSqM),
        escapeCsvCell(p.areaHectares),
        escapeCsvCell(p.areaAcres),
        escapeCsvCell(p.acquisitionStatus),
        escapeCsvCell(p.landType),
        escapeCsvCell(p.riskCategory),
        escapeCsvCell(p.riskScore),
        escapeCsvCell(p.delayStatus),
        escapeCsvCell(p.numberOfOwners),
        escapeCsvCell(p.primaryOwnerName),
        escapeCsvCell(p.estimatedCompensationINR),
        ...HIGHWAY_ML_FEATURE_LIST.map((f) => escapeCsvCell(ml ? ml[f.key] : '')),
      ];
    });

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${divisionResult.highwayNumber.replace(/\s+/g, '_')}_Parcels_Report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col h-[calc(100vh-160px)] min-h-[560px] w-full bg-slate-900 text-slate-100 rounded-xl overflow-hidden border border-slate-700 shadow-2xl">
        {/* Top Header / Toolbar */}
        <div className="flex flex-wrap items-center justify-between px-6 py-3 bg-slate-800 border-b border-slate-700 gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-blue-600 rounded-lg text-white">
              <Compass className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                Road Corridor &amp; Cadastral Parcel Division
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  GIS → 21 ML Auto-Dispatch
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Create or select a highway stretch ({divisionResult.totalLengthKm} km), generate LHS/RHS parcels, and send 21 ML feature values to ML prediction.
              </p>
            </div>
          </div>

          {/* Stretch Mode & Target Project Selectors */}
          <div className="flex items-center space-x-3 flex-wrap gap-2">
            <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-700">
              <button
                type="button"
                onClick={() => {
                  setStretchMode('preset');
                  setMapPickMode('none');
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                  stretchMode === 'preset' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                Preset Corridor
              </button>
              <button
                type="button"
                onClick={() => setStretchMode('custom')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                  stretchMode === 'custom' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                Custom Stretch
              </button>
            </div>

            {stretchMode === 'preset' && (
              <div className="flex items-center space-x-2">
                <label className="text-xs font-semibold text-slate-300">Highway Preset:</label>
                <select
                  value={selectedPresetId}
                  onChange={(e) => setSelectedPresetId(e.target.value)}
                  className="bg-slate-900 text-slate-100 text-sm px-3 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-blue-500"
                >
                  {ROAD_CORRIDOR_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.highwayNumber}: {preset.name} ({preset.state})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center space-x-2">
              <label className="text-xs font-semibold text-slate-300">Save To:</label>
              <select
                value={targetProjectMode === 'new' ? '__NEW_PROJECT__' : targetProjectId}
                onChange={(e) => {
                  if (e.target.value === '__NEW_PROJECT__') {
                    setTargetProjectMode('new');
                    setNewProjectCode(
                      suggestProjectCode(activeStretch.highwayNumber, activeStretch.name)
                    );
                  } else {
                    setTargetProjectMode('existing');
                    setTargetProjectId(e.target.value);
                    onSelectProject?.(e.target.value);
                  }
                }}
                className="bg-slate-900 text-slate-100 text-sm px-3 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-blue-500 max-w-[230px] truncate"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} · {p.title}
                  </option>
                ))}
                <option value="__NEW_PROJECT__">+ Create New Stretch Project</option>
              </select>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center space-x-2 flex-wrap gap-1">
            <button
              onClick={handleSaveParcelsToProject}
              disabled={isSaving || !divisionResult.parcels.length || Boolean(stretchValidationError)}
              className="flex items-center space-x-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold rounded-lg transition-colors text-white shadow"
              title="Persist highway stretch alignment, corridor RoW geometry, divided parcels, and auto-dispatch 21 ML features"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving & Sending to ML...' : 'Save & Send 21 Features to ML'}</span>
            </button>
            <button
              onClick={handleExportGeoJSON}
              className="flex items-center space-x-1 px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-xs font-medium rounded-lg transition-colors border border-slate-600"
            >
              <Download className="w-3.5 h-3.5 text-blue-400" />
              <span>GeoJSON</span>
            </button>
            <button
              onClick={handleExportCSV}
              className="flex items-center space-x-1 px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-xs font-medium rounded-lg transition-colors border border-slate-600"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              <span>CSV Report</span>
            </button>
            <button
              onClick={() => setRandomSeed(Math.floor(Math.random() * 10000))}
              className="flex items-center space-x-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-xs font-medium rounded-lg transition-colors shadow"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>Regenerate</span>
            </button>
          </div>
        </div>

        {/* Save Message / Validation Notification */}
        {(saveMessage || stretchValidationError) && (
          <div
            className={`px-4 py-2 text-xs flex items-center justify-between border-b ${
              stretchValidationError || saveMessage?.type === 'error'
                ? 'bg-rose-950/80 border-rose-800 text-rose-200'
                : 'bg-emerald-950/80 border-emerald-800 text-emerald-200'
            }`}
          >
            <div className="flex items-center space-x-2">
              {stretchValidationError || saveMessage?.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>{stretchValidationError || saveMessage?.text}</span>
            </div>
            {saveMessage && !stretchValidationError && (
              <button
                onClick={() => setSaveMessage(null)}
                className="text-xs opacity-75 hover:opacity-100 ml-4"
              >
                ✕
              </button>
            )}
          </div>
        )}

        {/* Main Content Area */}
        <div className="flex flex-1 overflow-hidden relative">
          {/* Left Sidebar: Controls & Metrics */}
          <div className="w-80 bg-slate-900/90 border-r border-slate-800 flex flex-col p-4 overflow-y-auto space-y-4">
            {/* Custom Highway Stretch Builder */}
            {stretchMode === 'custom' && (
              <div className="bg-slate-800/90 rounded-xl p-3.5 border border-blue-500/40 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-blue-300 uppercase tracking-wider flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Custom Highway Stretch</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setMapPickMode((prev) => (prev === 'none' ? 'start' : 'none'))
                    }
                    className={`text-[11px] px-2 py-0.5 rounded font-semibold border transition-colors ${
                      mapPickMode !== 'none'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-blue-600/30 text-blue-200 border-blue-500/40 hover:bg-blue-600/50'
                    }`}
                  >
                    {mapPickMode === 'none' ? 'Pick on Map' : 'Stop Picking'}
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-0.5">Stretch Name</label>
                    <input
                      type="text"
                      value={customStretchName}
                      onChange={(e) => setCustomStretchName(e.target.value)}
                      placeholder="e.g. Tumakuru Bypass Stretch"
                      className="w-full bg-slate-900 text-slate-100 px-2.5 py-1.5 rounded border border-slate-700 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-0.5">Highway No.</label>
                      <input
                        type="text"
                        value={customHighwayNumber}
                        onChange={(e) => setCustomHighwayNumber(e.target.value)}
                        placeholder="NH-48"
                        className="w-full bg-slate-900 text-slate-100 px-2 py-1.5 rounded border border-slate-700 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-0.5">District</label>
                      <input
                        type="text"
                        value={customDistrict}
                        onChange={(e) => setCustomDistrict(e.target.value)}
                        placeholder="Bengaluru Rural"
                        className="w-full bg-slate-900 text-slate-100 px-2 py-1.5 rounded border border-slate-700 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400 block mb-0.5">State</label>
                    <input
                      type="text"
                      value={customState}
                      onChange={(e) => setCustomState(e.target.value)}
                      placeholder="Karnataka"
                      className="w-full bg-slate-900 text-slate-100 px-2 py-1.5 rounded border border-slate-700 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  {/* Start Point */}
                  <div className="bg-slate-900/70 p-2 rounded border border-slate-700/70 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-emerald-300">Start Point</span>
                      <button
                        type="button"
                        onClick={() => setMapPickMode('start')}
                        className={`text-[10px] px-1.5 py-0.5 rounded ${
                          mapPickMode === 'start'
                            ? 'bg-emerald-500 text-white font-semibold'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {mapPickMode === 'start' ? 'Click Map...' : 'Pick Start'}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="number"
                        step="0.0001"
                        aria-label="Start Latitude"
                        value={customStartPoint.lat}
                        onChange={(e) =>
                          setCustomStartPoint((prev) => ({ ...prev, lat: Number(e.target.value) }))
                        }
                        className="w-full bg-slate-950 text-slate-100 px-2 py-1 rounded border border-slate-700 font-mono text-[11px]"
                      />
                      <input
                        type="number"
                        step="0.0001"
                        aria-label="Start Longitude"
                        value={customStartPoint.lng}
                        onChange={(e) =>
                          setCustomStartPoint((prev) => ({ ...prev, lng: Number(e.target.value) }))
                        }
                        className="w-full bg-slate-950 text-slate-100 px-2 py-1 rounded border border-slate-700 font-mono text-[11px]"
                      />
                    </div>
                  </div>

                  {/* End Point */}
                  <div className="bg-slate-900/70 p-2 rounded border border-slate-700/70 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-rose-300">End Point</span>
                      <button
                        type="button"
                        onClick={() => setMapPickMode('end')}
                        className={`text-[10px] px-1.5 py-0.5 rounded ${
                          mapPickMode === 'end'
                            ? 'bg-rose-500 text-white font-semibold'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {mapPickMode === 'end' ? 'Click Map...' : 'Pick End'}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="number"
                        step="0.0001"
                        aria-label="End Latitude"
                        value={customEndPoint.lat}
                        onChange={(e) =>
                          setCustomEndPoint((prev) => ({ ...prev, lat: Number(e.target.value) }))
                        }
                        className="w-full bg-slate-950 text-slate-100 px-2 py-1 rounded border border-slate-700 font-mono text-[11px]"
                      />
                      <input
                        type="number"
                        step="0.0001"
                        aria-label="End Longitude"
                        value={customEndPoint.lng}
                        onChange={(e) =>
                          setCustomEndPoint((prev) => ({ ...prev, lng: Number(e.target.value) }))
                        }
                        className="w-full bg-slate-950 text-slate-100 px-2 py-1 rounded border border-slate-700 font-mono text-[11px]"
                      />
                    </div>
                  </div>

                  {/* Optional Waypoints */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-slate-400">
                        Waypoints ({customWaypoints.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setMapPickMode((prev) => (prev === 'waypoint' ? 'none' : 'waypoint'))
                        }
                        className={`text-[10px] px-2 py-0.5 rounded flex items-center gap-1 ${
                          mapPickMode === 'waypoint'
                            ? 'bg-violet-600 text-white font-semibold'
                            : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                        }`}
                      >
                        <Plus className="w-3 h-3" />
                        <span>{mapPickMode === 'waypoint' ? 'Click Map to Add' : 'Add Waypoint'}</span>
                      </button>
                    </div>
                    {customWaypoints.map((wp, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between bg-slate-900/70 px-2 py-1 rounded border border-slate-700/60 text-[11px]"
                      >
                        <span className="font-mono text-violet-300">
                          WP{idx + 1}: {wp.lat.toFixed(4)}, {wp.lng.toFixed(4)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCustomWaypoints((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-slate-400 hover:text-rose-400"
                          aria-label={`Remove waypoint ${idx + 1}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Inline New Stretch Project Form */}
            {targetProjectMode === 'new' && (
              <div className="bg-slate-800/90 rounded-xl p-3.5 border border-emerald-500/40 space-y-2 text-xs">
                <h3 className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
                  New Stretch Project Details
                </h3>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-0.5">Project Code</label>
                  <input
                    type="text"
                    value={newProjectCode}
                    onChange={(e) => setNewProjectCode(e.target.value.toUpperCase())}
                    placeholder="NH48-STRETCH"
                    className="w-full bg-slate-900 text-slate-100 px-2.5 py-1.5 rounded border border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-0.5">Project Title (optional)</label>
                  <input
                    type="text"
                    value={newProjectTitle}
                    onChange={(e) => setNewProjectTitle(e.target.value)}
                    placeholder={`${activeStretch.highwayNumber} · ${activeStretch.name}`}
                    className="w-full bg-slate-900 text-slate-100 px-2.5 py-1.5 rounded border border-slate-700"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-0.5">Corridor Type</label>
                    <select
                      value={newProjectType}
                      onChange={(e) => setNewProjectType(e.target.value as ProjectType)}
                      className="w-full bg-slate-900 text-slate-100 px-2 py-1.5 rounded border border-slate-700"
                    >
                      <option value="highway_expansion">Highway Expansion</option>
                      <option value="new_road">New Greenfield Road</option>
                    </select>
                  </div>
                  {newProjectType === 'highway_expansion' && (
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-0.5">Existing RoW (m)</label>
                      <input
                        type="number"
                        min={0}
                        max={proposedRowMeters}
                        value={newExistingRowMeters}
                        onChange={(e) => setNewExistingRowMeters(Number(e.target.value))}
                        className="w-full bg-slate-900 text-slate-100 px-2 py-1.5 rounded border border-slate-700 font-mono"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Corridor Stats Summary */}
            <div className="bg-slate-800/80 rounded-xl p-3.5 border border-slate-700">
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2 flex items-center justify-between">
                <span>Corridor Overview</span>
                <span className="text-blue-400">{divisionResult.highwayNumber}</span>
              </h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-900/60 p-2 rounded border border-slate-700/50">
                  <span className="text-slate-400 block">Total Length</span>
                  <span className="text-white font-bold">{divisionResult.totalLengthKm} km</span>
                </div>
                <div className="bg-slate-900/60 p-2 rounded border border-slate-700/50">
                  <span className="text-slate-400 block">Total Parcels</span>
                  <span className="text-white font-bold">{divisionResult.totalParcelsCount}</span>
                </div>
                <div className="bg-slate-900/60 p-2 rounded border border-slate-700/50">
                  <span className="text-slate-400 block">RoW Buffer Area</span>
                  <span className="text-white font-bold">{divisionResult.bufferAreaHectares} Ha</span>
                </div>
                <div className="bg-slate-900/60 p-2 rounded border border-slate-700/50">
                  <span className="text-slate-400 block">Est. Compensation</span>
                  <span className="text-emerald-400 font-bold">
                    ₹{(divisionResult.totalCompensationINR / 1e7).toFixed(2)} Cr
                  </span>
                </div>
              </div>
            </div>

            {/* Configuration Sliders */}
            <div className="bg-slate-800/80 rounded-xl p-3.5 border border-slate-700 space-y-3">
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-blue-400" />
                <span>Division Parameters</span>
              </h3>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-400">Proposed RoW Width</span>
                  <span className="text-white font-medium">{proposedRowMeters} meters</span>
                </div>
                <input
                  type="range"
                  min="20"
                  max="100"
                  step="5"
                  value={proposedRowMeters}
                  onChange={(e) => setProposedRowMeters(Number(e.target.value))}
                  className="w-full accent-blue-500 h-1.5 bg-slate-700 rounded-lg cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-400">Parcel Length Interval</span>
                  <span className="text-white font-medium">{parcelSpacingMeters} meters</span>
                </div>
                <input
                  type="range"
                  min="100"
                  max="600"
                  step="50"
                  value={parcelSpacingMeters}
                  onChange={(e) => setParcelSpacingMeters(Number(e.target.value))}
                  className="w-full accent-blue-500 h-1.5 bg-slate-700 rounded-lg cursor-pointer"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Corridor Sides</label>
                <select
                  value={sidesToDivide}
                  onChange={(e: any) => setSidesToDivide(e.target.value)}
                  className="w-full bg-slate-900 text-slate-100 text-xs px-2.5 py-1.5 rounded border border-slate-700 focus:outline-none"
                >
                  <option value="both">Both LHS &amp; RHS</option>
                  <option value="lhs_only">Left-Hand Side Only</option>
                  <option value="rhs_only">Right-Hand Side Only</option>
                </select>
              </div>
            </div>

            {/* Risk Filters */}
            <div className="bg-slate-800/80 rounded-xl p-3.5 border border-slate-700 space-y-3">
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-purple-400" />
                <span>Risk &amp; Side Filters</span>
              </h3>

              <input
                type="text"
                placeholder="Search survey, village, owner..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-900 text-slate-100 text-xs px-3 py-1.5 rounded border border-slate-700 focus:outline-none focus:border-blue-500"
              />

              <div className="flex gap-2">
                <select
                  value={riskFilter}
                  onChange={(e) => setRiskFilter(e.target.value)}
                  className="flex-1 bg-slate-900 text-slate-100 text-xs px-2 py-1.5 rounded border border-slate-700"
                >
                  <option value="all">All Risks</option>
                  <option value="low">Low Risk</option>
                  <option value="medium">Medium Risk</option>
                  <option value="high">High Risk</option>
                  <option value="critical">Critical Risk</option>
                </select>

                <select
                  value={sideFilter}
                  onChange={(e) => setSideFilter(e.target.value)}
                  className="w-24 bg-slate-900 text-slate-100 text-xs px-2 py-1.5 rounded border border-slate-700"
                >
                  <option value="all">Sides</option>
                  <option value="LHS">LHS</option>
                  <option value="RHS">RHS</option>
                </select>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-400 pt-1 border-t border-slate-700/50">
                <span>Showing parcels:</span>
                <span className="font-bold text-white">
                  {filteredParcels.length} / {divisionResult.totalParcelsCount}
                </span>
              </div>
            </div>

            {/* Risk Legend */}
            <div className="bg-slate-800/80 rounded-xl p-3.5 border border-slate-700 space-y-2">
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                Risk Categories Legend
              </h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="flex items-center space-x-2">
                  <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block"></span>
                  <span className="text-slate-300">Low ({divisionResult.lowRiskCount})</span>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="w-3 h-3 rounded-full bg-blue-500 inline-block"></span>
                  <span className="text-slate-300">Medium ({divisionResult.mediumRiskCount})</span>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="w-3 h-3 rounded-full bg-amber-500 inline-block"></span>
                  <span className="text-slate-300">High ({divisionResult.highRiskCount})</span>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="w-3 h-3 rounded-full bg-red-500 inline-block"></span>
                  <span className="text-slate-300">Critical ({divisionResult.criticalRiskCount})</span>
                </div>
              </div>
            </div>
          </div>

          {/* Center Map View */}
          <div className="flex-1 relative h-full">
            {mapPickMode !== 'none' && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[900] bg-slate-900/95 text-slate-100 px-4 py-2 rounded-full border border-blue-500/60 shadow-lg text-xs flex items-center gap-3">
                <span>
                  Click on the map to place{' '}
                  <strong className="text-blue-300 uppercase">{mapPickMode}</strong> point
                </span>
                <button
                  type="button"
                  onClick={() => setMapPickMode('none')}
                  className="px-2 py-0.5 bg-slate-700 hover:bg-slate-600 rounded-full text-[11px]"
                >
                  Done
                </button>
              </div>
            )}
            <div ref={mapContainerRef} className="w-full h-full z-0" />
          </div>

          {/* Right Detail Modal for Selected Parcel */}
          {selectedParcel && (
            <div className="absolute top-4 right-4 w-[420px] bg-slate-900/95 border border-slate-700 rounded-xl shadow-2xl z-[1000] p-5 overflow-y-auto max-h-[calc(100vh-200px)] backdrop-blur-md animate-in fade-in zoom-in-95 duration-200">
              <div className="flex items-start justify-between pb-3 border-b border-slate-700 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold border border-blue-500/30">
                      {selectedParcel.parcelNumber}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-medium">
                      {selectedParcel.side} Side
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold uppercase">
                      {selectedParcel.acquisitionStatus?.replace('_', ' ') || 'GIS Candidate'}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-white mt-1.5 flex items-center gap-2">
                    <span>{selectedParcel.surveyNumber}</span>
                    <span className="text-xs font-normal text-slate-400">({selectedParcel.parcelId})</span>
                  </h3>
                </div>
                <button
                  onClick={() => setSelectedParcel(null)}
                  className="text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0"
                  aria-label="Close parcel details"
                >
                  ✕
                </button>
              </div>

              {/* Geographic & Parcel Identification Details */}
              <div className="space-y-3.5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-slate-800/80 p-2.5 rounded-lg border border-slate-700/80">
                    <span className="text-slate-400 block text-[11px]">Project ID</span>
                    <span className="text-white font-mono font-medium truncate block">
                      {selectedParcel.projectId || (targetProjectMode === 'existing' ? targetProjectId : 'New Project') || '—'}
                    </span>
                  </div>
                  <div className="bg-slate-800/80 p-2.5 rounded-lg border border-slate-700/80">
                    <span className="text-slate-400 block text-[11px]">Highway ID</span>
                    <span className="text-white font-medium">
                      {selectedParcel.highwayId || activeStretch.highwayNumber}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-slate-800/80 p-2.5 rounded-lg border border-slate-700/80">
                    <span className="text-slate-400 block text-[11px]">Village &amp; District</span>
                    <span className="text-white font-medium">
                      {selectedParcel.village}, {selectedParcel.district || activeStretch.district}
                    </span>
                  </div>
                  <div className="bg-slate-800/80 p-2.5 rounded-lg border border-slate-700/80">
                    <span className="text-slate-400 block text-[11px]">Chainage Stationing</span>
                    <span className="text-white font-medium font-mono">
                      {selectedParcel.chainageStartFormatted} – {selectedParcel.chainageEndFormatted}
                    </span>
                  </div>
                </div>

                {/* Area breakdown: Sq.M, Hectares, Acres */}
                <div className="bg-slate-800/90 p-3 rounded-lg border border-slate-700 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                    <span>Calculated Area Measurements</span>
                    <span className="text-[10px] text-blue-400 font-mono">Shoelace Polygon Algorithm</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center pt-1">
                    <div className="bg-slate-900/60 p-2 rounded border border-slate-700/50">
                      <span className="text-[10px] text-slate-400 block">Square Meters</span>
                      <span className="text-white font-bold font-mono text-sm">
                        {selectedParcel.areaSqM.toLocaleString()} m²
                      </span>
                    </div>
                    <div className="bg-slate-900/60 p-2 rounded border border-slate-700/50">
                      <span className="text-[10px] text-slate-400 block">Hectares</span>
                      <span className="text-emerald-400 font-bold font-mono text-sm">
                        {selectedParcel.areaHectares} ha
                      </span>
                    </div>
                    <div className="bg-slate-900/60 p-2 rounded border border-slate-700/50">
                      <span className="text-[10px] text-slate-400 block">Acres</span>
                      <span className="text-amber-400 font-bold font-mono text-sm">
                        {selectedParcel.areaAcres} ac
                      </span>
                    </div>
                  </div>
                </div>

                {/* Classification, Risk & Compensation */}
                <div className="bg-slate-800/80 p-3 rounded-lg border border-slate-700/80 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Land Classification:</span>
                    <span className="text-white font-medium capitalize bg-slate-900/60 px-2 py-0.5 rounded border border-slate-700/40">
                      {selectedParcel.landType}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Risk Assessment:</span>
                    <span
                      className={`font-bold capitalize ${
                        selectedParcel.riskScore > 75
                          ? 'text-red-400'
                          : selectedParcel.riskScore > 50
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {selectedParcel.riskCategory} ({selectedParcel.riskScore}/100)
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Timeline / Delay:</span>
                    <span
                      className={`font-semibold capitalize ${
                        selectedParcel.delayStatus === 'delayed'
                          ? 'text-red-400'
                          : selectedParcel.delayStatus === 'at_risk'
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {selectedParcel.delayStatus.replace('_', ' ')} (+{selectedParcel.delayDays} days)
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Primary Landowner:</span>
                    <span className="text-white font-medium">{selectedParcel.primaryOwnerName}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Est. Compensation:</span>
                    <span className="text-emerald-400 font-bold font-mono text-sm">
                      ₹{selectedParcel.estimatedCompensationINR.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                {/* 21 ML Features Vector Display */}
                <div className="bg-slate-800/90 p-3 rounded-lg border border-blue-500/30 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-slate-700 pb-2">
                    <div className="flex items-center gap-1.5 text-blue-400 font-semibold text-xs">
                      <Cpu className="w-3.5 h-3.5" />
                      <span>21 ML Feature Values (Parcel-Level)</span>
                    </div>
                    <span className="text-[10px] px-1.5 py-0.5 bg-blue-500/20 text-blue-300 rounded font-mono">
                      21 / 21 Computed
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 max-h-60 overflow-y-auto pr-1 text-[11px]">
                    {HIGHWAY_ML_FEATURE_LIST.map(({ key, description }) => {
                      const val = selectedParcel.mlFeatures ? selectedParcel.mlFeatures[key] : undefined;
                      let displayVal: string = '—';
                      if (val !== undefined && val !== null) {
                        if (typeof val === 'number') {
                          if (key.endsWith('_pct')) {
                            displayVal = `${(val * 100).toFixed(1)}%`;
                          } else if (key.includes('_pct_')) {
                            displayVal = `${val}%`;
                          } else if (Number.isInteger(val)) {
                            displayVal = val.toLocaleString('en-IN');
                          } else {
                            displayVal = val.toFixed(3);
                          }
                        } else {
                          displayVal = String(val);
                        }
                      }

                      return (
                        <div
                          key={key}
                          className="flex items-center justify-between p-1.5 bg-slate-900/60 rounded border border-slate-700/40 hover:border-blue-500/40 transition-colors"
                          title={description}
                        >
                          <div className="truncate pr-2">
                            <span className="text-slate-300 font-mono text-[10px] block truncate">
                              {key}
                            </span>
                            <span className="text-slate-500 text-[9px] block truncate">
                              {description}
                            </span>
                          </div>
                          <span className="text-blue-300 font-mono font-bold shrink-0 text-right">
                            {displayVal}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    onClick={() => alert(`Cadastral record for ${selectedParcel.parcelNumber} (${selectedParcel.surveyNumber}) - 21 ML Features attached.`)}
                    className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-lg transition-colors text-center shadow"
                  >
                    Verify Gazette Record &amp; Cadastral Metadata
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Live Project-Level 21-Feature ML Dispatch Status & Feature Vector */}
      <HighwayMlDispatchCard
        record={mlPrediction}
        dispatching={mlDispatching}
        onManualSync={handleManualMlSync}
      />
    </div>
  );
};
