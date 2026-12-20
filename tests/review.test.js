const test = require('node:test')
const assert = require('node:assert/strict')
const { setup } = require('./helpers')
const { day, addDays, normalize, dueNotes, mixQueue, nextReview } = require('../frontend/utils/review')
const store = require('../frontend/utils/noteStore')

const key = 'shiying.cet6.notes.v1'
const today = '2026-12-04'
const fields = { categoryId: 'vocabulary', title: 'account for', summary: '占比', source: '阅读' }
const legacy = { ...fields, id: 42, level: 2 }

// 固定排期和自评日，测试不会随电脑日期改变。
function prepare() {
  const { storage } = setup()
  const note = normalize(legacy, today)
  storage.set(key, [note])
  const request = {
    noteId: note.id, scheduleId: note.scheduleId, operationId: 'op1',
    mode: 'scheduled', rating: 'remembered'
  }
  return { note, request }
}

test('T06 北京时间零点、跨年和闰日按自然日处理', () => {
  assert.equal(day(Date.parse('2026-12-31T15:59:59.999Z')), '2026-12-31')
  assert.equal(day(Date.parse('2026-12-31T16:00:00Z')), '2027-01-01')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2028-02-28', 1), '2028-02-29')
})

test('T06 旧笔记补排期，新笔记从 L1 开始、次日到期', () => {
  const sample = normalize(legacy, today)
  assert.equal(sample.dueDate, today)
  assert.equal(sample.level, 2)
  assert.ok(sample.scheduleId)
  assert.deepEqual(sample.events, [])
  const createdAt = Date.parse('2026-12-03T16:00:00Z')
  assert.equal(normalize({ ...legacy, createdAt }, today).dueDate, '2026-12-05')
  const { storage } = setup()
  storage.set(key, [])
  store.addNote(fields)
  const [note] = store.getNotes()
  assert.equal(note.level, 1)
  assert.equal(note.dueDate, addDays(day(note.createdAt), 1))
  assert.equal(dueNotes([note], day(note.createdAt)).length, 0)
  assert.equal(dueNotes([note], note.dueDate).length, 1)
})

test('T06 排除暂停和未来排期，同类按逾期、遗忘和 ID 排序', () => {
  const notes = [
    { id: 3, dueDate: today, forgotCount: 1 },
    { id: 4, dueDate: today, forgotCount: 2 },
    { id: 5, dueDate: '2026-12-03', forgotCount: 0 },
    { id: 2, dueDate: today, forgotCount: 1 },
    { id: 6, dueDate: '2026-12-01', reviewEnabled: false },
    { id: 1, dueDate: '2026-12-05' }
  ].map(item => normalize({ ...legacy, ...item }, today))
  assert.deepEqual(dueNotes(notes, today).map(item => item.id), [5, 4, 2, 3])
  assert.deepEqual(dueNotes([], today), [])
})

test('T07 三档使用更新后的等级间隔，L1 和 L5 不越界', () => {
  const expected = [
    ['forgot', 1, '2026-12-05'], ['fuzzy', 2, '2026-12-07'], ['remembered', 3, '2026-12-11']
  ]
  for (const [rating, level, dueDate] of expected) {
    assert.deepEqual(nextReview(2, rating, today), { level, dueDate })
  }
  assert.equal(nextReview(1, 'forgot', today).level, 1)
  assert.equal(nextReview(3, 'remembered', today).dueDate, '2026-12-18')
  assert.deepEqual(nextReview(5, 'remembered', today), { level: 5, dueDate: '2027-01-03' })
})

test('T06 混合复习仅在相同优先级内轮换，不纳入缺内容或已结算的卡', () => {
  const sorted = dueNotes([
    { ...legacy, id: 1 }, { ...legacy, id: 2 },
    { ...legacy, id: 3, categoryId: 'writing' },
    { ...legacy, id: 4, categoryId: 'translation', dueDate: '2026-12-03' },
    { ...legacy, id: 5, summary: ' ' },
    { ...legacy, id: 6, scheduleId: 's', events: [{ scheduleId: 's', mode: 'scheduled' }] }
  ], today)
  assert.deepEqual(mixQueue(sorted).map(note => note.id), [4, 1, 3, 2])
})

test('T07/E04 逾期从自评日重排，重试同一排期不重复结算', () => {
  const { request } = prepare()
  const actual = '2026-12-06'
  const first = store.submitReview(request, actual)
  const retry = store.submitReview({ ...request, operationId: 'op2' }, actual)
  assert.deepEqual(retry, first)
  const [note] = store.getNotes()
  assert.equal(note.level, 3)
  assert.equal(note.dueDate, '2026-12-13')
  assert.notEqual(note.scheduleId, request.scheduleId)
  assert.equal(note.reviewCount, 1)
  assert.equal(note.forgotCount, 0)
  assert.equal(note.events.length, 1)
  assert.deepEqual(dueNotes([note], actual), [])
})

test('T07/E04 加练仅记一次事件，同一张卡仍可正式自评', () => {
  const { request, note } = prepare()
  const practice = { ...request, mode: 'practice', rating: 'forgot' }
  const first = store.submitReview(practice, today)
  assert.deepEqual(store.submitReview(practice, today), first)
  const [after] = store.getNotes()
  assert.equal(after.events.length, 1)
  for (const field of ['scheduleId', 'level', 'dueDate', 'reviewCount', 'forgotCount']) {
    assert.equal(after[field], note[field])
  }
  store.submitReview({ ...request, operationId: 'op2', rating: 'forgot' }, today)
  const [result] = store.getNotes()
  assert.equal(result.level, 1)
  assert.equal(result.forgotCount, 1)
  assert.equal(result.reviewCount, 1)
  assert.equal(result.events.length, 2)
})

test('T07 非法自评、提前结算和写入失败均不消耗排期，重试能成功', () => {
  const { request } = prepare()
  const before = store.getNotes()
  assert.throws(() => store.submitReview({ ...request, rating: 'invalid' }, today))
  assert.throws(() => store.submitReview(request, '2026-12-03'))
  const write = wx.setStorageSync
  wx.setStorageSync = () => { throw new Error('模拟写入失败') }
  assert.throws(() => store.submitReview(request, today))
  wx.setStorageSync = write
  assert.deepEqual(store.getNotes(), before)
  store.submitReview(request, today)
  assert.equal(store.getNotes()[0].events.length, 1)
})

test('T04/T07 暂停、恢复、删除与撤销均不重复或丢失历史事件', () => {
  const { request } = prepare()
  store.setReviewEnabled(request.noteId, false)
  assert.throws(() => store.submitReview(request, today))
  store.setReviewEnabled(request.noteId, true)
  store.submitReview(request, today)
  const before = store.getEvents()
  assert.equal(before.length, 1)
  store.deleteNote(request.noteId)
  assert.deepEqual(store.getNotes(), [])
  assert.deepEqual(store.getEvents(), before)
  store.restoreNote()
  assert.deepEqual(store.getEvents(), before)
  assert.equal(store.getNotes()[0].reviewCount, 1)
})
