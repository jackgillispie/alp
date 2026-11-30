# One complete environment. envs/dev and envs/prod call this with different settings, so the
# environments cannot drift structurally.

locals {
  name        = "${var.project}-${var.environment}"
  auth_origin = "https://${var.auth_domain_prefix}.auth.${data.aws_region.current.region}.amazoncognito.com"
  tags        = { Project = var.project, Environment = var.environment, ManagedBy = "terraform" }
}

data "aws_region" "current" {}

module "data" {
  source              = "../data"
  name                = local.name
  deletion_protection = var.protect_data
  tags                = local.tags
}

module "web" {
  source = "../web"
  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }
  name              = local.name
  api_domain        = module.api.api_domain
  auth_origin       = local.auth_origin
  enable_waf        = var.enable_waf
  allowed_countries = var.allowed_countries
  force_destroy     = !var.protect_data
  tags              = local.tags
}

module "auth" {
  source              = "../auth"
  name                = local.name
  domain_prefix       = var.auth_domain_prefix
  app_urls            = concat([module.web.url], var.extra_app_urls)
  mfa                 = var.mfa
  deletion_protection = var.protect_data
  tags                = local.tags
}

module "api" {
  source               = "../api"
  name                 = local.name
  lambda_dist_dir      = var.lambda_dist_dir
  cache_table_name     = module.data.cache_table_name
  cache_table_arn      = module.data.cache_table_arn
  jwt_issuer           = module.auth.issuer
  jwt_audience         = module.auth.client_id
  reserved_concurrency = var.reserved_concurrency
  log_retention_days   = var.log_retention_days
  tags                 = local.tags
}

module "monitoring" {
  source             = "../monitoring"
  name               = local.name
  function_name      = module.api.function_name
  api_id             = module.api.api_id
  alert_emails       = var.alert_emails
  monthly_budget_usd = var.monthly_budget_usd
  project_tag        = var.project
  tags               = local.tags
}
