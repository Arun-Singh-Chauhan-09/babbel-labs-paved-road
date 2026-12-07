# serverless-service: the paved road for a TypeScript service on AWS.
# One module call gives a team: Lambda (Node 22, arm64, JSON logs, X-Ray), an HTTP API with
# optional JWT auth and throttling, a DynamoDB table, an EventBridge -> SQS -> Lambda consumer
# with a DLQ, per-function least-privilege IAM, and alarms. Teams choose inputs, not resources.

terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}

locals {
  full_name = "${var.name}-${var.environment}"
  bus_name  = coalesce(var.event_bus_name, "babbel-labs-${var.environment}")
  has_api   = length(var.http_routes) > 0
  consumes  = length(var.event_patterns) > 0
  uses_bus  = var.publishes_events || local.consumes
  use_jwt   = local.has_api && var.jwt_issuer != null

  all_functions = {
    api      = { handler = var.api_handler, timeout = var.timeout_s, enabled = local.has_api }
    consumer = { handler = var.consumer_handler, timeout = 60, enabled = local.consumes }
  }

  functions = { for k, v in local.all_functions : k => v if v.enabled }

  alarm_actions = var.alarm_topic_arn == null ? [] : [var.alarm_topic_arn]

  platform_env = {
    for k, v in {
      SERVICE_NAME   = var.name
      ENVIRONMENT    = var.environment
      NODE_OPTIONS   = "--enable-source-maps"
      TABLE_NAME     = var.table_enabled ? "${local.full_name}" : null
      EVENT_BUS_NAME = local.uses_bus ? local.bus_name : null
    } : k => v if v != null
  }
}

data "aws_cloudwatch_event_bus" "shared" {
  count = local.uses_bus ? 1 : 0
  name  = local.bus_name
}

# ---------------------------------------------------------------- functions

resource "aws_cloudwatch_log_group" "fn" {
  for_each          = local.functions
  name              = "/aws/lambda/${local.full_name}-${each.key}"
  retention_in_days = var.log_retention_days
}

data "aws_iam_policy_document" "assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

# One role per function, so the API can't read the queue and the consumer can't publish.
resource "aws_iam_role" "fn" {
  for_each           = local.functions
  name               = "${local.full_name}-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.assume.json
}

data "aws_iam_policy_document" "fn" {
  for_each = local.functions

  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.fn[each.key].arn}:*"]
  }

  statement {
    sid       = "Tracing"
    actions   = ["xray:PutTraceSegments", "xray:PutTelemetryRecords"]
    resources = ["*"] # X-Ray does not support resource-level permissions
  }

  dynamic "statement" {
    for_each = var.table_enabled ? [1] : []
    content {
      sid       = "Table"
      actions   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query"]
      resources = [aws_dynamodb_table.this[0].arn]
    }
  }

  dynamic "statement" {
    for_each = each.key == "api" && var.publishes_events ? [1] : []
    content {
      sid       = "Publish"
      actions   = ["events:PutEvents"]
      resources = [data.aws_cloudwatch_event_bus.shared[0].arn]
    }
  }

  dynamic "statement" {
    for_each = each.key == "consumer" ? [1] : []
    content {
      sid       = "Inbox"
      actions   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes", "sqs:ChangeMessageVisibility"]
      resources = [aws_sqs_queue.inbox[0].arn]
    }
  }
}

resource "aws_iam_role_policy" "fn" {
  for_each = local.functions
  name     = "runtime"
  role     = aws_iam_role.fn[each.key].id
  policy   = data.aws_iam_policy_document.fn[each.key].json
}

resource "aws_lambda_function" "fn" {
  for_each = local.functions

  function_name                  = "${local.full_name}-${each.key}"
  role                           = aws_iam_role.fn[each.key].arn
  runtime                        = "nodejs22.x"
  architectures                  = ["arm64"]
  handler                        = each.value.handler
  filename                       = var.package_path
  source_code_hash               = try(filebase64sha256(var.package_path), null)
  memory_size                    = var.memory_mb
  timeout                        = each.value.timeout
  reserved_concurrent_executions = var.reserved_concurrency

  tracing_config {
    mode = "Active"
  }

  logging_config {
    log_format            = "JSON"
    log_group             = aws_cloudwatch_log_group.fn[each.key].name
    application_log_level = "INFO"
    system_log_level      = "WARN"
  }

  environment {
    variables = merge(var.environment_variables, local.platform_env)
  }

  lifecycle {
    precondition {
      condition     = var.environment != "prod" || var.alarm_topic_arn != null
      error_message = "Production services must send alarms somewhere: set alarm_topic_arn."
    }
  }

  depends_on = [aws_iam_role_policy.fn]
}

# ---------------------------------------------------------------- table

resource "aws_dynamodb_table" "this" {
  count        = var.table_enabled ? 1 : 0
  name         = local.full_name
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"
  range_key    = "sk"

  attribute {
    name = "pk"
    type = "S"
  }
  attribute {
    name = "sk"
    type = "S"
  }

  point_in_time_recovery {
    enabled = true
  }

  server_side_encryption {
    enabled = true
  }

  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }

  deletion_protection_enabled = var.environment == "prod" || var.tier == "tier-1"
}

# ---------------------------------------------------------------- HTTP API

resource "aws_apigatewayv2_api" "http" {
  count         = local.has_api ? 1 : 0
  name          = local.full_name
  protocol_type = "HTTP"
}

resource "aws_cloudwatch_log_group" "access" {
  count             = local.has_api ? 1 : 0
  name              = "/aws/apigateway/${local.full_name}"
  retention_in_days = var.log_retention_days
}

resource "aws_apigatewayv2_stage" "default" {
  count       = local.has_api ? 1 : 0
  api_id      = aws_apigatewayv2_api.http[0].id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_burst_limit = var.throttle_burst
    throttling_rate_limit  = var.throttle_rate
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.access[0].arn

    format = jsonencode({
      requestId = "$context.requestId"
      route     = "$context.routeKey"
      status    = "$context.status"
      latencyMs = "$context.responseLatency"
      error     = "$context.integrationErrorMessage"
    })
  }
}

resource "aws_apigatewayv2_integration" "api" {
  count                  = local.has_api ? 1 : 0
  api_id                 = aws_apigatewayv2_api.http[0].id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.fn["api"].invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_authorizer" "jwt" {
  count            = local.use_jwt ? 1 : 0
  api_id           = aws_apigatewayv2_api.http[0].id
  name             = "jwt"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]
  jwt_configuration {
    issuer   = var.jwt_issuer
    audience = var.jwt_audience
  }
}

resource "aws_apigatewayv2_route" "this" {
  for_each           = toset(var.http_routes)
  api_id             = aws_apigatewayv2_api.http[0].id
  route_key          = each.value
  target             = "integrations/${aws_apigatewayv2_integration.api[0].id}"
  authorization_type = local.use_jwt && each.value != "GET /health" ? "JWT" : "NONE"
  authorizer_id      = local.use_jwt && each.value != "GET /health" ? aws_apigatewayv2_authorizer.jwt[0].id : null
}

resource "aws_lambda_permission" "api" {
  count         = local.has_api ? 1 : 0
  statement_id  = "AllowHttpApi"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn["api"].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http[0].execution_arn}/*/*"
}

# ---------------------------------------------------------------- events in: EventBridge -> SQS -> Lambda

resource "aws_sqs_queue" "dlq" {
  count                     = local.consumes ? 1 : 0
  name                      = "${local.full_name}-dlq"
  message_retention_seconds = 1209600 # 14 days: time to look before it's gone
  sqs_managed_sse_enabled   = true
}

resource "aws_sqs_queue" "inbox" {
  count                      = local.consumes ? 1 : 0
  name                       = "${local.full_name}-inbox"
  visibility_timeout_seconds = 6 * 60 # AWS guidance: >= 6x the consumer timeout
  sqs_managed_sse_enabled    = true

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.dlq[0].arn
    maxReceiveCount     = 5
  })
}

resource "aws_cloudwatch_event_rule" "consume" {
  for_each       = var.event_patterns
  name           = "${local.full_name}-${each.key}"
  event_bus_name = local.bus_name
  event_pattern  = each.value
}

resource "aws_cloudwatch_event_target" "consume" {
  for_each       = var.event_patterns
  rule           = aws_cloudwatch_event_rule.consume[each.key].name
  event_bus_name = local.bus_name
  target_id      = "inbox"
  arn            = aws_sqs_queue.inbox[0].arn
}

data "aws_iam_policy_document" "inbox" {
  count = local.consumes ? 1 : 0
  statement {
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.inbox[0].arn]
    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }
    condition {
      test     = "ArnEquals"
      variable = "aws:SourceArn"
      values   = [for r in aws_cloudwatch_event_rule.consume : r.arn]
    }
  }
}

resource "aws_sqs_queue_policy" "inbox" {
  count     = local.consumes ? 1 : 0
  queue_url = aws_sqs_queue.inbox[0].id
  policy    = data.aws_iam_policy_document.inbox[0].json
}

resource "aws_lambda_event_source_mapping" "inbox" {
  count                              = local.consumes ? 1 : 0
  event_source_arn                   = aws_sqs_queue.inbox[0].arn
  function_name                      = aws_lambda_function.fn["consumer"].arn
  batch_size                         = 10
  maximum_batching_window_in_seconds = 1
  function_response_types            = ["ReportBatchItemFailures"]
  scaling_config {
    maximum_concurrency = 5 # protects the table and keeps per-user ordering conflicts rare
  }
}

# ---------------------------------------------------------------- alarms

resource "aws_cloudwatch_metric_alarm" "errors" {
  for_each            = local.functions
  alarm_name          = "${local.full_name}-${each.key}-errors"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.fn[each.key].function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "throttles" {
  for_each            = local.functions
  alarm_name          = "${local.full_name}-${each.key}-throttles"
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  dimensions          = { FunctionName = aws_lambda_function.fn[each.key].function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  count               = local.has_api ? 1 : 0
  alarm_name          = "${local.full_name}-api-5xx"
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  dimensions          = { ApiId = aws_apigatewayv2_api.http[0].id, Stage = "$default" }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 5
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "dlq" {
  count               = local.consumes ? 1 : 0
  alarm_name          = "${local.full_name}-dlq-not-empty"
  alarm_description   = "Messages failed 5 times. Read them, fix the cause, then redrive from the SQS console. Runbook: docs/runbook-dlq.md"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.dlq[0].name }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "inbox_age" {
  count               = local.consumes ? 1 : 0
  alarm_name          = "${local.full_name}-inbox-backlog"
  alarm_description   = "Oldest message is over 5 minutes old: the consumer is failing or can't keep up."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateAgeOfOldestMessage"
  dimensions          = { QueueName = aws_sqs_queue.inbox[0].name }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 5
  threshold           = 300
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
}
