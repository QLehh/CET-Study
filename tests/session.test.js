const test = require('node:test')
const assert = require('node:assert/strict')
const { setup, page, event } = require('./helpers')
const store = require('../frontend/utils/noteStore')

function open(t, options = {}) {
  const review = page('review', options)
  t.after(() => review.onUnload())
  return review
}
const rating = review => event({ id: 'remembered', token: review.data.token })

test('T06/T07 混合轮次必须先核对，旧按钮不能结算下一条，离开后恢复回答', t => {
  setup()
  const first = open(t)
  assert.equal(first.data.count, 6)
  first.start(event({}))
  const click = rating(first)
  first.rate(click)
  assert.equal(store.getEvents().length, 0)
  first.reveal()
  first.rate(click)
  first.reveal()
  first.rate(click)
  assert.equal(store.getEvents().length, 1)
  first.typeAnswer(event({}, '当时的回答'))
  first.onUnload()
  const second = open(t)
  assert.equal(second.data.resumeCount, 5)
  second.resume()
  assert.equal(second.data.answer, '当时的回答')
  assert.equal(second.data.position, 2)
  for (let i = 0; i < 5; i++) {
    second.reveal()
    second.rate(rating(second))
  }
  assert.equal(second.data.stage, 'summary')
  assert.equal(second.data.remembered, 6)
  assert.equal(open(t).data.count, 0)
})

test('T07 加练写入异常保留自评机会，重试不修改正式等级和日期', t => {
  setup()
  const note = store.addNote({ title: '甲', summary: '乙', categoryId: 'writing', source: '' })
  const review = open(t, { id: note.id })
  assert.ok(review.data.practice)
  review.reveal()
  const write = wx.setStorageSync
  wx.setStorageSync = () => { throw new Error('模拟容量不足') }
  review.rate(rating(review))
  assert.ok(review.data.error)
  assert.equal(review.data.stage, 'card')
  wx.setStorageSync = write
  review.rate(rating(review))
  assert.equal(review.data.done, 1)
  assert.equal(store.getNotes()[0].dueDate, note.dueDate)
  assert.equal(store.getNotes()[0].level, 1)
})

test('T07 全部跳过可再试，返回时忽略已删卡，空库不崩溃', t => {
  const { storage } = setup()
  const review = open(t)
  review.start(event({ id: 'mistake' }))
  review.skip()
  assert.equal(review.data.stage, 'paused')
  review.retrySkipped()
  review.onHide()
  store.deleteNote(review.data.current.id)
  review.onShow()
  assert.equal(review.data.stage, 'summary')
  assert.equal(review.data.done, 0)
  assert.equal(store.getEvents().length, 0)
  storage.set('shiying.cet6.notes.v1', [])
  assert.equal(open(t).data.count, 0)
})
