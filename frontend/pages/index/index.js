const { exam, key, switchExam } = require('../../utils/exam')
const { getProfile } = require('../../utils/profile')
const { getNotes, getEvents } = require('../../utils/noteStore')
const { getTasks } = require('../../utils/focus')
const { day, dueNotes, validSession } = require('../../utils/review')
const { calculate } = require('../../utils/stats')
const { todayPlan } = require('../../utils/plan')

function header(today, examDate) {
  const name = exam() === 'cet4' ? '四级' : '六级'
  const date = new Date(today + 'T00:00:00Z')
  const weekday = '日一二三四五六'[date.getUTCDay()]
  const dateText = (date.getUTCMonth() + 1) + '月' + date.getUTCDate() + '日 · 周' + weekday
  const days = (Date.parse(examDate + 'T00:00:00Z') - date.getTime()) / 86400000
  const countdown = !examDate ? '设置考试日' : days < 0 ? '设置下次考试'
    : days === 0 ? '今天是考试日' : '距' + name + ' ' + days + ' 天'
  return { dateText, countdown, examName: name + '备考' }
}

Page({
  data: {
    loading: true, loadError: false, plan: null, planError: false
  },

  onShow() { return this.refresh() },
  onHide() { this.version++ },
  onUnload() { this.version++ },

  async refresh() {
    const version = this.version = (this.version || 0) + 1
    this.setData({ loading: true, loadError: false, plan: null, first: null, planError: false })
    try {
      const today = day()
      const notes = getNotes()
      const stats = calculate(notes, getEvents(), getTasks(), today)
      const session = wx.getStorageSync(key('session'))
      const due = dueNotes(notes, today)
      const resume = validSession(session) &&
        session.queue.some(card => due.some(n => n.scheduleId === card.scheduleId))
      const breakdown = ['听力','生词','其他'].map((name,i) => {
        const count = due.filter(n => (n.categoryId === 'listening' ? 0 : n.categoryId === 'vocabulary' ? 1 : 2) === i).length
        return count ? name + ' ' + count : ''
      }).filter(Boolean).join(' · ')
      const next = notes.filter(n => n.reviewEnabled && n.dueDate > today).map(n => n.dueDate).sort()[0]
      this.setData({
        ...header(today, getProfile().examDate), loading: false, resume: !!resume,
        reviewCount: stats.due, streakDays: stats.streak, total: stats.total,
        todayMinutes: stats.todayMinutes, todayDone: stats.todayDone,
        reviewDetail: stats.due ? breakdown
          : next ? '下次 ' + next.slice(5) : '暂无到期笔记'
      })
    } catch (err) {
      this.setData({ loading: false, loadError: true })
      return
    }

    // 计划服务故障时，本机笔记与复习仍可用。
    try {
      const plan = await todayPlan()
      if (version !== this.version) return
      const pending = plan.rows.filter(row => row.practiceMinutes && !row.practiceDone)
      const first = pending.find(row => row.started) || pending.slice().sort((a, b) => b.weight - a.weight)[0]
      this.setData({
        plan, first: first || null, practiceCount: pending.length,
        practiceDetail: pending.map(row => row.name).join(' · ') || '没有未完成的练习'
      })
    } catch (err) {
      if (version === this.version) this.setData({ planError: true })
    }
  },

  chooseExam() {
    wx.showActionSheet({ itemList: ['英语四级', '英语六级'], success: res => {
      try {
        switchExam(res.tapIndex ? 'cet6' : 'cet4')
        this.refresh()
      } catch (err) { wx.showToast({ title: '切换失败', icon: 'none' }) }
    } })
  },

  openEntry(e) {
    const action = e.currentTarget.dataset.action
    const tabs = { plan: 'plan', stats: 'analysis', library: 'library' }
    const fail = () => wx.showToast({ title: '页面跳转失败', icon: 'none' })
    if (action === 'stats') require('../../utils/routes').activity = true
    if (tabs[action]) {
      const name = tabs[action]
      return wx.switchTab({ url: '/pages/' + name + '/' + name, fail })
    }
    const { first } = this.data
    const routes = {
      profile: '/pages/profile/profile',
      exam: '/pages/profile/profile?tab=goal',
      review: '/pages/review/review' + (this.data.resume ? '?resume=1' : ''),
      manual: '/pages/note-edit/note-edit',
      mistake: '/pages/note-edit/note-edit?categoryId=mistake',
      vocabulary: '/pages/note-edit/note-edit?categoryId=vocabulary'
    }
    if (first) routes.practice = '/pages/focus/focus?section=' + first.id + '&minutes=' + first.practiceMinutes
    if (routes[action]) wx.navigateTo({ url: routes[action], fail })
  }
})
