// 沿用原来六级的存储键，四级从空库开始，不搬动已有数据。
const currentKey = 'shiying.currentExam.v1'

function exam() {
  return wx.getStorageSync(currentKey) === 'cet4' ? 'cet4' : 'cet6'
}

function switchExam(value) {
  if (!['cet4', 'cet6'].includes(value)) throw new Error('请选择四级或六级')
  wx.setStorageSync(currentKey, value)
}

function key(suffix) {
  return 'shiying.' + exam() + '.' + suffix + '.v1'
}

module.exports = { exam, switchExam, key }
