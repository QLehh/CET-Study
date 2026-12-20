const test = require('node:test')
const assert = require('node:assert/strict')
const { calculate } = require('../frontend/utils/stats')
const { day, addDays } = require('../frontend/utils/review')
const { setup } = require('./helpers')
const store = require('../frontend/utils/noteStore')
const today = '2026-12-04'
const midnight = Date.parse(today + 'T00:00:00+08:00')
const note = { title: '题干', summary: '核对', categoryId: 'mistake', dueDate: today }
const part = (start, end) => ({ start: midnight + start * 60000, end: midnight + end * 60000 })

test('T10 空库显示空分母，最近四周从周一到周日，未来日期禁用', () => {
  const s = calculate([], [], [], today)
  assert.equal(s.mastery, '—')
  assert.equal(s.rate, '暂无到期')
  assert.equal(s.calendar.length, 28)
  assert.equal(s.calendar[0].date, '2026-11-09')
  assert.equal(s.calendar[27].date, '2026-12-06')
  assert.equal(s.calendar.filter(c => c.future).length, 2)
  assert.equal(s.days + s.streak + s.todayMinutes + s.todayDone + s.due, 0)
})

test('T10 近 14 天 40/50，逾期不按天重复，加练和已取消排期不计', () => {
  const notes = Array.from({ length: 10 }, (_, id) => ({ ...note, id, dueDate: '2026-11-21' }))
  notes.push({ ...note, id: 11, dueDate: '2026-11-20' }, { ...note, id: 12, reviewEnabled: false })
  const events = Array.from({ length: 40 }, (_, i) => ({
    scheduleId: 'past' + i, dueDate: '2026-11-21', date: today, mode: 'scheduled'
  }))
  events.push(events[0], { mode: 'practice', date: today },
    { scheduleId: 'late', dueDate: '2026-11-20', date: today, mode: 'scheduled' })
  const s = calculate(notes, events, [], today)
  assert.equal(s.due, 11)
  assert.equal(s.todayDone, 41)
  assert.equal(s.scheduled, 50)
  assert.equal(s.completed, 40)
  assert.equal(s.rate, '80%')
})

test('T10 学 7 分钟停 3 分钟再学 3 分钟，重叠加练只计一次，跨北京时间零点拆日', () => {
  const tasks = [{ section: 'reading', segments: [part(10, 13), part(-2, 7)] }]
  const events = [{ section: 'listening', mode: 'practice', segments: [part(5, 7)] }]
  const s = calculate([], events, tasks, today)
  assert.equal(s.todayMinutes, 10)
  assert.equal(s.todayDone, 0)
  assert.equal(s.streak, 2)
  assert.deepEqual(s.calendar.find(c => c.date === today).sections, [0, 10, 0])
  assert.equal(s.calendar.find(c => c.date === '2026-12-03').minutes, 2)
})

test('T10 分钟按日累计后取整，未满一分钟从昨天起算连续天数，热力分档正确', () => {
  const segments = [0.9, 1, 25, 35, 45].map((m, i) => part(-1440 * i, -1440 * i + m))
  const s = calculate([], [], [{ section: 'writing', segments }], today)
  assert.deepEqual(s.calendar.slice(21, 26).map(c => c.heat), [4, 3, 2, 1, 0])
  assert.equal(s.days, 4)
  assert.equal(s.streak, 4)
  const short = [{ mode: 'practice', section: 'writing', segments: [part(1, 1.5), part(2, 2.5)] }]
  assert.equal(calculate([], short, [], today).todayMinutes, 1)
})

test('T10 仅统计在库笔记，本周一零点纳入，旧示例无创建时间，错因可回查', () => {
  const monday = midnight - 4 * 86400000
  const notes = [
    { ...note, id: 1, level: 4, createdAt: monday, reason: '漏看转折' },
    { ...note, id: 2, level: 5, createdAt: monday - 1, reason: '漏看转折' },
    { ...note, id: 3, level: 2, reason: '旧示例' },
    { ...note, id: 4, reviewEnabled: false, createdAt: midnight, reason: '其他' },
    { ...note, id: 5, deletedAt: midnight + 1, createdAt: midnight }
  ]
  const s = calculate(notes, [], [], today)
  assert.equal(s.total, 4)
  assert.equal(s.weekNew, 2)
  assert.equal(s.mastery, '67%')
  assert.deepEqual(s.reasons.map(g => g.count), [2, 1])
  assert.deepEqual(s.reasons[0].notes.map(n => n.id), [1, 2])
  assert.deepEqual(s.calendar[21].notes, [{ id: 1, title: '题干' }])
})

test('T10 存储联动，正式自评后删除，保留历史用时和已完成排期', () => {
  const { storage } = setup()
  const date = day()
  storage.set('shiying.cet6.notes.v1', [{ ...note, id: 1, dueDate: date, level: 3, source: '自测' }])
  const read = () => calculate(store.getNotes(), store.getEvents(), [], date)
  assert.equal(read().due, 1)
  const start = Date.parse(date + 'T00:00:00+08:00')
  store.submitReview({ noteId: 1, scheduleId: '1:0', mode: 'scheduled', operationId: 'ok',
    rating: 'remembered', segments: [{ start, end: start + 60000 }] }, date)
  assert.equal(read().mastery, '100%')
  assert.equal(store.getNotes()[0].dueDate, addDays(date, 14))
  store.deleteNote(1)
  const s = read()
  assert.equal(s.total + s.due, 0)
  assert.equal(s.todayDone, 1)
  assert.equal(s.todayMinutes, 1)
  assert.equal(s.rate, '100%')
})
