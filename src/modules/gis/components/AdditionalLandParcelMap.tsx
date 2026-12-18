import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import { MapPinned } from 'lucide-react';
import type { Corridor, Parcel, Project, RoadAlignment } from '../../../types';

interface AdditionalLandParcelMapProps {
  project: Project;
  alignment: RoadAlignment | null;
  corridor: Corridor | null;
  parcels: Parcel[];
}

function formatChainage(meters: number): string {
  const km = Math.floor(meters / 1000);
  return `Ch ${km}+${String(Math.round(meters % 1000)).padStart(3, '0')}`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });
}

function isValidCoordinate(point: { lat: number; lng: number }): boolean {
  return Number.isFinite(point.lat) && Number.isFinite(point.lng) &&
    point.lat >= -90 && point.lat <= 90 && point.lng >= -180 && point.lng <= 180;
}

export function AdditionalLandParcelMap({ project, alignment, corridor, parcels }: AdditionalLandParcelMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const hasAlignment = Boolean(alignment && alignment.points && alignment.points.length >= 2);

  const projectParcels = useMemo(
    () => parcels.filter((parcel) =>
      parcel.projectId === project.id && !parcel.isSyntheticDemo && isValidCoordinate(parcel) &&
      Number.isFinite(parcel.affectedAreaSqM),
    ),
    [parcels, project.id],
  );

  useEffect(() => {
    if (!hasAlignment || !mapContainerRef.current) return;
    const map = L.map(mapContainerRef.current, { zoomControl: true, scrollWheelZoom: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors | BhoomiSetu GIS',
    }).addTo(map);
    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, [hasAlignment]);

  useEffect(() => {
    const map = mapRef.current;
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup || !alignment || alignment.points.length < 2) return;

    layerGroup.clearLayers();
    const bounds = L.latLngBounds([]);
    const addBounds = (points: Array<{ lat: number; lng: number }>) => {
      points.filter(isValidCoordinate).forEach((point) => bounds.extend([point.lat, point.lng]));
    };

    if (corridor?.polygonRing?.length) {
      const proposedPolygon = L.polygon(
        corridor.polygonRing.map((point) => [point.lat, point.lng] as L.LatLngTuple),
        { color: '#d97706', weight: 2, fillColor: '#fbb315', fillOpacity: 0.12 },
      );
      proposedPolygon.bindTooltip(`Saved proposed RoW · ${corridor.proposedRowMeters} m`);
      layerGroup.addLayer(proposedPolygon);
      addBounds(corridor.polygonRing);
    }

    if (corridor?.existingPolygonRing?.length) {
      const existingPolygon = L.polygon(
        corridor.existingPolygonRing.map((point) => [point.lat, point.lng] as L.LatLngTuple),
        { color: '#64748b', weight: 1.5, fillColor: '#94a3b8', fillOpacity: 0.1 },
      );
      existingPolygon.bindTooltip(`Saved existing RoW · ${corridor.existingRowMeters} m`);
      layerGroup.addLayer(existingPolygon);
      addBounds(corridor.existingPolygonRing);
    }

    const alignmentLatLngs = alignment.points.filter(isValidCoordinate)
      .map((point) => [point.lat, point.lng] as L.LatLngTuple);
    const centerline = L.polyline(alignmentLatLngs, { color: '#1757ac', weight: 4, opacity: 0.95 });
    centerline.bindTooltip(`${escapeHtml(project.highwayNumber)} saved alignment · ${alignment.lengthKm} km`);
    layerGroup.addLayer(centerline);
    addBounds(alignment.points);

    const addTerminal = (point: { lat: number; lng: number }, title: string, color: string, chainageKm: number) => {
      if (!isValidCoordinate(point)) return;
      const marker = L.marker([point.lat, point.lng], {
        icon: L.divIcon({
          className: 'bhoomisetu-road-terminal',
          html: `<div style="background:${color};color:#fff;border:2px solid #fff;border-radius:999px;padding:4px 8px;font:700 10px/1.1 system-ui;white-space:nowrap;box-shadow:0 2px 5px rgba(15,23,42,.3)">${title}</div>`,
          iconSize: [86, 24],
          iconAnchor: [43, 12],
        }),
      });
      marker.bindPopup(`<strong>${title}</strong><br/>${escapeHtml(project.highwayNumber)} · ${formatChainage(chainageKm * 1000)}`);
      layerGroup.addLayer(marker);
    };
    addTerminal(alignment.points[0], 'ROAD START', '#047857', 0);
    addTerminal(alignment.points[alignment.points.length - 1], 'ROAD END', '#be123c', alignment.lengthKm);

    projectParcels.forEach((parcel) => {
      if (parcel.polygonRing && parcel.polygonRing.length >= 3) {
        const polyCoords = parcel.polygonRing
          .filter(isValidCoordinate)
          .map((pt) => [pt.lat, pt.lng] as L.LatLngTuple);
        if (polyCoords.length >= 3) {
          const parcelPolygon = L.polygon(polyCoords, {
            color: '#2563eb',
            weight: 1.5,
            fillColor: '#3b82f6',
            fillOpacity: 0.25,
          });
          parcelPolygon.bindTooltip(
            `<strong>${escapeHtml(parcel.parcelNumber ? `${parcel.parcelNumber} (${parcel.surveyNumber})` : parcel.surveyNumber)}</strong> · ${escapeHtml(parcel.village)}<br/>Area: ${parcel.affectedAreaSqM.toLocaleString()} m²`,
            { sticky: true },
          );
          layerGroup.addLayer(parcelPolygon);
          addBounds(parcel.polygonRing);
        }
      }

      L.circleMarker([parcel.lat, parcel.lng], {
        radius: 20, stroke: false, fillColor: '#257de0', fillOpacity: 0.14, interactive: false,
      }).addTo(layerGroup);
      const marker = L.circleMarker([parcel.lat, parcel.lng], {
        radius: 5, color: '#fff', weight: 2, fillColor: '#257de0', fillOpacity: 1,
      });
      marker.bindTooltip(
        `${escapeHtml(parcel.parcelNumber ? `${parcel.parcelNumber} · ${parcel.surveyNumber}` : parcel.surveyNumber)} · ${escapeHtml(parcel.village)}<br/>Affected area: ${parcel.affectedAreaSqM.toLocaleString()} m²`,
        { sticky: true },
      );
      marker.bindPopup(
        `<strong>${escapeHtml(parcel.surveyNumber)}</strong><br/>${escapeHtml(parcel.village)}<br/>Affected area: ${parcel.affectedAreaSqM.toLocaleString()} m²<br/>${escapeHtml(parcel.intersectionStatus.replaceAll('_', ' '))}`,
      );
      layerGroup.addLayer(marker);
      addBounds([parcel]);
    });

    if (bounds.isValid()) map.fitBounds(bounds.pad(0.12), { maxZoom: 15, animate: false });
    const animId = requestAnimationFrame(() => {
      if (mapRef.current) {
        try { map.invalidateSize(); } catch {}
      }
    });
    const timerId = setTimeout(() => {
      if (mapRef.current) {
        try { map.invalidateSize(); } catch {}
      }
    }, 150);
    return () => {
      cancelAnimationFrame(animId);
      clearTimeout(timerId);
    };
  }, [hasAlignment, alignment, corridor, project, projectParcels]);

  if (!alignment || alignment.points.length < 2) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-xs text-slate-600">
        <div className="flex items-center gap-2 font-semibold text-slate-800">
          <MapPinned className="h-4 w-4 text-emerald-700" />
          Save a road alignment with at least two points to display this project map.
        </div>
        <p className="mt-1">Only saved alignment, saved RoW geometry, and non-demo parcel coordinates are shown. No parcel boundaries or risk values are generated.</p>
      </div>
    );
  }

  const hasProposedRow = Boolean(corridor?.polygonRing?.length);

  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white" aria-label="Selected project highway map">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <MapPinned className="h-4 w-4 text-emerald-700" />
            <h4 className="text-sm font-semibold text-slate-900">Highway Alignment &amp; Parcel-Location Density</h4>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">{project.projectCode} · {project.highwayNumber} · {alignment.lengthKm} km · {projectParcels.length} mapped parcel records</p>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600" aria-label="Map legend">
          <span className="inline-flex items-center gap-1.5"><i className="h-0.5 w-4 bg-blue-800" /> Saved alignment</span>
          {hasProposedRow && <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-3 border border-amber-600 bg-amber-300/40" /> Proposed RoW</span>}
          {Boolean(corridor?.existingPolygonRing?.length) && <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-3 border border-slate-500 bg-slate-300/50" /> Existing RoW</span>}
          {projectParcels.some((p) => p.polygonRing && p.polygonRing.length >= 3) && (
            <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-3 border border-blue-600 bg-blue-500/25" /> Cadastral parcel</span>
          )}
          <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded-full bg-blue-500/30" /> Parcel-location density</span>
        </div>
      </div>
      <div ref={mapContainerRef} className="h-[430px] min-h-[340px] w-full bg-slate-100" aria-label="Saved highway alignment, corridor geometry, and parcel-location density map" />
      <div className="border-t border-slate-200 px-4 py-3 text-xs">
        <p className="text-slate-600">Density halos and markers use saved non-demo parcel coordinates. Where cadastral polygon rings are available, parcel boundaries are directly rendered on the corridor map.</p>
        {projectParcels.length === 0 ? (
          <p className="mt-2 rounded bg-slate-50 px-3 py-2 text-slate-600">No non-demo parcel coordinates are available for this project yet. The saved highway alignment{hasProposedRow ? ' and RoW geometry' : ''} are shown; the location-density overlay will appear when project parcel records are available.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[11px]">
              <caption className="mb-2 text-left font-semibold text-slate-800">Mapped parcel records</caption>
              <thead><tr className="border-b border-slate-200 text-slate-500">
                <th scope="col" className="py-2 pr-3 font-medium">Survey number</th>
                <th scope="col" className="py-2 pr-3 font-medium">Village</th>
                <th scope="col" className="py-2 pr-3 font-medium">Affected area</th>
                <th scope="col" className="py-2 pr-3 font-medium">Coordinates</th>
                <th scope="col" className="py-2 font-medium">Record status</th>
              </tr></thead>
              <tbody>{projectParcels.map((parcel) => (
                <tr key={parcel.id} className="border-b border-slate-100 text-slate-700 last:border-0">
                  <td className="py-2 pr-3">{parcel.surveyNumber}</td>
                  <td className="py-2 pr-3">{parcel.village}</td>
                  <td className="py-2 pr-3 tabular-nums">{parcel.affectedAreaSqM.toLocaleString()} m²</td>
                  <td className="py-2 pr-3 font-mono tabular-nums">{parcel.lat.toFixed(5)}, {parcel.lng.toFixed(5)}</td>
                  <td className="py-2">{parcel.intersectionStatus.replaceAll('_', ' ')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
