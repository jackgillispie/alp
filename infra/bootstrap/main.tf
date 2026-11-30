# One-time setup per AWS account, applied by an administrator with local state:
#   - S3 bucket for Terraform state (versioned, encrypted, TLS-only, S3-native locking)
#   - GitHub Actions OIDC provider and one deploy role per environment
# CI then deploys with short-lived credentials; no AWS keys are stored in GitHub.

terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "alp", ManagedBy = "terraform", Stack = "bootstrap" }
  }
}

data "aws_caller_identity" "current" {}

locals {
  account_id = data.aws_caller_identity.current.account_id
  state_arn  = "arn:aws:s3:::${aws_s3_bucket.state.id}"
}

resource "aws_s3_bucket" "state" {
  bucket = "alp-tfstate-${local.account_id}"
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration {
    status = "Enabled"
  }
}

# State can contain sensitive values, so it gets a dedicated, rotating key.
resource "aws_kms_key" "state" {
  description         = "Terraform state encryption"
  enable_key_rotation = true
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_kms_alias" "state" {
  name          = "alias/alp-tfstate"
  target_key_id = aws_kms_key.state.key_id
}

resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.state.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_policy" "state" {
  bucket = aws_s3_bucket.state.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "DenyInsecureTransport"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [local.state_arn, "${local.state_arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
}

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

# Each role can only be assumed by workflows running in the matching GitHub environment, so
# production credentials require the prod environment's protection rules (e.g. approvals).
data "aws_iam_policy_document" "trust" {
  for_each = toset(var.environments)
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repository}:environment:${each.key}"]
    }
  }
}

resource "aws_iam_role" "deploy" {
  for_each             = toset(var.environments)
  name                 = "alp-deploy-${each.key}"
  assume_role_policy   = data.aws_iam_policy_document.trust[each.key].json
  max_session_duration = 3600
}

# Scoped to resources named alp-<env>-* in this account. Terraform needs broad read/describe
# access to plan, so read actions are allowed on all resources; writes are name-scoped.
data "aws_iam_policy_document" "deploy" {
  for_each = toset(var.environments)

  statement {
    sid       = "State"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:ListBucket"]
    resources = [local.state_arn, "${local.state_arn}/alp/${each.key}/*"]
  }

  statement {
    sid       = "StateKey"
    actions   = ["kms:Encrypt", "kms:Decrypt", "kms:GenerateDataKey"]
    resources = [aws_kms_key.state.arn]
  }

  statement {
    sid = "Buckets"
    actions = [
      "s3:CreateBucket", "s3:DeleteBucket", "s3:PutBucketPolicy", "s3:DeleteBucketPolicy",
      "s3:PutBucketPublicAccessBlock", "s3:PutBucketOwnershipControls", "s3:PutEncryptionConfiguration",
      "s3:PutBucketVersioning", "s3:PutLifecycleConfiguration", "s3:PutBucketTagging",
      "s3:PutObject", "s3:DeleteObject", "s3:DeleteObjectVersion", "s3:ListBucketVersions",
    ]
    resources = ["arn:aws:s3:::alp-${each.key}-*"]
  }

  statement {
    sid     = "AlertKeys"
    actions = ["kms:CreateKey", "kms:TagResource", "kms:CreateAlias", "kms:DeleteAlias", "kms:DescribeKey", "kms:GetKeyPolicy", "kms:GetKeyRotationStatus", "kms:EnableKeyRotation", "kms:PutKeyPolicy", "kms:ListResourceTags", "kms:ScheduleKeyDeletion", "kms:ListAliases"]
    # CreateKey/ListAliases cannot be resource-scoped; key changes are reviewed in Terraform.
    resources = ["*"]
  }

  statement {
    sid = "Read"
    actions = [
      "s3:Get*", "s3:List*", "cloudfront:Get*", "cloudfront:List*", "cloudfront:Describe*",
      "lambda:Get*", "lambda:List*", "apigateway:GET", "dynamodb:Describe*", "dynamodb:List*",
      "cognito-idp:Describe*", "cognito-idp:Get*", "cognito-idp:List*", "iam:Get*", "iam:List*",
      "logs:Describe*", "logs:List*", "cloudwatch:Describe*", "cloudwatch:List*", "sns:Get*", "sns:List*",
      "wafv2:Get*", "wafv2:List*", "budgets:View*", "budgets:Describe*", "sts:GetCallerIdentity",
    ]
    resources = ["*"]
  }

  statement {
    sid     = "Write"
    actions = ["lambda:*", "dynamodb:*", "logs:*", "sns:*", "cloudwatch:*Alarm*", "cloudwatch:TagResource", "cloudwatch:UntagResource"]
    resources = [
      "arn:aws:lambda:*:${local.account_id}:function:alp-${each.key}-*",
      "arn:aws:dynamodb:*:${local.account_id}:table/alp-${each.key}-*",
      "arn:aws:logs:*:${local.account_id}:log-group:/aws/lambda/alp-${each.key}-*",
      "arn:aws:logs:*:${local.account_id}:log-group:/aws/apigateway/alp-${each.key}-*",
      "arn:aws:sns:*:${local.account_id}:alp-${each.key}-*",
      "arn:aws:cloudwatch:*:${local.account_id}:alarm:alp-${each.key}-*",
    ]
  }

  statement {
    # These services don't support name-scoped ARNs for create calls; tags and naming are
    # enforced by the Terraform code and review.
    sid       = "WriteUnscoped"
    actions   = ["cloudfront:*", "apigateway:*", "cognito-idp:*", "wafv2:*", "budgets:*", "logs:CreateLogDelivery", "logs:PutResourcePolicy", "logs:DescribeResourcePolicies"]
    resources = ["*"]
  }

  statement {
    sid = "Iam"
    actions = [
      "iam:CreateRole", "iam:DeleteRole", "iam:UpdateRole", "iam:TagRole", "iam:UntagRole",
      "iam:PutRolePolicy", "iam:DeleteRolePolicy", "iam:UpdateAssumeRolePolicy",
    ]
    resources = ["arn:aws:iam::${local.account_id}:role/alp-${each.key}-*"]
  }

  statement {
    sid       = "PassLambdaRole"
    actions   = ["iam:PassRole"]
    resources = ["arn:aws:iam::${local.account_id}:role/alp-${each.key}-*"]
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "deploy" {
  for_each = toset(var.environments)
  name     = "deploy"
  role     = aws_iam_role.deploy[each.key].id
  policy   = data.aws_iam_policy_document.deploy[each.key].json
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "github_repository" {
  description = "owner/repo allowed to deploy, e.g. acme/alp."
  type        = string
}

variable "environments" {
  type    = list(string)
  default = ["dev", "prod"]
}

output "state_bucket" {
  value = aws_s3_bucket.state.id
}

output "deploy_role_arns" {
  description = "Set as the AWS_DEPLOY_ROLE_ARN variable in each GitHub environment."
  value       = { for k, r in aws_iam_role.deploy : k => r.arn }
}
