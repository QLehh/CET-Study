const service = require('../../utils/plan')

Page({
  data: { loading: true, error: '', plan: null, editing: false, draft: [] },

  onShow() { this.load() },
  onHide() { this.requestId++ },
  onUnload() { this.requestId++ },

  retry() { return this.load(this.pending) },

  async load(options) {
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

  adjust() {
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
  cancel() { this.setData({ editing: false }) },
  reset() { return this.load({ adjust: true, custom: null, reviewFirst: true }) },
  save() {
    if (this.data.loading || this.data.assigned !== this.data.plan.minutes) return
    return this.load({ adjust: true, custom: this.data.draft, reviewFirst: this.data.first })
  },

  review(e) {
    const row = this.data.plan.rows[e.currentTarget.dataset.index]
    if (row.ids.length) wx.navigateTo({
      url: '/pages/review/review?section=' + row.id + '&ids=' + row.ids.join(',')
    })
  },

  focus(e) {
    const row = this.data.plan.rows[e.currentTarget.dataset.index]
    if (row.practiceMinutes) wx.navigateTo({
      url: '/pages/focus/focus?section=' + row.id + '&minutes=' + row.practiceMinutes
    })
  }
})
