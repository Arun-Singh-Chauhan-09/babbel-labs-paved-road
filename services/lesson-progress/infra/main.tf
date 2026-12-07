terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
  # Bucket, key and region are passed by the deploy workflow, per account.
  backend "s3" {}
}

variable "environment" {
  type = string
}

variable "region" {
  type    = string
  default = "eu-central-1"
}

variable "jwt_issuer" {
  type    = string
  default = null
}

variable "alarm_topic_arn" {
  type    = string
  default = null
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      service    = "lesson-progress"
      team       = "learning-experience"
      tier       = "tier-1"
      managed-by = "paved-road"
    }
  }
}

module "service" {
  source = "../../../terraform/modules/serverless-service"

  name            = "lesson-progress"
  environment     = var.environment
  team            = "learning-experience"
  tier            = "tier-1"
  package_path    = "${path.module}/../dist/package.zip"
  http_routes     = ["GET /health", "POST /completions", "GET /users/{userId}/streak"]
  jwt_issuer      = var.jwt_issuer
  jwt_audience    = ["lesson-progress"]
  table_enabled   = true
  alarm_topic_arn = var.alarm_topic_arn

  # Events this service consumes from the shared bus. Each becomes an EventBridge rule
  # that delivers to the service's SQS queue (with a DLQ). Example:
  # event_patterns = {
  #   some-event = jsonencode({ source = ["babbel-labs.other-service"], "detail-type" = ["SomethingHappened"] })
  # }
  event_patterns = {
    lesson-completed = jsonencode({
      source        = ["babbel-labs.lesson-progress"]
      "detail-type" = ["LessonCompleted"]
    })
  }

  publishes_events = true
}

output "api_endpoint" {
  value = module.service.api_endpoint
}
