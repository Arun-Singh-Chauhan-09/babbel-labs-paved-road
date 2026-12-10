# Deploy role for one repo + one GitHub environment in one account. CI gets short-lived
# credentials through OIDC; there is no AWS key stored in GitHub.

terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}

variable "github_repo" {
  description = "owner/name"
  type        = string
  validation {
    condition     = can(regex("^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$", var.github_repo))
    error_message = "github_repo must be an exact owner/name. Wildcards would let other repos assume the role."
  }
}

variable "github_environment" {
  description = "GitHub environment allowed to assume the role (e.g. prod). Protect it with required reviewers."
  type        = string
  validation {
    condition     = can(regex("^[A-Za-z0-9._-]+$", var.github_environment))
    error_message = "github_environment must be an exact name, no wildcards."
  }
}

variable "role_name" {
  type = string
}

variable "policy_json" {
  description = "Deploy permissions, scoped to the resources the paved-road module creates."
  type        = string
}

variable "permissions_boundary_arn" {
  description = "Caps anything this role creates (e.g. it can't make an IAM role more powerful than itself)."
  type        = string
}

variable "create_provider" {
  description = "The OIDC provider exists once per account; create it in the account baseline or here."
  type        = bool
  default     = false
}

resource "aws_iam_openid_connect_provider" "github" {
  count           = var.create_provider ? 1 : 0
  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1"]
}

data "aws_caller_identity" "current" {}

locals {
  provider_arn = var.create_provider ? aws_iam_openid_connect_provider.github[0].arn : "arn:aws:iam::${data.aws_caller_identity.current.account_id}:oidc-provider/token.actions.githubusercontent.com"
}

data "aws_iam_policy_document" "trust" {
  #checkov:skip=CKV_AWS_358:The sub claim is built from variables Checkov can't resolve. It is an exact StringEquals match on repo and environment, and the variable validations above reject wildcards.
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [local.provider_arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    # Exact match on repo AND environment: a fork, another branch or another repo can't assume it.
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repo}:environment:${var.github_environment}"]
    }
  }
}

resource "aws_iam_role" "deploy" {
  name                 = var.role_name
  assume_role_policy   = data.aws_iam_policy_document.trust.json
  permissions_boundary = var.permissions_boundary_arn
  max_session_duration = 3600
}

resource "aws_iam_role_policy" "deploy" {
  name   = "deploy"
  role   = aws_iam_role.deploy.id
  policy = var.policy_json
}

output "role_arn" {
  value = aws_iam_role.deploy.arn
}
