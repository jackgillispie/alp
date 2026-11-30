variable "project" {
  type    = string
  default = "alp"
}

variable "environment" {
  type = string
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,15}$", var.environment))
    error_message = "environment must be lowercase letters, digits or hyphens."
  }
}

variable "lambda_dist_dir" {
  type = string
}

variable "auth_domain_prefix" {
  description = "Globally unique Cognito domain prefix, e.g. alp-prod-<company>."
  type        = string
}

variable "extra_app_urls" {
  description = "Additional allowed login redirect origins (e.g. http://localhost:4200 in dev)."
  type        = list(string)
  default     = []
}

variable "mfa" {
  type    = string
  default = "OPTIONAL"
}

variable "enable_waf" {
  type    = bool
  default = false
}

variable "allowed_countries" {
  type    = list(string)
  default = []
}

variable "protect_data" {
  description = "Deletion protection for the user pool and cache; also prevents force-destroying the site bucket."
  type        = bool
  default     = true
}

variable "reserved_concurrency" {
  type    = number
  default = 20
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "alert_emails" {
  type    = list(string)
  default = []
}

variable "monthly_budget_usd" {
  type    = number
  default = 25
}
