const { exam, key } = require('../../utils/exam')
const api = require('../../utils/api')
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
    choosing: false, context: '', assisted: false, requesting: false,
    candidate: null, adjusting: false, aiError: '', editText: '', focusBody: false,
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

  // 按考试、编辑对象及专注任务隔离草稿。
  onLoad(options) {
    this.drafts = {}
    this.scope = exam()
    this.requestId = 0
    this.task = options.taskDate
    this.draftKey = key('draft') + '.' + (options.id ? 'edit.' + options.id :
      this.task ? this.task + '.' + options.section : 'new')
    try {
      this.drafts = wx.getStorageSync(this.draftKey) || {}
      this.listDrafts()
    } catch (err) {
      this.setData({ error: '无法读取草稿，请重新打开' })
    }
    this.setData({ choosing: !options.id && !options.categoryId })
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
    if (!this.data.choosing) this.restoreDraft(this.data.categoryId)
  },

  loadNote() {
    try {
      const note = getNotes().find(item => String(item.id) === String(this.id))
      if (!note) return this.setData({ loadError: '找不到原笔记，请返回知识库' })
      const { categoryId, title, summary, source, section, reason, reviewEnabled } = note
      this.setData({ context: note.context || '', assisted: !!note.assisted, categoryId, title, summary, source, section, reason, reviewEnabled, loadError: '',
        titleCount: count(title), summaryCount: count(summary) })
      this.restoreDraft(Object.keys(this.drafts)[0] || categoryId)
    } catch (err) {
      this.setData({ loadError: '读取笔记失败，请重试' })
    }
  },

  listDrafts() {
    this.setData({ available: categories.filter(t => this.drafts[t.id]) })
  },

  restoreDraft(id) {
    const draft = this.drafts[id]
    if (!draft) return
    this.setData({ ...draft, categoryId: id, choosing: false, titleCount: count(draft.title),
      summaryCount: count(draft.summary), dirty: true })
  },

  remember() {
    const { categoryId, title, summary, context, assisted, reason, source, section, reviewEnabled } = this.data
    if (this.data.editing) this.drafts = {}
    this.drafts[categoryId] = { title, summary, context, assisted, reason, source, section, reviewEnabled }
  },

  persistDraft() {
    if (!this.data.dirty || this.data.saved || this.data.choosing || this.data.loadError) return
    this.remember()
    try {
      wx.setStorageSync(this.draftKey, this.drafts)
      return true
    } catch (err) {
      this.setData({ error: '草稿保存失败，请检查本机存储' })
      return false
    }
  },

  draftMenu() {
    wx.showActionSheet({ itemList: ['保存草稿并返回', '放弃本类更改', '继续编辑'], success: res => {
      if (res.tapIndex === 2) return
      if (res.tapIndex === 0 && this.data.dirty && !this.persistDraft()) return
      if (res.tapIndex === 1) {
        if (this.data.editing) this.drafts = {}
        else delete this.drafts[this.data.categoryId]
        try { wx.setStorageSync(this.draftKey, this.drafts) }
        catch (err) { return this.setData({ error: '草稿更新失败' }) }
      }
      this.setData({ dirty: false })
      wx.navigateBack()
    } })
  },

  selectReason(e) {
    const value = e.currentTarget.dataset.value
    this.setData({ reason: this.data.reason === value ? '' : value, dirty: true })
  },

  chooseSection(e) {
    this.setData({ section: e.currentTarget.dataset.id, dirty: true })
  },

  // 保留输入原文，只更新当前字段及其字数
  onInput(e) {
    const field = e.currentTarget.dataset.field
    const value = e.detail.value
    if (field === 'title' || field === 'context') {
      this.dismiss()
      this.setData({ aiError: '', assisted: false })
    }
    const patch = { [field]: value, choosing: false, dirty: true, error: '' }
    if (field === 'title') patch.titleCount = count(value)
    if (field === 'summary') {
      patch.summaryCount = count(value)
      patch.focusBody = false
      if (!patch.summaryCount) patch.assisted = false
    }
    this.setData(patch)
  },

  // 切换类型时保留上一类的未提交内容。
  chooseType(e) {
    const id = e.currentTarget.dataset.id
    const { categoryId, choosing, dirty } = this.data
    this.dismiss()
    this.setData({ choosing: false, aiError: '', focusBody: false })
    if (choosing && !dirty) {
      this.setData({ categoryId: id })
      return this.restoreDraft(id)
    }
    if (id === categoryId) return
    // 编辑是在给同一条笔记改分类，不切换到空白草稿。
    if (this.data.editing) return this.setData({ categoryId: id, dirty: true, error: '' })
    if (dirty) this.persistDraft()
    const next = this.drafts[id] || {
      title: '', summary: '', context: '', assisted: false, source: '', reason: '', section: 'reading', reviewEnabled: true
    }
    this.setData({
      categoryId: id,
      ...next, dirty: !!this.drafts[id],
      titleCount: count(next.title),
      summaryCount: count(next.summary),
      error: ''
    })
  },

  dismiss() {
    this.requestId++
    this.setData({ candidate: null, adjusting: false, requesting: false, candidateError: '' })
  },

  onHide() { this.persistDraft(); if (this.data.requesting) this.dismiss() },
  onUnload() { this.persistDraft(); this.requestId++ },

  async suggest() {
    const term = this.data.title.trim()
    const context = this.data.context.trim()
    if (!term || count(term) > 80 || this.data.requesting || this.data.candidate || this.scope !== exam()) return
    if (count(context) > 1000) return this.setData({ aiError: '请将语境原句缩短到 1000 字以内' })
    const id = ++this.requestId
    this.setData({ requesting: true, aiError: '', focusBody: false })
    try {
      const candidate = await api.complete(term, context)
      if (id === this.requestId && this.scope === exam()) this.setData({ candidate })
    } catch (err) {
      if (id === this.requestId) this.setData({ aiError: err.message + '，已保留输入' })
    } finally {
      if (id === this.requestId) this.setData({ requesting: false })
    }
  },

  adjustCandidate() {
    this.setData({ adjusting: true, editText: this.data.candidate.join('\n'), candidateError: '' })
  },
  editCandidate(e) { this.setData({ editText: e.detail.value, candidateError: '' }) },
  cancelCandidate() { this.setData({ adjusting: false, candidateError: '' }) },
  accept() {
    const { candidate, adjusting, editText, context, summary } = this.data
    if (!candidate || this.scope !== exam()) return
    const body = adjusting ? editText.trim() : candidate.join('\n')
    if (!body) return this.setData({ candidateError: '请填写要添加的内容' })
    const original = context.trim()
    const prefix = [summary.trim(), original && !summary.includes(original) ? original : ''].filter(Boolean).join('\n')
    const merged = [prefix, body].filter(Boolean).join('\n')
    if (count(merged) > 5000) return this.setData({ candidateError: '合并后超过 5000 字，请缩短候选内容' })
    this.dismiss()
    this.setData({ summary: merged, summaryCount: count(merged), assisted: true, dirty: true, error: '',
      focusBody: true, cursor: merged.length - body.length })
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
      this.setData({ error, choosing: false, dirty: true })
      return
    }

    if (this.scope !== exam()) return this.setData({ error: '考试已切换，请返回后重新录入' })
    this.dismiss()
    this.setData({ saving: true, error: '' })
    try {
      const fields = {
        categoryId,
        context: categoryId === 'vocabulary' ? this.data.context.trim() : '',
        assisted: categoryId === 'vocabulary' && this.data.assisted,
        section,
        reason,
        reviewEnabled,
        title: title.trim(),
        summary: summary.trim(),
        source: source.trim() || '手动录入'
      }
      if (this.data.editing) updateNote(this.id, fields)
      else this.savedId = addNote(fields).id
    } catch (err) {
      console.error(err)
      this.setData({ saving: false, error: '保存失败，请检查本地存储后重试' })
      return
    }
    // 写入已经成功。即使返回失败，也只重试跳转。
    this.setData({ saving: false, saved: true })
    delete this.drafts[categoryId]
    try {
      if (this.data.editing || !Object.keys(this.drafts).length) wx.removeStorageSync(this.draftKey)
      else wx.setStorageSync(this.draftKey, this.drafts)
    } catch (err) { wx.showToast({ title: '笔记已保存，草稿清理失败', icon: 'none' }) }
    this.back()
  },

  // 优先返回录入入口，没有上一页时打开知识库
  back() {
    if (this.savedId && !this.task && wx.redirectTo) {
      return wx.redirectTo({ url: '/pages/note-detail/note-detail?id=' + encodeURIComponent(this.savedId) })
    }
    wx.navigateBack({
      delta: 1,
      success: () => wx.showToast({ title: '已保存到知识库', icon: 'none' }),
      fail: () => wx.switchTab({ url: '/pages/library/library' })
    })
  }
})
