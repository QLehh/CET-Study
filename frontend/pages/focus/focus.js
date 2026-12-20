const { planProgress } = require('../../utils/plan')
const { getTasks, saveTask, elapsed } = require('../../utils/focus')
const { day } = require('../../utils/review')

const drills = {
  listening: ['听力', '精听一段新对话', '先听一遍，判断说话者的态度。重听时，记下转折前后的关键词。'],
  reading: ['阅读', '限时做一篇仔细阅读', '用题干关键词定位原文，圈出支持答案的证据句。'],
  writing: ['写译', '翻译两句短文', '先找主语和谓语，再补充修饰成分。最后检查时态和搭配。']
}
const MINUTE = 60000

function clock(ms) {
  const seconds = Math.ceil(ms / 1000)
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
}

Page({
  data: { running: false, error: '', loadError: '', confirming: false },

  onLoad(options) {
    const { section, next } = options
    const minutes = Number(options.minutes)
    if (!Array.isArray(drills[section]) || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
      this.setData({ loadError: '任务参数无效，请返回计划重新选择' })
      return
    }
    this.options = options
    this.setData({ drill: drills[section], next: Array.isArray(drills[next]) ? drills[next][1] : '' })
    this.loadTask()
  },

  loadTask() {
    try {
      const { section, minutes } = this.options
      const date = day()
      const { saved, tasks } = planProgress(date)
      if (saved) {
        const list = saved.sections.filter(row => row.practiceMinutes)
        const current = list.find(row => row.id === section)
        const next = list.find(row => row.id !== section && !tasks.some(t => t.section === row.id && t.done))
        if (current) this.setData({ ai: saved.source === 'ai', instruction: current.exercise || '',
          position: list.indexOf(current) + 1, count: list.length, budget: saved.minutes,
          next: next ? drills[next.id][0] + ' · ' + next.practiceMinutes + ' 分钟' : '' })
      }
      this.task = getTasks().find(t => t.date === date && t.section === section) || {
        date, section, minutes: Number(minutes), done: false, segments: [], targetMs: minutes * MINUTE
      }
      if (this.task.targetMs == null) this.task.targetMs = this.task.done ? 0 : this.task.minutes * MINUTE
      this.setData({ loadError: '', minutes: this.task.minutes, date, retryable: false })
      this.renderTime()
    } catch (err) {
      this.setData({ loadError: '无法读取专注记录', retryable: true })
    }
  },

  renderTime(active = 0) {
    const spent = elapsed(this.task) + active
    const left = Math.max(0, this.task.targetMs - spent)
    this.setData({
      remaining: clock(left), studied: clock(Math.floor(spent / 1000) * 1000), expired: !left,
      percent: this.task.targetMs ? Math.round(left / this.task.targetMs * 100) : 0,
      finished: this.task.done && !this.task.targetMs, started: spent > (this.task.roundStartMs || 0)
    })
  },

  // 写入失败时保留待保存的完整快照，重试不追加第二段。
  persist() {
    try {
      saveTask(this.task)
      this.setData({ error: '' })
      this.renderTime()
      return true
    } catch (err) {
      this.setData({ error: '进度保存失败，请检查本机存储后重试' })
      return false
    }
  },

  start() {
    if (this.data.running || this.data.confirming || this.data.error || !this.task) return
    const task = this.task
    const spent = elapsed(task)
    // 已完成的任务再练一次仍然只有一个完成标记，归零续练只加 5 分钟。
    if (this.data.finished) {
      task.roundStartMs = spent
      task.targetMs = spent + task.minutes * MINUTE
    } else if (this.data.expired) task.targetMs = spent + 5 * MINUTE
    if (!this.persist()) return
    this.startedAt = Date.now()
    this.deadline = this.startedAt + task.targetMs - spent
    this.setData({ running: true })
    this.timer = setInterval(() => this.tick(), 1000)
  },

  tick() {
    if (!this.data.running) return
    const now = Date.now()
    if (now >= this.deadline) this.pause()
    else this.renderTime(Math.max(0, now - this.startedAt))
  },

  pause() {
    if (!this.data.running) return !this.data.error
    clearInterval(this.timer)
    this.setData({ running: false })
    // 以真实起止时间结算。定时器回调迟到、跨午夜或重复触发 onHide 都不会补记时长。
    const end = Math.min(Date.now(), this.deadline)
    if (end > this.startedAt) this.task.segments.push({ start: this.startedAt, end })
    return this.persist()
  },

  onHide() { this.pause() },
  onUnload() { this.pause() },

  note() {
    if (!this.pause()) return
    const { section, date } = this.task
    const category = section === 'reading' ? 'mistake' : section
    wx.navigateTo({ url: '/pages/note-edit/note-edit?section=' + section +
      '&categoryId=' + category + '&taskDate=' + date })
  },

  finish() {
    if (this.data.finished || this.data.confirming || !this.pause()) return
    if (!this.data.started) return wx.showToast({ title: '请先开始练习', icon: 'none' })
    if (this.data.expired) return this.complete()
    this.setData({ confirming: true })
    wx.showModal({
      title: '提前完成？',
      content: '实际已学 ' + this.data.studied + '，确认完成这项练习？',
      success: res => { if (res.confirm) this.complete() },
      complete: () => this.setData({ confirming: false })
    })
  },

  complete() {
    this.task.done = true
    this.task.targetMs = 0
    this.persist()
  },

  exit() {
    if (!this.pause()) return
    if (!this.data.started || this.data.finished) return this.back()
    wx.showModal({
      title: '退出专注练习',
      content: '稍后继续可保留剩余时间。结束本次会重置倒计时，已学时长保留，任务完成状态不变。',
      cancelText: '稍后继续', confirmText: '结束本次',
      success: res => {
        if (res.confirm) {
          this.task.roundStartMs = elapsed(this.task)
          this.task.targetMs = this.task.done ? 0 : this.task.roundStartMs + this.task.minutes * MINUTE
          if (!this.persist()) return
        }
        this.back()
      }
    })
  },

  back() {
    if (this.pause()) wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/plan/plan' }) })
  }
})
