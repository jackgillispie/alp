terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.4"
    }
  }

  # Partial configuration: bucket and region come from backend.hcl (see infra/README.md), so the
  # state bucket name is not hard-coded. S3-native locking needs no DynamoDB table.
  backend "s3" {
    key          = "alp/dev/terraform.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "alp", Environment = "dev", ManagedBy = "terraform" }
  }
}

provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = { Project = "alp", Environment = "dev", ManagedBy = "terraform" }
  }
}

module "app" {
  source = "../../modules/app"
  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }

  environment          = "dev"
  lambda_dist_dir      = "${path.root}/../../../apps/api/dist/lambda"
  auth_domain_prefix   = var.auth_domain_prefix
  extra_app_urls       = ["http://localhost:4300"]
  mfa                  = "OPTIONAL"
  enable_waf           = false
  protect_data         = false
  reserved_concurrency = 5
  log_retention_days   = 14
  alert_emails         = var.alert_emails
  monthly_budget_usd   = 10
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "auth_domain_prefix" {
  type = string
}

variable "alert_emails" {
  type    = list(string)
  default = []
}

output "app_url" {
  value = module.app.app_url
}

output "web_bucket" {
  value = module.app.web_bucket
}

output "distribution_id" {
  value = module.app.distribution_id
}

output "runtime_config" {
  value = module.app.runtime_config
}
