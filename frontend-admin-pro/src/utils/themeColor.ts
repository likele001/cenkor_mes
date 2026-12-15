/**
 * 读取当前皮肤主色。
 * ECharts 这类 canvas 图表拿不到 CSS 变量，需要运行时把 `--brand-primary` 取出来用。
 * 换配色后调用方重算即可（computed 里引用 skin.value 保证响应）。
 */
function readVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = Number.parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** 品牌主色；传 alpha 时返回 rgba 形式（0~1） */
export function brandColor(alpha = 1): string {
  const hex = readVar('--brand-primary', '#0f6f8f')
  if (alpha >= 1) return hex
  if (!hex.startsWith('#')) return hex
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** Element Plus 的浅色阶（light-3 / light-5），用于次要曲线与边框 */
export function brandColorLight(level: 3 | 5 = 3): string {
  return readVar(`--el-color-primary-light-${level}`, level === 3 ? '#4e97ac' : '#86bcc9')
}
