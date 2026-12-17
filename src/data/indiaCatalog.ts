/**
 * India-Wide Geographic Catalog
 * Synthetic DEMO DATA for testing and prototype GIS functionality
 *
 * Geographic boundaries are approximated for demonstration purposes only.
 * NOT official government cadastral boundaries.
 */

import type { LocationSearchResult } from '../types';

export type State = {
  name: string;
  code: string;
  capital: string;
  centerLat: number;
  centerLng: number;
  division?: string;
};

export type District = {
  name: string;
  state: string;
  division?: string;
  centerLat: number;
  centerLng: number;
  population?: number;
  landArea?: number; // in sq km
};

// Expand Karnataka dataset and add major Indian states/districts
export const INDIAN_STATES: State[] = [
  {
    name: 'Karnataka',
    code: 'KA',
    capital: 'Bengaluru',
    centerLat: 15.317,
    centerLng: 75.713,
  },
  {
    name: 'Maharashtra',
    code: 'MH',
    capital: 'Mumbai',
    centerLat: 19.076,
    centerLng: 72.877,
  },
  {
    name: 'Tamil Nadu',
    code: 'TN',
    capital: 'Chennai',
    centerLat: 13.0827,
    centerLng: 80.2707,
  },
  {
    name: 'Gujarat',
    code: 'GJ',
    capital: 'Gandhinagar',
    centerLat: 23.0225,
    centerLng: 72.5714,
  },
  {
    name: 'Rajasthan',
    code: 'RJ',
    capital: 'Jaipur',
    centerLat: 26.9124,
    centerLng: 75.7873,
  },
  {
    name: 'Madhya Pradesh',
    code: 'MP',
    capital: 'Bhopal',
    centerLat: 23.2599,
    centerLng: 77.4126,
  },
  {
    name: 'Uttar Pradesh',
    code: 'UP',
    capital: 'Lucknow',
    centerLat: 26.8467,
    centerLng: 80.9462,
  },
  {
    name: 'West Bengal',
    code: 'WB',
    capital: 'Kolkata',
    centerLat: 22.5726,
    centerLng: 88.3639,
  },
  {
    name: 'Bihar',
    code: 'BR',
    capital: 'Patna',
    centerLat: 25.5941,
    centerLng: 85.1376,
  },
  {
    name: 'Odisha',
    code: 'OR',
    capital: 'Bhubaneswar',
    centerLat: 20.2961,
    centerLng: 85.8245,
  },
  {
    name: 'Telangana',
    code: 'TS',
    capital: 'Hyderabad',
    centerLat: 17.3850,
    centerLng: 78.4867,
  },
  {
    name: 'Andhra Pradesh',
    code: 'AP',
    capital: 'Amaravati',
    centerLat: 16.5062,
    centerLng: 80.6480,
  },
  {
    name: 'Delhi',
    code: 'DL',
    capital: 'New Delhi',
    centerLat: 28.6139,
    centerLng: 77.2090,
  },
  {
    name: 'Punjab',
    code: 'PB',
    capital: 'Chandigarh',
    centerLat: 30.7333,
    centerLng: 76.7794,
  },
  {
    name: 'Haryana',
    code: 'HR',
    capital: 'Chandigarh',
    centerLat: 29.0588,
    centerLng: 76.0866,
  },
  {
    name: 'Himachal Pradesh',
    code: 'HP',
    capital: 'Shimla',
    centerLat: 31.1048,
    centerLng: 77.1734,
  },
  {
    name: 'Jammu & Kashmir',
    code: 'JK',
    capital: 'Srinagar',
    centerLat: 34.0836,
    centerLng: 74.8072,
  },
  {
    name: 'Uttarakhand',
    code: 'UK',
    capital: 'Dehradun',
    centerLat: 30.0668,
    centerLng: 77.9540,
  },
  {
    name: 'Chhattisgarh',
    code: 'CG',
    capital: 'Raipur',
    centerLat: 21.2519,
    centerLng: 81.6294,
  },
  {
    name: 'Uttar Pradesh',
    code: 'UP',
    capital: 'Lucknow',
    centerLat: 26.8467,
    centerLng: 80.9462,
  },
];

// Major districts for sampled demonstration (subset of all Indian districts)
export const INDIAN_DISTRICTS: District[] = [
  // Karnataka
  {
    name: 'Bengaluru Urban',
    state: 'Karnataka',
    centerLat: 12.9716,
    centerLng: 77.5946,
  },
  {
    name: 'Mysuru',
    state: 'Karnataka',
    centerLat: 12.2958,
    centerLng: 76.6394,
  },
  {
    name: 'Dharwad',
    state: 'Karnataka',
    centerLat: 15.4589,
    centerLng: 75.0078,
  },
  {
    name: 'Hubballi',
    state: 'Karnataka',
    centerLat: 15.3647,
    centerLng: 75.124,
  },
  // Maharashtra
  {
    name: 'Mumbai',
    state: 'Maharashtra',
    centerLat: 19.0760,
    centerLng: 72.8777,
  },
  {
    name: 'Pune',
    state: 'Maharashtra',
    centerLat: 18.5204,
    centerLng: 73.8567,
  },
  {
    name: 'Nagpur',
    state: 'Maharashtra',
    centerLat: 21.1458,
    centerLng: 79.0882,
  },
  // Tamil Nadu
  {
    name: 'Chennai',
    state: 'Tamil Nadu',
    centerLat: 13.0827,
    centerLng: 80.2707,
  },
  {
    name: 'Coimbatore',
    state: 'Tamil Nadu',
    centerLat: 11.0168,
    centerLng: 76.9558,
  },
  {
    name: 'Madurai',
    state: 'Tamil Nadu',
    centerLat: 9.9259,
    centerLng: 78.1196,
  },
  // Gujarat
  {
    name: 'Ahmedabad',
    state: 'Gujarat',
    centerLat: 23.0225,
    centerLng: 72.5714,
  },
  {
    name: 'Surat',
    state: 'Gujarat',
    centerLat: 21.1702,
    centerLng: 72.8311,
  },
  {
    name: 'Vadodara',
    state: 'Gujarat',
    centerLat: 22.3072,
    centerLng: 73.1815,
  },
  // Rajasthan
  {
    name: 'Jaipur',
    state: 'Rajasthan',
    centerLat: 26.9124,
    centerLng: 75.7873,
  },
  {
    name: 'Jodhpur',
    state: 'Rajasthan',
    centerLat: 26.2910,
    centerLng: 73.0243,
  },
  {
    name: 'Udaipur',
    state: 'Rajasthan',
    centerLat: 24.5887,
    centerLng: 73.6853,
  },
  // Delhi
  {
    name: 'New Delhi',
    state: 'Delhi',
    centerLat: 28.6139,
    centerLng: 77.2090,
  },
  // East India
  {
    name: 'West Bengal',
    state: 'West Bengal',
    centerLat: 22.5726,
    centerLng: 88.3639,
  },
  {
    name: 'Patna',
    state: 'Bihar',
    centerLat: 25.5941,
    centerLng: 85.1376,
  },
  {
    name: 'Bhubaneswar',
    state: 'Odisha',
    centerLat: 20.2961,
    centerLng: 85.8245,
  },
  // Telangana
  {
    name: 'Hyderabad',
    state: 'Telangana',
    centerLat: 17.3850,
    centerLng: 78.4867,
  },
  // North India
  {
    name: 'Chandigarh',
    state: 'Punjab',
    centerLat: 30.7333,
    centerLng: 76.7794,
  },
  {
    name: 'Shimla',
    state: 'Himachal Pradesh',
    centerLat: 31.1048,
    centerLng: 77.1734,
  },
];

export const INDIAN_TOWNS_CATALOG: LocationSearchResult[] = [
  // Karnataka
  ...INDIAN_DISTRICTS.filter((d) => d.state === 'Karnataka').map((d) => ({
    name: d.name,
    displayName: `${d.name} District HQ, Karnataka`,
    lat: d.centerLat,
    lng: d.centerLng,
    source: 'india_catalog' as const,
  })),
  { name: 'Bengaluru', displayName: 'Bengaluru Urban, Karnataka', lat: 12.9716, lng: 77.5946, source: 'india_catalog' },
  { name: 'Mysuru', displayName: 'Mysuru, Karnataka', lat: 12.2958, lng: 76.6394, source: 'india_catalog' },
  { name: 'Hubballi', displayName: 'Hubballi, Karnataka', lat: 15.3647, lng: 75.124, source: 'india_catalog' },
  { name: 'Dharwad', displayName: 'Dharwad, Karnataka', lat: 15.4589, lng: 75.0078, source: 'india_catalog' },

  // Maharashtra
  { name: 'Mumbai', displayName: 'Mummbai, Maharashtra', lat: 19.0760, lng: 72.8777, source: 'india_catalog' },
  { name: 'Pune', displayName: 'Pune, Maharashtra', lat: 18.5204, lng: 73.8567, source: 'india_catalog' },
  { name: 'Nagpur', displayName: 'Nagpur, Maharashtra', lat: 21.1458, lng: 79.0882, source: 'india_catalog' },

  // Tamil Nadu
  { name: 'Chennai', displayName: 'Chennai, Tamil Nadu', lat: 13.0827, lng: 80.2707, source: 'india_catalog' },
  { name: 'Coimbatore', displayName: 'Coimbatore, Tamil Nadu', lat: 11.0168, lng: 76.9558, source: 'india_catalog' },
  { name: 'Madurai', displayName: 'Madurai, Tamil Nadu', lat: 9.9259, lng: 78.1196, source: 'india_catalog' },

  // Gujarat
  { name: 'Ahmedabad', displayName: 'Ahmedabad, Gujarat', lat: 23.0225, lng: 72.5714, source: 'india_catalog' },
  { name: 'Surat', displayName: 'Surat, Gujarat', lat: 21.1702, lng: 72.8311, source: 'india_catalog' },

  // Rajasthan
  { name: 'Jaipur', displayName: 'Jaipur, Rajasthan', lat: 26.9124, lng: 75.7873, source: 'india_catalog' },
  { name: 'Jodhpur', displayName: 'Jodhpur, Rajasthan', lat: 26.2910, lng: 73.0243, source: 'india_catalog' },
  { name: 'Udaipur', displayName: 'Udaipur, Rajasthan', lat: 24.5887, lng: 73.6853, source: 'india_catalog' },

  // Delhi
  { name: 'New Delhi', displayName: 'New Delhi, Delhi', lat: 28.6139, lng: 77.2090, source: 'india_catalog' },

  // East
  { name: 'Kolkata', displayName: 'Kolkata, West Bengal', lat: 22.5726, lng: 88.3639, source: 'india_catalog' },
  { name: 'Patna', displayName: 'Patna, Bihar', lat: 25.5941, lng: 85.1376, source: 'india_catalog' },
  { name: 'Bhubaneswar', displayName: 'Bhubaneswar, Odisha', lat: 20.2961, lng: 85.8245, source: 'india_catalog' },

  // Telangana
  { name: 'Hyderabad', displayName: 'Hyderabad, Telangana', lat: 17.3850, lng: 78.4867, source: 'india_catalog' },

  // North
  { name: 'Chandigarh', displayName: 'Chandigarh, Punjab', lat: 30.7333, lng: 76.7794, source: 'india_catalog' },
  { name: 'Shimla', displayName: 'Shimla, Himachal Pradesh', lat: 31.1048, lng: 77.1734, source: 'india_catalog' },
];
