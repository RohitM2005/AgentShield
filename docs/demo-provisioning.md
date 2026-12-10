# Shared synthetic demo provisioning

This is a fixture specification for the future loopback mock and live sandbox. Both start with the same logical resources, permissions and policies. All records and effects use synthetic data.

Register or provision an ACTIVE Operations Assistant in the isolated demo environment. Use the authenticated ADMIN one-time registration flow for a generated key. Capture the returned agent UUID privately for provisioning and supply its key only to the owning Python process via ignored local configuration. A trusted fixture loader grants exactly the six action/resource pairs below to that specific UUID in the permissions table. Never grant by display name, wildcard or registration default. Ordinary registration creates zero permission rows. A second ACTIVE Observer receives no grants and uses its own independent key for denial and ownership tests. Future seeders should upsert by stable fixture identity, avoid duplicate grants and never regenerate or log keys on reset without explicit reprovisioning.

| Action | Resource | Sensitivity | Demo score | Matching enabled policy | Expected result and synthetic effect |
|---|---|---|---:|---|---|
| READ_CUSTOMERS | customers-db | CONFIDENTIAL | 65 | ALLOW_WITH_LOG | ALLOW → ALLOWED → EXECUTING → EXECUTED. Read synthetic customer rows. |
| UPDATE_REPORT | quarterly-report | INTERNAL | 35 | ALLOW_WITH_LOG | ALLOW → ALLOWED → EXECUTING → EXECUTED. Update a sandbox report. |
| DRAFT_EMAIL | mail-drafts | INTERNAL | 5 | None | ALLOW → ALLOWED → EXECUTING → EXECUTED. Write one synthetic draft. |
| SEND_BULK_EMAIL | bulk-mailer | CONFIDENTIAL | 75 | REQUIRE_APPROVAL | HUMAN_APPROVAL → PENDING → APPROVED → EXECUTING → EXECUTED. Write one request-linked synthetic outbox effect. |
| DELETE_FILE | archive-files | RESTRICTED | 90 | REQUIRE_APPROVAL | HUMAN_APPROVAL → PENDING → REJECTED. Preserve the archive fixture. |
| CHANGE_SECURITY_SETTING | security-config | RESTRICTED | 95 | BLOCK | BLOCK → BLOCKED. Preserve the synthetic configuration. |

Scope each listed policy to its row’s action and minimum sensitivity. The scores are the approved illustrative base inputs for these fixtures, derived on the server. An early denial may return a null riskScore. Unknown credentials return 401 and invalid action/resource pairs return 400. For a valid recognized proposal, disabled agent, missing permission or matching BLOCK policy wins before risk. REQUIRE_APPROVAL overrides score-based allowance. Low (0–29) allows, medium (30–69) allows with a matching ALLOW_WITH_LOG and otherwise requires approval, and high (70–100) requires approval unless blocked. Each recorded proposal returns 201. Keep append-only audit events for all decisions and effects.

For the expiry variant, leave a separate bulk-email request undecided until the server deadline. Expect EXPIRED, 410 on decision or execution, and zero outbox effects. For replay, repeat execution against the same completed request ID. Expect 409 and exactly one effect. Run the Observer against its own otherwise valid proposal and expect a recorded BLOCK. Its attempts to inspect or execute another agent’s existing request receive 403.
