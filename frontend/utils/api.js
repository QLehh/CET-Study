// 填写自建 FastAPI 根地址（无末尾斜杠）。留空时仅使用本地规则，不模拟 AI。
const config = { baseUrl: '' }

async function post(path, data, url = config.baseUrl) {
  if (!url) throw new Error('尚未配置 AI 服务地址')
  const result = await new Promise((resolve, reject) => wx.request({
    url: url + path, data, method: 'POST', timeout: 8000, success: resolve,
    fail: err => reject(new Error(/timeout/i.test(err && err.errMsg) ? '连接超时' : '连接失败，请检查网络'))
  }))
  if (result.statusCode === 200) return result.data
  const errors = { 422: '输入有误，请检查资料', 502: '返回结果不完整', 504: '连接超时' }
  throw new Error(errors[result.statusCode] || '服务暂不可用，请稍后重试')
}

function hasText(value) {
  return typeof value === 'string' && !!value.trim()
}

async function complete(term, context) {
  const data = await post('/api/vocabulary/complete', context ? { term, context } : { term })
  if (!data || data.source !== 'ai' || ![data.meaning, data.example, data.translation].every(hasText)) {
    throw new Error('补全不完整，请重试')
  }
  return [data.meaning, data.example, data.translation].map(value => value.trim())
}

module.exports = { config, post, complete, hasText }
