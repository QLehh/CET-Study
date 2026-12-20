const test = require('node:test')
const assert = require('node:assert/strict')
const { setup, page } = require('./helpers')
const { getTasks, elapsed } = require('../frontend/utils/focus')
const { key, switchExam } = require('../frontend/utils/exam')

function open(t, options = { section: 'reading', minutes: '10' }) {
  const view = page('focus', options)
  t.after(() => view.onUnload())
  return view
}

test('T11 学 7 分钟、暂停记笔记 3 分钟、继续 3 分钟，归零和重复退出均不多记', t => {
  const { routes } = setup()
  let now = Date.parse('2026-12-04T01:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const timer = open(t)
  timer.start()
  timer.start()
  now += 7 * 60000
  timer.note()
  assert.match(routes[0], /note-edit.*section=reading/)
  timer.onHide()
  now += 3 * 60000
  assert.equal(timer.data.remaining, '03:00')
  const resumed = open(t)
  assert.equal(resumed.data.running, false)
  resumed.start()
  now += 3 * 60000 + 5000
  resumed.tick()
  assert.equal(resumed.data.remaining, '00:00')
  assert.equal(getTasks()[0].done, false)
  resumed.finish()
  resumed.finish()
  resumed.onUnload()
  const [task] = getTasks()
  assert.equal(task.done, true)
  assert.equal(elapsed(task), 600000)
  assert.equal(task.segments.length, 2)
})

test('T11 提前完成可取消，跨日按真实时段保存，重复练习只增加时长', t => {
  setup()
  let now = Date.parse('2026-12-04T15:59:00Z')
  t.mock.method(Date, 'now', () => now)
  const timer = open(t)
  timer.start()
  now += 120000
  let confirm = false
  wx.showModal = options => { options.success({ confirm }); options.complete() }
  timer.finish()
  assert.equal(getTasks()[0].done, false)
  confirm = true
  timer.finish()
  timer.start()
  now += 60000
  timer.onHide()
  timer.onUnload()
  const [task] = getTasks()
  assert.equal(getTasks().length, 1)
  assert.equal(task.date, '2026-12-04')
  assert.equal(task.done, true)
  assert.equal(elapsed(task), 180000)
  assert.equal(task.segments[0].end, Date.parse('2026-12-04T16:01:00Z'))
  assert.equal(open(t).data.started, false)
  switchExam('cet4')
  assert.deepEqual(getTasks(), [])
})

test('T11 归零续练五分钟，写入失败可原样重试，非法路由及损坏存储不覆盖', t => {
  const { storage } = setup()
  let now = Date.parse('2026-12-04T02:00:00Z')
  t.mock.method(Date, 'now', () => now)
  assert.ok(open(t, { section: 'reading', minutes: 0 }).data.loadError)
  assert.ok(open(t, { section: 'unknown', minutes: 5 }).data.loadError)
  const timer = open(t)
  timer.start()
  now += 600000
  timer.tick()
  timer.start()
  assert.equal(timer.data.remaining, '05:00')
  now += 10000
  const write = wx.setStorageSync
  wx.setStorageSync = () => { throw new Error('模拟写入失败') }
  timer.pause()
  assert.ok(timer.data.error)
  wx.setStorageSync = write
  timer.persist()
  assert.equal(elapsed(getTasks()[0]), 610000)
  assert.equal(getTasks()[0].segments.length, 2)
  storage.set(key('focus'), '损坏数据')
  assert.ok(open(t).data.loadError)
  assert.equal(storage.get(key('focus')), '损坏数据')
})

test('T11 主动退出可保留倒计时或结束本次，两者均不补记未学时间', t => {
  setup()
  let now = Date.parse('2026-12-04T00:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const timer = open(t)
  timer.start()
  now += 120000
  wx.showModal = options => options.success({ cancel: true })
  timer.exit()
  const resumed = open(t)
  assert.equal(resumed.data.remaining, '08:00')
  wx.showModal = options => options.success({ confirm: true })
  resumed.exit()
  assert.equal(open(t).data.remaining, '10:00')
  assert.equal(elapsed(getTasks()[0]), 120000)
  assert.equal(getTasks()[0].done, false)
})
