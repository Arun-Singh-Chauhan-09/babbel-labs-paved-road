variable "name" {
  description = "Service name, as in service.json."
  type        = string
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{2,38}[a-z0-9]$", var.name))
    error_message = "Use 4-40 lowercase letters, digits and dashes."
  }
}

variable "environment" {
  description = "dev, staging or prod. One AWS account per environment."
  type        = string
  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment must be dev, staging or prod."
  }
}

variable "team" {
  type = string
}

variable "tier" {
  type = string
  validation {
    condition     = contains(["tier-1", "tier-2", "tier-3"], var.tier)
    error_message = "tier must be tier-1, tier-2 or tier-3."
  }
}

variable "package_path" {
  description = "Zip built by `npm run build` (esbuild bundle). Contains api.mjs and, for consumers, consumer.mjs."
  type        = string
}

variable "api_handler" {
  type    = string
  default = "api.handler"
}

variable "consumer_handler" {
  type    = string
  default = "consumer.handler"
}

variable "memory_mb" {
  description = "Lambda memory. CPU scales with it, so 256 is often cheaper than 128 for real work."
  type        = number
  default     = 256
}

variable "timeout_s" {
  description = "API Lambda timeout. API Gateway gives up at 29 s; keep well below that."
  type        = number
  default     = 10
  validation {
    condition     = var.timeout_s <= 25
    error_message = "An API function that needs more than 25 s is a sign this isn't a request/response workload (see ADR 0002)."
  }
}

variable "http_routes" {
  description = "Route keys, e.g. [\"GET /health\", \"POST /completions\"]. Empty = no HTTP API."
  type        = list(string)
  default     = []
}

variable "table_enabled" {
  type    = bool
  default = true
}

variable "event_bus_name" {
  description = "Shared domain-event bus. Defaults to babbel-labs-<environment>."
  type        = string
  default     = null
}

variable "publishes_events" {
  type    = bool
  default = false
}

variable "event_patterns" {
  description = "Rule name -> EventBridge pattern (JSON). Matching events go to this service's SQS queue and consumer function."
  type        = map(string)
  default     = {}
}

variable "alarm_topic_arn" {
  description = "SNS topic for this team's alarms. Null = alarms are created but notify nobody (allowed in dev only)."
  type        = string
  default     = null
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "reserved_concurrency" {
  description = "-1 = unreserved. Set it to protect a downstream that can't scale with Lambda."
  type        = number
  default     = -1
}

variable "environment_variables" {
  type    = map(string)
  default = {}
}

variable "jwt_issuer" {
  description = "OIDC issuer URL. When set, every route except GET /health requires a valid JWT."
  type        = string
  default     = null
}

variable "jwt_audience" {
  type    = list(string)
  default = []
}

variable "throttle_burst" {
  type    = number
  default = 100
}

variable "throttle_rate" {
  description = "Steady requests/second per stage. Protects the table and the bill from a runaway client."
  type        = number
  default     = 50
}
