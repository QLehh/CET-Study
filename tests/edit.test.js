const test = require('node:test')
const assert = require('node:assert/strict')
const { setup, page, event } = require('./helpers')
const store = require('../frontend/utils/noteStore')
const key = 'shiying.cet6.notes.v1'
const fields = {
  categoryId: 'vocabulary', title: 'account for', summary: '占比', source: '阅读材料'
}

function mockDialog(confirm) {
  wx.showModal = ({ success, complete }) => {
    const result = { confirm, cancel: !confirm }
    success(result)
    complete?.(result)
  }
}

test('T04/T05 回填后修改分类和正文，保留原 ID、时间、复习进度和列表条件', () => {
  const { storage, routes } = setup()
  const original = {
    ...fields, id: 42, createdAt: 1700000000000, level: 3, reviewCount: 2,
    history: [{ rating: 'remembered' }]
  }
  storage.set(key, [original])
  const list = page('library')
  list.onCategoryTap(event({ id: 'vocabulary' }))
  list.onSearchInput(event({}, 'ACCOUNT'))
  assert.equal(list.data.filteredNotes.length, 1)
  const detail = page('note-detail', { id: '42' })
  const editor = page('note-edit', { id: '42' })
  for (const field of Object.keys(fields)) assert.equal(editor.data[field], fields[field])
  editor.onInput(event({ field: 'summary' }, '  占比或解释  '))
  editor.chooseType(event({ id: 'translation' }))
  editor.saveNote()
  editor.saveNote()
  assert.deepEqual(routes, ['back'])
  detail.onShow()
  const note = detail.data.note
  assert.equal(note.categoryId, 'translation')
  assert.equal(note.summary, '占比或解释')
  for (const field of ['title', 'source', 'id', 'createdAt', 'level', 'reviewCount', 'history']) {
    assert.deepEqual(note[field], original[field])
  }
  list.onShow()
  assert.equal(list.data.keyword, 'ACCOUNT')
  assert.equal(list.data.activeCategory, 'vocabulary')
  assert.equal(list.data.filteredNotes.length, 0)
  assert.equal(list.data.categories.find(item => item.id === 'translation').count, 1)
  assert.equal(list.data.categories.find(item => item.id === 'vocabulary').count, 0)
  assert.equal(page('library').data.notes.length, 1)
  assert.equal(page('note-detail', { id: '42' }).data.note.summary, '占比或解释')
})

test('T04/T05 删除取消无变化，确认后保留筛选，删空再读不回灌', () => {
  const { storage, routes } = setup()
  storage.set(key, [])
  const { id } = store.addNote(fields)
  const list = page('library')
  list.onCategoryTap(event({ id: 'vocabulary' }))
  list.onSearchInput(event({}, 'account'))
  const detail = page('note-detail', { id })
  mockDialog(false)
  detail.deleteNote()
  assert.equal(store.getNotes().length, 1)
  assert.deepEqual(routes, [])
  mockDialog(true)
  detail.deleteNote()
  assert.deepEqual(routes, ['back'])
  list.onShow()
  assert.equal(list.data.keyword, 'account')
  assert.equal(list.data.activeCategory, 'vocabulary')
  assert.equal(list.data.filteredNotes.length, 0)
  assert.equal(list.data.categories.find(item => item.id === 'vocabulary').count, 0)
  const reopened = page('library')
  assert.deepEqual(reopened.data.notes, [])
  list.onHide()
  reopened.onHide()
  assert.equal(page('note-detail', { id }).data.note, null)
})

test('T04 写入失败不返回或丢失输入，恢复后可重试编辑和删除', t => {
  const { storage, routes } = setup()
  storage.set(key, [])
  const { id } = store.addNote(fields)
  const editor = page('note-edit', { id })
  editor.onInput(event({ field: 'title' }, '修改后'))
  const write = wx.setStorageSync
  const fail = () => { throw new Error('模拟存储空间不足') }
  t.mock.method(console, 'error', () => {})
  wx.setStorageSync = fail
  editor.saveNote()
  assert.equal(editor.data.title, '修改后')
  assert.ok(editor.data.error)
  assert.equal(store.getNotes()[0].title, fields.title)
  assert.deepEqual(routes, [])
  wx.setStorageSync = write
  editor.saveNote()
  assert.equal(store.getNotes()[0].title, '修改后')
  const detail = page('note-detail', { id })
  mockDialog(true)
  wx.setStorageSync = fail
  detail.deleteNote()
  assert.equal(store.getNotes().length, 1)
  assert.deepEqual(routes, ['back'])
  wx.setStorageSync = write
  detail.deleteNote()
  assert.deepEqual(store.getNotes(), [])
  assert.deepEqual(routes, ['back', 'back'])
})

test('T04 编辑期间记录已删除，提交不把修改当成新增', t => {
  const { storage, routes } = setup()
  storage.set(key, [])
  const { id } = store.addNote(fields)
  const editor = page('note-edit', { id })
  store.deleteNote(id)
  t.mock.method(console, 'error', () => {})
  editor.saveNote()
  assert.deepEqual(routes, [])
  assert.throws(() => store.updateNote(id, fields))
  assert.throws(() => store.deleteNote(id))
  assert.deepEqual(store.getNotes(), [])
})

test('T04 撤销恢复原笔记，五秒后不可撤销', t => {
  const { storage } = setup()
  storage.set(key, [])
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const original = store.addNote(fields)
  store.deleteNote(original.id)
  store.restoreNote()
  assert.deepEqual(store.getNotes()[0], original)
  store.deleteNote(original.id)
  t.mock.timers.tick(5001)
  assert.throws(store.restoreNote)
  assert.deepEqual(store.getNotes(), [])
})
