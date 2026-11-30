variable "name" {
  type = string
}

variable "domain_prefix" {
  description = "Globally unique prefix for the Cognito managed login domain."
  type        = string
}

variable "app_urls" {
  description = "Origins of the web app (e.g. https://d123.cloudfront.net, http://localhost:4200)."
  type        = list(string)
}

variable "groups" {
  description = "Platform roles, as Cognito groups."
  type        = map(string)
  default = {
    admin       = "Administers users and reference data"
    transporter = "Hazardous waste transporter / field chemist"
    generator   = "Waste generator"
    tsdf        = "Treatment, storage and disposal facility"
    broker      = "Waste broker"
  }
}

variable "mfa" {
  description = "OFF, OPTIONAL or ON."
  type        = string
  default     = "OPTIONAL"
  validation {
    condition     = contains(["OFF", "OPTIONAL", "ON"], var.mfa)
    error_message = "mfa must be OFF, OPTIONAL or ON."
  }
}

variable "refresh_token_days" {
  type    = number
  default = 7
}

variable "deletion_protection" {
  type    = bool
  default = true
}

variable "tags" {
  type    = map(string)
  default = {}
}
