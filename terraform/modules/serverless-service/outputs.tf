output "api_endpoint" {
  value = local.has_api ? aws_apigatewayv2_api.http[0].api_endpoint : null
}

output "function_names" {
  value = { for k, f in aws_lambda_function.fn : k => f.function_name }
}

output "table_name" {
  value = var.table_enabled ? aws_dynamodb_table.this[0].name : null
}

output "dlq_url" {
  value = local.consumes ? aws_sqs_queue.dlq[0].id : null
}
