# Applied once per workload account (dev, staging, prod) by the platform pipeline.
# Creates what every service in that account shares, so service modules only look it up.

terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
  backend "s3" {}
}

variable "environment" {
  type = string
}

variable "region" {
  type    = string
  default = "eu-central-1"
}

provider "aws" {
  region = var.region
}

# Shared domain-event bus. Services publish to it and subscribe with rules.
resource "aws_cloudwatch_event_bus" "domain" {
  name = "babbel-labs-${var.environment}"
}

# Archive every event for 30 days so a consumer bug can be fixed and the events replayed.
resource "aws_cloudwatch_event_archive" "domain" {
  name             = "babbel-labs-${var.environment}-all"
  event_source_arn = aws_cloudwatch_event_bus.domain.arn
  retention_days   = 30
}

output "event_bus_name" {
  value = aws_cloudwatch_event_bus.domain.name
}
