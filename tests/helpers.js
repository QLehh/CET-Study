// 仅模拟本机存储和页面事件，读写都复制数据，避免内存引用掩盖漏写。
const path = require('node:path')

function setup() {
  // 默认不依赖本机服务，联调用例单独指定地址。
  require('../frontend/utils/api').config.baseUrl = ''
  const storage = new Map()
  const routes = []
  global.wx = {
    getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
    getStorageSync: key => structuredClone(storage.get(key)),
    setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
    removeStorageSync: key => storage.delete(key),
    navigateBack: () => routes.push('back'),
    navigateTo: ({ url }) => routes.push(url),
    switchTab: ({ url }) => routes.push(url),
    showToast() {},
    setNavigationBarTitle() {}
  }
  return { storage, routes }
}

function page(name, options = {}) {
  const file = path.resolve(__dirname, '../frontend/pages', name, name + '.js')
  let instance
  global.Page = config => {
    instance = { ...config, setData(patch) { Object.assign(this.data, patch) } }
  }
  delete require.cache[file]
  require(file)
  instance.onLoad?.(options)
  instance.onShow?.()
  return instance
}

function event(dataset, value) {
  return { currentTarget: { dataset }, detail: { value } }
}

module.exports = { setup, page, event }
