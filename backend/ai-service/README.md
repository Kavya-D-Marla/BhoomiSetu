# BhoomiSetu AI Service – Phase 7A

FastAPI backend for the AI module of the BhoomiSetu Land Acquisition Planning
and Delay Prediction System.

## Purpose

This backend provides dataset integration, AI delay analysis, intelligent
recommendations, dependency scheduling, and a grounded officer chatbot for the
AI module (Phases 1 through 6). It handles:

- Excel (`.xlsx`) upload and validation
- Data cleaning and schema enforcement
- Parcel-level delay reason grouping
- Landowner grouping by parcel
- Project-wise statistics aggregation
- Plain-language explanations of ML-provided predictions
- Rule-based recommendations for each supplied delay reason
- Optional Anthropic LLM explanations with deterministic fallback
- Dependency-based acquisition scheduling and CPM results
- Grounded AI officer chatbot with conversation history
- Privacy-safe officer-approved SMS and email notification workflow
- Configurable SMTP and SMS gateway provider adapters
- Notification audit history and provider webhook handling
- PostgreSQL persistence through SQLAlchemy 2.x and Alembic
- REST API endpoints for dataset, analysis, scheduling, chat, reports, and notifications

The service runs independently from the React frontend and communicates via
HTTP/JSON. It uses an in-memory dataset store that can later be replaced with a
database.

## Quick Start

### Install dependencies

```bash
cd backend/ai-service
pip install -r requirements.txt
```

Required packages:

- `fastapi`
- `uvicorn`
- `pandas`
- `openpyxl`
- `pydantic`
- `anthropic` (optional at runtime; included for the configured LLM provider)
- `reportlab` (PDF generation)
- `SQLAlchemy` 2.x
- `alembic`
- `psycopg` 3 with binary driver
- `pytest` (for tests)

### Configure PostgreSQL

Copy `.env.example` to `.env` and set a PostgreSQL URL. Do not commit `.env`:

```text
DATABASE_URL=postgresql+psycopg://username:password@localhost:5432/bhoomisetu
DATABASE_ECHO=false
```

With `DATABASE_URL` configured, the application uses the SQLAlchemy-backed
repositories and reloads the latest successful dataset, schedules, conversations,
and notifications from PostgreSQL on startup. Without it, the legacy in-memory
adapter is used for local unit tests only.

Apply the version-controlled Alembic migration without dropping existing data:

```bash
cd backend/ai-service
alembic upgrade head
```

Create a new migration after a model change:

```bash
alembic revision --autogenerate -m "describe schema change"
alembic upgrade head
```

Never use a destructive reset command against shared or production databases.

### Start the server

```bash
cd backend/ai-service
uvicorn app.main:app --reload --port 8000
```

Available URLs:

- Swagger: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`
- Health check: `http://localhost:8000/health`

### Run tests

```bash
cd backend/ai-service
python -m pytest tests/ -v
```

## Optional LLM Configuration

The analysis service works without an LLM. By default, it uses deterministic
fallback explanations if no credentials are configured or if the provider is
unavailable.

To enable the optional Anthropic provider, authenticate with a local profile or
set an environment variable:

```bash
ant auth login
# or set ANTHROPIC_API_KEY
```

Optional environment variables:

```text
ANTHROPIC_MODEL=claude-opus-5-5
AI_LLM_ENABLED=true
```

Set `AI_LLM_ENABLED=false` to force deterministic fallback mode. API keys are
never hardcoded. Only parcel ID, project ID, predicted duration, and ML reasons
are sent to the provider; contact details and landowner names are excluded.

The LLM explains predictions already supplied by the ML dataset. It does not
change predicted durations, create predictions, assert legal facts, or claim an
issue is resolved.

## API Endpoints

### Phase 1 dataset endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/api/ai/dataset/upload` | Upload and process Excel file |
| GET | `/api/ai/dataset/summary` | Get dataset summary statistics |
| GET | `/api/ai/dataset/projects` | List all project IDs |
| GET | `/api/ai/dataset/project/{project_id}` | Get project details and parcel stats |
| GET | `/api/ai/dataset/parcel/{parcel_id}` | Get parcel details with landowners |

### Phase 2 analysis endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/api/ai/analysis/parcel/{parcel_id}` | Explain one parcel's ML delay prediction and return recommendations |
| POST | `/api/ai/analysis/project/{project_id}` | Return project-level delay analysis and summaries |
| GET | `/api/ai/analysis/delayed-parcels` | Return all delayed parcels with explanations and recommendations |
| GET | `/api/ai/analysis/recommendations/{parcel_id}` | Return recommendations for one parcel |

Examples:

```bash
curl -X POST http://localhost:8000/api/ai/analysis/parcel/par_101
curl -X POST http://localhost:8000/api/ai/analysis/project/proj_Karnataka_1
curl http://localhost:8000/api/ai/analysis/delayed-parcels
curl http://localhost:8000/api/ai/analysis/recommendations/par_101
```

## Phase 2 Response Shape

Each parcel analysis includes:

- `parcel_id`
- `project_id`
- `predicted_delay_days`
- `predicted_delay_values`
- `prediction_consistency`
- `ml_delay_reasons`
- `is_delayed`
- `ai_explanation`
- `recommendations`
- `priority`
- `suggested_department`
- `analysis_source`
- `data_quality_warnings`
- `landowner_count`

Every recommendation includes:

- identified issue
- suggested action
- explanation tied to the ML reason
- suggested department
- priority
- `human_approval_required: true`

`analysis_source` is either `llm` or `deterministic_fallback`. Recommendations
are explicitly rule-based and do not claim that any matter has been resolved.

## Recommendation Rules

The deterministic engine supports multiple reasons per parcel. Examples include:

- Compensation, valuation, payment, or award → Compensation and Valuation
- Ownership, title, mutation, or land records → Land Records and Legal
- Objections or Section 15 objections → Land Acquisition and Grievance
- Court, litigation, legal stay, or stay order → Legal Authority
- Survey, boundary, measurement, or demarcation → Survey and Land Records
- Other supplied reasons → Project Land Acquisition Officer for human review

These are review suggestions only. The service does not invent legal facts,
dependency relationships, or resolution status.

## Data Model Notes

1. Multiple landowners can belong to one parcel.
2. Parcel-level statistics count each parcel once regardless of owner rows.
3. Delay reason distributions are counted once per unique parcel.
4. `reason = None` means no predicted delay.
5. Multiple reasons are separated by `|`.
6. Missing contact fields are non-critical warnings.
7. Duplicate records are detected and preserved for auditability.
8. Inconsistent owner-level delay predictions are surfaced in parcel analysis.

## Project Structure

```text
backend/ai-service/
├── app/
│   ├── main.py
│   ├── data_processing/
│   │   ├── dataset_loader.py
│   │   └── data_cleaner.py
│   ├── schemas/
│   │   ├── dataset_schema.py
│   │   ├── analysis_schema.py
│   │   ├── scheduling_schema.py
│   │   ├── chat_schema.py
│   │   ├── report_schema.py
│   │   └── notification_schema.py
│   ├── services/
│   │   ├── analysis_service.py
│   │   ├── scheduling_service.py
│   │   ├── chat_service.py
│   │   ├── report_service.py
│   │   ├── report_exporters.py
│   │   ├── notification_service.py
│   │   ├── notification_providers.py
│   │   ├── officer_auth.py
│   │   └── llm_provider.py
│   └── routes/
│       ├── dataset_routes.py
│       ├── analysis_routes.py
│       ├── scheduling_routes.py
│       ├── chat_routes.py
│       ├── report_routes.py
│       └── notification_routes.py
├── app/database/
│   ├── config.py
│   ├── session.py
│   └── repositories.py
├── app/models/
│   ├── __init__.py
│   └── models.py
├── alembic.ini
├── alembic/
│   ├── env.py
│   ├── script.py.mako
│   └── versions/0001_initial_phase7a.py
├── data/uploads/          # Preserved runtime workbooks; ignored by Git
├── tests/
│   ├── test_dataset_cleaning.py
│   ├── test_api.py
│   ├── test_analysis.py
│   ├── test_scheduling.py
│   ├── test_chat.py
│   ├── test_reports.py
│   ├── test_notifications.py
│   └── test_database.py
├── requirements.txt
└── README.md
```

## Phase 3 Scheduling

Phase 3 adds officer-supplied dependency scheduling without changing the ML
workbook schema. Activities and dependencies are stored separately from the
uploaded dataset.

### Dependency input format

```json
{
  "project_id": "project-1",
  "activities": [
    {
      "activity_id": "A",
      "parcel_id": null,
      "activity_name": "Independent acquisition activity",
      "duration_days": 4,
      "depends_on": []
    },
    {
      "activity_id": "B",
      "parcel_id": "parcel-1",
      "activity_name": "Acquire parcel 1",
      "duration_days": null,
      "depends_on": ["A"]
    }
  ]
}
```

`duration_days` is required for activities without a usable linked ML parcel
prediction. If `parcel_id` links to a consistent Phase 1 parcel prediction and
`duration_days` is omitted, the unique parcel-level ML delay is used once. An
inconsistent ML parcel prediction requires an explicit activity duration and is
reported as a scheduling warning. Dependencies are never inferred from parcel
IDs or delay reasons.

### Scheduling endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/api/ai/scheduling/{project_id}/dependencies` | Add or replace officer-supplied dependencies |
| GET | `/api/ai/scheduling/{project_id}/dependencies` | Retrieve dependency structure |
| POST | `/api/ai/scheduling/{project_id}/calculate` | Calculate CPM schedule |
| GET | `/api/ai/scheduling/{project_id}/results` | Retrieve calculated schedule |
| GET | `/api/ai/scheduling/{project_id}/critical-path` | Retrieve critical path and duration |

The scheduling engine performs dependency validation, missing predecessor
checks, cycle detection, topological sorting, earliest/latest date calculation,
float calculation, and critical-path identification. Independent activities
start at the same earliest time and may proceed simultaneously. A schedule
update is atomic: invalid dependency definitions do not replace the previous
valid definition.

The reported duration is an estimated **land-acquisition schedule** based only
on the supplied activities, durations, and dependencies. It is not an estimate
of total highway construction completion time.

## Phase 4 Officer Chatbot

The chatbot uses deterministic retrieval from the existing Phase 1–3 services
before generating an answer. Counts, delay durations, project comparisons,
critical paths, and schedule dates are calculated from backend data rather than
left to the LLM. The optional LLM is only used to phrase grounded parcel delay
explanations; deterministic fallback is used when it is unavailable.

### Chat endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/api/ai/chat/conversations` | Create a conversation |
| POST | `/api/ai/chat/message` | Ask a grounded officer question |
| GET | `/api/ai/chat/conversations/{conversation_id}` | Retrieve conversation history |
| DELETE | `/api/ai/chat/conversations/{conversation_id}` | Clear a conversation |

Example message:

```json
{
  "conversation_id": "optional-existing-id",
  "question": "Why is parcel-1 delayed?"
}
```

Each response includes:

- `conversation_id`
- `user_question`
- `assistant_response`
- `detected_intent`
- `referenced_projects`
- `referenced_parcels`
- `supporting_data`
- `timestamp`
- `response_source`

Supported intent categories include dataset information, parcel information,
delay analysis, recommendations, scheduling, critical path, project comparison,
and project information. Follow-up questions reuse the last conversation
references when the follow-up omits the parcel or project ID.

The chatbot excludes phone numbers, email addresses, and physical addresses
from its supporting context and responses. Landowner IDs, names, and owner
sequence values may be included as non-contact references. Conversations are
process-local initially and are cleared when a new dataset is uploaded so that
answers cannot use stale data.

## Phase 5 PDF and Excel Reports

Reports reuse the Phase 1 normalized dataset, Phase 2 parcel analysis and
recommendations, and Phase 3 calculated scheduling result. They do not recreate
any ML or scheduling calculations.

### Report endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/api/ai/reports/project/{project_id}/pdf` | Download project PDF report |
| POST | `/api/ai/reports/project/{project_id}/excel` | Download project Excel workbook |
| POST | `/api/ai/reports/parcel/{parcel_id}/pdf` | Download parcel PDF report |
| POST | `/api/ai/reports/parcel/{parcel_id}/excel` | Download parcel Excel workbook |

The request body is optional and defaults to privacy-safe output:

```json
{
  "include_contact_details": false,
  "contact_authorized": false
}
```

Contact columns are included only when both fields are true. A request for
contact details without authorization returns `403`.

Project Excel workbooks include:

- Project Summary
- Parcel Details
- Landowner Details
- Delay Analysis
- Recommendations
- Scheduling Activities, only when a schedule exists
- Critical Path, only when a schedule exists

Parcel-level statistics are written once per unique parcel even when multiple
landowners belong to that parcel. Missing scheduling data does not create a
fake duration or critical path; scheduling sheets are omitted from Excel and
availability is stated in PDF reports.

PDF reports include a BhoomiSetu title, report type, project/parcel ID,
generation date, summary tables, delay explanations, recommendations,
scheduling tables when available, scope notes, and page numbers.

## Phase 7A PostgreSQL Persistence

The database layer is under `app/database/`, SQLAlchemy models are under
`app/models/`, and the initial Alembic migration is under
`alembic/versions/0001_initial_phase7a.py`.

Tables include:

- `datasets`, `projects`, `parcels`, `landowners`, `parcel_landowners`
- `scheduling_activities`, `activity_dependencies`, `scheduling_results`
- `conversations`, `conversation_messages`
- `notifications`, `notification_approvals`, `notification_delivery_events`

Dataset import writes the dataset metadata, normalized projects, unique parcels,
landowners, and parcel-landowner links in one transaction. Scheduling writes use
transactional repository methods. Notification approval, provider submission
state, idempotency key, and delivery events are persisted when the database
repository is active. Existing Phase 1–6 services continue consuming their
normalized dictionary/Pydantic shapes; persistence is behind repository
interfaces rather than duplicated business logic.

`data/uploads/` still stores original Excel files on the application filesystem.
For production, use durable object storage or a managed volume and add its
retention policy separately.

## Phase 6 Notifications

Notification sending is a real-provider architecture, not a fake success
simulator. The default mode is `disabled`; no provider is contacted unless the
server is explicitly configured with `NOTIFICATION_MODE=live`. Demo simulation
requires `NOTIFICATION_MODE=demo` and returns `delivery_status=unknown` with
`simulated=true`.

### Notification endpoints

| Method | Path | Description |
|---|---|---|
| POST/GET | `/api/ai/notifications/eligible-landowners/{project_id}` | Identify delayed parcels and eligible landowners |
| POST | `/api/ai/notifications/drafts/{parcel_id}` | Create email/SMS drafts; never sends |
| GET/PATCH | `/api/ai/notifications/drafts/{notification_id}` | Preview or edit a draft |
| POST | `/api/ai/notifications/{notification_id}/approve` | Approve using a verified officer principal |
| POST | `/api/ai/notifications/{notification_id}/send` | Send an approved notification with `Idempotency-Key` |
| GET | `/api/ai/notifications/history/{project_id}` | Retrieve minimized audit history |
| GET | `/api/ai/notifications/status/{notification_id}` | Retrieve notification status |
| POST | `/api/ai/notifications/provider-webhook` | Verify and apply provider status callbacks |

Eligibility requires an actionable ML reason. A duration alone does not trigger
notifications. Missing email and phone are evaluated independently. Draft
responses mask recipients; audit history does not store message bodies or
recipients.

### Provider configuration

Email uses SMTP:

```text
NOTIFICATION_MODE=disabled|demo|live
SMTP_HOST=
SMTP_PORT=587
SMTP_USERNAME=
SMTP_PASSWORD=
SENDER_EMAIL=
SENDER_NAME=BhoomiSetu
NOTIFICATION_CONTACT_ROUTE=your local land acquisition office
NOTIFICATION_PROVIDER_TIMEOUT_SECONDS=15
```

SMS uses a generic JSON HTTP gateway adapter:

```text
SMS_GATEWAY_URL=
SMS_API_TOKEN=
SMS_SENDER_ID=
SMS_DLT_TEMPLATE_ID=
SMS_WEBHOOK_SECRET=
```

The SMS adapter sends `to`, `message`, `sender_id`, and `template_id`. Sender
and DLT template configuration is required before live submission, supporting
Indian TRAI/DLT compliance workflows. Provider acceptance is recorded as
`submitted`, `sent`, or provider-reported `delivered`; it is never treated as
delivery automatically.

### Approval and authentication boundary

This backend currently has no existing authentication middleware. Therefore,
the default `UnconfiguredOfficerAuthenticator` fails closed: approval and send
return `503` until the host application injects an `OfficerAuthenticator` that
validates its session/JWT and returns a trusted `OfficerPrincipal` with an
`officer` or `admin` role. A request-body officer ID, `contact_authorized` flag,
or arbitrary header is not accepted as authentication.

Draft edits clear prior approval. Idempotency keys and per-notification locks
prevent repeated provider submission. A previously submitted issue is not
redrafted unless the caller explicitly sends `new_communication=true`.

Notification storage is process-local and is cleared when a new dataset is
uploaded. Replace `NotificationStore` with the project database before
production deployment.

## Database Tests and Limitations

Run the normal suite with:

```bash
python -m pytest tests/ -v
```

`tests/test_database.py` contains PostgreSQL-specific connection, model, and
fresh-repository persistence tests. It skips when `TEST_DATABASE_URL` or
`DATABASE_URL` is not configured and reachable; SQLite is not substituted, so a
skip must not be reported as PostgreSQL success. For isolated testing, set
`TEST_DATABASE_URL` to a dedicated test database and run Alembic against that
database before the tests.

The current environment used for implementation had no configured
`DATABASE_URL`, so live PostgreSQL connection and restart persistence could not
be verified here.

## Out of Scope

Phase 7A does not include:

- Phase 7B authentication integration
- Phase 7C frontend integration
- Document upload or OCR
- Document verification or intelligence
- Frontend redesign
- GIS or ML module changes
- Phase 8 work

## Phase 6 Verification Limitation

The repository has no existing authentication middleware, SMTP credentials,
SMS gateway credentials, sender registration, DLT template registration, or
production webhook secret. Consequently, live approval and sending remain
fail-closed until the host application injects a verified `OfficerAuthenticator`
and operators configure the provider environment variables. The test suite
uses offline fake providers and does not contact an email or SMS provider.
