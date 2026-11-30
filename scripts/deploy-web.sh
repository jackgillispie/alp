#!/usr/bin/env bash
# Upload the built web app to its S3 bucket with correct caching, write the runtime config from
# Terraform outputs, and invalidate the entry points in CloudFront.
#
#   scripts/deploy-web.sh <terraform-env-dir>      e.g. scripts/deploy-web.sh infra/envs/dev
#
# Requires: aws CLI, terraform (initialized in the env dir), a built apps/web/dist/web/browser.
set -euo pipefail

ENV_DIR=${1:?usage: deploy-web.sh <terraform-env-dir>}
DIST=apps/web/dist/web/browser
[[ -f "$DIST/index.html" ]] || { echo "Build the web app first: npm run build" >&2; exit 1; }

tf() { terraform -chdir="$ENV_DIR" "$@"; }
BUCKET=$(tf output -raw web_bucket)
DISTRIBUTION=$(tf output -raw distribution_id)
tf output -json runtime_config > "$DIST/config.json"

# 1. Everything, with a modest default TTL (icons, OCR model, manifest).
aws s3 sync "$DIST" "s3://$BUCKET" --delete --cache-control "public,max-age=86400" --only-show-errors

# 2. Content-hashed bundles never change: cache for a year.
aws s3 cp "$DIST" "s3://$BUCKET" --recursive --only-show-errors \
  --exclude "*" --include "main-*.js" --include "chunk-*.js" --include "polyfills-*.js" --include "styles-*.css" \
  --metadata-directive REPLACE --cache-control "public,max-age=31536000,immutable"

# 3. Entry points and service worker files must always be revalidated so updates roll out.
for f in index.html config.json ngsw.json ngsw-worker.js safety-worker.js worker-basic.min.js manifest.webmanifest; do
  [[ -f "$DIST/$f" ]] || continue
  aws s3 cp "$DIST/$f" "s3://$BUCKET/$f" --only-show-errors --metadata-directive REPLACE --cache-control "no-cache"
done

aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION" \
  --paths "/index.html" "/config.json" "/ngsw.json" "/ngsw-worker.js" "/manifest.webmanifest" --query 'Invalidation.Id' --output text
echo "Deployed to $(tf output -raw app_url)"
