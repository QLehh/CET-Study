const test = require('node:test')
const assert = require('node:assert/strict')
const { setup, page, event } = require('./helpers')
const { key } = require('../frontend/utils/exam')
const { getProfile } = require('../frontend/utils/profile')
const { todayPlan } = require('../frontend/utils/plan')
const { day } = require('../frontend/utils/review')
const { saveTask } = require('../frontend/utils/focus')

test('T01/E04 成绩写入与统计隔离，已保存但回读失败时不允许再次提交', () => {
  const { storage } = setup()
  const view = page('profile', { tab: 'score' })
  storage.set(key('focus'), 'broken')
  view.setData({ name: '第一次', score: ['123', '153', '174'] })
  view.submitScore()
  assert.equal(view.data.mocks.length, 1)
  assert.equal(view.data.error, '')
  storage.delete(key('focus'))
  const write = wx.setStorageSync
  const read = wx.getStorageSync
  const profileKey = key('profile')
  wx.setStorageSync = (name, value) => {
    write(name, value)
    wx.getStorageSync = k => {
      if (k === profileKey) throw new Error('模拟提交后刷新失败')
      return read(k)
    }
  }
  view.setData({ name: '第二次', score: ['120', '100', '130'] })
  view.submitScore()
  assert.match(view.data.error, /已保存/)
  wx.getStorageSync = read
  wx.setStorageSync = write
  view.submitScore()
  assert.equal(getProfile().mocks.length, 2)
  view.reload()
  assert.equal(view.data.mocks.length, 2)
})

test('T01/T11 已经开始学习，当日时长不变，次日采用新预算', async t => {
  setup()
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T12:00:00Z') })
  await todayPlan()
  saveTask({ date: day(), section: 'reading', minutes: 10, done: false, segments: [] })
  const view = page('profile', { tab: 'goal' })
  view.pickMinutes(event({ minutes: 60 }))
  let text = ''
  wx.showModal = o => { text = o.content; o.success({ confirm: true }) }
  view.submitGoal()
  assert.match(text, /明天/)
  assert.equal(getProfile().minutes, 45)
  assert.equal((await todayPlan()).minutes, 45)
  t.mock.timers.tick(86400000)
  assert.equal(getProfile().minutes, 60)
  assert.equal((await todayPlan()).minutes, 60)
})

test('T07 缺损的临时复习队列不阻塞首页和新一轮', async t => {
  const { storage } = setup()
  for (const queue of [[null], [{ id: 1, scheduleId: '1:0' }]]) {
    storage.set(key('session'), { queue })
    const home = page('index')
    await home.refresh()
    assert.equal(home.data.loadError, false)
    assert.equal(home.data.resume, false)
    const view = page('review', { resume: '1' })
    t.after(() => view.onUnload())
    assert.equal(view.data.stage, 'list')
    assert.equal(view.data.loadError, false)
    view.start(event({}))
    assert.equal(view.data.stage, 'card')
    view.onUnload()
  }
})

test('T10 学习不足一分钟可看到秒数，跨板块先汇总再计打卡', t => {
  setup()
  const now = Date.parse('2026-12-20T03:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const task = { date: day(), minutes: 12, done: true }
  saveTask({ ...task, section: 'reading', segments: [{ start: now - 70000, end: now - 52000 }] })
  const view = page('analysis')
  assert.equal(view.data.selected.duration, '18 秒')
  assert.equal(view.data.stats.streak, 0)
  saveTask({ ...task, section: 'listening', segments: [{ start: now - 52000, end: now }] })
  view.onShow()
  assert.equal(view.data.selected.duration, '1 分钟')
  assert.deepEqual(view.data.selected.breakdown, ['52 秒', '18 秒', '0 分'])
  assert.equal(view.data.stats.streak, 1)
})

test('T06/T11 全部示例都能排入时，复习清单和计划按相同板块取整', async () => {
  setup()
  const view = page('review')
  const plan = await todayPlan()
  assert.equal(view.data.count, 6)
  assert.equal(plan.reviewMinutes, 11)
  assert.equal(view.data.minutes, plan.reviewMinutes)
})
