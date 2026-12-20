const { categories, addNote } = require('../../utils/noteStore.js')

// 按字符统计去掉首尾空白后的长度
function count(text) {
  return Array.from(text.trim()).length
}

Page({
  data: {
    categories,
    categoryId: 'mistake',
    title: '',
    summary: '',
    source: '',
    titleCount: 0,
    summaryCount: 0,
    error: '',
    saving: false,
    saved: false
  },

  // 仅用可录入的分类覆盖默认值，草稿只在本页保留
  onLoad(options) {
    this.drafts = {}

    if (categories.some(item => item.id === options.categoryId)) {
      this.setData({
        categoryId: options.categoryId
      })
    }
  },

  // 保留输入原文，只更新当前字段及其字数
  onInput(e) {
    const field = e.currentTarget.dataset.field
    const value = e.detail.value
    const patch = { [field]: value, error: '' }
    if (field === 'title') patch.titleCount = count(value)
    if (field === 'summary') patch.summaryCount = count(value)
    this.setData(patch)
  },

  // 切换类型时暂存上一类，退出页面后未保存的草稿会丢失
  chooseType(e) {
    const id = e.currentTarget.dataset.id
    const { categoryId, title, summary, source } = this.data
    if (id === categoryId) return
    this.drafts[categoryId] = { title, summary, source }
    const next = this.drafts[id] || { title: '', summary: '', source: '' }
    this.setData({
      categoryId: id,
      ...next,
      titleCount: count(next.title),
      summaryCount: count(next.summary),
      error: ''
    })
  },

  // 校验并保存当前分类的笔记，防止重复提交
  saveNote() {
    if (this.data.saving || this.data.saved) return
    const { categoryId, title, summary, source } = this.data
    let error = ''
    if (!title.trim()) error = '请填写标题'
    else if (!summary.trim()) error = '请填写笔记内容'
    else if (count(title) > 80) error = '标题超出 ' + (count(title) - 80) + ' 字，请精简'
    else if (count(summary) > 5000) error = '内容超出 ' + (count(summary) - 5000) + ' 字，可分成两条保存'
    if (error) {
      this.setData({ error })
      return
    }

    this.setData({ saving: true, error: '' })
    try {
      addNote({
        categoryId,
        title: title.trim(),
        summary: summary.trim(),
        source: source.trim() || '手动录入'
      })
    } catch (err) {
      console.error(err)
      this.setData({ saving: false, error: '保存失败，请检查本地存储后重试' })
      return
    }
    // 写入已经成功。即使返回失败，也只重试跳转。
    this.setData({ saving: false, saved: true })
    this.back()
  },

  // 优先返回录入入口，没有上一页时打开知识库
  back() {
    wx.navigateBack({
      delta: 1,
      success: () => wx.showToast({ title: '已保存到知识库', icon: 'none' }),
      fail: () => wx.switchTab({ url: '/pages/library/library' })
    })
  }
})
