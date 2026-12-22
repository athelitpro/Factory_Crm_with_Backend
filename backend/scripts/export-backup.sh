#!/usr/bin/env bash
set -euo pipefail

# AthleitPRO Backup & Export Helper
#
# Usage:
#   ./scripts/export-backup.sh --emulator
#   ./scripts/export-backup.sh --project my-client-prod --bucket gs://my-client-prod-backups

MODE="cloud"
PROJECT_ID="${FIREBASE_PROJECT_ID:-}"
BACKUP_BUCKET=""
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --emulator)
      MODE="emulator"
      shift
      ;;
    --project)
      PROJECT_ID="${2:-}"
      shift 2
      ;;
    --bucket)
      BACKUP_BUCKET="${2:-}"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ "${MODE}" == "emulator" ]]; then
  OUT_DIR="${BACKEND_DIR}/emulator-backups/${TIMESTAMP}"
  mkdir -p "${OUT_DIR}"
  echo "Exporting local emulator state to ${OUT_DIR}..."
  (cd "${BACKEND_DIR}" && npx firebase emulators:export --config firebase.json "${OUT_DIR}")
  echo "Emulator backup complete: ${OUT_DIR}"
  exit 0
fi

if [[ -z "${PROJECT_ID}" || -z "${BACKUP_BUCKET}" ]]; then
  echo "Usage: $0 --project <firebase-project-id> --bucket <gs://backup-bucket>" >&2
  exit 1
fi

FIRESTORE_DEST="${BACKUP_BUCKET%/}/firestore/${TIMESTAMP}"
STORAGE_SRC="gs://${PROJECT_ID}.firebasestorage.app"
STORAGE_DEST="${BACKUP_BUCKET%/}/storage/${TIMESTAMP}"

echo "Exporting Firestore database from project ${PROJECT_ID} to ${FIRESTORE_DEST}..."
gcloud firestore export "${FIRESTORE_DEST}" --project="${PROJECT_ID}"

echo "Syncing Storage bucket (${STORAGE_SRC} -> ${STORAGE_DEST})..."
gcloud storage rsync -r "${STORAGE_SRC}" "${STORAGE_DEST}" --project="${PROJECT_ID}" || \
  gcloud storage rsync -r "gs://${PROJECT_ID}.appspot.com" "${STORAGE_DEST}" --project="${PROJECT_ID}"

echo "Cloud backup finished at ${TIMESTAMP}."
