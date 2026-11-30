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

  backend "s3" {
    key          = "alp/prod/terraform.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "alp", Environment = "prod", ManagedBy = "terraform" }
  }
}

provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = { Project = "alp", Environment = "prod", ManagedBy = "terraform" }
  }
}

module "app" {
  source = "../../modules/app"
  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }

  environment          = "prod"
  lambda_dist_dir      = "${path.root}/../../../apps/api/dist/lambda"
  auth_domain_prefix   = var.auth_domain_prefix
  mfa                  = "ON"
  enable_waf           = true
  allowed_countries    = var.allowed_countries
  protect_data         = true
  reserved_concurrency = 20
  log_retention_days   = 90
  alert_emails         = var.alert_emails
  monthly_budget_usd   = var.monthly_budget_usd
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "auth_domain_prefix" {
  type = string
}

variable "allowed_countries" {
  description = "Restrict to operating countries, e.g. [\"US\"]. Empty allows all."
  type        = list(string)
  default     = ["US"]
}

variable "alert_emails" {
  type    = list(string)
  default = []
}

variable "monthly_budget_usd" {
  type    = number
  default = 50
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
