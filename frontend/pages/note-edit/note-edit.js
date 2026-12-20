const { categories, sections, getNotes, addNote, updateNote } = require('../../utils/noteStore.js')

// 标题就是卡片正面，答案和解题依据只写在正文里。
const prompts = {
  mistake: ['题干或问题，如第 46 题作者的观点是什么？', '正确答案、旧答案、证据句和下次的做法'],
  vocabulary: ['单词或词组，如 account for', '句中义、语境例句和其他常用释义'],
  listening: ['自测问题，如说话人转折后表达了什么？', '写下原句、译文和容易漏听的部分'],
  writing: ['中文意图，如先让步再转折', '英文句型、完整例句和可替换部分'],
  translation: ['中文表达，如非物质文化遗产', '可以接受的英文译法和相关搭配'],
  reading: ['遇到什么题型或提示词时使用？', '具体解题步骤、例句和注意事项']
}

// 按字符统计去掉首尾空白后的长度
function count(text) {
  return Array.from(text.trim()).length
}

Page({
  data: {
    categories,
    sections,
    prompts,
    categoryId: 'mistake',
    title: '',
    summary: '',
    source: '',
    reason: '',
    section: 'reading',
    reviewEnabled: true,
    titleCount: 0,
    summaryCount: 0,
    error: '',
    editing: false,
    loadError: '',
    saving: false,
    saved: false
  },

  // 仅用可录入的分类覆盖默认值，草稿只在本页保留
  onLoad(options) {
    this.drafts = {}
    if (options.id !== undefined) {
      this.id = options.id
      this.setData({ editing: true })
      wx.setNavigationBarTitle({ title: '编辑笔记' })
      this.loadNote()
      return
    }

    if (categories.some(item => item.id === options.categoryId)) {
      this.setData({ categoryId: options.categoryId })
    }
    if (sections.some(item => item.id === options.section)) this.setData({ section: options.section })
  },

  loadNote() {
    try {
      const note = getNotes().find(item => String(item.id) === String(this.id))
      if (!note) return this.setData({ loadError: '找不到原笔记，请返回知识库' })
      const { categoryId, title, summary, source, section, reason, reviewEnabled } = note
      this.setData({ categoryId, title, summary, source, section, reason, reviewEnabled, loadError: '',
        titleCount: count(title), summaryCount: count(summary) })
    } catch (err) {
      this.setData({ loadError: '读取笔记失败，请重试' })
    }
  },

  chooseSection(e) {
    this.setData({ section: e.currentTarget.dataset.id })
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
    const { categoryId, title, summary, source, reason, section, reviewEnabled } = this.data
    if (id === categoryId) return
    // 编辑是在给同一条笔记改分类，不切换到空白草稿。
    if (this.data.editing) return this.setData({ categoryId: id, error: '' })
    this.drafts[categoryId] = { title, summary, source, reason, section, reviewEnabled }
    const next = this.drafts[id] || {
      title: '', summary: '', source: '', reason: '', section: 'reading', reviewEnabled: true
    }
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
    if (this.data.loadError || this.data.saving || this.data.saved) return
    const { categoryId, title, summary, source, section, reviewEnabled } = this.data
    const reason = ['mistake', 'listening'].includes(categoryId) ? this.data.reason.trim() : ''
    let error = ''
    if (!title.trim()) error = '请填写标题'
    else if (!summary.trim()) error = '请填写笔记内容'
    else if (count(title) > 80) error = '标题超出 ' + (count(title) - 80) + ' 字，请精简'
    else if (count(summary) > 5000) error = '内容超出 ' + (count(summary) - 5000) + ' 字，可分成两条保存'
    else if (count(reason) > 20) error = '主错因超出 ' + (count(reason) - 20) + ' 字，请精简'
    if (error) {
      this.setData({ error })
      return
    }

    this.setData({ saving: true, error: '' })
    try {
      const fields = {
        categoryId,
        section,
        reason,
        reviewEnabled,
        title: title.trim(),
        summary: summary.trim(),
        source: source.trim() || '手动录入'
      }
      if (this.data.editing) updateNote(this.id, fields)
      else addNote(fields)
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
