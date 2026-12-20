const service = require('../../utils/plan')

Page({
  data: { loading: true, error: '', plan: null, editing: false, draft: [] },

  onShow() {
    if (!this.data.loading && this.data.editing && service.isCurrent(this.data.plan.version)) return
    this.load()
  },
  onHide() { this.requestId++; this.dismiss() },
  onUnload() { this.requestId++; this.dismiss() },

  retry() { return this.load(this.pending) },
  reconnect() {
    if (!this.data.loading) return this.load({ reconnect: true })
  },

  async load(options) {
    this.dismiss()
    this.pending = options
    // 离开页面后的迟到响应不能覆盖下一次加载。
    const id = this.requestId = (this.requestId || 0) + 1
    this.setData({ loading: true, error: '' })
    try {
      const plan = await service.todayPlan(options)
      if (id === this.requestId) this.setData({ plan, loading: false, editing: false })
    } catch (err) {
      if (id === this.requestId) this.setData({ loading: false, error: err.message || '计划加载失败，请重试' })
    }
  },

  goal() { wx.navigateTo({ url: '/pages/profile/profile?tab=goal' }) },
  score() { wx.navigateTo({ url: '/pages/profile/profile?tab=score' }) },
  allDue() { wx.navigateTo({ url: '/pages/review/review' }) },

  dismiss() {
    this.aiId = (this.aiId || 0) + 1
    this.candidate = null
    this.setData({ preview: null, recommending: false, aiError: '' })
  },

  async recommend() {
    if (this.data.recommending || this.data.preview || this.data.plan.locked) return
    this.dismiss()
    const id = this.aiId
    this.setData({ recommending: true })
    try {
      const candidate = await service.recommend(this.data.plan.version)
      if (id !== this.aiId) return
      this.candidate = candidate
      this.setData({ preview: { reason: candidate.plan.reason, rows: candidate.rows } })
    } catch (err) {
      if (id === this.aiId) {
        if (err.message.includes('已变化')) this.load()
        this.setData({ aiError: err.message })
      }
    } finally {
      if (id === this.aiId) this.setData({ recommending: false })
    }
  },

  adopt() {
    if (!this.candidate) return
    try {
      service.adopt(this.candidate)
      return this.load()
    } catch (err) {
      if (err.message.includes('已变化')) this.load()
      this.setData({ aiError: err.message || '保存失败，请重试' })
    }
  },

  start() {
    const { rows, reviewFirst } = this.data.plan
    const pausedReview = service.pausedSection(rows)
    if (pausedReview >= 0) return this.review({ currentTarget: { dataset: { index: pausedReview } } }, true)
    let index = rows.findIndex(r => r.started && !r.practiceDone)
    const paused = index >= 0
    if (!paused) index = rows.findIndex(r => r.ids.length || (r.practiceMinutes && !r.practiceDone))
    if (index < 0) return
    const row = rows[index]
    const review = !paused && row.ids.length && (reviewFirst || !row.practiceMinutes || row.practiceDone)
    this[review ? 'review' : 'focus']({ currentTarget: { dataset: { index } } })
  },

  select(e) {
    if (this.data.preview || !this.data.plan) return
    const row = this.data.plan.rows[e.currentTarget.dataset.index]
    if (!row.ids.length && (!row.practiceMinutes || row.practiceDone)) {
      return wx.showToast({ title: '暂无待办任务', icon: 'none' })
    }
    if (!row.ids.length) return this.focus(e)
    if (!row.practiceMinutes || row.practiceDone) return this.review(e)
    wx.showActionSheet({ itemList: ['复习 ' + row.ids.length + ' 条', (row.started ? '继续练习' : '新练习') + ' · ' + row.practiceMinutes + ' 分钟'],
      success: res => res.tapIndex ? this.focus(e) : this.review(e) })
  },

  adjust() {
    this.dismiss()
    const { plan } = this.data
    this.setData({ editing: true, draft: plan.rows.map(row => row.minutes),
      assigned: plan.minutes, first: plan.reviewFirst })
  },

  change(e) {
    const { index, step } = e.currentTarget.dataset
    const draft = this.data.draft.slice()
    draft[index] = Math.max(0, draft[index] + Number(step))
    this.setData({ draft, assigned: draft.reduce((a, b) => a + b, 0) })
  },

  toggle(e) { this.setData({ first: e.detail.value }) },
  cancel() {
    const { draft, plan, first } = this.data
    const close = () => this.setData({ editing: false, error: '' })
    if (first === plan.reviewFirst && draft.every((v, i) => plan.rows[i].minutes === v)) return close()
    wx.showModal({ title: '放弃修改？', confirmText: '放弃修改', cancelText: '继续调整',
      success: r => { if (r.confirm) close() } })
  },
  reset() { this.adjust() },
  save() {
    if (this.data.loading || this.data.assigned !== this.data.plan.minutes) return
    return this.load({ adjust: true, version: this.data.plan.version, custom: this.data.draft, reviewFirst: this.data.first })
  },

  review(e, resume = false) {
    const row = this.data.plan.rows[e.currentTarget.dataset.index]
    this.dismiss()
    if (row.ids.length) wx.navigateTo({
      url: '/pages/review/review?section=' + row.id + '&ids=' + row.ids.join(',') + (resume ? '&resume=1' : '')
    })
  },

  focus(e) {
    const row = this.data.plan.rows[e.currentTarget.dataset.index]
    this.dismiss()
    if (row.practiceMinutes) wx.navigateTo({
      url: '/pages/focus/focus?section=' + row.id + '&minutes=' + row.practiceMinutes
    })
  }
})
