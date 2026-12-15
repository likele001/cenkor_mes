// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
import { createApp } from 'vue'
// Element Plus 改为按需引入：模板组件与指令由 unplugin-vue-components 自动引入并注入样式。
// 编程式 API（ElMessage / ElMessageBox）在各文件显式 import，样式需在此手动引入副作用。
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
// 暗色主题 CSS 变量为全局能力，需保留
import 'element-plus/theme-chalk/dark/css-vars.css'
import { createPinia } from 'pinia'
import { initAdminTheme } from '@/composables/useAdminTheme'
import { initAdminSkin } from '@/composables/useAdminSkin'
import { i18n } from '@/locales'
import './style.css'
import App from './App.vue'
import router from './router'
import { installChunkReloadHandlers } from '@/utils/chunk-reload'
import { installExtensionBridge } from '@/utils/extensionBridge'
import { setupExtensionLoader } from '@/utils/extensionLoader'
import {
  bootstrapDesktop,
  getShellMode,
  shouldRedirectToActivate,
} from '@/utils/desktop'

initAdminTheme()
initAdminSkin()
installChunkReloadHandlers()

// 扩展宿主运行时：暴露共享 Vue + Element Plus 组件、请求/提示桥，并安装插件注册桥。
// 插件脚本以 Blob 注入，无法 import 宿主模块；缺任一桥都会导致扩展页只剩「共 0 条」。
installExtensionBridge()
setupExtensionLoader({ router })

// 桌面壳启动引导：先确定服务器地址与看板令牌，再挂载应用。
// 顺序不能反——挂载后再改 baseURL，首屏的接口已经打到 tauri.localhost 了。
async function bootstrap() {
  const result = await bootstrapDesktop()

  // 未配置 / 未激活 / 令牌被吊销 → 进激活页。
  // 服务器暂时不可达（unreachable）不跳：一次网络抖动不该把 7×24 大屏踢到配置界面。
  if (shouldRedirectToActivate(result)) {
    location.replace('/activate.html')
    return
  }

  // 形态决定落地页：工位机进管理端主界面（左侧菜单即多模块入口），看板机直接进大屏。
  // 只在没有 hash 时决定，用户自己点过的路由不覆盖。
  if (!location.hash || location.hash === '#' || location.hash === '#/') {
    location.hash = getShellMode() === 'board' ? '#/dashboard/screen' : '#/dashboard'
  }

  const app = createApp(App)
  app.use(createPinia())
  app.use(router)
  app.use(i18n)
  app.mount('#app')
}

void bootstrap()
