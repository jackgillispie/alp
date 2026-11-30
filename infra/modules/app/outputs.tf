output "app_url" {
  value = module.web.url
}

output "web_bucket" {
  value = module.web.bucket
}

output "distribution_id" {
  value = module.web.distribution_id
}

output "api_endpoint" {
  value = module.api.api_endpoint
}

output "user_pool_id" {
  value = module.auth.user_pool_id
}

# Written to /config.json by the deploy workflow; nothing here is secret.
output "runtime_config" {
  value = {
    apiBaseUrl  = "/api"
    environment = var.environment
    auth = {
      domain   = module.auth.login_domain
      clientId = module.auth.client_id
      scopes   = ["openid", "email", "profile"]
    }
  }
}
