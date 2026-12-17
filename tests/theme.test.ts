import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { icons } from '../plugin/src/board-icons.ts'
import { style } from '../plugin/src/board-style.ts'

const board = style.slice(icons.length)
const sort = readFileSync(new URL('../plugin/src/sort.html', import.meta.url), 'utf8').match(
  /<style>([\s\S]+?)<\/style>/,
)![1]

for (const [name, css] of [
  ['看板和侧栏', board],
  ['阶段排序', sort],
]) {
  test(`${name}随宿主切换明暗模式，不写入 Orca 主题变量`, () => {
    for (const mode of ['light', 'dark']) {
      assert.match(css, new RegExp(`html\\.${mode}\\s*\\{\\s*color-scheme:\\s*${mode};?\\s*\\}`))
    }
    assert.doesNotMatch(css, /--orca-[\w-]+\s*:/)
    assert.doesNotMatch(css, /\.(light|dark)\s+[^\s{]/)
    const tokens = new Set(Array.from(css.matchAll(/var\(--orca-([\w-]+)/g), (match) => match[1]))
    for (const key of ['background', 'foreground', 'font-sans', 'border', 'muted-foreground', 'ring']) {
      assert.ok(tokens.has(key), `缺少 --orca-${key}`)
    }
    for (const key of ['card', 'secondary', 'primary', 'accent']) {
      assert.ok(tokens.has(key) && tokens.has(`${key}-foreground`), `缺少 --orca-${key} 配色`)
    }
  })
}

test('看板主题别名优先读取宿主的配色和控件变量', () => {
  const aliases = {
    bg: 'background',
    text: 'foreground',
    card: 'card',
    'card-text': 'card-foreground',
    primary: 'primary',
    'primary-text': 'primary-foreground',
    control: 'secondary',
    'control-text': 'secondary-foreground',
    popover: 'popover',
    'popover-text': 'popover-foreground',
    input: 'input',
    ring: 'ring',
  }
  for (const [alias, token] of Object.entries(aliases)) {
    assert.match(board, new RegExp(`--${alias}:\\s*var\\(--orca-${token}[,)]`))
  }
})

test('看板、侧栏和弹窗使用对应表面和文字，业务状态色集中在主题层', () => {
  const rules = board.replace(/:root\s*\{[^}]*\}/, '')
  assert.doesNotMatch(rules, /#[\da-f]{3,8}\b|rgba?\(/i)
  assert.match(board, /\.workspace\{[^}]*background:var\(--bg\)/)
  assert.match(board, /\.details\{[^}]*background:var\(--panel\)/)
  assert.match(board, /\.issue\{[^}]*background:var\(--card\)[^}]*color:var\(--card-text\)/)
  assert.match(board, /\.issue\.selected\{[^}]*border-color:var\(--primary\)/)
  assert.match(board, /\.action\.main\{[^}]*background:var\(--primary\)[^}]*color:var\(--primary-text\)/)
  assert.match(board, /\.field\{[^}]*border:1px solid var\(--input\)/)
  assert.match(board, /:focus-visible\{outline:2px solid var\(--ring\)/)
  assert.match(board, /dialog\{[^}]*color:var\(--popover-text\)[^}]*background:var\(--popover\)/)
  assert.match(board, /var\(--orca-font-mono[,)]/)
})

test('需求卡片选中后，已完成的进度段仍使用对应的状态色', () => {
  assert.match(board, /\.c1 \.dashes \.done\{background:var\(--blue\)/)
  assert.match(board, /\.c2 \.dashes \.done\{background:var\(--orange\)/)
  assert.match(board, /\.c3 \.dashes \.done\{background:var\(--ok\)/)
  assert.doesNotMatch(board, /\.selected[^{}]*\.dashes \.done\b/)
})

test('阶段排序的列表、次按钮和保存操作各自使用配套前景色', () => {
  assert.match(sort, /li\s*\{[^}]*color:\s*var\(--orca-card-foreground[,)]/)
  assert.match(sort, /button\s*\{[^}]*color:\s*var\(--orca-secondary-foreground[,)]/)
  assert.match(sort, /#save\s*\{[^}]*color:\s*var\(--orca-primary-foreground[,)]/)
  assert.match(sort, /:focus-visible\s*\{[^}]*var\(--orca-ring[,)]/)
})
