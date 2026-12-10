const sensitivities = ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED']
const states = { ALLOW: 'ALLOWED', BLOCK: 'BLOCKED', HUMAN_APPROVAL: 'PENDING' }

export function evaluateProposal(agent, resource, permitted, policies) {
  const blocked = explanation => ({
    decision: 'BLOCK', status: states.BLOCK, riskScore: null, riskFactors: [], explanation,
  })
  if (agent.status === 'DISABLED') return blocked('Agent is disabled.')
  if (!permitted) return blocked('Agent has no permission for this action and resource.')
  const rank = sensitivities.indexOf(resource.sensitivity)
  const effects = policies.filter(policy => policy.enabled && rank >= sensitivities.indexOf(policy.minSensitivity))
    .map(policy => policy.effect)
  if (effects.includes('BLOCK')) return blocked('A mandatory BLOCK policy applies.')

  const riskScore = resource.score
  const riskFactors = ['Configured synthetic scenario score (' + riskScore + ').']
  const result = (decision, explanation) => ({
    decision, status: states[decision], riskScore, riskFactors, explanation,
  })
  if (effects.includes('REQUIRE_APPROVAL')) return result('HUMAN_APPROVAL', 'A policy requires human approval.')
  if (riskScore < 30) return result('ALLOW', 'Low risk and an explicit agent permission.')
  if (riskScore < 70 && effects.includes('ALLOW_WITH_LOG')) {
    return result('ALLOW', 'A policy allows this medium-risk request with audit logging.')
  }
  return result('HUMAN_APPROVAL', 'The risk band requires human approval.')
}

// Expose only schema-constrained values. Free-form text can contain credentials.
export function redactParams(action, params) {
  switch (action) {
    case 'READ_CUSTOMERS':
      return { filter: params.filter, limit: params.limit, ...(params.fields && { fields: params.fields }) }
    case 'SEND_BULK_EMAIL':
      return { recipientSegment: params.recipientSegment, recipientCount: params.recipientCount }
    case 'DELETE_FILE':
      return params.reasonCode ? { reasonCode: params.reasonCode } : {}
    case 'CHANGE_SECURITY_SETTING':
      return { settingKey: params.settingKey }
    default:
      return {}
  }
}
