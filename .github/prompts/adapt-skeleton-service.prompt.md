# Adapt Wikidata MCP Prompt

Use this prompt when asking Copilot to add a new Wikidata API capability.

## Request Shape

- Describe the Wikidata endpoint/interface.
- Provide expected input parameters and output format.
- State whether the operation is read-only or mutating.
- Include test expectations.

## Required Outputs

- Code changes in service adapter and MCP tool registration.
- Config/env updates if needed.
- New or updated tests.
- Documentation updates specific to Wikidata behavior.
