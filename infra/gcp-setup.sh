#!/usr/bin/env bash
# Idempotent GCP bootstrap script for Playmaker.
# Provisions APIs, Artifact Registry, Cloud Storage, Cloud SQL (PostgreSQL 16),
# Secret Manager, least-privilege service accounts, Cloud Scheduler, and
# (when images are present) Cloud Run Job + Cloud Run Service.
#
# Usage:
#   PROJECT_ID=my-gcp-project ./infra/gcp-setup.sh
#
# Optional overrides:
#   REGION=us-east1 AR_REPO=playmaker CLOUDSQL_INSTANCE=playmaker-pg
#   CLOUDSQL_TIER=db-f1-micro DATA_BUCKET=<project>-playmaker-data
#   AS_OF_DATE=2027-01-12 FRESHNESS_SLA_HOURS=26 ALLOW_UNAUTHENTICATED=true

set -euo pipefail

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [ -z "${PROJECT_ID}" ]; then
  echo "Error: PROJECT_ID is required (export PROJECT_ID=<your-gcp-project> or run gcloud config set project)." >&2
  exit 1
fi

REGION="${REGION:-us-east1}"
AR_REPO="${AR_REPO:-playmaker}"
DATA_BUCKET="${DATA_BUCKET:-${PROJECT_ID}-playmaker-data}"
CLOUDSQL_INSTANCE="${CLOUDSQL_INSTANCE:-playmaker-pg}"
CLOUDSQL_EDITION="${CLOUDSQL_EDITION:-ENTERPRISE}"
CLOUDSQL_TIER="${CLOUDSQL_TIER:-db-f1-micro}"
DB_NAME="${DB_NAME:-playmaker}"
DB_USER="${DB_USER:-playmaker}"
DB_PASSWORD="${DB_PASSWORD:-}"
DB_SECRET_NAME="${DB_SECRET_NAME:-playmaker-database-url}"
ROTATE_DB_PASSWORD="${ROTATE_DB_PASSWORD:-false}"

WEB_SERVICE="${WEB_SERVICE:-playmaker-web}"
ETL_JOB="${ETL_JOB:-playmaker-etl}"
WEB_SA_NAME="${WEB_SA_NAME:-playmaker-web-sa}"
ETL_SA_NAME="${ETL_SA_NAME:-playmaker-etl-sa}"
SCHEDULER_SA_NAME="${SCHEDULER_SA_NAME:-playmaker-scheduler-sa}"
SCHEDULER_JOB="${SCHEDULER_JOB:-playmaker-etl-nightly}"

AS_OF_DATE="${AS_OF_DATE:-2027-01-12}"
FRESHNESS_SLA_HOURS="${FRESHNESS_SLA_HOURS:-26}"
ALLOW_UNAUTHENTICATED="${ALLOW_UNAUTHENTICATED:-true}"

CLOUDSQL_CONNECTION="${PROJECT_ID}:${REGION}:${CLOUDSQL_INSTANCE}"
WEB_SA_EMAIL="${WEB_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
ETL_SA_EMAIL="${ETL_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
SCHEDULER_SA_EMAIL="${SCHEDULER_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
PROJECT_NUMBER="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)')"
CLOUDBUILD_SA_EMAIL="${PROJECT_NUMBER}@cloudbuild.gserviceaccount.com"
COMPUTE_SA_EMAIL="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

log() {
  printf '\n==> %s\n' "$1"
}

ensure_sa() {
  local sa_name="$1"
  local display_name="$2"
  local sa_email="${sa_name}@${PROJECT_ID}.iam.gserviceaccount.com"
  if gcloud iam service-accounts describe "${sa_email}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    echo "Service account ${sa_email} already exists."
  else
    gcloud iam service-accounts create "${sa_name}" \
      --project="${PROJECT_ID}" \
      --display-name="${display_name}"
  fi
}

log "1. Enabling required GCP APIs on project ${PROJECT_ID}"
gcloud services enable \
  run.googleapis.com \
  sqladmin.googleapis.com \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com \
  secretmanager.googleapis.com \
  cloudscheduler.googleapis.com \
  storage.googleapis.com \
  iam.googleapis.com \
  monitoring.googleapis.com \
  --project="${PROJECT_ID}"

log "2. Provisioning Artifact Registry repository (${AR_REPO} in ${REGION})"
if gcloud artifacts repositories describe "${AR_REPO}" \
  --location="${REGION}" \
  --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "Artifact Registry repository ${AR_REPO} already exists."
else
  gcloud artifacts repositories create "${AR_REPO}" \
    --repository-format=docker \
    --location="${REGION}" \
    --description="Playmaker container images" \
    --project="${PROJECT_ID}"
fi

log "3. Provisioning Cloud Storage bucket (gs://${DATA_BUCKET})"
if gcloud storage buckets describe "gs://${DATA_BUCKET}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "Bucket gs://${DATA_BUCKET} already exists."
else
  gcloud storage buckets create "gs://${DATA_BUCKET}" \
    --project="${PROJECT_ID}" \
    --location="${REGION}" \
    --uniform-bucket-level-access
fi
gcloud storage buckets update "gs://${DATA_BUCKET}" \
  --project="${PROJECT_ID}" \
  --uniform-bucket-level-access \
  --versioning

log "4. Provisioning Cloud SQL PostgreSQL 16 instance (${CLOUDSQL_INSTANCE})"
if gcloud sql instances describe "${CLOUDSQL_INSTANCE}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "Cloud SQL instance ${CLOUDSQL_INSTANCE} already exists."
else
  gcloud sql instances create "${CLOUDSQL_INSTANCE}" \
    --project="${PROJECT_ID}" \
    --database-version=POSTGRES_16 \
    --edition="${CLOUDSQL_EDITION}" \
    --region="${REGION}" \
    --tier="${CLOUDSQL_TIER}" \
    --storage-type=SSD \
    --storage-size=10GB \
    --storage-auto-increase \
    --backup-start-time=04:00
fi

if gcloud sql databases describe "${DB_NAME}" \
  --instance="${CLOUDSQL_INSTANCE}" \
  --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "Database ${DB_NAME} already exists."
else
  gcloud sql databases create "${DB_NAME}" \
    --instance="${CLOUDSQL_INSTANCE}" \
    --project="${PROJECT_ID}"
fi

USER_EXISTS="$(gcloud sql users list \
  --instance="${CLOUDSQL_INSTANCE}" \
  --project="${PROJECT_ID}" \
  --filter="name=${DB_USER}" \
  --format='value(name)')"

NEED_PASSWORD="false"
if [ -z "${USER_EXISTS}" ] || [ "${ROTATE_DB_PASSWORD}" = "true" ]; then
  NEED_PASSWORD="true"
  if [ -z "${DB_PASSWORD}" ]; then
    DB_PASSWORD="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 24)"
  fi
fi

if [ -z "${USER_EXISTS}" ]; then
  gcloud sql users create "${DB_USER}" \
    --instance="${CLOUDSQL_INSTANCE}" \
    --password="${DB_PASSWORD}" \
    --project="${PROJECT_ID}"
elif [ "${ROTATE_DB_PASSWORD}" = "true" ]; then
  gcloud sql users set-password "${DB_USER}" \
    --instance="${CLOUDSQL_INSTANCE}" \
    --password="${DB_PASSWORD}" \
    --project="${PROJECT_ID}"
else
  echo "Database user ${DB_USER} already exists (keeping existing password)."
fi

log "5. Provisioning Secret Manager secret (${DB_SECRET_NAME})"
if gcloud secrets describe "${DB_SECRET_NAME}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "Secret ${DB_SECRET_NAME} already exists."
else
  gcloud secrets create "${DB_SECRET_NAME}" \
    --replication-policy=automatic \
    --project="${PROJECT_ID}"
fi

SECRET_VERSIONS="$(gcloud secrets versions list "${DB_SECRET_NAME}" \
  --project="${PROJECT_ID}" \
  --filter='state=ENABLED' \
  --format='value(name)' | head -n 1 || true)"

if [ -z "${SECRET_VERSIONS}" ] || [ "${NEED_PASSWORD}" = "true" ]; then
  if [ -z "${DB_PASSWORD}" ]; then
    echo "Error: Secret ${DB_SECRET_NAME} has no enabled version and DB_PASSWORD is empty. Re-run with DB_PASSWORD=<existing-password> or ROTATE_DB_PASSWORD=true." >&2
    exit 1
  fi
  DATABASE_URL_VALUE="postgresql://${DB_USER}:${DB_PASSWORD}@/${DB_NAME}?host=/cloudsql/${CLOUDSQL_CONNECTION}"
  printf '%s' "${DATABASE_URL_VALUE}" | gcloud secrets versions add "${DB_SECRET_NAME}" \
    --data-file=- \
    --project="${PROJECT_ID}"
else
  echo "Secret ${DB_SECRET_NAME} already has an enabled version (skipping rotation)."
fi

log "6. Provisioning least-privilege service accounts and IAM bindings"
ensure_sa "${WEB_SA_NAME}" "Playmaker Web Cloud Run Service"
ensure_sa "${ETL_SA_NAME}" "Playmaker ETL Cloud Run Job"
ensure_sa "${SCHEDULER_SA_NAME}" "Playmaker Cloud Scheduler Invoker"

# Web SA: Cloud SQL Client + read access to DATABASE_URL secret only
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${WEB_SA_EMAIL}" \
  --role="roles/cloudsql.client" \
  --quiet >/dev/null

gcloud secrets add-iam-policy-binding "${DB_SECRET_NAME}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${WEB_SA_EMAIL}" \
  --role="roles/secretmanager.secretAccessor" \
  --quiet >/dev/null

# ETL SA: Cloud SQL Client + read access to DATABASE_URL secret + read-only GCS bucket access
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${ETL_SA_EMAIL}" \
  --role="roles/cloudsql.client" \
  --quiet >/dev/null

gcloud secrets add-iam-policy-binding "${DB_SECRET_NAME}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${ETL_SA_EMAIL}" \
  --role="roles/secretmanager.secretAccessor" \
  --quiet >/dev/null

gcloud storage buckets add-iam-policy-binding "gs://${DATA_BUCKET}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${ETL_SA_EMAIL}" \
  --role="roles/storage.objectViewer" \
  --quiet >/dev/null

# Cloud Build SAs: push images, deploy Cloud Run, and actAs runtime service accounts
# Newer GCP projects default Cloud Build runs to the Compute Engine default SA as well.
BUILD_SAS=("${CLOUDBUILD_SA_EMAIL}")
if gcloud iam service-accounts describe "${COMPUTE_SA_EMAIL}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  BUILD_SAS+=("${COMPUTE_SA_EMAIL}")
fi

for build_sa in "${BUILD_SAS[@]}"; do
  for role in roles/run.admin roles/artifactregistry.writer roles/logging.logWriter; do
    gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
      --member="serviceAccount:${build_sa}" \
      --role="${role}" \
      --quiet >/dev/null
  done

  for sa_email in "${WEB_SA_EMAIL}" "${ETL_SA_EMAIL}"; do
    gcloud iam service-accounts add-iam-policy-binding "${sa_email}" \
      --project="${PROJECT_ID}" \
      --member="serviceAccount:${build_sa}" \
      --role="roles/iam.serviceAccountUser" \
      --quiet >/dev/null
  done
done

log "7. Deploying Cloud Run Job and Service (if images exist in Artifact Registry)"
ETL_IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPO}/${ETL_JOB}:latest"
WEB_IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPO}/${WEB_SERVICE}:latest"

if gcloud artifacts docker images describe "${ETL_IMAGE}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  ETL_ENV_VARS="DATA_SOURCE=gs://${DATA_BUCKET}/current"
  if [ -n "${AS_OF_DATE}" ]; then
    ETL_ENV_VARS="${ETL_ENV_VARS},AS_OF_DATE=${AS_OF_DATE}"
  fi
  gcloud run jobs deploy "${ETL_JOB}" \
    --project="${PROJECT_ID}" \
    --region="${REGION}" \
    --image="${ETL_IMAGE}" \
    --service-account="${ETL_SA_EMAIL}" \
    --set-cloudsql-instances="${CLOUDSQL_CONNECTION}" \
    --set-secrets="DATABASE_URL=${DB_SECRET_NAME}:latest" \
    --set-env-vars="${ETL_ENV_VARS}" \
    --memory=1Gi \
    --cpu=1 \
    --max-retries=1 \
    --task-timeout=600s

  gcloud run jobs add-iam-policy-binding "${ETL_JOB}" \
    --project="${PROJECT_ID}" \
    --region="${REGION}" \
    --member="serviceAccount:${SCHEDULER_SA_EMAIL}" \
    --role="roles/run.invoker" \
    --quiet >/dev/null
else
  echo "Skipping Cloud Run Job deploy: ${ETL_IMAGE} not pushed yet (run Cloud Build first)."
  # Grant project-scoped run.invoker fallback so Scheduler works as soon as Cloud Build deploys the job
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
    --member="serviceAccount:${SCHEDULER_SA_EMAIL}" \
    --role="roles/run.invoker" \
    --quiet >/dev/null
fi

if gcloud artifacts docker images describe "${WEB_IMAGE}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  AUTH_FLAG="--no-allow-unauthenticated"
  if [ "${ALLOW_UNAUTHENTICATED}" = "true" ]; then
    AUTH_FLAG="--allow-unauthenticated"
  fi
  gcloud run deploy "${WEB_SERVICE}" \
    --project="${PROJECT_ID}" \
    --region="${REGION}" \
    --platform=managed \
    --image="${WEB_IMAGE}" \
    --service-account="${WEB_SA_EMAIL}" \
    --set-cloudsql-instances="${CLOUDSQL_CONNECTION}" \
    --set-secrets="DATABASE_URL=${DB_SECRET_NAME}:latest" \
    --set-env-vars="FRESHNESS_SLA_HOURS=${FRESHNESS_SLA_HOURS}" \
    --min-instances=0 \
    --max-instances=4 \
    --memory=512Mi \
    --cpu=1 \
    "${AUTH_FLAG}"
else
  echo "Skipping Cloud Run Service deploy: ${WEB_IMAGE} not pushed yet (run Cloud Build first)."
fi

log "8. Provisioning Cloud Scheduler nightly ETL cron (05:00 America/New_York)"
SCHEDULER_URI="https://${REGION}-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/${PROJECT_ID}/jobs/${ETL_JOB}:run"
if gcloud scheduler jobs describe "${SCHEDULER_JOB}" \
  --location="${REGION}" \
  --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud scheduler jobs update http "${SCHEDULER_JOB}" \
    --project="${PROJECT_ID}" \
    --location="${REGION}" \
    --schedule="0 5 * * *" \
    --time-zone="America/New_York" \
    --uri="${SCHEDULER_URI}" \
    --http-method=POST \
    --oauth-service-account-email="${SCHEDULER_SA_EMAIL}"
else
  gcloud scheduler jobs create http "${SCHEDULER_JOB}" \
    --project="${PROJECT_ID}" \
    --location="${REGION}" \
    --schedule="0 5 * * *" \
    --time-zone="America/New_York" \
    --uri="${SCHEDULER_URI}" \
    --http-method=POST \
    --oauth-service-account-email="${SCHEDULER_SA_EMAIL}"
fi

log "Playmaker GCP bootstrap complete!"
cat <<EOF

Provisioned resources:
  Project:            ${PROJECT_ID}
  Region:             ${REGION}
  Artifact Registry:  ${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPO}
  Data Bucket:        gs://${DATA_BUCKET}/current/
  Cloud SQL:          ${CLOUDSQL_CONNECTION} (db=${DB_NAME}, user=${DB_USER})
  Secret Manager:     ${DB_SECRET_NAME}
  Service Accounts:   ${WEB_SA_EMAIL}, ${ETL_SA_EMAIL}, ${SCHEDULER_SA_EMAIL}
  Nightly Scheduler:  ${SCHEDULER_JOB} (0 5 * * * America/New_York)

Next steps:
  1. Upload CSV drops to GCS:
     gcloud storage rsync --recursive /path/to/csv-exports gs://${DATA_BUCKET}/current/

  2. Build, test, and deploy via Cloud Build:
     gcloud builds submit --project=${PROJECT_ID} --config=cloudbuild.yaml \\
       --substitutions=_REGION=${REGION},_AR_REPO=${AR_REPO},_CLOUDSQL_INSTANCE=${CLOUDSQL_INSTANCE},_DATA_BUCKET=${DATA_BUCKET}

  3. Run the ETL job immediately to populate Cloud SQL:
     gcloud run jobs execute ${ETL_JOB} --project=${PROJECT_ID} --region=${REGION} --wait
EOF
