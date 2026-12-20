const routes = require('../../utils/routes')
const { getNotes, getEvents } = require('../../utils/noteStore')
const { getTasks } = require('../../utils/focus')
const { getProfile, sum, subjects, limits } = require('../../utils/profile')
const { day } = require('../../utils/review')
const { exam } = require('../../utils/exam')
const { calculate } = require('../../utils/stats')

// 不足一分钟时仍能看到有效时长，打卡阈值仍由统计模块判断。
function duration(ms, unit) {
  if (ms > 0 && ms < 1000) return '不足 1 秒'
  if (ms >= 1000 && ms < 60000) return Math.floor(ms / 1000) + ' 秒'
  return Math.floor(ms / 60000) + unit
}

function change(score, last) {
  if (last === undefined) return ''
  const delta = score - last
  return delta ? '较上次 ' + (delta > 0 ? '+' : '') + delta : '与上次持平'
}

function gap(score, target) {
  if (target === null) return ''
  if (score === target) return '已达标'
  return (score > target ? '超目标 ' : '距目标 ') + Math.abs(target - score)
}

// 档案已按考试日期倒序排好，先取最近五场再反转，横轴从旧到新。
function trend({ mocks, target }) {
  const points = mocks.slice(0, 5).map((mock, i) => {
    const previous = mocks[i + 1]
    const total = sum(mock.scores)
    return {
      id: mock.id, name: mock.name, date: mock.date, label: mock.date.slice(5),
      total, height: Math.round(total / 710 * 160),
      change: change(total, previous && sum(previous.scores)), gap: gap(total, target && sum(target)),
      parts: mock.scores.map((score, j) => ({
        name: subjects[j], score, width: Math.round(score / limits[j] * 100),
        change: change(score, previous && previous.scores[j]), gap: gap(score, target && target[j])
      }))
    }
  }).reverse()
  const low = Math.min(...points.map(p => p.total))
  const span = Math.max(1, ...points.map(p => p.total - low))
  for (const point of points) point.y = 24 + Math.round((point.total - low) * 110 / span)
  return points.map((point, i) => {
    const next = points[i+1]
    const slope = next ? (point.y - next.y) / (624 / points.length) : 0
    return { ...point, angle: Math.atan(slope) * 180 / Math.PI }
  })
}

// 完整分组保留在页面实例里，只把当前页的标题和 ID 传给视图。
function paginate(rows, index = 0) {
  const pages = Math.ceil(rows.length / 5)
  const page = Math.max(0, Math.min(index, pages - 1))
  return { page, pages, rows: rows.slice(page * 5, page * 5 + 5) }
}

Page({
  data: {
    tab: 'activity', error: '', subjects, weekdays: ['一', '二', '三', '四', '五', '六', '日']
  },

  onShow() {
    if (routes.score) {
      routes.score = false
      this.setData({ tab: 'score' })
    } else if (routes.activity) {
      routes.activity = false
      this.setData({ tab: 'activity' })
    }
    this.reload()
  },

  reload() {
    try {
      const current = exam()
      const today = day()
      const same = current === this.data.exam && today === this.data.today
      const profile = getProfile()
      const mocks = trend(profile)
      const { calendar, reasons, ...stats } = calculate(getNotes(), getEvents(), getTasks())
      this.calendar = calendar
      this.reasons = reasons
      const selected = same && calendar.find(d => d.date === this.data.selected.date)
      const causePage = same ? this.data.causes.page : 0
      this.setData({
        error: '', exam: current, today, stats, mocks, mock: mocks[mocks.length - 1] || null,
        target: profile.target ? sum(profile.target) : null,
        calendar: calendar.map(({ date, label, heat, future }) => ({ date, label, heat, future })),
        causes: paginate(reasons.map(({ name, count }) => ({ name, count })), causePage)
      })
      this.showDay(selected || calendar.find(d => d.date === today), same ? this.data.daily.page : 0)
      const reason = same && reasons.find(r => r.name === this.data.reason)
      this.showReason(reason, same ? this.data.matches.page : 0)
    } catch (err) {
      this.setData({ error: '学情读取失败，请检查本机存储后重试' })
    }
  },

  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab })
  },

  selectMock(e) {
    this.setData({ mock: this.data.mocks[e.currentTarget.dataset.index] })
  },

  chooseDay(e) {
    const item = this.calendar[e.currentTarget.dataset.index]
    if (item && !item.future) this.showDay(item)
  },

  showDay(item, page) {
    const { date, minutes, sections, reviewed, notes, elapsed, sectionTimes } = item
    const selected = {
      date, minutes, sections, reviewed, count: notes.length, hasTime: elapsed > 0,
      duration: duration(elapsed, ' 分钟'), breakdown: sectionTimes.map(ms => duration(ms, ' 分'))
    }
    this.setData({ selected, daily: paginate(notes, page) })
  },

  openReason(e) {
    const reason = this.reasons.find(r => r.name === e.currentTarget.dataset.name)
    if (!reason) return
    routes.filter = { name: reason.name, ids: reason.notes.map(n => n.id) }
    wx.switchTab({ url: '/pages/library/library' })
  },

  chooseReason(e) {
    const name = e.currentTarget.dataset.name
    this.showReason(name !== this.data.reason && this.reasons.find(r => r.name === name))
  },

  showReason(reason, page) {
    this.setData({ reason: reason ? reason.name : '', matches: paginate(reason ? reason.notes : [], page) })
  },

  turn(e) {
    const { list, step } = e.currentTarget.dataset
    const page = this.data[list].page + Number(step)
    if (list === 'daily') this.showDay(this.calendar.find(d => d.date === this.data.selected.date), page)
    if (list === 'matches') this.showReason(this.reasons.find(r => r.name === this.data.reason), page)
    if (list === 'causes') {
      this.showReason(null)
      this.setData({ causes: paginate(this.reasons.map(({ name, count }) => ({ name, count })), page) })
    }
  },

  detail(e) {
    wx.navigateTo({ url: '/pages/note-detail/note-detail?id=' + e.currentTarget.dataset.id })
  },

  profile(e) {
    wx.navigateTo({ url: '/pages/profile/profile?tab=' + e.currentTarget.dataset.tab })
  },

  plan() { wx.switchTab({ url: '/pages/plan/plan' }) },
  review() { wx.navigateTo({ url: '/pages/review/review' }) }
})
