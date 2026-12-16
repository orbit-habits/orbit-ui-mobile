import { runBulkCase } from './run.mjs'

// promptfoo provider of the bulk proof. An attempt that fails before it has evidence returns its reason as the provider
// error, and each result tells promptfoo never to retry it, so an attempt never repeats on its own.
export default class OrbitBulkProvider {
  id() { return 'orbit-bulk-80' }

  async callApi(_prompt, context) {
    const output = await runBulkCase(context.vars)
    const metadata = { rateLimitRetryable: false }
    return output.error ? { error: output.error, output, metadata } : { output, metadata }
  }
}
