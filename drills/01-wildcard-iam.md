# Drill 01: a "quick fix" with a wildcard IAM policy

**What I did:** copied `lesson-progress` and added the kind of change people make under pressure:

```hcl
resource "aws_iam_role_policy" "extra" {
  role = module.service.function_names["api"]
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "dynamodb:*", Resource = "*" }]
  })
}
```

**What I expected:** `paved-road check` fails on PR004.

**What I saw (first version of the rule):**
```
PASS  lesson-progress  (0 error(s), 0 excepted)
exit=0
```
The rule matched `actions = [...]` in HCL and `"Action":` in JSON files, but not `Action =` inside `jsonencode()`, which is the most common way to write an inline policy in Terraform. The unit tests passed because they only had the two shapes the rule was written for.

**Fix:** one regex now covers `"Action":`, `Action =` and `NotAction`. The case above is a unit test (`check.test.ts`, PR004).

**What I saw after the fix:**
```
FAIL  lesson-progress  (1 error(s), 0 excepted)
  ERROR PR004 infra/main.tf: wildcard IAM action "dynamodb:*"
        fix: List the exact actions the code calls (e.g. dynamodb:GetItem, dynamodb:PutItem); the module already grants what its resources need
exit=1
```

**Lesson:** test a check by breaking real code the way people really do, not only with the inputs it was written for. Also: a regex is a first layer. Checkov (CKV_AWS_355 / CKV_AWS_290 for wildcard policies) runs as the second one.
