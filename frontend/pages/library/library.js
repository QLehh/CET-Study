const { categories: types, getNotes, undoRemaining, restoreNote } = require('../../utils/noteStore.js')

Page({
  data: {
    categories: [],
    notes: [],
    keyword: '',
    activeCategory: 'all',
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
    this.setData({ activeCategory: 'all', keyword: '' })
    this.applyFilters()
  },

  // 按全部笔记统计分类数量，再沿用当前分类和关键词筛选
  reloadNotes() {
    try {
      const notes = getNotes()
      this.showUndo()
      const categories = [{ id: 'all', name: '全部', count: notes.length }]
      for (const type of types) {
        const count = notes.filter(note => note.categoryId === type.id).length
        categories.push({ ...type, count })
      }
      this.setData({ notes, categories, loadError: false })
      this.applyFilters()
    } catch (err) {
      console.error(err)
      this.setData({ loadError: true })
    }
  },

  // 搜索框输入事件
  onSearchInput(e) {
    this.setData({
      keyword: e.detail.value
    });

    this.applyFilters();
  },

  // 分类点击事件
  onCategoryTap(e) {
    this.setData({
      activeCategory: e.currentTarget.dataset.id
    });

    this.applyFilters();
  },

  // 清空搜索关键词
  clearSearch() {
    this.setData({
      keyword: ''
    });

    this.applyFilters();
  },

  // 统一处理搜索与分类筛选
  applyFilters() {
    const { notes, keyword, activeCategory } = this.data;

    // 忽略关键词首尾空格及大小写
    const key = keyword.trim().toLowerCase();

    const filteredNotes = notes.filter(note => {
      // 分类条件
      const matchCategory =
        activeCategory === 'all' ||
        note.categoryId === activeCategory;

      // 关键词条件
      const matchKeyword =
        note.title.toLowerCase().includes(key) ||
        note.summary.toLowerCase().includes(key) ||
        note.reason.toLowerCase().includes(key) ||
        note.source.toLowerCase().includes(key);

      // 同时满足两个条件
      return matchCategory && matchKeyword;
    });

    this.setData({ filteredNotes });
  },

  // 点击笔记，跳转详情页
  openNote(e) {
    const id = e.currentTarget.dataset.id;

    wx.navigateTo({
      url: `/pages/note-detail/note-detail?id=${id}`
    });
  },
  //加入笔记
  openAdd() {
    wx.navigateTo({
      url: '/pages/note-edit/note-edit?categoryId=' + this.data.activeCategory
    })
  },

});
