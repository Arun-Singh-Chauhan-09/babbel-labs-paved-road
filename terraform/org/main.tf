# Organisation layout and account-level guardrails. Applied from the management account by
# the platform team only. SCPs are the outer fence: they cap what even an admin in a workload
# account can do. Day-to-day permissions are IAM Identity Center for people and GitHub OIDC
# roles (../modules/github-oidc-role) for pipelines. No IAM users anywhere.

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

provider "aws" {
  region = "eu-central-1"
}

data "aws_organizations_organization" "this" {}

locals {
  root_id = data.aws_organizations_organization.this.roots[0].id

  # Security: log archive and audit tooling. Infrastructure: shared networking, CI artifacts.
  # Sandbox: personal experiments, budget-capped, wiped regularly.
  ous = {
    security       = "Security"
    infrastructure = "Infrastructure"
    workloads-prod = "Workloads-Prod"
    workloads-dev  = "Workloads-NonProd"
    sandbox        = "Sandbox"
  }

  # Which guardrails apply where. Sandbox gets the region fence but not the IAM-user ban,
  # so people can try things; it never holds production data.
  attachments = {
    deny-leave-org-and-root   = ["security", "infrastructure", "workloads-prod", "workloads-dev", "sandbox"]
    protect-security-baseline = ["security", "infrastructure", "workloads-prod", "workloads-dev", "sandbox"]
    region-guardrail          = ["infrastructure", "workloads-prod", "workloads-dev", "sandbox"]
    no-long-lived-credentials = ["security", "infrastructure", "workloads-prod", "workloads-dev"]
  }

  pairs = flatten([for policy, ous in local.attachments : [for ou in ous : { policy = policy, ou = ou }]])
}

resource "aws_organizations_organizational_unit" "this" {
  for_each  = local.ous
  name      = each.value
  parent_id = local.root_id
}

resource "aws_organizations_policy" "scp" {
  for_each    = local.attachments
  name        = each.key
  type        = "SERVICE_CONTROL_POLICY"
  description = "Managed by babbel-labs-paved-road/terraform/org"
  content     = file("${path.module}/scp/${each.key}.json")
}

resource "aws_organizations_policy_attachment" "scp" {
  for_each  = { for p in local.pairs : "${p.policy}/${p.ou}" => p }
  policy_id = aws_organizations_policy.scp[each.value.policy].id
  target_id = aws_organizations_organizational_unit.this[each.value.ou].id
}

output "ou_ids" {
  value = { for k, ou in aws_organizations_organizational_unit.this : k => ou.id }
}
