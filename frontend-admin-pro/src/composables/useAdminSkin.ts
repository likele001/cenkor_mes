import { computed, ref } from 'vue'

/** 皮肤：只换品牌主色（Element Plus 主色与站点 --brand-* 全部由它派生） */
export type SkinKey =
  | 'teal'
  | 'blue'
  | 'violet'
  | 'green'
  | 'orange'
  | 'rose'
  | 'graphite'
  | 'cyan'
  | 'indigo'
  | 'forest'
  | 'amber'
  | 'pink'
  | 'wine'
  | 'navy'

export type Skin = {
  key: SkinKey
  name: string
  primary: string
  hover: string
  weak: string
  line: string
  light3: string
  light5: string
}

export const SKINS: Skin[] = [
  { key: 'teal', name: '青墨（默认）', primary: '#0f6f8f', hover: '#0d5c76', weak: '#e8f3f7', line: '#bfdbe3', light3: '#4e97ac', light5: '#86bcc9' },
  { key: 'blue', name: '靛蓝', primary: '#2563eb', hover: '#1d4ed8', weak: '#eef2ff', line: '#c7d2fe', light3: '#60a5fa', light5: '#93c5fd' },
  { key: 'violet', name: '紫罗兰', primary: '#7c3aed', hover: '#6d28d9', weak: '#f5f3ff', line: '#ddd6fe', light3: '#a78bfa', light5: '#c4b5fd' },
  { key: 'green', name: '松绿', primary: '#059669', hover: '#047857', weak: '#ecfdf5', line: '#a7f3d0', light3: '#34d399', light5: '#6ee7b7' },
  { key: 'orange', name: '暖橙', primary: '#ea580c', hover: '#c2410c', weak: '#fff7ed', line: '#fed7aa', light3: '#fb923c', light5: '#fdba74' },
  { key: 'rose', name: '玫红', primary: '#e11d48', hover: '#be123c', weak: '#fff1f2', line: '#fecdd3', light3: '#fb7185', light5: '#fda4af' },
  { key: 'graphite', name: '石墨', primary: '#334155', hover: '#1e293b', weak: '#f1f5f9', line: '#cbd5e1', light3: '#64748b', light5: '#94a3b8' },
  { key: 'cyan', name: '天青', primary: '#0891b2', hover: '#0e7490', weak: '#ecfeff', line: '#a5f3fc', light3: '#22d3ee', light5: '#67e8f9' },
  { key: 'indigo', name: '深靛', primary: '#4f46e5', hover: '#4338ca', weak: '#eef2ff', line: '#c7d2fe', light3: '#818cf8', light5: '#a5b4fc' },
  { key: 'forest', name: '森绿', primary: '#15803d', hover: '#166534', weak: '#f0fdf4', line: '#bbf7d0', light3: '#4ade80', light5: '#86efac' },
  { key: 'amber', name: '琥珀', primary: '#b45309', hover: '#92400e', weak: '#fffbeb', line: '#fde68a', light3: '#fbbf24', light5: '#fcd34d' },
  { key: 'pink', name: '樱花', primary: '#db2777', hover: '#be185d', weak: '#fdf2f8', line: '#fbcfe8', light3: '#f472b6', light5: '#f9a8d4' },
  { key: 'wine', name: '酒红', primary: '#9f1239', hover: '#881337', weak: '#fff1f2', line: '#fecdd3', light3: '#fb7185', light5: '#fda4af' },
  { key: 'navy', name: '藏青', primary: '#1e3a8a', hover: '#1e40af', weak: '#eff6ff', line: '#bfdbfe', light3: '#60a5fa', light5: '#93c5fd' },
]

/** 首次进入的默认皮肤（lightmes 同款暖橙） */
const DEFAULT_SKIN: SkinKey = 'orange'
const STORAGE_KEY = 'cenkormes-admin-skin'
const skin = ref<SkinKey>(DEFAULT_SKIN)
let initialized = false

function applySkin(key: SkinKey) {
  const s = SKINS.find((x) => x.key === key) || SKINS.find((x) => x.key === DEFAULT_SKIN) || SKINS[0]
  const root = document.documentElement.style
  root.setProperty('--brand-primary', s.primary)
  root.setProperty('--brand-primary-hover', s.hover)
  root.setProperty('--brand-primary-weak', s.weak)
  root.setProperty('--brand-primary-line', s.line)
  root.setProperty('--el-color-primary', s.primary)
  root.setProperty('--el-color-primary-light-3', s.light3)
  root.setProperty('--el-color-primary-light-5', s.light5)
  root.setProperty('--el-color-primary-light-7', s.line)
  root.setProperty('--el-color-primary-light-9', s.weak)
  root.setProperty('--el-color-primary-dark-2', s.hover)
  localStorage.setItem(STORAGE_KEY, s.key)
  skin.value = s.key
}

export function initAdminSkin() {
  if (initialized) return
  const saved = localStorage.getItem(STORAGE_KEY) as SkinKey | null
  applySkin(saved && SKINS.some((s) => s.key === saved) ? saved : DEFAULT_SKIN)
  initialized = true
}

export function useAdminSkin() {
  initAdminSkin()
  return {
    skin,
    skins: SKINS,
    setSkin: applySkin,
    current: computed(() => SKINS.find((s) => s.key === skin.value) || SKINS[0]),
    defaultSkin: DEFAULT_SKIN,
  }
}
