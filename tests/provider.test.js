import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = await readFile(
  new URL('../api/companion/provider.ts', import.meta.url),
  'utf8'
)

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText

const moduleUrl =
  'data:text/javascript;base64,' +
  Buffer.from(compiled).toString('base64')

const { buildProviderRequest, SOL_SYSTEM_INSTRUCTIONS } =
  await import(moduleUrl)

test('includes Sol system instructions', () => {
  const request = buildProviderRequest({
    message: 'Hello Sol',
    history: [],
    context: [],
  })

  assert.equal(request.messages[0].role, 'system')
  assert.equal(
    request.messages[0].content,
    SOL_SYSTEM_INSTRUCTIONS
  )
})

test('preserves conversation history order', () => {
  const request = buildProviderRequest({
    message: 'Third message',
    history: [
      { role: 'user', content: 'First message' },
      { role: 'assistant', content: 'Second message' },
    ],
    context: [],
  })

  assert.deepEqual(
    request.messages.slice(1).map(item => item.content),
    ['First message', 'Second message', 'Third message']
  )
})

test('places the latest user message last', () => {
  const request = buildProviderRequest({
    message: 'Latest message',
    history: [],
    context: [],
  })

  assert.deepEqual(request.messages.at(-1), {
    role: 'user',
    content: 'Latest message',
  })
})
