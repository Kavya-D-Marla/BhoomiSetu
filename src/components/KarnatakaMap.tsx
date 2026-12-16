import L from 'leaflet';
import { useEffect, useRef } from 'react';
import {
  INTERSECTION_STATUS_LABELS,
  type AcquisitionProject,
  type KarnatakaDistrictInfo,
  type ParcelRecord,
} from '../types';

interface KarnatakaMapProps {
  projects: AcquisitionProject[];
  parcels: ParcelRecord[];
  districts: KarnatakaDistrictInfo[];
  selectedProjectId: string | null;
  onSelectProject?: (projectId: string) => void;
  heightClass?: string;
}

const KARNATAKA_CENTER: [number, number] = [14.75, 76.15];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function KarnatakaMap({
  projects,
  parcels,
  districts,
  selectedProjectId,
  onSelectProject,
  heightClass = 'h-[400px]',
}: KarnatakaMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: KARNATAKA_CENTER,
      zoom: 7,
      minZoom: 6,
      maxZoom: 18,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const districtLookup = new Map(districts.map((d) => [d.name.toLowerCase(), d]));
    const boundsPoints: [number, number][] = [];

    // Plot project corridor anchors
    projects.forEach((proj) => {
      const dist = districtLookup.get(proj.primaryDistrict.toLowerCase());
      if (!dist) return;
      const isSelected = proj.id === selectedProjectId;
      const color =
        proj.riskLevel === 'critical'
          ? '#be123c'
          : proj.riskLevel === 'high'
            ? '#d97706'
            : '#065f46';

      const marker = L.circleMarker([dist.centerLat, dist.centerLng], {
        radius: isSelected ? 10 : 7,
        color,
        weight: isSelected ? 3 : 2,
        fillColor: color,
        fillOpacity: isSelected ? 0.35 : 0.18,
      });

      const popupContent = `
        <div style="font-size:12px;line-height:1.4;min-width:180px;">
          <div style="font-weight:600;color:#0f172a;">${escapeHtml(proj.projectCode)}</div>
          <div style="color:#334155;margin-top:2px;">${escapeHtml(proj.title)}</div>
          <div style="color:#64748b;margin-top:4px;">${escapeHtml(proj.primaryDistrict)} · ${proj.totalLengthKm} km · RoW ${proj.proposedRowMeters}m</div>
          ${proj.isSyntheticDemo ? '<div style="color:#b45309;font-weight:600;margin-top:4px;">Synthetic Demonstration Record</div>' : ''}
        </div>
      `;
      marker.bindPopup(popupContent);
      marker.on('click', () => {
        onSelectProject?.(proj.id);
      });
      marker.addTo(group);
      boundsPoints.push([dist.centerLat, dist.centerLng]);
    });

    // Plot individual survey parcels for selected project
    parcels.forEach((parcel) => {
      const statusColor =
        parcel.intersectionStatus === 'acquired'
          ? '#15803d'
          : parcel.intersectionStatus === 'legally_notified'
            ? '#0369a1'
            : parcel.intersectionStatus === 'field_verified'
              ? '#b45309'
              : '#475569';

      const marker = L.circleMarker([parcel.lat, parcel.lng], {
        radius: 6,
        color: '#ffffff',
        weight: 1.5,
        fillColor: statusColor,
        fillOpacity: 0.9,
      });

      const popupContent = `
        <div style="font-size:12px;line-height:1.4;min-width:190px;">
          <div style="font-weight:600;color:#0f172a;">Sy. No. ${escapeHtml(parcel.surveyNumber)}</div>
          <div style="color:#334155;">${escapeHtml(parcel.village)}, ${escapeHtml(parcel.taluk)} (${escapeHtml(parcel.district)})</div>
          <div style="color:#475569;margin-top:4px;">Affected: ${parcel.affectedAreaSqM} / ${parcel.totalAreaSqM} sq.m</div>
          <div style="color:${statusColor};font-weight:600;margin-top:2px;">${escapeHtml(INTERSECTION_STATUS_LABELS[parcel.intersectionStatus])}</div>
        </div>
      `;
      marker.bindPopup(popupContent);
      marker.addTo(group);
      boundsPoints.push([parcel.lat, parcel.lng]);
    });

    if (parcels.length > 0) {
      const parcelBounds = L.latLngBounds(parcels.map((p) => [p.lat, p.lng] as [number, number]));
      map.fitBounds(parcelBounds.pad(0.35), { maxZoom: 12 });
    } else if (selectedProjectId) {
      const selectedProj = projects.find((p) => p.id === selectedProjectId);
      const dist = selectedProj ? districtLookup.get(selectedProj.primaryDistrict.toLowerCase()) : undefined;
      if (dist) {
        map.setView([dist.centerLat, dist.centerLng], 10);
      }
    } else if (boundsPoints.length > 0) {
      const allBounds = L.latLngBounds(boundsPoints);
      map.fitBounds(allBounds.pad(0.25), { maxZoom: 9 });
    } else {
      map.setView(KARNATAKA_CENTER, 7);
    }
  }, [projects, parcels, districts, selectedProjectId, onSelectProject]);

  return (
    <div className="relative w-full border border-slate-200 rounded-lg overflow-hidden bg-slate-100">
      <div ref={containerRef} className={`w-full ${heightClass}`} aria-label="Karnataka GIS Corridor Map" />
      <div className="bg-white border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span>Corridor Risk: Low/Medium (Emerald) · High (Amber) · Critical (Crimson)</span>
          <span aria-hidden="true">/</span>
          <span>Parcel Verification: GIS Candidate vs Field Verified vs Legally Notified</span>
        </div>
        <span className="text-slate-500 font-medium">
          GIS intersections indicate spatial candidates only, not confirmed legal acquisition.
        </span>
      </div>
    </div>
  );
}
