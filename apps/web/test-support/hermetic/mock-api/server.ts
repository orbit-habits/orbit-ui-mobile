import { createServer } from 'node:http'
import { LAYOUT_API_ORIGIN, LAYOUT_API_PORT } from '../../../e2e/support/env'
import { handleRequest, validateFixturesOrExit } from './request-handler'

validateFixturesOrExit()

createServer(handleRequest).listen(Number(LAYOUT_API_PORT), '127.0.0.1', () => {
  process.stdout.write(`[mock] mock orbit-api listening on ${LAYOUT_API_ORIGIN}\n`)
})
