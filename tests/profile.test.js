const test = require('node:test')
const assert = require('node:assert/strict')
const { page, event, setup } = require('./helpers')
const { switchExam, key } = require('../frontend/utils/exam')
const { day, addDays } = require('../frontend/utils/review')
const { checkScores, splitTarget, saveGoal, saveMock, getProfile } = require('../frontend/utils/profile')

test('T01/E01/E03 分项上限、零分、空白、小数、超长数字与非法日期', () => {
  setup()
  assert.equal(checkScores([249, 249, 212]).total, 710)
  assert.equal(checkScores(['0', '0', '0']).total, 0)
  for (const value of [' ', '-1', '10.5', '1e2', '0000', '250']) {
    assert.equal(checkScores([value, '100', '0']).total, null)
  }
  const form = page('profile', { tab: 'score' })
  form.setData({ name: '模拟卷', score: ['', '300', '162'] })
  form.submitScore()
  assert.match(form.data.scoreErrors[0], /听力/)
  assert.match(form.data.scoreErrors[1], /阅读/)
  assert.equal(form.data.score[2], '162')
  assert.equal(form.data.scoreTotal, null)
  const date = day()
  const mock = { name: '模拟卷', date, scores: [100, 100, 100] }
  assert.throws(() => saveMock({ ...mock, name: ' ' }))
  assert.throws(() => saveMock({ ...mock, scores: [249, 249, 213] }))
  assert.throws(() => saveMock({ ...mock, date: '2026-02-30' }))
  assert.throws(() => saveMock({ ...mock, date: addDays(date, 1) }))
  assert.throws(() => saveGoal({ target: null, examDate: addDays(date, -1), minutes: 30 }))
  assert.deepEqual(getProfile().mocks, [])
})

test('T01 分配目标总分，检查余量、上限、零权重和全部合法总分', () => {
  assert.deepEqual(splitTarget(1, [1, 1, 1]), [1, 0, 0])
  assert.deepEqual(splitTarget(710, [100, 0, 0]), [249, 249, 212])
  assert.throws(() => splitTarget(0))
  assert.throws(() => splitTarget(711))
  for (let total = 1; total <= 710; total++) {
    for (const weights of [null, [0, 0, 0], [1, 249, 0], [165, 176, 179]]) {
      assert.equal(checkScores(splitTarget(total, weights)).total, total)
    }
  }
})

test('T01/T05 保存目标跳计划，明天起切换预算，四级六级隔离', t => {
  const { routes } = setup()
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-04T15:59:59Z') })
  const form = page('profile', { tab: 'goal' })
  form.setData({ totalInput: '520' })
  form.splitTotal()
  assert.equal(form.data.goalTotal, 520)
  form.pickMinutes(event({ minutes: 60 }))
  wx.showModal = options => options.success({ confirm: false, cancel: true })
  form.submitGoal()
  assert.deepEqual(routes, ['/pages/plan/plan'])
  assert.equal(getProfile().minutes, 45)
  t.mock.timers.tick(1000)
  assert.equal(getProfile().minutes, 60)
  switchExam('cet4')
  assert.deepEqual(getProfile(), { minutes: 45, examDate: '', target: null, mocks: [] })
  switchExam('cet6')
  assert.equal(page('profile').data.targetTotal, 520)
})

test('T01/E04 补录旧卷、同名更新或另记、按 ID 修改和确认删除', () => {
  setup()
  const form = page('profile', { tab: 'score' })
  function add(scores, date = day()) {
    form.setData({ name: '真题一', score: scores.map(String), mockDate: date })
    form.submitScore()
  }
  add([100, 150, 200])
  const id = getProfile().mocks[0].id
  add([1, 2, 3], addDays(day(), -5))
  assert.equal(getProfile().mocks[0].id, id)
  wx.showActionSheet = options => options.success({ tapIndex: 0 })
  add([138, 162, 162])
  assert.equal(form.data.mocks[0].total, 462)
  assert.equal(form.data.mocks.length, 2)
  wx.showActionSheet = options => options.success({ tapIndex: 1 })
  add([125, 166, 166])
  assert.equal(form.data.mocks.length, 3)
  wx.pageScrollTo = () => {}
  form.resetMock(event({ id }))
  form.inputScore(event({ index: 0 }, '139'))
  form.submitScore()
  assert.equal(getProfile().mocks.find(item => item.id === id).scores[0], 139)
  for (const confirm of [false, true]) {
    wx.showModal = options => options.success({ confirm })
    form.removeMock(event({ id }))
    assert.equal(getProfile().mocks.length, confirm ? 2 : 3)
  }
})

test('T05 损坏的本机档案不会被覆盖，写入失败可重试', () => {
  const { storage } = setup()
  const form = page('profile', { tab: 'score' })
  form.setData({ name: '试卷', score: ['0', '0', '0'] })
  storage.set(key('profile'), 'invalid')
  form.submitScore()
  assert.ok(form.data.error)
  assert.equal(storage.get(key('profile')), 'invalid')
  storage.delete(key('profile'))
  form.submitScore()
  assert.equal(getProfile().mocks.length, 1)
})
