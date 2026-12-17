// 导入公共笔记数据
const { notes } = require('../../mock/notes.js')

// 笔记类型名称映射
const categoryNames = {
  mistake: '错题',
  vocabulary: '生词',
  listening: '听力',
  writing: '句型',
  translation: '翻译',
  reading: '阅读技巧'
}

Page({
  data: {
    note: null,
    categoryName: ''
  },

  // 页面加载时接收 ID 并查找笔记
  onLoad(options) {
    const id = options.id

    // 根据 ID 查找对应笔记
    const note = notes.find(
      item => String(item.id) === String(id)
    )

    // 没有找到笔记
    if (!note) {
      this.setData({
        note: null,
        categoryName: ''
      })
      return
    }

    // 更新页面数据
    this.setData({
      note: note,
      categoryName: categoryNames[note.categoryId] || '其他'
    })
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({
      delta: 1
    })
  }
})