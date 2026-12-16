# BhoomiSetu — AI-Powered GIS-Based Land Acquisition Planning & Delay Prediction System (Frontend)

BhoomiSetu is a modular, frontend-only React + TypeScript application for planning Karnataka road construction and highway expansion corridors, managing survey parcels, tracking statutory acquisition stages, and developing **ML Prediction**, **GIS**, and **AI** modules independently across separate GitHub branches.

> **Demo Mode Notice:** This repository runs completely standalone without Firebase, Firestore, Express, or any backend server. All authentication, records, spatial overlays, ML predictions, and AI outputs use centralized mock data in `src/data/` and `localStorage` persistence, and are explicitly badged **`DEMO DATA`**.

---

## 1. Technology Stack

- **Framework:** React 19 + TypeScript + Vite
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`)
- **Maps & Spatial UI:** Leaflet (`leaflet`, `@types/leaflet`)
- **Icons & Motion:** `lucide-react`, `motion`

---

## 2. Installation & Development Commands

**Prerequisites:** Node.js 20+ and npm

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Optional environment file:**
   Copy `.env.example` to `.env` if you want to configure future microservice URLs (not required for Demo Mode).
3. **Run development server:**
   ```bash
   npm run dev
   ```
4. **Type-check:**
   ```bash
   npm run typecheck
   ```
5. **Production build & preview:**
   ```bash
   npm run build
   npm run preview
   ```

---

## 3. Frontend Architecture & Folder Structure

```text
src/
├── components/              # Shared UI panels (Login, DashboardShell, Projects, Parcels,
│                            # Documents, Acquisition, Legal, Compensation, Risk, Reports, Roles, Audit)
├── context/
│   └── AuthContext.tsx      # Local mock officer authentication, registration & 8-role RBAC
├── data/
│   ├── karnatakaCatalog.ts  # Karnataka districts & towns coordinate catalog
│   └── mockData.ts          # Centralized synthetic demo dataset (projects, parcels, docs, predictions, etc.)
├── modules/                 # Independently developed team feature modules
│   ├── ml-prediction/       # Module 1 (feature/ml-prediction)
│   ├── gis/                 # Module 2 (feature/gis)
│   └── ai/                  # Module 3 (feature/ai)
├── services/
│   ├── contracts.ts         # IMlPredictionService, IGisService, IAiService interfaces
│   ├── mockStore.ts         # In-memory + localStorage demo state & reset helpers
│   ├── dataService.ts       # Local CRUD, RBAC enforcement & append-only audit logging
│   ├── mlService.ts         # Module 1 service adapter (swap with FastAPI ML API)
│   ├── gisService.ts        # Module 2 service adapter (swap with PostGIS / GeoServer API)
│   ├── aiService.ts         # Module 3 service adapter (swap with LLM / OCR API)
│   └── index.ts
├── types/
│   ├── api.ts               # ApiResponse<T>, ApiError, ServiceAdapterHealth
│   ├── models.ts            # Shared domain contracts
│   ├── rbac.ts              # 8-role permission matrix & role invariants
│   └── index.ts
├── utils/
│   └── corridorGeometry.ts  # Client-side Haversine, asymmetric RoW offset & GeoJSON builders
├── App.tsx
└── main.tsx
```

---

## 4. Module Responsibilities

### Module 1 — ML Prediction (`src/modules/ml-prediction/`)
- **Branch:** `feature/ml-prediction`
- **Capabilities:** Prediction dashboard, parcel-wise delay predictions (`DelayPrediction`), risk classification, prediction result details, explainable SHAP driver breakdown, model evaluation benchmark comparison, and dataset validation registry.
- **Integration point:** `src/services/mlService.ts` (`IMlPredictionService`).

### Module 2 — GIS (`src/modules/gis/`)
- **Branch:** `feature/gis`
- **Capabilities:** Interactive Karnataka map (`KarnatakaMap`), road alignment editor (`CorridorPlannerMap`), corridor planning (`RoadConfigForm`), parcel visualization, affected land area display (sq.m, hectares, acres), and GIS risk heatmap overlay (`GISAnalysisResult`).
- **Integration point:** `src/services/gisService.ts` (`IGisService`).

### Module 3 — AI (`src/modules/ai/`)
- **Branch:** `feature/ai`
- **Capabilities:** AI assistant & natural language query interface, document intelligence & OCR result display, document verification assistance checklist, and AI-generated corridor recommendations (`AIAnalysisResult`).
- **Integration point:** `src/services/aiService.ts` (`IAiService`).

---

## 5. Shared TypeScript Integration Contracts (`src/types/`)

All modules share centralized interfaces defined in `src/types/models.ts` and `src/types/api.ts`:

- `Project` (`AcquisitionProject`)
- `Parcel` (`ParcelRecord`)
- `Landowner`
- `RoadAlignment` (`AlignmentRecord`)
- `Corridor` (`CorridorGeometryRecord`)
- `GISAnalysisResult`
- `DelayPrediction`
- `RiskAssessment`
- `Document` (`ProjectDocumentRecord`)
- `AIAnalysisResult`
- `Officer` (`UserProfile`)
- `ApiResponse<T>` and `ApiError`

---

## 6. Git Branch Workflow

Proposed multi-developer branch layout:

- `main` — Common frontend foundation and integration branch.
- `feature/ml-prediction` — Developer 1: ML Prediction UI & FastAPI integration (`src/modules/ml-prediction/` + `src/services/mlService.ts`).
- `feature/gis` — Developer 2: GIS Map, Corridor & PostGIS integration (`src/modules/gis/` + `src/services/gisService.ts`).
- `feature/ai` — Developer 3: AI Assistant, OCR & LLM integration (`src/modules/ai/` + `src/services/aiService.ts`).

### Typical Workflow
```bash
# 1. Start from the latest common frontend on main
git checkout main
git pull origin main

# 2. Create or switch to your module branch
git checkout -b feature/ml-prediction   # or feature/gis, feature/ai

# 3. Develop inside your dedicated module folder and service adapter
# 4. Run typecheck and build before pushing
npm run typecheck
npm run build
```

---

## 7. Backend & Microservice Integration Instructions

Each module communicates strictly through its service contract in `src/services/contracts.ts`:

1. Keep UI components bound to `mlService`, `gisService`, and `aiService`.
2. When your Python FastAPI ML service, PostGIS/GeoServer API, or Document OCR/LLM backend is ready, replace the mock method bodies inside `src/services/mlService.ts`, `src/services/gisService.ts`, or `src/services/aiService.ts` using `VITE_*_API_BASE_URL` from `.env`.
3. Return the same `ApiResponse<T>` and domain contract types from `src/types/` (setting `isDemoData: false`) so no UI components need to be rewritten during final branch integration into `main`.
