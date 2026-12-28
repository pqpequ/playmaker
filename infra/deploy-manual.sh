#!/usr/bin/env bash
# Manual deployment helper: optionally syncs CSV exports to GCS, submits Cloud Build,
# runs the playmaker-etl Cloud Run Job, and verifies GET /api/health.
#
# Usage:
#   PROJECT_ID=my-gcp-project LOCAL_DATA_DIR=/path/to/csv-exports ./infra/deploy-manual.sh

set -euo pipefail

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [ -z "${PROJECT_ID}" ]; then
  echo "Error: PROJECT_ID is required." >&2
  exit 1
fi

REGION="${REGION:-us-east1}"
AR_REPO="${AR_REPO:-playmaker}"
CLOUDSQL_INSTANCE="${CLOUDSQL_INSTANCE:-playmaker-pg}"
DATA_BUCKET="${DATA_BUCKET:-${PROJECT_ID}-playmaker-data}"
WEB_SERVICE="${WEB_SERVICE:-playmaker-web}"
ETL_JOB="${ETL_JOB:-playmaker-etl}"
AS_OF_DATE="${AS_OF_DATE:-2027-01-12}"
FRESHNESS_SLA_HOURS="${FRESHNESS_SLA_HOURS:-26}"
ALLOW_UNAUTHENTICATED="${ALLOW_UNAUTHENTICATED:-true}"
LOCAL_DATA_DIR="${LOCAL_DATA_DIR:-}"

if [ -n "${LOCAL_DATA_DIR}" ]; then
  echo "==> Syncing ${LOCAL_DATA_DIR} -> gs://${DATA_BUCKET}/current/"
  gcloud storage rsync --recursive "${LOCAL_DATA_DIR}" "gs://${DATA_BUCKET}/current/" \
    --project="${PROJECT_ID}"
fi

echo "==> Submitting Cloud Build pipeline"
gcloud builds submit \
  --project="${PROJECT_ID}" \
  --config=cloudbuild.yaml \
  --substitutions="_REGION=${REGION},_AR_REPO=${AR_REPO},_CLOUDSQL_INSTANCE=${CLOUDSQL_INSTANCE},_DATA_BUCKET=${DATA_BUCKET},_WEB_SERVICE=${WEB_SERVICE},_ETL_JOB=${ETL_JOB},_AS_OF_DATE=${AS_OF_DATE},_FRESHNESS_SLA_HOURS=${FRESHNESS_SLA_HOURS},_ALLOW_UNAUTHENTICATED=${ALLOW_UNAUTHENTICATED}"

echo "==> Executing ${ETL_JOB} Cloud Run Job"
gcloud run jobs execute "${ETL_JOB}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --wait

SERVICE_URL="$(gcloud run services describe "${WEB_SERVICE}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --format='value(status.url)')"

echo "==> Verifying ${SERVICE_URL}/api/health"
if [ "${ALLOW_UNAUTHENTICATED}" = "true" ]; then
  curl --fail --silent --show-error "${SERVICE_URL}/api/health"
  printf '\n'
else
  echo "Service requires authentication; verify with an identity token at ${SERVICE_URL}/api/health"
fi
echo "Playmaker live at: ${SERVICE_URL}"
