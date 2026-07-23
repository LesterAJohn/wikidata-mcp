# Agent Structure

This directory documents workflows for extending and maintaining the Wikidata MCP implementation in this repository.

## Contents

- `playbooks/service-onboarding.md`: checklist for adding or extending Wikidata API coverage.
- `templates/service-spec.md`: request template for new Wikidata tools/endpoints.

## Usage

Use these assets when adding new Wikidata API operations while preserving:

- request safety defaults
- authorization checks for mutating operations
- compatibility across stdio and HTTP MCP transports
