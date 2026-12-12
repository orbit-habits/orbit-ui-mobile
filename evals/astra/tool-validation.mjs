import { assertions } from 'promptfoo'
import { resolveSchema, schemaVariants } from './tool-schema.mjs'

const run = (call, catalog, context) => assertions.runAssertion({
  assertion: { type: 'is-valid-openai-tools-call' },
  provider: { config: { tools: catalog } }, test: context.test,
  providerResponse: { output: [{ type: 'function',
    function: { name: call.name, arguments: JSON.stringify(call.arguments) } }] },
})

// The ask declaration with only the branch of the form that the call is closest to. The ai_change_plan ask declares two
// choice branches, so the branch that declares the most fields of the call wins.
function selectedAskForm(catalog, input) {
  return catalog.map((tool) => {
    if (tool.function.name !== 'ask') return tool
    const root = tool.function.parameters
    const declared = (schema) => Object.keys(input).filter((name) => Object.hasOwn(schema.properties ?? {}, name)).length
    const [branch] = schemaVariants(root.properties.input, root)
      .filter((schema) => resolveSchema(schema.properties?.form, root)?.enum?.includes(input.form))
      .toSorted((left, right) => declared(right) - declared(left))
    return branch ? { ...tool, function: { ...tool.function, parameters: {
      ...root, properties: { ...root.properties, input: branch },
    } } } : tool
  })
}

export async function validateToolArguments(call, catalog, context) {
  const verdict = await run(call, catalog, context)
  const form = call.name === 'ask' ? call.arguments?.input?.form : undefined
  if (verdict.pass || !['choice', 'pickList', 'question'].includes(form)) return verdict
  const closest = await run(call, selectedAskForm(catalog, call.arguments.input), context)
  return { ...closest, pass: false, score: 0, reason: `ask ${form}: ${closest.reason}` }
}
