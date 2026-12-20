const test = require('node:test')
const assert = require('node:assert/strict')
const { setup, page, event } = require('./helpers')
const store = require('../frontend/utils/noteStore')
const key = 'shiying.cet6.notes.v1'

test('T02/T03/T05 手动保存一次，列表沿用筛选，详情按两种 ID 回读', () => {
  const { routes } = setup()
  const list = page('library')
  list.onCategoryTap(event({ id: 'vocabulary' }))
  list.onSearchInput(event({}, '  ACCOUNT  '))
  assert.equal(list.data.filteredNotes.length, 1)
  const edit = page('note-edit', { categoryId: 'vocabulary' })
  edit.onInput(event({ field: 'title' }, ' account <&> '))
  edit.onInput(event({ field: 'summary' }, ' 解释\n例句 '))
  edit.saveNote()
  edit.saveNote()
  assert.deepEqual(routes, ['back'])
  list.onShow()
  assert.equal(list.data.filteredNotes.length, 2)
  assert.equal(store.getNotes().length, 7)
  const id = list.data.filteredNotes[0].id
  const record = page('note-detail', { id }).data.note
  assert.equal(record.summary, '解释\n例句')
  assert.equal(record.source, '手动录入')
  assert.equal(record.title, 'account <&>')
  assert.equal(page('note-detail', { id: '2' }).data.note.id, 2)
})

test('E01/E03 标题、正文去空和上限，分类草稿独立', () => {
  setup()
  const edit = page('note-edit')
  for (const [title, summary] of [[' ', '例'], ['例', ' '], ['长'.repeat(81), '例'], ['例', '字'.repeat(5001)]]) {
    edit.setData({ title, summary })
    edit.saveNote()
    assert.ok(edit.data.error)
    assert.equal(store.getNotes().length, 6)
  }
  edit.chooseType(event({ id: 'writing' }))
  assert.equal(edit.data.summary, '')
  edit.chooseType(event({ id: 'mistake' }))
  assert.equal(edit.data.summary.length, 5001)
})

test('T05 已清空不回灌样例，损坏的数据不能被覆盖', () => {
  const { storage } = setup()
  storage.set(key, [])
  assert.deepEqual(store.getNotes(), [])
  storage.set(key, 'broken')
  assert.throws(() => store.addNote({}), /异常/)
  assert.equal(storage.get(key), 'broken')
})
