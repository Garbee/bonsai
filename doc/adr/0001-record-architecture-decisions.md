---
number: 1
title: Record architecture decisions
status: accepted
date: 2026-12-12
---

# Record architecture decisions

## Context and Problem Statement

The code shows which design we chose, but it can be hard to recover why we
chose it or which alternatives we considered. How can future contributors
find that reasoning when they revisit a decision?

## Considered Options

* Keep the rationale in pull request discussions.
* Store architecture decision records (ADRs) alongside the code.

## Decision Outcome

Chosen option: "Store architecture decision records (ADRs) alongside the code",
because contributors can find and review decisions in one place. We use
MADR 4.0.0 and store the records in `doc/adr/`.

### Consequences

* Good, because contributors can read the decision history in a local checkout.
* Bad, because authors need to summarize the rationale in a separate file.

## More Information

Run `pnpm exec adrs new "Decision title"` to create a record using the MADR
template configured in `adrs.toml`.
