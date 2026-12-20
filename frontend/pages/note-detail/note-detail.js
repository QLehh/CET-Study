const { getNotes, categories, deleteNote } = require('../../utils/noteStore.js')

Page({
  data: {
    note: null,
    categoryName: '',
    loadError: false
  },

  // 保留路由传入的笔记 ID，供刷新和重试使用
  onLoad(options) {
    this.id = options.id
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
      this.setData({
        note: note || null,
        categoryName: type ? type.name : '其他',
        loadError: false
      })
    } catch (err) {
      console.error(err)
      this.setData({ note: null, loadError: true })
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
