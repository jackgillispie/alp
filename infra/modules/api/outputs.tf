output "api_endpoint" {
  description = "https://{id}.execute-api.{region}.amazonaws.com"
  value       = aws_apigatewayv2_api.http.api_endpoint
}

output "api_domain" {
  description = "Host name of the API, for use as a CloudFront origin."
  value       = replace(aws_apigatewayv2_api.http.api_endpoint, "https://", "")
}

output "api_id" {
  value = aws_apigatewayv2_api.http.id
}

output "function_name" {
  value = aws_lambda_function.api.function_name
}
