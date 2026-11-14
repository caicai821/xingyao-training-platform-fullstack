'use strict'

/**
 * 渲染进程与主进程之间的最小桥接。
 * 只暴露白名单方法，不交出 require / fs 等能力。
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('xingyao', {
  isDesktop: true,
  getInfo: () => ipcRenderer.invoke('desktop:info'),
  getSceneConfig: () => ipcRenderer.invoke('desktop:scene-config:get'),
  saveSceneConfig: (payload) => ipcRenderer.invoke('desktop:scene-config:set', payload),
  testSceneConfig: (payload) => ipcRenderer.invoke('desktop:scene-config:test', payload),
  getAiConfig: () => ipcRenderer.invoke('desktop:ai-config:get'),
  saveAiConfig: (payload) => ipcRenderer.invoke('desktop:ai-config:set', payload),
  restartBackend: () => ipcRenderer.invoke('desktop:restart-backend'),
  openLogs: () => ipcRenderer.invoke('desktop:open-logs'),
  openExternal: (url) => ipcRenderer.invoke('desktop:open-external', url),
})
