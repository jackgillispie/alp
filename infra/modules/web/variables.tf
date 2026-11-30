variable "name" {
  type = string
}

variable "api_domain" {
  description = "API Gateway host name to route /api/* to."
  type        = string
}

variable "auth_origin" {
  description = "Cognito managed login origin, allowed in the CSP for token requests and login."
  type        = string
}

variable "price_class" {
  description = "PriceClass_100 (US/Canada/Europe) is the cheapest and fits a US-based user base."
  type        = string
  default     = "PriceClass_100"
}

variable "allowed_countries" {
  description = "ISO country codes allowed to reach the app; empty allows all."
  type        = list(string)
  default     = []
}

variable "enable_waf" {
  type    = bool
  default = false
}

variable "waf_rate_limit" {
  description = "Requests per 5 minutes per IP before WAF blocks."
  type        = number
  default     = 1000
}

variable "force_destroy" {
  description = "Allow terraform destroy to delete a non-empty bucket (dev only)."
  type        = bool
  default     = false
}

variable "tags" {
  type    = map(string)
  default = {}
}
