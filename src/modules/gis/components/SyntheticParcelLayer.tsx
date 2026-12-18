/**
 * Synthetic Parcel Layer Component
 *
 * Displays synthetic parcel polygons on a Leaflet map with risk-based styling.
 * Uses the Prng class for spot-checked reproducibility.
 */

import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { type SyntheticParcelRecord, type LatLngPoint } from '../types/syntheticGIS';

interface SyntheticParcelLayerProps {
  parcels: SyntheticParcelRecord[];
  mapRef: React.RefObject<L.Map | null>;
  visible: boolean;
  opacity?: number;
}

/**
 * Map layer HTML template for parcel popups
 */
function createParcelPopupContent(parcel: SyntheticParcelRecord): string {
  const {
    identification,
    gis,
    acquisition,
    risk_delay,
    is_synthetic,
    generation_timestamp,
    random_seed,
  } = parcel;

  return `
    <div style="font-size:11px; line-height:1.5; min-width:220px;">
      <div style="font-weight:600; color:#0f172a; font-size:12px; padding-bottom:4px; border-bottom:1px solid #e2e8f0;">
        Synthetic Parcel #${identification.parcel_id.slice(-6)}
      </div>
      <div style="color:#334155; margin-top:4px;">
        <strong>Survey No:</strong> ${identification.survey_number}
      </div>
      <div style="color:#334155;">
        <strong>Village:</strong> ${identification.village}
      </div>
      <div style="color:#334155;">
        <strong>District:</strong> ${identification.district}, ${identification.state}
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; margin-top:4px; font-size:10px;">
        <div style="color:#64748b;">
          <strong>Area:</strong> ${gis.parcel_area_acres.toFixed(4)} acres
        </div>
        <div style="color:#64748b;">
          <strong>L-Dist:</strong> ${gis.corridor_distance_m.toFixed(0)}m
        </div>
        <div style="color:#64748b;">
          <strong>Type:</strong> ${gis.land_type}
        </div>
        <div style="color:#64748b;">
          <strong>Owners:</strong> ${acquisition.number_of_owners}
        </div>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; margin-top:4px; font-size:10px;">
        <div>
          <strong>Risk:</strong>
          <span class="
            ${risk_delay.risk_category === 'critical'
              ? 'text-rose-700'
              : risk_delay.risk_category === 'high'
                ? 'text-amber-700'
                : risk_delay.risk_category === 'medium'
                  ? 'text-blue-700'
                  : 'text-emerald-700'
            }
            font-medium">
            ${risk_delay.risk_category}
          </span>
          <span style="color:#64748b;">(${risk_delay.risk_score.toFixed(1)}/100)</span>
        </div>
        <div>
          <strong>Delay:</strong>
          <span class="
            ${risk_delay.delay_status === 'severely_delayed'
              ? 'text-rose-700'
              : risk_delay.delay_status === 'delayed'
                ? 'text-amber-700'
                : risk_delay.delay_status === 'at_risk'
                  ? 'text-yellow-700'
                  : 'text-emerald-700'
            }
            font-medium">
            ${risk_delay.delay_status}
          </span>
          <span style="color:#64748b;">(${Math.round(risk_delay.actual_delay_days)} days)</span>
        </div>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:4px; font-size:10px;">
        <span style="
          background:${acquisition.acquisition_status === 'not_started' ? '#f1f5f9' :
                      acquisition.acquisition_status === 'planning' ? '#fef3c7' :
                      acquisition.acquisition_status === 'survey' ? '#dbeafe' :
                      '#d1fae5'};
          color:#475569;
          padding:2px 6px;
          border-radius:3px;
          border:1px solid #cbd5e1;
        ">
          ${acquisition.acquisition_status}
        </span>
        <span style="
          background:${acquisition.compensation_status === 'assessment' ? '#fef3c7' :
                      acquisition.compensation_status === 'pending' ? '#fee2e2' : '#dcfce7'};
          color:#475569;
          padding:2px 6px;
          border-radius:3px;
          border:1px solid #cbd5e1;
        ">
          ${acquisition.compensation_status}
        </span>
      </div>
      <div style="
        background:#fef3c7;
        color:#92400e;
        padding:3px 6px;
        border-radius:3px;
        font-size:10px;
        margin-top:4px;
        text-align:center;
        border:1px solid #fcd34d;
      ">
        ${is_synthetic ? '🧪 DEMO DATA' : 'Official Record'}
      </div>
      <div style="
        color:#94a3b8;
        font-size:9px;
        margin-top:3px;
        text-align:center;
      ">
        Generated: ${new Date(generation_timestamp).toLocaleString()}
        ${random_seed ? `<br/>Seed: ${random_seed}` : ''}
      </div>
    </div>
  `;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function SyntheticParcelLayer({
  parcels,
  mapRef,
  visible,
  opacity = 0.7,
}: SyntheticParcelLayerProps) {
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const map = mapRef.current;

    if (!map || !visible) return;

    // Create a new layer group if one doesn't exist
    if (!layerGroupRef.current) {
      const group = L.layerGroup().addTo(map);
      layerGroupRef.current = group;
    }

    const layerGroup = layerGroupRef.current;
    if (!layerGroup) return;

    // Clear existing layers if toggled on
    layerGroup.clearLayers();

    // Define color schemes based on risk category
    const riskColors: { [key: string]: string } = {
      critical: '#be123c', // Crimson
      high: '#d97706', // Amber
      medium: '#0284c7', // Blue
      low: '#10b981', // Emerald
    };

    const delayColors: { [key: string]: string } = {
      severely_delayed: '#be123c', // Crimson
      delayed: '#d97706', // Amber
      at_risk: '#ca8a04', // Yellow
      on_track: '#10b981', // Emerald
    };

    // Add parcels to map
    parcels.forEach((parcel, index) => {
      const center = [parcel.gis.latitude, parcel.gis.longitude] as [number, number];

      // Determine color based on risk category
      const riskColor = riskColors[parcel.risk_delay.risk_category] || riskColors.low;

      // Create filled polygon with stroke (convert GeoJSON [lng, lat] to Leaflet [lat, lng])
      const latLngs: [number, number][] = parcel.gis.geometry.coordinates[0].map(
        ([lng, lat]) => [lat, lng] as [number, number]
      );
      const polygon = L.polygon(latLngs, {
        color: riskColor,
        fillColor: riskColor,
        fillOpacity: opacity,
        weight: 1.5,
      });

      // Bind popup
      const popupContent = createParcelPopupContent(parcel);

      polygon.on('mouseover', () => {
        polygon.setStyle({ weight: 2.5, fillOpacity: opacity + 0.1 });
      });

      polygon.on('mouseout', () => {
        polygon.setStyle({ weight: 1.5, fillOpacity: opacity });
      });

      if (popupContent) {
        polygon.bindPopup(popupContent);
      }

      polygon.addTo(layerGroup);
    });

    // Fit bounds to show all parcels
    if (parcels.length > 0) {
      const bounds = L.latLngBounds(parcels.map((p) => [p.gis.latitude, p.gis.longitude] as [number, number]));
      map.fitBounds(bounds.pad(0.15), { maxZoom: 13 });
    }

    // Cleanup function to remove from map and re-create on re-renders
    return () => {
      layerGroup.clearLayers();
    };
  }, [parcels, mapRef, visible, opacity]);

  // Re-create layer group on each mount when visible
  useEffect(() => {
    if (!visible) {
      layerGroupRef.current = null;
    }
  }, [visible]);

  return null;
}
