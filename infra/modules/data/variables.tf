variable "name" {
  description = "Resource name prefix, e.g. alp-prod."
  type        = string
}

variable "point_in_time_recovery" {
  description = "Enable DynamoDB PITR. The cache is rebuildable, so this is usually off."
  type        = bool
  default     = false
}

variable "deletion_protection" {
  type    = bool
  default = false
}

variable "tags" {
  type    = map(string)
  default = {}
}
