/**
 * Curated Road Corridor Presets across India
 *
 * Demonstrates start-to-end highway corridor mapping with realistic alignments
 * and village boundary distributions for synthetic parcel division.
 * DEMO DATA ONLY.
 */

import type { RoadCorridorPreset } from '../types/roadCorridor';

export const ROAD_CORRIDOR_PRESETS: RoadCorridorPreset[] = [
  {
    id: 'nh44-bengaluru-devanahalli',
    name: 'NH-44: Bengaluru (Hebbal) to Devanahalli Airport Corridor',
    highwayNumber: 'NH-44',
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    description: 'High-density arterial 6-lane NH-44 corridor connecting Hebbal Flyover to Kempegowda International Airport and Devanahalli bypass.',
    startPoint: {
      lat: 13.0358,
      lng: 77.5970,
      label: 'Hebbal Flyover (Ch 0+000)',
      chainageKm: 0,
      district: 'Bengaluru Urban',
      state: 'Karnataka',
    },
    endPoint: {
      lat: 13.2435,
      lng: 77.7126,
      label: 'Devanahalli Airport Trumpet (Ch 26+800)',
      chainageKm: 26.8,
      district: 'Bengaluru Rural',
      state: 'Karnataka',
    },
    waypoints: [
      { lat: 13.0652, lng: 77.6042 }, // Sahakar Nagar
      { lat: 13.0988, lng: 77.5976 }, // Yelahanka Bypass
      { lat: 13.1365, lng: 77.6214 }, // Kogilu Cross / Venkatala
      { lat: 13.1680, lng: 77.6398 }, // Bagalur Cross / Chikkajala
      { lat: 13.1995, lng: 77.6710 }, // Sadahalli Gate
      { lat: 13.2250, lng: 77.6980 }, // Airport Toll Plaza
    ],
    defaultRowMeters: 60,
    defaultParcelSpacingMeters: 180,
    intermediateVillages: [
      'Hebbal Kempapura',
      'Byatarayanapura',
      'Yelahanka Amanikere',
      'Venkatala',
      'Marasandra',
      'Chikkajala',
      'Meenukunte',
      'Bettahalsur',
      'Vidyanagar',
      'Sadahalli',
      'Navarathna Agrahara',
      'Devanahalli Fort Area',
    ],
  },
  {
    id: 'nh48-bengaluru-nelamangala',
    name: 'NH-48: Bengaluru (Goraguntepalya) to Nelamangala Corridor',
    highwayNumber: 'NH-48',
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    description: 'Heavy industrial and logistics corridor with elevated expressway and surface service roads heading towards Tumakuru.',
    startPoint: {
      lat: 13.0285,
      lng: 77.5385,
      label: 'Goraguntepalya Junction (Ch 0+000)',
      chainageKm: 0,
      district: 'Bengaluru Urban',
      state: 'Karnataka',
    },
    endPoint: {
      lat: 13.0991,
      lng: 77.3820,
      label: 'Nelamangala Toll Junction (Ch 18+600)',
      chainageKm: 18.6,
      district: 'Bengaluru Rural',
      state: 'Karnataka',
    },
    waypoints: [
      { lat: 13.0360, lng: 77.5215 }, // Jalahalli Cross
      { lat: 13.0450, lng: 77.5020 }, // Dasarahalli
      { lat: 13.0545, lng: 77.4780 }, // 8th Mile / T. Dasarahalli
      { lat: 13.0640, lng: 77.4520 }, // Nagasandra / Jindal
      { lat: 13.0780, lng: 77.4210 }, // Madavara (BIEC)
      { lat: 13.0890, lng: 77.3990 }, // Makali Industrial Area
    ],
    defaultRowMeters: 60,
    defaultParcelSpacingMeters: 160,
    intermediateVillages: [
      'Goraguntepalya',
      'Peenya Industrial Estate',
      'Dasarahalli',
      'Bagalagunte',
      'Nagasandra',
      'Chikkabidarakallu',
      'Madavara',
      'Makali',
      'Dasanapura',
      'Arasinakunte',
      'Nelamangala Kasaba',
    ],
  },
  {
    id: 'ne3-delhi-meerut',
    name: 'NE-3: Delhi (Sarai Kale Khan) to Meerut Expressway',
    highwayNumber: 'NE-3',
    state: 'Delhi / Uttar Pradesh',
    district: 'Ghaziabad',
    description: '14-lane controlled-access expressway corridor connecting the National Capital to Meerut bypass.',
    startPoint: {
      lat: 28.5888,
      lng: 77.2575,
      label: 'Sarai Kale Khan Inter-State Hub (Ch 0+000)',
      chainageKm: 0,
      district: 'South East Delhi',
      state: 'Delhi',
    },
    endPoint: {
      lat: 28.9180,
      lng: 77.6250,
      label: 'Meerut South / Partapur Bypass (Ch 44+200)',
      chainageKm: 44.2,
      district: 'Meerut',
      state: 'Uttar Pradesh',
    },
    waypoints: [
      { lat: 28.6140, lng: 77.2980 }, // Akshardham Temple interchange
      { lat: 28.6290, lng: 77.3390 }, // Ghazipur Border
      { lat: 28.6410, lng: 77.3750 }, // Indirapuram / UP Gate
      { lat: 28.6580, lng: 77.4280 }, // Vijay Nagar / Crossings Republik
      { lat: 28.6920, lng: 77.5100 }, // Dasna Interchange (EPE crossing)
      { lat: 28.7840, lng: 77.5700 }, // Bhojpur Toll Plaza
    ],
    defaultRowMeters: 75,
    defaultParcelSpacingMeters: 250,
    intermediateVillages: [
      'Mandawali',
      'Ghazipur Khadar',
      'Khora',
      'Chhajsi',
      'Shahpur Bamheta',
      'Dundahera',
      'Mahrauli',
      'Dasna Rural',
      'Kushaliya',
      'Bhojpur',
      'Mohiuddinpur',
      'Partapur',
    ],
  },
  {
    id: 'mumbai-pune-expressway',
    name: 'NH-48: Mumbai (Kalamboli) to Lonavala Expressway Section',
    highwayNumber: 'NH-48',
    state: 'Maharashtra',
    district: 'Raigad',
    description: 'Pioneering 6-lane concrete access-controlled expressway traversing the Konkan plain up to the Western Ghats.',
    startPoint: {
      lat: 19.0305,
      lng: 73.1025,
      label: 'Kalamboli Circle, Navi Mumbai (Ch 0+000)',
      chainageKm: 0,
      district: 'Raigad',
      state: 'Maharashtra',
    },
    endPoint: {
      lat: 18.7520,
      lng: 73.4150,
      label: 'Lonavala Ghat Exit (Ch 41+500)',
      chainageKm: 41.5,
      district: 'Pune',
      state: 'Maharashtra',
    },
    waypoints: [
      { lat: 18.9950, lng: 73.1380 }, // Panvel Bypass
      { lat: 18.9420, lng: 73.1890 }, // Shedung Toll Plaza
      { lat: 18.8850, lng: 73.2510 }, // Khalapur Toll Plaza
      { lat: 18.8320, lng: 73.3150 }, // Khopoli Exit
      { lat: 18.7850, lng: 73.3680 }, // Bhor Ghat ascent
    ],
    defaultRowMeters: 65,
    defaultParcelSpacingMeters: 220,
    intermediateVillages: [
      'Kalamboli',
      'Palaspe Phata',
      'Kon',
      'Chikhale',
      'Shedung',
      'Dhamani',
      'Madap',
      'Khalapur Kasba',
      'Sajgaon',
      'Khopoli Shivar',
      'Khandala Gramin',
      'Lonavala Rural',
    ],
  },
  {
    id: 'nh48-chennai-kanchipuram',
    name: 'NH-48: Chennai (Sriperumbudur) to Kanchipuram Industrial Corridor',
    highwayNumber: 'NH-48',
    state: 'Tamil Nadu',
    district: 'Kanchipuram',
    description: 'Major automotive and electronics manufacturing corridor linking Sriperumbudur SEZ to Kanchipuram silk city.',
    startPoint: {
      lat: 12.9675,
      lng: 79.9425,
      label: 'Sriperumbudur Toll Plaza (Ch 0+000)',
      chainageKm: 0,
      district: 'Kanchipuram',
      state: 'Tamil Nadu',
    },
    endPoint: {
      lat: 12.8340,
      lng: 79.7035,
      label: 'Kanchipuram Bypass Junction (Ch 30+400)',
      chainageKm: 30.4,
      district: 'Kanchipuram',
      state: 'Tamil Nadu',
    },
    waypoints: [
      { lat: 12.9450, lng: 79.9020 }, // Mavalurkuppam
      { lat: 12.9180, lng: 79.8550 }, // Sunguvarchatram Industrial Hub
      { lat: 12.8920, lng: 79.8080 }, // Santhavellur
      { lat: 12.8650, lng: 79.7550 }, // Damal
    ],
    defaultRowMeters: 55,
    defaultParcelSpacingMeters: 175,
    intermediateVillages: [
      'Sriperumbudur Village',
      'Nemili',
      'Santhavelur',
      'Sunguvarchatram',
      'Podavur',
      'Mambakkam',
      'Thirupukuzhi',
      'Damal',
      'Karanai',
      'Kanchipuram Kasaba',
    ],
  },
  {
    id: 'nh765-hyderabad-orr',
    name: 'ORR: Hyderabad (Gachibowli) to Shamshabad Airport Express Corridor',
    highwayNumber: 'NH-765 / ORR',
    state: 'Telangana',
    district: 'Ranga Reddy',
    description: '8-lane orbital expressway corridor connecting Hitec City / Financial District to Rajiv Gandhi International Airport.',
    startPoint: {
      lat: 17.4400,
      lng: 78.3489,
      label: 'Gachibowli ORR Interchange (Ch 0+000)',
      chainageKm: 0,
      district: 'Ranga Reddy',
      state: 'Telangana',
    },
    endPoint: {
      lat: 17.2403,
      lng: 78.4294,
      label: 'Shamshabad Airport Exit (Ch 24+500)',
      chainageKm: 24.5,
      district: 'Ranga Reddy',
      state: 'Telangana',
    },
    waypoints: [
      { lat: 17.4120, lng: 78.3450 }, // Financial District / Nanakramguda
      { lat: 17.3750, lng: 78.3580 }, // Kokapet
      { lat: 17.3320, lng: 78.3750 }, // Rajendranagar Exit
      { lat: 17.2880, lng: 78.3990 }, // Himayat Sagar lake view
    ],
    defaultRowMeters: 60,
    defaultParcelSpacingMeters: 190,
    intermediateVillages: [
      'Gachibowli',
      'Nanakramguda',
      'Kokapet',
      'Manchirevula',
      'Rajendranagar',
      'Kismatpur',
      'Bandlaguda Jagir',
      'Himayatsagar',
      'Satamrai',
      'Shamshabad Rural',
    ],
  },
];
