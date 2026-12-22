terraform {
  required_version = "= 1.13.11"
  required_providers {
    github = {
      source  = "integrations/github"
      version = "= 6.13.0"
    }
  }
}

variable "repository" {
  type = string
}

locals {
  owner = split("/", var.repository)[0]
  name  = split("/", var.repository)[1]
}

provider "github" {
  owner = local.owner
}

# The repository is the workflow host. Never create or replace it.
import {
  to = github_repository.this
  id = local.name
}

resource "github_repository" "this" {
  name                        = local.name
  is_template                 = local.name == "template"
  web_commit_signoff_required = false
  has_discussions             = false
  has_issues                  = false
  has_projects                = false
  has_wiki                    = false
  allow_merge_commit          = false
  allow_squash_merge          = false
  allow_rebase_merge          = true
  allow_update_branch         = false
  allow_auto_merge            = true
  delete_branch_on_merge      = true

  lifecycle {
    prevent_destroy = true
    # Preserve unrelated settings instead of applying provider defaults.
    ignore_changes = [
      # Each repository owner controls visibility independently.
      visibility,
      archived, description, has_downloads,
      homepage_url,
      merge_commit_message, merge_commit_title, squash_merge_commit_message,
      squash_merge_commit_title, pages, security_and_analysis, template,
    ]
  }
}

import {
  to = github_branch_default.this
  id = local.name
}

resource "github_branch_default" "this" {
  repository = github_repository.this.name
  branch     = "main"
}
