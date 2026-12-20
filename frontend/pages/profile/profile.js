const { exam, switchExam } = require('../../utils/exam')
const { day } = require('../../utils/review')
const { planProgress, scorePreview, applyScore } = require('../../utils/plan')
const { getTasks } = require('../../utils/focus')
const { calculate } = require('../../utils/stats')
const { getNotes, getEvents } = require('../../utils/noteStore')
const { subjects, limits, durations, sum, checkScores, splitTarget, getProfile,
  saveGoal, saveMock, deleteMock } = require('../../utils/profile')

const empty = () => ['', '', '']
const tabs = { overview: '我的', goal: '备考目标', score: '模考记录' }

function compare(total, previous, target) {
  if (total === null) return ''
  const changes = []
  if (previous) {
    const change = total - previous.total
    changes.push(change ? '较上次 ' + (change > 0 ? '+' : '') + change + ' 分' : '与上次持平')
  }
  if (target) {
    const gap = total - sum(target)
    changes.push(gap === 0 ? '达到目标' : (gap > 0 ? '超过目标 ' : '距目标还差 ') + Math.abs(gap) + ' 分')
  }
  return changes.join(' · ')
}

Page({
  data: {
    subjects, limits, durations, tabs, tab: 'overview',
    today: '', exam: '', profile: null, error: '', busy: false
  },

  onLoad(options) {
    if (options.tab === 'history') this.setData({ tab: 'score', history: true })
    if (tabs[options.tab]) this.setData({ tab: options.tab })
    this.reload()
  },

  onShow() {
    this.setData({ today: day() })
  },

  reload() {
    try {
      const profile = getProfile()
      const stats = calculate(getNotes(), getEvents(), getTasks())
      const mocks = profile.mocks.map(item => ({ ...item, total: sum(item.scores) }))
      const goal = profile.target ? profile.target.map(String) : empty()
      const targetTotal = checkScores(goal).total
      const today = day()
      this.setData({
        canAdjust: !planProgress().locked, syncPlan: false,
        profile, mocks, today, exam: exam(), noteCount: stats.total, studyDays: stats.days, streak: stats.streak,
        targetTotal, goal, goalTotal: targetTotal,
        minutes: profile.nextMinutes || profile.minutes, date: profile.examDate,
        goalErrors: [], totalInput: '', error: '', busy: false, dirty: false
      })
      this.resetMock()
    } catch (err) {
      this.setData({ profile: null, busy: false, error: '读取本机数据失败，请重试' })
    }
  },

  chooseTab(e) {
    this.setData({ tab: e.currentTarget.dataset.id, history: false, error: '' })
  },

  chooseExam(e) {
    const value = e.currentTarget.dataset.id
    if (this.data.busy || value === this.data.exam) return
    const change = () => {
      try {
        switchExam(value)
        this.reload()
      } catch (err) { this.setData({ error: '切换失败，请重试' }) }
    }
    if (!this.data.dirty) return change()
    wx.showModal({ title: '切换考试？', content: '未保存的输入会丢失，两类考试的资料分别保留。',
      confirmText: '确认切换', success: res => { if (res.confirm) change() } })
  },

  history() { this.setData({ history: !this.data.history }) },

  go(e) {
    const id = e.currentTarget.dataset.id
    if (id === 'analysis') require('../../utils/routes').activity = true
    wx.switchTab({ url: '/pages/' + id + '/' + id })
  },

  input(e) {
    const { field } = e.currentTarget.dataset
    this.setData({ [field]: e.detail.value, dirty: true, error: '' })
    if (field === 'mockDate') this.updateScores(this.data.score)
  },

  pickMinutes(e) {
    this.setData({ minutes: Number(e.currentTarget.dataset.minutes), dirty: true })
  },

  inputScore(e) {
    const { index, step } = e.currentTarget.dataset
    const values = this.data[this.data.tab].slice()
    values[index] = step ? String(Math.max(0, Math.min(limits[index],
      (Number(values[index]) || 0) + Number(step)))) : e.detail.value
    this.updateScores(values)
  },

  updateScores(values, submitted = false) {
    const { tab, mockDate, mockId, mocks, profile } = this.data
    const { errors, total } = checkScores(values)
    const shown = errors.map((msg, i) => submitted || values[i] ? msg : '')
    this.setData({ [tab]: values, [tab + 'Total']: total, [tab + 'Errors']: shown,
      error: '', dirty: true })
    if (tab === 'score') {
      // 补录旧卷时，只和它之前的成绩比较。
      const position = mocks.findIndex(item => item.id === mockId)
      const previous = mocks.find((item, i) => item.id !== mockId &&
        (item.date < mockDate || (item.date === mockDate && i > position)))
      this.setData({ comparison: compare(total, previous, profile.target) })
    }
  },

  splitTotal() {
    const { totalInput, goal, profile } = this.data
    if (!/^\d{1,3}$/.test(totalInput) || Number(totalInput) < 1 || Number(totalInput) > 710) {
      return this.setData({ error: '目标总分应为 1–710 的整数' })
    }
    const values = splitTarget(Number(totalInput), checkScores(goal).scores || profile.target)
    this.updateScores(values.map(String))
    this.setData({ totalInput: '' })
  },

  // 表单验证和弹窗先完成。同步写入失败时保留用户输入，成功后重读数据。
  commit(write, plan = false) {
    this.setData({ busy: true })
    try {
      write()
    } catch (err) {
      this.setData({ busy: false, error: err.message || '保存失败，请检查本机存储后重试' })
      return
    }
    // 写入已经成功，刷新失败只能重读，不能把原表单再提交一次。
    try {
      if (plan) {
        this.reload()
      } else {
        // 刷新成绩列表时保留另一个标签里尚未提交的目标。
        const profile = getProfile()
        const mocks = profile.mocks.map(item => ({ ...item, total: sum(item.scores) }))
        const { goal, totalInput, date, minutes } = this.data
        const original = profile.target ? profile.target.map(String) : empty()
        const dirty = !!totalInput || goal.some((value, i) => value !== original[i]) ||
          date !== profile.examDate || minutes !== (profile.nextMinutes || profile.minutes)
        this.setData({ profile, mocks, busy: false, dirty })
        this.resetMock()
      }
      wx.showToast({ title: '已保存到本机', icon: 'none' })
      if (plan) wx.switchTab({ url: '/pages/plan/plan' })
      return true
    } catch (err) {
      this.setData({ profile: null, busy: false, error: '已保存，列表刷新失败，请重新读取' })
    }
  },

  submitGoal() {
    if (this.data.busy || !this.data.profile) return
    const { minutes, date, goal, profile, totalInput } = this.data
    if (totalInput) return this.setData({ error: '请先分配总分并确认各分项目标' })
    const target = checkScores(goal).scores
    if (!target && goal.some(value => value.trim())) return this.updateScores(goal, true)
    const save = tomorrow => this.commit(() => saveGoal({ minutes, examDate: date, target }, tomorrow), true)
    if (minutes === (profile.nextMinutes || profile.minutes)) return save(!!profile.nextMinutes)
    let locked
    try {
      locked = planProgress().locked
    } catch (err) {
      return this.setData({ error: '读取今日学习进度失败，暂时无法调整时长' })
    }
    this.setData({ busy: true })
    if (locked) {
      return wx.showModal({
        title: '今天的任务已开始',
        content: '今天保留原计划，从明天起每天学习 ' + minutes + ' 分钟。确认保存？',
        confirmText: '确认保存',
        success: res => res.confirm ? save(true) : this.setData({ busy: false }),
        fail: () => this.setData({ busy: false, error: '请重新确认时长' })
      })
    }
    wx.showModal({
      title: '何时调整每天的学习时间？', content: '新的可用时间为 ' + minutes + ' 分钟。',
      confirmText: '包括今天', cancelText: '从明天起',
      success: res => save(!res.confirm),
      fail: () => this.setData({ busy: false, error: '请选择调整时间后重试' })
    })
  },

  resetMock(e) {
    const item = e && this.data.mocks.find(mock => mock.id === e.currentTarget.dataset.id)
    this.setData({ mockId: item ? item.id : '', name: item ? item.name : '',
      mockDate: item ? item.date : day(), score: item ? item.scores.map(String) : empty(),
      scoreTotal: item ? item.total : null, scoreErrors: [], comparison: '', error: '' })
    if (item) {
      this.setData({ history: false })
      this.updateScores(this.data.score)
      wx.pageScrollTo({ scrollTop: 0 })
    }
  },

  syncChange(e) { this.setData({ syncPlan: e.detail.value }) },

  afterScore() {
    const showAnalysis = () => {
      require('../../utils/routes').score = true
      wx.switchTab({ url: '/pages/analysis/analysis' })
    }
    const finish = replace => {
      try { applyScore(preview, replace) }
      catch (err) { wx.showToast({ title: '成绩已保存，计划未更新', icon: 'none' }) }
      this.setData({ busy: false })
      showAnalysis()
    }
    let preview
    try { preview = scorePreview() }
    catch (err) { return showAnalysis() }
    if (!preview || !this.data.syncPlan) return finish(false)
    this.setData({ busy: true })
    wx.showModal({ title: '同步调整今日计划？', content: preview.changes,
      confirmText: '调整计划', cancelText: '只存成绩',
      success: res => finish(res.confirm), fail: () => finish(false) })
  },

  submitScore() {
    if (this.data.busy || !this.data.profile) return
    const { mockId, mockDate, name, score, mocks } = this.data
    const { scores } = checkScores(score)
    if (!scores) return this.updateScores(score, true)
    const save = id => {
      if (this.commit(() => saveMock({ id, date: mockDate, name, scores }))) this.afterScore()
    }
    const duplicate = mocks.find(mock => mock.name === name.trim() && mock.date === mockDate)
    if (mockId || !duplicate) return save(mockId)
    this.setData({ busy: true })
    wx.showActionSheet({
      alertText: '当天已录入同名试卷', itemList: ['更新原记录', '另记一次'],
      success: res => save(res.tapIndex === 0 ? duplicate.id : ''),
      fail: () => this.setData({ busy: false })
    })
  },

  removeMock(e) {
    if (this.data.busy || !this.data.profile) return
    const id = e.currentTarget.dataset.id
    wx.showModal({ title: '删除这次模考？', content: '学情和计划将按剩余记录更新。',
      confirmText: '确认删除', confirmColor: '#c45165',
      success: res => { if (res.confirm) this.commit(() => deleteMock(id)) } })
  }
})
