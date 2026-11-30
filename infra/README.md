# Infrastructure

Terraform for AWS. Layout:

```
bootstrap/        one-time per account: state bucket (KMS), GitHub OIDC, deploy roles
modules/app       one complete environment (composes the modules below)
modules/web       S3 + CloudFront (OAC, CSP, SPA routing function, /api/* origin, optional WAF)
modules/api       Lambda + HTTP API + JWT authorizer + throttling + access logs
modules/auth      Cognito user pool, role groups, PKCE web client, managed login
modules/data      DynamoDB cache table (on-demand, TTL)
modules/monitoring  alarms → SNS (KMS), monthly budget
envs/dev, envs/prod  thin roots with environment-specific settings
```

## First-time setup

1. **Bootstrap** (as an account administrator, local state):

   ```bash
   cd infra/bootstrap
   terraform init
   terraform apply -var github_repository=<owner>/<repo>
   ```

   Keep the bootstrap state file safe, or migrate it into the new bucket.

2. **Configure GitHub.** Create environments `dev` and `prod` (add required reviewers to `prod`)
   and set these variables on each environment:

   | Variable              | Value                                    |
   | --------------------- | ---------------------------------------- |
   | `AWS_DEPLOY_ROLE_ARN` | from bootstrap output `deploy_role_arns` |
   | `TF_STATE_BUCKET`     | from bootstrap output `state_bucket`     |
   | `AWS_REGION`          | e.g. `us-east-1`                         |
   | `AUTH_DOMAIN_PREFIX`  | globally unique, e.g. `alp-dev-yourco`   |
   | `ALERT_EMAILS`        | JSON list, e.g. `["oncall@yourco.com"]`  |

3. **Turn on deploys.** Add a **repository** variable (Settings → Secrets and variables →
   Actions → Variables) named `DEPLOY_ENABLED` with the value `true`. Until it is set, pushes to
   `main` run CI but skip the deploy job, so development doesn't need an AWS account.

4. **Deploy.** Push to `main` for dev, or run the _Deploy_ workflow with `prod`.

5. **After the first deploy:**
   - Confirm the SNS subscription emails.
   - Activate the `Project` cost allocation tag in Billing so the budget filter applies.
   - Create users and add them to groups:

   ```bash
   aws cognito-idp admin-create-user --user-pool-id <id> --username user@yourco.com \
     --user-attributes Name=email,Value=user@yourco.com Name=email_verified,Value=true
   aws cognito-idp admin-add-user-to-group --user-pool-id <id> --username user@yourco.com --group-name transporter
   ```

## Deploying from a workstation

```bash
npm run build
cd infra/envs/dev
cp ../backend.hcl.example ../backend.hcl            # fill in bucket/region
cp terraform.tfvars.example terraform.tfvars        # fill in values
terraform init -backend-config=../backend.hcl
terraform apply
cd ../../.. && scripts/deploy-web.sh infra/envs/dev
```

## Operations

- **Rollback (web).** The site bucket is versioned (30 days). Redeploy a previous commit's build,
  or restore object versions and invalidate `/index.html`.
- **Rollback (API).** Re-run the deploy workflow on a previous commit.
- **Logs.** `/aws/lambda/alp-<env>-api` (application, JSON) and `/aws/apigateway/alp-<env>-api`
  (access). Correlate the two by `requestId`.
- **Alarms.** Lambda errors, Lambda throttles, and API 5xx all notify `alp-<env>-alerts`.
- **Clearing the cache.** Delete items from `alp-<env>-cache`. Everything in it is re-fetchable.
