variable "rulesets" {
  description = "Repository ruleset names and IDs discovered before planning."
  type        = list(object({ name = string, id = number }))
}

locals {
  main_ruleset = "repository-admin-main"
  # Duplicate names are ambiguous and must fail planning.
  existing = { for rule in var.rulesets : rule.name => rule.id if rule.name == local.main_ruleset }
}

import {
  for_each = local.existing
  to       = github_repository_ruleset.main[each.key]
  id       = "${local.name}:${each.value}"
}

resource "github_repository_ruleset" "main" {
  for_each    = toset([local.main_ruleset])
  repository  = local.name
  name        = each.key
  target      = "branch"
  enforcement = "active"

  conditions {
    ref_name {
      include = ["refs/heads/main"]
      exclude = []
    }
  }

  rules {
    deletion         = true
    non_fast_forward = true

    pull_request {
      required_approving_review_count = 0
      require_code_owner_review       = false
      dismiss_stale_reviews_on_push   = false
    }

    required_status_checks {
      strict_required_status_checks_policy = false
      required_check {
        context = "Required"
      }
    }
  }
}
