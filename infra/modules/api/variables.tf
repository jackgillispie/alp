variable "name" {
  type = string
}

variable "lambda_dist_dir" {
  description = "Directory containing the bundled handler (apps/api/dist/lambda)."
  type        = string
}

variable "cache_table_name" {
  type = string
}

variable "cache_table_arn" {
  type = string
}

variable "jwt_issuer" {
  type = string
}

variable "jwt_audience" {
  description = "Cognito app client id."
  type        = string
}

variable "require_auth" {
  description = "Require a Cognito JWT on all routes except health. Only disable for throwaway sandboxes."
  type        = bool
  default     = true
}

variable "memory_mb" {
  type    = number
  default = 512
}

variable "reserved_concurrency" {
  type    = number
  default = 20
}

variable "throttle_rate" {
  description = "Steady-state requests per second across the API."
  type        = number
  default     = 25
}

variable "throttle_burst" {
  type    = number
  default = 50
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "xray_tracing" {
  type    = bool
  default = false
}

variable "tags" {
  type    = map(string)
  default = {}
}
