const { answerOf, wordView } = require('../../utils/word')
const { getNotes, categories, sections, deleteNote, setReviewEnabled } = require('../../utils/noteStore.js')
const { dueNotes } = require('../../utils/review.js')

Page({
  data: {
    note: null,
    categoryName: '',
    sectionName: '',
    fromReview: false,
    due: false,
    loadError: false
  },

  // 保留路由传入的笔记 ID，供刷新和重试使用
  onLoad(options) {
    this.id = options.id
    this.setData({ fromReview: options.fromReview === '1' })
  },

  // 页面每次显示时读取最新详情
  onShow() {
    this.reloadNote()
  },

  // 兼容示例笔记的数字 ID 和本地笔记的字符串 ID
  reloadNote() {
    try {
      const note = getNotes().find(item => String(item.id) === String(this.id))
      const type = note && categories.find(item => item.id === note.categoryId)
      const section = note && sections.find(item => item.id === note.section)
      this.setData({
        note: note || null, answer: answerOf(note), word: wordView(note),
        due: !!note && dueNotes([note]).length > 0,
        sectionName: section ? section.name : '',
        categoryName: type ? type.name : '其他',
        loadError: false
      })
    } catch (err) {
      console.error(err)
      this.setData({ note: null, loadError: true })
    }
  },

  // 从复习卡返回查看原笔记时，不再嵌套启动新一轮。
  reviewNote() {
    if (!this.data.note || this.data.fromReview) return
    wx.navigateTo({ url: '/pages/review/review?id=' + encodeURIComponent(this.id) })
  },

  rules() { wx.navigateTo({ url: '/pages/review/review?rules=1' }) },

  favorite() {
    try {
      require('../../utils/noteStore').toggleFavorite(this.id)
      this.reloadNote()
    } catch (err) { wx.showToast({ title: '收藏更新失败', icon: 'none' }) }
  },

  toggleReview() {
    if (!this.data.note) return
    try {
      setReviewEnabled(this.id, !this.data.note.reviewEnabled)
      this.reloadNote()
    } catch (err) {
      wx.showToast({ title: '更新失败，请重试', icon: 'none' })
    }
  },

  editNote() {
    wx.navigateTo({ url: '/pages/note-edit/note-edit?id=' + encodeURIComponent(this.id) })
  },

  deleteNote() {
    if (this.deleting || !this.data.note) return
    this.deleting = true
    wx.showModal({
      title: '删除这条笔记？',
      content: '《' + this.data.note.title + '》将从知识库及待复习清单移除。',
      confirmText: '确认删除',
      confirmColor: '#c45165',
      success: ({ confirm }) => {
        if (!confirm) return
        try {
          deleteNote(this.id)
          this.setData({ note: null })
          this.goBack()
        } catch (err) {
          wx.showToast({ title: '删除失败，请刷新后重试', icon: 'none' })
        }
      },
      complete: () => { this.deleting = false }
    })
  },

  // 没有上一页时直接回到知识库
  goBack() {
    wx.navigateBack({
      delta: 1,
      fail: () => wx.switchTab({ url: '/pages/library/library' })
    })
  }
})
