const routes = require('../../utils/routes')
const { categories: types, getNotes, getEvents, undoRemaining, restoreNote } = require('../../utils/noteStore.js')
const { exam } = require('../../utils/exam')
const { getTasks } = require('../../utils/focus')
const { dueNotes } = require('../../utils/review')
const { calculate } = require('../../utils/stats')

const pageSize = 30
const defaults = { keyword: '', activeCategory: 'all', sortIndex: 0, dueOnly: false, favorites: false, selectedLevels: [], sources: [], reasonFilter: null }

// 卡片只带摘要。完整内容留在逻辑层用于搜索，复习事件不用传给视图。
function card(note) {
  const { id, categoryId, title, level, status } = note
  const type = types.find(item => item.id === categoryId)
  const summary = Array.from(note.summary.replace(/\s+/g, ' '))
  return {
    id, categoryId, title, level, status, favorite: !!note.favorite, example: typeof id === 'number',
    typeName: type ? type.name : '其他',
    summary: summary.slice(0, 80).join('') + (summary.length > 80 ? '…' : ''),
    source: Array.from(note.source).slice(0, 40).join('')
  }
}

Page({
  data: {
    categories: [],
    notes: [],
    ...defaults,
    sortNames: ['最近收录', '最早收录', '等级从低到高', '等级从高到低'],
    levels: [1, 2, 3, 4, 5],
    matches: 0,
    filteredNotes: [],
    loadError: false
  },

  // 录入返回或切回知识库时刷新笔记
  onShow() {
    this.reloadNotes()
  },

  showUndo() {
    clearTimeout(this.undoTimer)
    const remaining = undoRemaining()
    this.setData({ canUndo: remaining > 0 })
    if (remaining > 0) this.undoTimer = setTimeout(() => this.setData({ canUndo: false }), remaining)
  },

  onHide() { clearTimeout(this.undoTimer) },
  onUnload() { clearTimeout(this.undoTimer) },

  undoDelete() {
    try {
      restoreNote()
      this.reloadNotes()
    } catch (err) {
      this.showUndo()
      wx.showToast({ title: '无法撤销，请检查存储或时限', icon: 'none' })
    }
  },

  resetFilters() {
    this.setData(defaults)
    this.applyFilters()
  },

  // 按全部笔记统计分类数量，再沿用当前分类和关键词筛选
  reloadNotes() {
    try {
      const currentExam = exam()
      if (currentExam !== this.data.exam) {
        this.setData({ ...defaults, exam: currentExam })
        this.limit = pageSize
      }
      const notes = getNotes()
      if (routes.filter) {
        this.setData({ ...defaults, reasonFilter: routes.filter })
        routes.filter = null
      }
      this.setData({ sourceOptions: Array.from(new Set(notes.map(n => n.source).filter(Boolean))) })
      this.records = notes
      this.dueIds = new Set(dueNotes(notes).map(note => note.id))
      const { total, weekNew, mastery, due } = calculate(notes, getEvents(), getTasks())
      this.showUndo()
      const categories = [{ id: 'all', name: '全部', count: notes.length }]
      for (const type of types) {
        const count = notes.filter(note => note.categoryId === type.id).length
        categories.push({ ...type, count })
      }
      this.setData({
        notes: notes.map(note => note.id), categories, loadError: false,
        total, weekNew, mastery, due
      })
      this.applyFilters(true)
    } catch (err) {
      console.error(err)
      this.setData({ loadError: true })
    }
  },

  // 搜索框输入事件
  onSearchInput(e) {
    this.setData({ keyword: e.detail.value })
    this.applyFilters()
  },

  // 分类点击事件
  onCategoryTap(e) {
    this.setData({ activeCategory: e.currentTarget.dataset.id })
    this.applyFilters()
  },

  // 清空搜索关键词
  clearSearch() {
    this.setData({ keyword: '' })
    this.applyFilters()
  },

  onSort(e) {
    this.setData({ sortIndex: Number(e.detail.value) })
    this.applyFilters()
  },

  filters() { this.setData({ filtering: true }) },
  hideFilters() { this.setData({ filtering: false }) },
  review() {
    this.hideFilters()
    wx.navigateTo({ url: '/pages/review/review' })
  },
  toggleFilter(e) {
    const { field, value } = e.currentTarget.dataset
    const list = this.data[field]
    const selected = Array.isArray(list) ? (list.includes(value)
      ? list.filter(v => v !== value) : list.concat(value)) : !list
    this.setData({ [field]: selected })
    this.applyFilters()
  },

  toggleDue() {
    this.setData({ dueOnly: !this.data.dueOnly })
    this.applyFilters()
  },

  // 修改条件回到第一页，详情返回时保留已加载的范围。
  applyFilters(keepLimit = false) {
    if (!keepLimit) this.limit = pageSize
    const { keyword, activeCategory, sortIndex, dueOnly } = this.data
    const key = keyword.trim().toLowerCase()
    const { favorites, selectedLevels, sources, reasonFilter } = this.data
    this.setData({ filtered: !!(favorites || selectedLevels.length || sources.length || reasonFilter || key || dueOnly || sortIndex || activeCategory !== 'all'),
      levelOptions: this.data.levels.map(value => ({ value, active: selectedLevels.includes(value) })),
      sourceTags: this.data.sourceOptions.map(value => ({ value, active: sources.includes(value) })) })
    this.results = this.records.filter(note => {
      if (activeCategory !== 'all' && note.categoryId !== activeCategory) return false
      if (favorites && !note.favorite) return false
      if (selectedLevels.length && !selectedLevels.includes(note.level)) return false
      if (sources.length && !sources.includes(note.source)) return false
      if (reasonFilter && (note.reason !== reasonFilter.name || !reasonFilter.ids.includes(note.id))) return false
      if (dueOnly && !this.dueIds.has(note.id)) return false
      return !key || [note.title, note.summary, note.context, note.reason, note.source].some(
        text => text.toLowerCase().includes(key)
      )
    })
    this.results.sort((a, b) => {
      const recent = (b.createdAt || 0) - (a.createdAt || 0)
      const byId = String(a.id).localeCompare(String(b.id))
      if (sortIndex === 1) return -recent || byId
      if (sortIndex === 2) return a.level - b.level || recent || byId
      if (sortIndex === 3) return b.level - a.level || recent || byId
      return recent || byId
    })
    this.renderList()
  },

  renderList() {
    this.setData({ matches: this.results.length, filteredNotes: this.results.slice(0, this.limit).map(card) })
  },

  onReachBottom() {
    if (this.data.loadError || this.limit >= this.data.matches) return
    this.limit += pageSize
    this.renderList()
  },

  openStats() {
    routes.activity = true
    wx.switchTab({ url: '/pages/analysis/analysis' })
  },

  // 点击笔记，跳转详情页
  openNote(e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({
      url: '/pages/note-detail/note-detail?id=' + encodeURIComponent(id)
    })
  },

  openAdd() {
    wx.navigateTo({
      url: '/pages/note-edit/note-edit' + (this.data.activeCategory === 'all' ? '' : '?categoryId=' + this.data.activeCategory)
    })
  }
})
