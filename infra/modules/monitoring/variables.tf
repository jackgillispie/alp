variable "name" {
  type = string
}

variable "function_name" {
  type = string
}

variable "api_id" {
  type = string
}

variable "alert_emails" {
  description = "Addresses subscribed to alarms. Each must confirm the SNS subscription email."
  type        = list(string)
  default     = []
}

variable "monthly_budget_usd" {
  description = "Monthly cost budget for resources tagged with the project; 0 disables."
  type        = number
  default     = 25
}

variable "project_tag" {
  description = "Value of the Project cost-allocation tag (activate it in Billing for the budget filter to apply)."
  type        = string
}

variable "tags" {
  type    = map(string)
  default = {}
}
