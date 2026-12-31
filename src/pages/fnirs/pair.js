import { renderPair } from './pairOverview.ts'

// 脚本、测评原始数据和解读文案均留在工作线程，导出的是可离线打印的静态文档。
self.onmessage = ({ data }) => {
  try {
    const file = new Blob([renderPair(data)], { type: 'text/html;charset=utf-8' })
    self.postMessage({ file })
  } catch (e) {
    self.postMessage({ error: '报告排版失败：' + e.message })
  }
}
