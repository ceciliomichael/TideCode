import { jsonSchema, tool } from 'ai'
import { formatExplicitCodeModeOutput, formatImplicitCodeModeToolResults } from '../../../../../src/lib/codeModeResultOutput'
import type { AgentToolExecutionResult } from '../../toolTypes'
import type { CodeModeExecutor } from '../../codeMode/executor'
import { getApiInstructions, getExecInstructions } from '../registry/documentation'
import type { AiToolLanguage } from '../../../../../src/lib/appSettings'
import { formatToolCall } from '../registry/callSyntax'

const EXEC_INPUT_SCHEMA = {
  type: 'object',
  additionalProperties: { type: 'string' },
  properties: {
    code: {
      type: 'string',
      minLength: 1,
      description: 'Must be valid JavaScript after JSON decoding. Static default, named and namespace imports from the built-in "tools" module are supported; tools and payloads are also supplied automatically. Executed in isolated V8, with host access only through documented tools.* APIs. Other modules are unavailable. Pass literal multiline source and replacement text as payloads; string data can contain any language.',
    },
    payloads: {
      type: 'object',
      additionalProperties: { type: 'string' },
      maxProperties: 64,
      description: 'Exact opaque text, available as payloads.<key>. Use for literal multiline source, replacements, patches, and documents. Top-level string fields are merged into payloads; exact names win, with unique case/underscore/hyphen recovery. Nonreserved identifier keys are also available as bare bindings. Conflicts and ambiguous aliases reject. Preserve embedded backticks and ${...} as data instead of nesting them in code template literals.',
    },
  },
  required: ['code'],
} as const

interface ExecInput {
  [key: string]: unknown
  code: string
  payloads?: Record<string, string>
}

const MAX_NESTED_DISPLAY_BODY_CHARS = 64_000

function createExecToolDefinition(language: AiToolLanguage) {
  const schema = language === 'python' ? {
    ...EXEC_INPUT_SCHEMA,
    properties: {
      ...EXEC_INPUT_SCHEMA.properties,
      code: {
        ...EXEC_INPUT_SCHEMA.properties.code,
        description: 'Python program in an isolated WebAssembly interpreter. import tools and from tools import read are supported; tools and payloads are also supplied automatically. Top-level await and return are supported. Call tools with one dictionary argument. Put exact multiline source in the outer exec payloads field next to code and read payloads["key"]. Never pass payloads as a second tools.* argument. After a parse error, correct the program before retrying.',
      },
      payloads: {
        ...EXEC_INPUT_SCHEMA.properties.payloads,
        description: 'Outer exec field alongside code, never an argument to tools.write/edit/patch. Exact opaque string data, accessed with payloads["key"]. Use for multiline file contents, replacements, patches and documents instead of nesting source in Python triple-quoted strings or f-strings. Extra top-level strings are merged; conflicts and ambiguous aliases reject. Bare payload bindings are unavailable in Python.',
      },
    },
  } : EXEC_INPUT_SCHEMA
  return {
    description: buildExecDescription(language),
    inputSchema: jsonSchema<ExecInput>(schema as unknown as Parameters<typeof jsonSchema>[0]),
  }
}

function displayReceipt(body: string | undefined) {
  if (typeof body !== 'string') return {}
  if (body.length <= MAX_NESTED_DISPLAY_BODY_CHARS) return { body }
  return {
    body: `${body.slice(0, MAX_NESTED_DISPLAY_BODY_CHARS)}\n\n[Display truncated; read the file in smaller ranges to view more.]`,
    body_omitted: true,
    body_bytes: Buffer.byteLength(body, 'utf8'),
  }
}

export function buildExecDescription(language: AiToolLanguage = 'javascript') {
  const authority = 'The host enforces current workspace and mode permissions. Sandbox restricts paths; Full Access may broaden authorized paths. Neither mode grants ambient host authority to the exec program.'
  const listing = getApiInstructions('available.list')
  const discovery = getApiInstructions('available.search')
  const getContract = getApiInstructions('available.get')
  return [
    getExecInstructions(language),
    'The tools module exists inside TideCode exec. Use it to create and verify the requested files; generated programs should depend on TideCode only when the user requests that integration.',
    authority,
    'Use tools.available.list({}) to discover unknown native and connected MCP capabilities. For a known native API, retrieve its exact contract directly. Namespaces are discovery categories, not callable prefixes or import names: native_files tools use names like tools.list. Discover MCP capabilities before retrieving their contracts. Unfiltered search remains MCP-focused.',
    `Discovery: await ${formatToolCall('tools.available.list', { namespace: 'native_files', page: 1 }, language)} returns Markdown names.`,
    `Search: await ${formatToolCall('tools.available.search', { query: 'capability', namespace: 'native_files', limit: 10, offset: 0 }, language)} returns Markdown names and continuation.`,
    `Contract: await ${formatToolCall('tools.available.get', { name: 'tools.read' }, language)} returns full Markdown instructions and the argument contract.`,
    listing,
    discovery,
    getContract,
    'Before executing an API, retrieve its exact contract using tools.available.get. MCP names must be discovered through available.list or available.search first. Retrieved contracts are remembered for the lifetime of this chat runtime.',
  ].join('\n\n')
}

export function createExecToolSchema(language: AiToolLanguage = 'javascript') {
  return tool(createExecToolDefinition(language))
}

export function createExecTool(
  executor: CodeModeExecutor,
) {
  return tool({
    ...createExecToolDefinition(executor.language),
    execute: async (input, executionOptions): Promise<AgentToolExecutionResult> => {
      const code = input.code
      if (typeof code !== 'string' || code.trim().length === 0) {
        return { status: 'error', summary: 'exec requires a nonempty code program.', body: 'Supply code as a string.' }
      }
      if (input.payloads !== undefined) {
        if (input.payloads === null || typeof input.payloads !== 'object' || Array.isArray(input.payloads)) {
          return { status: 'error', summary: 'Invalid exec payloads.', body: 'payloads must be an object of string values.' }
        }
        const names = Object.keys(input.payloads)
        if (names.length > 64 || names.some((name) => name.length < 1 || name.length > 128)) {
          return { status: 'error', summary: 'Invalid exec payload names.', body: 'Provide at most 64 payloads, with each key between 1 and 128 characters.' }
        }
        if (names.some((name) => typeof input.payloads?.[name] !== 'string')) {
          return { status: 'error', summary: 'Invalid exec payload values.', body: 'Every payload value must be a string.' }
        }
      }
      const payloads: Record<string, string> = Object.assign(Object.create(null), input.payloads)
      const recoveries: string[] = []
      for (const [name, value] of Object.entries(input)) {
        if (name === 'code' || name === 'payloads') {
          continue
        }
        if (typeof value !== 'string') {
          return { status: 'error', summary: 'Invalid exec payload value.', body: `Unexpected field "${name}" must be a string payload.` }
        }
        if (Object.hasOwn(payloads, name) && payloads[name] !== value) {
          return { status: 'error', summary: 'Conflicting exec payloads.', body: `Payload "${name}" has different values at the top level and inside payloads. No code was executed.` }
        }
        payloads[name] = value
        recoveries.push(`Recovered exec input: included top-level "${name}" in payloads.`)
      }
      const result = await executor.run(code, {
        abortSignal: executionOptions.abortSignal,
        payloads,
      })
      const output = result.status !== 'success'
        ? ''
        : result.output === undefined
          ? formatImplicitCodeModeToolResults(result.toolCalls)
          : formatExplicitCodeModeOutput(result.output)
      recoveries.push(...(result.recoveries ?? []))
      const body = [result.status === 'error' ? result.error ?? result.summary : result.summary, ...recoveries, output]
        .filter(Boolean).join('\n\n')
      return {
        body,
        status: result.status === 'success' ? 'success' : 'error',
        summary: result.summary,
        subject: { kind: 'code_mode', path: 'local' },
        semantics: {
          execution_id: result.executionId,
          engine: result.engine ?? 'v8',
          operation: 'exec',
          output_limited: result.outputTruncated ?? false,
          ...(recoveries.length ? { input_recoveries: recoveries } : {}),
          ...(result.diagnostic ? { diagnostic: result.diagnostic } : {}),
          tool_call_count: result.toolCalls.length,
          tool_calls: result.toolCalls.map((call) => ({
            arguments: call.arguments,
            ...displayReceipt(call.body),
            duration_ms: call.durationMs,
            name: call.name,
            ...(call.resultPresentation ? { result_presentation: call.resultPresentation } : {}),
            ...(call.semantics ? { semantics: call.semantics } : {}),
            status: call.status,
            ...(call.subject ? { subject: call.subject } : {}),
            summary: call.summary,
          })),
        },
      }
    },
  })
}
