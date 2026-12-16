import L from 'leaflet';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Crosshair,
  Download,
  MapPin,
  MousePointerClick,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import {
  buildAlignmentGeoJsonFeature,
  computeAlignmentLengthKm,
} from '../utils/corridorGeometry';
import {
  FIELD_BOUNDS,
  type LatLngPoint,
  type LocationSearchResult,
} from '../types';
import { gisService } from '../services';

interface CorridorPlannerMapProps {
  projectId: string;
  projectCode: string;
  initialCenter: LatLngPoint;
  alignmentName: string;
  onAlignmentNameChange: (name: string) => void;
  points: LatLngPoint[];
  onPointsChange: (points: LatLngPoint[]) => void;
  proposedPolygonRing?: LatLngPoint[];
  existingPolygonRing?: LatLngPoint[];
  canEdit: boolean;
  savingAlignment: boolean;
  onSaveAlignment: () => Promise<void>;
  hasUnsavedAlignment: boolean;
}

export function CorridorPlannerMap({
  projectId,
  projectCode,
  initialCenter,
  alignmentName,
  onAlignmentNameChange,
  points,
  onPointsChange,
  proposedPolygonRing,
  existingPolygonRing,
  canEdit,
  savingAlignment,
  onSaveAlignment,
  hasUnsavedAlignment,
}: CorridorPlannerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);
  const didFitInitialRef = useRef(false);

  const [drawMode, setDrawMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<LocationSearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const [showGeoJson, setShowGeoJson] = useState(false);

  const pointsRef = useRef(points);
  pointsRef.current = points;
  const drawModeRef = useRef(drawMode);
  drawModeRef.current = drawMode;
  const canEditRef = useRef(canEdit);
  canEditRef.current = canEdit;
  const onPointsChangeRef = useRef(onPointsChange);
  onPointsChangeRef.current = onPointsChange;

  const lengthKm = useMemo(() => computeAlignmentLengthKm(points), [points]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [initialCenter.lat, initialCenter.lng],
      zoom: 11,
      minZoom: 6,
      maxZoom: 18,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layersRef.current = group;

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (!canEditRef.current || !drawModeRef.current) return;
      const lat = Number(ev.latlng.lat.toFixed(6));
      const lng = Number(ev.latlng.lng.toFixed(6));

      if (
        lat < FIELD_BOUNDS.karnatakaLatMin ||
        lat > FIELD_BOUNDS.karnatakaLatMax ||
        lng < FIELD_BOUNDS.karnatakaLngMin ||
        lng > FIELD_BOUNDS.karnatakaLngMax
      ) {
        setMapNotice('Selected point lies outside Karnataka geographic boundaries (Lat 11–19, Lng 73–79).');
        return;
      }

      if (pointsRef.current.length >= 100) {
        setMapNotice('Maximum 100 alignment vertices supported per corridor segment.');
        return;
      }

      setMapNotice(null);
      onPointsChangeRef.current([...pointsRef.current, { lat, lng }]);
    });

    return () => {
      map.remove();
      mapRef.current = null;
      layersRef.current = null;
      didFitInitialRef.current = false;
    };
  }, [initialCenter.lat, initialCenter.lng]);

  // Render polygons, centerline polyline, and draggable vertices
  useEffect(() => {
    const map = mapRef.current;
    const group = layersRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // Proposed Corridor Polygon (drawn first so centerline & markers sit above)
    if (proposedPolygonRing && proposedPolygonRing.length >= 4) {
      L.polygon(
        proposedPolygonRing.map((p) => [p.lat, p.lng] as [number, number]),
        {
          color: '#065f46',
          weight: 2,
          fillColor: '#10b981',
          fillOpacity: 0.22,
        },
      )
        .bindPopup('<strong>Proposed RoW Corridor</strong><br/>Planning footprint only (not legally confirmed acquisition).')
        .addTo(group);
    }

    // Existing RoW Polygon (for Highway Expansion comparison)
    if (existingPolygonRing && existingPolygonRing.length >= 4) {
      L.polygon(
        existingPolygonRing.map((p) => [p.lat, p.lng] as [number, number]),
        {
          color: '#b45309',
          weight: 2,
          dashArray: '6, 4',
          fillColor: '#f59e0b',
          fillOpacity: 0.16,
        },
      )
        .bindPopup('<strong>Existing RoW Boundary</strong><br/>Current highway corridor width.')
        .addTo(group);
    }

    // Centerline polyline
    if (points.length >= 2) {
      L.polyline(
        points.map((p) => [p.lat, p.lng] as [number, number]),
        {
          color: '#0f172a',
          weight: 3,
          opacity: 0.9,
        },
      ).addTo(group);
    }

    // Vertex markers (draggable when canEdit)
    points.forEach((pt, idx) => {
      const icon = L.divIcon({
        className: 'bhoomisetu-vertex-icon',
        html: `<div style="width:22px;height:22px;border-radius:9999px;background:#065f46;color:#ffffff;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.4);font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;font-family:monospace;">${
          idx + 1
        }</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });

      const marker = L.marker([pt.lat, pt.lng], {
        icon,
        draggable: canEdit,
      });

      marker.bindTooltip(`Pt ${idx + 1}: ${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}`, {
        direction: 'top',
      });

      if (canEdit) {
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          const newLat = Number(pos.lat.toFixed(6));
          const newLng = Number(pos.lng.toFixed(6));
          if (
            newLat < FIELD_BOUNDS.karnatakaLatMin ||
            newLat > FIELD_BOUNDS.karnatakaLatMax ||
            newLng < FIELD_BOUNDS.karnatakaLngMin ||
            newLng > FIELD_BOUNDS.karnatakaLngMax
          ) {
            setMapNotice('Dragged vertex outside Karnataka bounds; reverted to previous coordinate.');
            marker.setLatLng([pt.lat, pt.lng]);
            return;
          }
          setMapNotice(null);
          const next = [...pointsRef.current];
          next[idx] = { lat: newLat, lng: newLng };
          onPointsChangeRef.current(next);
        });
      }

      marker.addTo(group);
    });

    if (!didFitInitialRef.current && points.length >= 2) {
      const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number]));
      map.fitBounds(bounds.pad(0.25), { maxZoom: 14 });
      didFitInitialRef.current = true;
    }
  }, [points, proposedPolygonRing, existingPolygonRing, canEdit]);

  async function handleLocationSearch(e: FormEvent) {
    e.preventDefault();
    if (searchQuery.trim().length < 2) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await gisService.searchKarnatakaLocations(searchQuery.trim());
      setSearchResults(res.results);
      if (res.results.length === 0) {
        setSearchError('No matching Karnataka towns, taluks, or districts found.');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Unable to search Karnataka locations.');
    } finally {
      setSearching(false);
    }
  }

  function focusLocation(loc: LocationSearchResult) {
    mapRef.current?.setView([loc.lat, loc.lng], 13);
    setMapNotice(`Centered map on ${loc.displayName}`);
  }

  function handleFitBounds() {
    if (!mapRef.current) return;
    if (points.length >= 2) {
      const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number]));
      mapRef.current.fitBounds(bounds.pad(0.25), { maxZoom: 15 });
    } else if (points.length === 1) {
      mapRef.current.setView([points[0].lat, points[0].lng], 13);
    } else {
      mapRef.current.setView([initialCenter.lat, initialCenter.lng], 11);
    }
  }

  function handleSeedSampleAtCenter() {
    const center = mapRef.current?.getCenter();
    const baseLat = center ? Number(center.lat.toFixed(6)) : initialCenter.lat;
    const baseLng = center ? Number(center.lng.toFixed(6)) : initialCenter.lng;
    const safeLat = Math.min(FIELD_BOUNDS.karnatakaLatMax - 0.1, Math.max(FIELD_BOUNDS.karnatakaLatMin + 0.1, baseLat));
    const safeLng = Math.min(FIELD_BOUNDS.karnatakaLngMax - 0.1, Math.max(FIELD_BOUNDS.karnatakaLngMin + 0.1, baseLng));

    onPointsChange([
      { lat: Number((safeLat - 0.015).toFixed(6)), lng: Number((safeLng - 0.02).toFixed(6)) },
      { lat: Number(safeLat.toFixed(6)), lng: Number(safeLng.toFixed(6)) },
      { lat: Number((safeLat + 0.014).toFixed(6)), lng: Number((safeLng + 0.025).toFixed(6)) },
    ]);
    setMapNotice('Placed a 3-point starter centerline at current map center. Drag markers or enable Draw Mode to refine.');
  }

  function handleDeleteVertex(index: number) {
    onPointsChange(points.filter((_, i) => i !== index));
  }

  function handleVertexInput(index: number, field: 'lat' | 'lng', raw: string) {
    const num = Number(raw);
    if (!Number.isFinite(num)) return;
    const next = [...points];
    next[index] = { ...next[index], [field]: Number(num.toFixed(6)) };
    onPointsChange(next);
  }

  function handleDownloadGeoJson() {
    const feature = buildAlignmentGeoJsonFeature(projectId, projectCode, points, lengthKm);
    const blob = new Blob([JSON.stringify(feature, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectCode.toLowerCase()}_alignment.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const geoJsonFeature = useMemo(
    () => buildAlignmentGeoJsonFeature(projectId, projectCode, points, lengthKm),
    [projectId, projectCode, points, lengthKm],
  );

  return (
    <div className="space-y-4">
      {/* Toolbar: Search & Draw Controls */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <form
            onSubmit={(e) => void handleLocationSearch(e)}
            className="flex items-center gap-2 flex-1 min-w-[260px] max-w-lg"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Karnataka city, taluk, or highway town (e.g. Mandya, Devanahalli)..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>
            <button
              type="submit"
              disabled={searching || searchQuery.trim().length < 2}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
            >
              {searching ? 'Searching...' : 'Locate'}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => setDrawMode((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    drawMode
                      ? 'bg-emerald-800 text-white border-emerald-800'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <MousePointerClick className="w-3.5 h-3.5" />
                  <span>{drawMode ? 'Drawing Active (Click Map)' : 'Draw Alignment Points'}</span>
                </button>

                {points.length === 0 && (
                  <button
                    type="button"
                    onClick={handleSeedSampleAtCenter}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Starter Line</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onPointsChange(points.slice(0, -1))}
                  disabled={points.length === 0}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:opacity-40 rounded-md whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Undo</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleFitBounds}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>Fit Map</span>
            </button>
          </div>
        </div>

        {searchError && (
          <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2">
            {searchError}
          </div>
        )}

        {searchResults.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {searchResults.map((loc, idx) => (
              <button
                key={`${loc.name}-${idx}`}
                type="button"
                onClick={() => focusLocation(loc)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-700 bg-slate-50 border border-slate-200 hover:border-emerald-600 hover:bg-emerald-50 rounded"
              >
                <MapPin className="w-3 h-3 text-emerald-700 shrink-0" />
                <span className="truncate max-w-[220px]">{loc.displayName}</span>
              </button>
            ))}
          </div>
        )}

        {mapNotice && (
          <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded px-3 py-1.5">
            {mapNotice}
          </div>
        )}
      </div>

      {/* Interactive Leaflet Canvas + Vertex Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div
            ref={containerRef}
            className={`w-full h-[440px] ${drawMode && canEdit ? 'cursor-crosshair' : ''}`}
            aria-label="Interactive Karnataka Road Alignment Map"
          />
          <div className="px-4 py-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-4">
              <span>Centerline (Dark)</span>
              <span>Proposed RoW Corridor (Emerald)</span>
              <span>Existing RoW (Dashed Amber)</span>
            </div>
            <div className="font-mono font-semibold text-slate-900">
              {points.length} vertices · {lengthKm.toFixed(3)} km
            </div>
          </div>
        </div>

        {/* Right Side: Alignment Save & Coordinate List */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3 max-h-[490px]">
          <div className="space-y-2 pb-3 border-b border-slate-200">
            <label htmlFor="align-name" className="block text-xs font-medium text-slate-700">
              Alignment Segment Name
            </label>
            <input
              id="align-name"
              type="text"
              disabled={!canEdit}
              value={alignmentName}
              onChange={(e) => onAlignmentNameChange(e.target.value)}
              placeholder="Primary Centerline Alignment"
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
            <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
              <span>Computed Road Length</span>
              <span className="font-mono font-semibold text-slate-900">{lengthKm.toFixed(3)} km</span>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span>Alignment Coordinates ({points.length})</span>
            {canEdit && points.length > 0 && (
              <button
                type="button"
                onClick={() => onPointsChange([])}
                className="text-rose-700 hover:underline"
              >
                Clear All
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {points.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
                {canEdit
                  ? 'Enable "Draw Alignment Points" and click along the highway/corridor on the map, or place a Starter Line.'
                  : 'No road alignment vertices have been saved for this project yet.'}
              </div>
            ) : (
              points.map((pt, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded text-xs"
                >
                  <span className="font-mono font-semibold text-emerald-800 w-5 text-center shrink-0">
                    {idx + 1}
                  </span>
                  <input
                    type="number"
                    step="0.0001"
                    disabled={!canEdit}
                    aria-label={`Point ${idx + 1} Latitude`}
                    value={pt.lat}
                    onChange={(e) => handleVertexInput(idx, 'lat', e.target.value)}
                    className="w-full px-2 py-1 font-mono bg-white border border-slate-300 rounded disabled:bg-slate-100"
                  />
                  <input
                    type="number"
                    step="0.0001"
                    disabled={!canEdit}
                    aria-label={`Point ${idx + 1} Longitude`}
                    value={pt.lng}
                    onChange={(e) => handleVertexInput(idx, 'lng', e.target.value)}
                    className="w-full px-2 py-1 font-mono bg-white border border-slate-300 rounded disabled:bg-slate-100"
                  />
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`Delete vertex ${idx + 1}`}
                      onClick={() => handleDeleteVertex(idx)}
                      className="p-1 text-slate-500 hover:text-rose-700 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-2">
            {canEdit && (
              <button
                type="button"
                disabled={savingAlignment || points.length < 2 || lengthKm <= 0}
                onClick={() => void onSaveAlignment()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-md transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {savingAlignment
                    ? 'Saving Alignment...'
                    : hasUnsavedAlignment
                      ? 'Save Alignment Coordinates & GeoJSON'
                      : 'Update Saved Alignment'}
                </span>
              </button>
            )}

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={points.length < 2}
                onClick={() => setShowGeoJson((v) => !v)}
                className="text-xs font-medium text-slate-700 hover:text-slate-900 disabled:opacity-40 underline"
              >
                {showGeoJson ? 'Hide GeoJSON' : 'Inspect GeoJSON'}
              </button>
              <button
                type="button"
                disabled={points.length < 2}
                onClick={handleDownloadGeoJson}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .geojson</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {showGeoJson && points.length >= 2 && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span>Alignment RFC 7946 GeoJSON (EPSG:4326)</span>
            <span className="font-mono text-slate-500">LineString · {points.length} coordinates</span>
          </div>
          <pre className="p-3 bg-slate-900 text-slate-100 rounded-md text-xs font-mono overflow-x-auto max-h-56">
            {JSON.stringify(geoJsonFeature, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
