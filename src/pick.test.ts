import { assert, test } from 'orca/testing'
import { activeFile, findLines, mention, pickTerminal } from './pick'
import type { Session } from './state'

const folder = '/Users/me/repo'
const session = (over: Partial<Session>): Session => ({
  worktreeId: `abc::${folder}`,
  activeFileId: null,
  openFiles: [],
  tabs: [],
  ...over
})

test('reads the path from the new and the old active file id', () => {
  const encoded = `editor:abc%3A%3A%2FUsers%2Fme%2Frepo:local:${encodeURIComponent(`${folder}/spec/a b.md`)}`
  assert.deepEqual(activeFile(session({ activeFileId: encoded })), {
    absolute: `${folder}/spec/a b.md`,
    shown: 'spec/a b.md'
  })
  assert.equal(activeFile(session({ activeFileId: `${folder}/go.mod` }))?.shown, 'go.mod')
  assert.equal(activeFile(session({ activeFileId: '/tmp/x.txt' }))?.shown, '/tmp/x.txt')
  assert.equal(activeFile(session({})), null)
})

test('prefers the relative path Orca saved for the open file', () => {
  const s = session({
    activeFileId: '/elsewhere/link.md',
    openFiles: [{ filePath: '/elsewhere/link.md', relativePath: 'docs/link.md' }]
  })
  assert.equal(activeFile(s)?.shown, 'docs/link.md')
})

test('quotes a path with a space', () => {
  assert.equal(mention('spec/roads.md'), '@spec/roads.md ')
  assert.equal(mention('spec/a b.md'), '@"spec/a b.md" ')
})

test('adds the copied lines', () => {
  const text = 'one\ntwo\nthree\nfour\n'
  assert.deepEqual(findLines(text, 'two\nthree'), { first: 2, last: 3 })
  assert.deepEqual(findLines(text, '\ntwo\nthree\n'), { first: 2, last: 3 })
  assert.deepEqual(findLines(text, 'hre'), { first: 3, last: 3 })
  assert.deepEqual(findLines('one\r\ntwo\r\n', 'two'), { first: 2, last: 2 })
  assert.equal(findLines(text, 'five'), null)
  assert.equal(findLines(text, ' \n'), null)
  assert.equal(mention('spec/roads.md', { first: 18, last: 24 }), '@spec/roads.md#L18-24 ')
  assert.equal(mention('spec/roads.md', { first: 18, last: 18 }), '@spec/roads.md#L18 ')
})

test('picks the agent terminal focused last', () => {
  const agents = [
    { terminalId: 't1', title: 'one' },
    { terminalId: null, title: 'chat' },
    { terminalId: 't2', title: 'two' }
  ]
  const tabs = [
    { contentType: 'terminal', label: 'one', lastFocusedAt: 5 },
    { contentType: 'terminal', label: 'two', lastFocusedAt: 9 }
  ]
  assert.equal(pickTerminal(agents, session({ tabs })), 't2')
  assert.equal(pickTerminal(agents, session({})), 't1')
  assert.equal(pickTerminal([{ terminalId: null, title: 'chat' }], session({})), null)
})

test('finds text copied from the rich editor', () => {
  const text = [
    '# Title', //            1
    '', //                   2
    'A long **bold** line', // 3
    'that wraps here.', //   4
    '', //                   5
    '- first `item`', //     6
    '- [second](http://x)', // 7
    '', //                   8
    '| a | b |', //          9
    '|---|---|', //         10
    '| 1 | 2 |' //          11
  ].join('\n')
  assert.deepEqual(findLines(text, 'Title'), { first: 1, last: 1 })
  assert.deepEqual(findLines(text, 'A long bold line that wraps here.'), { first: 3, last: 4 })
  assert.deepEqual(findLines(text, 'bold line that'), { first: 3, last: 4 })
  assert.deepEqual(findLines(text, 'first item\nsecond'), { first: 6, last: 7 })
  assert.deepEqual(findLines(text, '• first item\n• second'), { first: 6, last: 7 })
  assert.deepEqual(findLines(text, '•\nfirst item\n•\nsecond'), { first: 6, last: 7 })
  assert.deepEqual(findLines(text, 'here.\n\u2022\tfirst item\n\u2022\tsecond'), { first: 4, last: 7 })
  assert.deepEqual(findLines(text, 'a\tb\n1\t2'), { first: 9, last: 11 })
  assert.equal(findLines(text, 'not here'), null)
})

test('finds numbered list items that the rich editor gives as one line', () => {
  const text = [
    'Intro.', //                                   1
    '', //                                         2
    '1. **A report is locked.** See 4.', //        3
    '2. **The unlock is $49.** See 5.', //         4
    '1. **The site emails a link.** See 5.3.' //   5
  ].join('\n')
  // The number of the first item is not selected; the later ones sit inside the text.
  const copied = 'A report is locked. See 4.2. The unlock is $49. See 5.3. The site emails a link. See 5.3.'
  assert.deepEqual(findLines(text, copied), { first: 3, last: 5 })
  assert.deepEqual(findLines(text, 'locked. See 4.2. The unlock'), { first: 3, last: 4 })
  assert.equal(findLines(text, '4.2.'), null)
})
