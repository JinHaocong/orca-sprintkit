import { renderGraph } from './center-graph.ts'
import { withoutStage } from './center-delete.ts'
import { renderForms } from './center-forms.ts'
import { centerStyle } from './center-style.ts'
import { showDetail } from './center-detail.ts'
import { mcpChange, mcpMonitor, paintMcp } from './center-mcp.ts'
import { header, hierarchy, prefsPage, scopeOptions, tabList, workflow, type Tab } from './center-view.ts'
import { durations, patchLayer, type Scope, type CenterView, type Edit, type Side } from './center-model.ts'
import { btn, esc, listen, opts, svg } from './center-ui.ts'
import { clearStageFields, graph, resetStage, resolve, stage, stageLabels, type Stage } from './settings.ts'
import type { Args, Catalog } from './domain.ts'

export function mountCenter(container: HTMLElement) {
  let visible = false
  const style = document.createElement('style')
  style.media = 'not all'
  style.textContent = centerStyle
  document.head.append(style)
  container.innerHTML =
    '<main class="cfg">加载配置…</main><dialog></dialog><output class="noticebox" hidden role="status"></output>'
  const root = container.querySelector('main')!
  const dialog = container.querySelector('dialog')!
  const notice = container.querySelector('output')!
  const forms = document.createElement('section')
  forms.className = 'innerForm'
  let view: CenterView,
    draft: Args = {},
    tab: Tab = 'flow',
    selected = '',
    list = false,
    menu = false,
    catalog: Catalog[] = []
  let generation = 0,
    editVersion = 0,
    stale = false,
    pending = false,
    focused = false
  let side: Side | undefined
  let messageTimer = 0
  const dirty = () => Object.keys(draft).length > 0
  const mcp = mcpMonitor(
    async () => {
      const result = await orca.plugin.request(
        'center',
        {
          scope: view.scope,
          command: { op: 'mcpStatus', args: {}, revision: view.revision },
        },
        { timeoutMs: 9000 },
      )
      return result.error ? undefined : result.data
    },
    (state) => paintMcp(root, state, stale || pending, dirty()),
  )
  function monitorMcp() {
    mcp.show(visible && tab === 'prefs' && !pending && !document.hidden)
  }
  function say(x: unknown) {
    notice.hidden = false
    notice.textContent = x instanceof Error ? x.message : String(x)
    clearTimeout(messageTimer)
    messageTimer = window.setTimeout(() => (notice.hidden = true), 4500)
  }
  function guard(work: () => unknown) {
    try {
      const res = work()
      if (res instanceof Promise) void res.catch(say)
    } catch (e) {
      say(e)
    }
  }
  function state() {
    return resolve(patchLayer(view.layers, draft))
  }
  const stages = () => state().values.stages as Stage[]
  function indicators() {
    if (tab === 'prefs') paintMcp(root, mcp.current, stale || pending, dirty())
    const bar = root.querySelector<HTMLElement>('#changes')
    if (bar) bar.textContent = stale ? '配置已变化，请刷新核对' : dirty() ? '有未保存更改' : ''
    const undo = root.querySelector<HTMLButtonElement>('[data-cmd="undo"]')
    if (undo) {
      undo.hidden = !(dirty() || stale)
      undo.textContent = stale ? '重新读取' : '放弃修改'
    }
  }
  function change(patch: Args) {
    if (pending || stale) throw Error('请先完成当前操作或刷新配置')
    if (Object.hasOwn(patch, 'stages')) clearStageFields(draft)
    Object.assign(draft, patch)
    editVersion++
    indicators()
  }
  function update(fields: Args) {
    const old = { ...draft }
    try {
      change(fields)
      state()
    } catch (e) {
      draft = old
      indicators()
      throw e
    }
    draw()
  }
  function restore(keys: string[]) {
    update(Object.fromEntries(keys.map((k) => [k, null])))
  }
  function inheritStage(id: string) {
    const inherited = resolve(view.layers.slice(0, -1)).values.stages as Stage[]
    if (!inherited.some((row) => row.id === id)) throw Error('此阶段由当前范围创建，上级没有相同 ID 的阶段')
    update(resetStage(patchLayer(view.layers, draft).at(-1)!.values, id))
  }
  function pop(title: string, body: string, apply?: () => unknown, label = '确认应用') {
    if (dialog.open) dialog.close()
    dialog.className = ''
    dialog.innerHTML =
      '<h2>' +
      esc(title) +
      '</h2>' +
      body +
      '<p class="problem" role="alert"></p><div class="buttons">' +
      btn('cancel', apply ? '取消' : '关闭') +
      (apply ? btn('accept', esc(label), 'action main') : '') +
      '</div>'
    dialog.querySelector<HTMLButtonElement>('[data-cmd=cancel]')!.onclick = () => dialog.close()
    const yes = dialog.querySelector<HTMLButtonElement>('[data-cmd=accept]')
    if (yes && apply)
      yes.onclick = async () => {
        if (yes.disabled) return
        yes.disabled = true
        try {
          await apply()
          if (yes.isConnected) dialog.close()
        } catch (err) {
          if (yes.isConnected) dialog.querySelector('.problem')!.textContent = (err as Error).message
          else say(err)
        } finally {
          yes.disabled = false
        }
      }
    dialog.showModal()
  }
  function readInput(key: string) {
    return dialog.querySelector<HTMLInputElement>('[name="' + key + '"]')!.value.trim()
  }
  const field = (key: string, title: string, value = '') =>
    '<label class="editrow">' + title + '<input name="' + key + '" value="' + esc(value) + '"></label>'
  async function load(scope?: Scope, drop = false) {
    const current = ++generation
    const started = editVersion
    const result = await orca.plugin.request('center', scope ? { scope } : {})
    if (current !== generation) return
    if (!result.view) throw Error(result.error || '配置不可用')
    if ((!drop && dirty()) || started !== editVersion) {
      stale = true
      indicators()
      return
    }
    if (JSON.stringify(view?.scope) !== JSON.stringify(result.view.scope)) catalog = []
    // 隔离帧的宿主对象可能来自另一 JS 上下文。先复制到本帧，再进行模板的纯数据校验。
    view = structuredClone(result.view)
    draft = {}
    stale = false
    menu = false
    editVersion++
    draw()
  }
  function reload(scope?: Scope) {
    const run = () => load(scope, true)
    if (dirty()) pop('放弃未保存更改？', '<p>继续会丢弃当前草稿，不会更改已保存配置。</p>', run, '放弃并继续')
    else guard(run)
  }
  async function request(op: string, args: Args = {}, confirm?: string) {
    const rev = view.revision
    const command = { op, args, revision: rev, ...(confirm ? { confirm } : {}) }
    try {
      const result = await orca.plugin.request(
        'center',
        { scope: view.scope, command },
        { timeoutMs: 120000 },
      )
      if (result.error) throw Error(result.error)
      return result
    } catch (error) {
      if (op === 'bridge') throw Error('无法确认本机 MCP 变更，请重新读取配置并核实桥接状态。')
      throw error
    }
  }
  async function preview(op: string, args: Args) {
    if (stale || pending) throw Error('配置已变化或正在保存，请先核对')
    if (!['config', 'savePreset'].includes(op) && dirty()) throw Error('请先保存或放弃当前草稿')
    const target = view,
      changeId = editVersion
    const result = await request(op, args)
    if (
      !result.confirm ||
      target !== view ||
      changeId !== editVersion ||
      (op === 'bridge' && tab !== 'prefs')
    )
      throw Error('变更已失效，请重新预览')
    const version = result.confirm
    const local = op === 'bridge' ? mcpChange(args.enabled === true) : undefined
    const hint = op === 'config' ? '保存前请核对作用范围和修改内容。' : ''
    pop(
      local?.title || (op === 'deletePreset' ? '删除预设「' + String(args.name) + '」？' : '核对本次变更'),
      '<p>' +
        esc(local?.scope || (op === 'deletePreset' ? '我的预设 · 本机' : hierarchy(view).title)) +
        '</p><pre>' +
        esc(local?.detail || result.preview) +
        '</pre><p class="subt">' +
        (local?.hint || hint) +
        '</p>',
      async () => {
        if (view !== target || stale || editVersion !== changeId)
          throw Error('草稿或作用范围已变化，请重新预览')
        pending = true
        if (local) mcp.show(false)
        try {
          const saved = await request(op, args, version)
          if (op === 'savePreset' && dirty()) {
            view.revision = saved.revision
            view.saved[String(args.name)] = args.fields as Args
            say('已另存预设，草稿尚未应用')
            draw()
          } else {
            await load(target.scope, true)
            if (op === 'deletePreset') return say('已删除本机预设，已应用的配置保留')
            if (local) return say(args.enabled ? '已开启本机 MCP，正在核对状态' : '已关闭本机 MCP')
            say(
              view.access?.issue && !view.access.path
                ? '配置已保存，入口未绑定。请检查文件冲突或目录权限后重试。'
                : '已保存',
            )
          }
        } finally {
          pending = false
          monitorMcp()
        }
      },
      op === 'deletePreset' ? '确认删除' : '确认应用',
    )
  }
  function saveAs() {
    pop(
      '另存为预设',
      field('name', '预设名称') + '<p class="subt">仅保存配置，包含当前草稿，不会复制会话或授予权限。</p>',
      () => preview('savePreset', { name: readInput('name'), fields: state().values }),
      '预览',
    )
  }
  function applyPreset(args: Args) {
    if (dirty()) throw Error('请先保存或放弃正在编辑的更改')
    return preview('config', args)
  }
  async function transfer(op: 'import' | 'export', bundle?: unknown) {
    if (op === 'import') return applyPreset({ bundle })
    if (dirty()) throw Error('请先保存或放弃当前草稿')
    const target = view
    const result = await request('export', { sanitize: true })
    if (target !== view) throw Error('作用范围已变化')
    const removed = (result.data as { omitted?: string[] }).omitted || []
    const info = removed.length
      ? '已移除或替换可能含有私人信息的内容。请在分享前核对以下字段。'
      : '未发现常见敏感信息，分享前请复核自定义提示词和路径。'
    pop(
      '导出当前配置',
      '<p>' +
        esc(hierarchy(view).title) +
        ' · 仅导出已保存的配置。</p><p>' +
        info +
        '</p>' +
        (removed.length ? '<pre>' + esc(removed.join('、')) + '</pre>' : '') +
        '<details><summary>查看将要导出的内容</summary><pre>' +
        esc(JSON.stringify(result.data, null, 2)) +
        '</pre></details>',
      async () => {
        if (!orca.files) throw Error('当前环境不支持另存为')
        if (target !== view || stale || dirty()) throw Error('配置已变化，请重新预览导出')
        const res = await orca.files.saveAs({
          suggestedName: 'sprintkit.json',
          mimeType: 'application/json',
          data: JSON.stringify(result.data, null, 2),
        })
        if (res.status === 'saved') say('已导出预设')
      },
      '另存为',
    )
  }
  async function discover() {
    const target = view
    say('正在查询主机模型，可能短暂启动发现会话…')
    const result = await request('discover')
    if (target !== view) return
    catalog = (result.data as Catalog[]) || []
    draw()
    say(catalog.length ? '模型目录已刷新' : '未发现智能体，继续沿用已保存设置')
  }
  function access() {
    if (view.scope.level !== 'iteration') {
      const { options, scopes } = scopeOptions(view)
      const iterations = Object.fromEntries(
        Object.entries(options).filter(([k]) => scopes[Number(k)].level === 'iteration'),
      )
      if (!Object.keys(iterations).length) throw Error('请先登记迭代')
      pop(
        '选择要管理的迭代',
        '<label class="editrow">迭代<select name="iteration">' + opts(iterations, '') + '</select></label>',
        async () => {
          if (dirty()) throw Error('请先保存或放弃草稿')
          await load(scopes[Number(readInput('iteration'))], true)
          access()
        },
        '查看授权',
      )
      return
    }
    const a = view.access!
    const current = a.ended
      ? '已结束协作'
      : a.until > Date.now()
        ? durations[a.mode as keyof typeof durations] +
          (a.until < 8640000000000000 ? ' · ' + new Date(a.until).toLocaleString() + ' 到期' : '')
        : '尚未授权或已到期'
    const mode = state().values.roleDuration as keyof typeof durations
    pop(
      '角色授权 · ' + hierarchy(view).title,
      '<p>当前状态　' +
        esc(current) +
        '</p><p>默认期限　' +
        esc(durations[mode]) +
        '</p><p>仅本次操作需在交接或派工时单独确认。撤销后保留已经派出的任务及会话。</p><div class="buttons">' +
        (a.ended
          ? btn('reopen', '重新开放协作')
          : (mode === 'once' ? '' : btn('grant', '按默认期限授权')) +
            btn('revoke', '撤销授权') +
            btn('end', '结束本版协作')) +
        '</div>',
    )
    dialog.querySelectorAll<HTMLButtonElement>('.buttons:first-of-type button').forEach(
      (b) =>
        (b.onclick = () =>
          guard(() =>
            preview('authorizeRoles', {
              enabled: b.dataset.cmd === 'grant',
              ...(b.dataset.cmd === 'end'
                ? { end: true }
                : b.dataset.cmd === 'reopen'
                  ? { reopen: true }
                  : {}),
            }),
          )),
    )
  }
  function addStage() {
    const all = stages()
    pop(
      '添加阶段',
      field('label', '阶段名称') +
        field('id', '阶段标识', 'stage' + (all.length + 1)) +
        '<label class="editrow">前置阶段<select name="dep">' +
        opts({ '': '无', ...Object.fromEntries(all.map((x) => [x.id, x.label])) }, selected) +
        '</select></label>',
      () => {
        const dep = readInput('dep')
        const next = stage(readInput('id'), readInput('label'), dep ? [dep] : [])
        graph([...all, next])
        selected = next.id
        update({ stages: [...all, next] })
      },
      '加入草稿',
    )
  }
  function editStage(s: Stage) {
    const all = stages()
    const toggles = (key: string, title: string, checked: boolean) =>
      '<label class="editrow">' +
      esc(title) +
      '<input type="checkbox" name="' +
      esc(key) +
      '" ' +
      (checked ? 'checked' : '') +
      '></label>'
    pop(
      '阶段规则',
      field('label', '阶段名称', s.label) +
        '<label class="editrow">角色职责<textarea rows="4" name="prompt">' +
        esc(s.prompt) +
        '</textarea></label>' +
        field('skills', '技能（逗号分隔）', s.skills.join(', ')) +
        field('inputs', '必需资料', s.inputs.join(', ')) +
        field('output', '输出要求', s.output) +
        field('start', '启动条件', s.start) +
        field('complete', '完成条件', s.complete) +
        field('retry', '重试上限', String(s.retry)) +
        '<label class="editrow">执行范围<select name="side">' +
        opts({ all: '全部', frontend: '前端', backend: '后端', both: '双端' }, s.side) +
        '</select></label>' +
        toggles('reuse', '返工复用原会话', s.reuse) +
        toggles('write', '允许写入', s.write) +
        field('paths', '仓内路径', s.paths.join(', ')) +
        '<strong>前置阶段</strong>' +
        all
          .filter((x) => x.id !== s.id)
          .map((x) => toggles('dep-' + x.id, x.label, s.deps.includes(x.id)))
          .join(''),
      () => {
        const flag = (k: string) => dialog.querySelector<HTMLInputElement>('[name="' + k + '"]')!.checked
        const fields: Args = {}
        for (const k of ['label', 'prompt', 'start', 'complete', 'output', 'side']) fields[k] = readInput(k)
        for (const k of ['skills', 'paths', 'inputs'])
          fields[k] = readInput(k)
            .split(/[,，\n]/)
            .map((x) => x.trim())
            .filter(Boolean)
        Object.assign(fields, {
          retry: Number(readInput('retry')),
          reuse: flag('reuse'),
          write: flag('write'),
          deps: all.filter((x) => x.id !== s.id && flag('dep-' + x.id)).map((x) => x.id),
        })
        patch(s, fields)
      },
      '加入草稿',
    )
  }
  function patch(s: Stage, fields: Args) {
    const changed = Object.entries(fields).filter(
      ([k, v]) => Object.hasOwn(stageLabels, k) && JSON.stringify(s[k as keyof Stage]) !== JSON.stringify(v),
    )
    const patch = Object.fromEntries(changed.map(([k, v]) => ['role.' + s.id + '.' + k, v]))
    if (Object.keys(patch).length) update(patch)
  }
  function showSheet() {
    if (!side) return
    if (dialog.open) dialog.close()
    dialog.className = 'sheet'
    showDetail(dialog, side, (x) => guard(() => edit(x)))
    dialog.showModal()
  }
  function deleteStage(id: string) {
    const { rows, target, dependants, parents } = withoutStage(stages(), id)
    const original = editVersion
    const affected = dependants.length
      ? '「' +
        dependants.map((x) => x.label).join('、') +
        '」' +
        (parents.length
          ? '将改为依赖「' + parents.map((x) => x.label).join('、') + '」。'
          : '将移除此项前置条件。')
      : '没有其他阶段依赖它。'
    pop(
      '删除阶段「' + target.label + '」？',
      '<p>' +
        esc(hierarchy(view).title) +
        '</p><p>' +
        esc(affected) +
        '</p><p>只修改草稿。保存后影响后续执行，已有会话和记录保留。</p>',
      () => {
        if (stale || original !== editVersion) throw Error('配置已变化，请重新选择')
        if (selected === id) selected = dependants[0]?.id || parents.at(-1)?.id || rows[0].id
        update({ stages: rows })
      },
      '从草稿删除',
    )
  }
  function edit(x: Edit) {
    if (!visible) return
    if (!side || x.id !== side.id || x.action === 'seen' || stale || pending) return
    focused = true
    if (dialog.open && dialog.className !== 'sheet') return
    if (x.action === 'close') {
      dialog.close()
      focused = false
      void orca.plugin.request('centerRelay', { activate: false }).catch(say)
      return
    }
    if (x.action === 'access') return access()
    const s = side.stage
    if (!s || s.id !== x.stage) return
    switch (x.action) {
      case 'rules':
        return editStage(s)
      case 'reset':
        return inheritStage(s.id)
      case 'discover':
        return discover()
      case 'patch':
        if (x.fields) patch(s, x.fields)
        break
      case 'remove':
        return deleteStage(s.id)
    }
  }
  function relay() {
    if (!side || !focused || !visible) return
    void orca.plugin
      .request('centerRelay', { display: side })
      .catch(() => say('右栏未连接，可点击画布工具栏的阶段配置。'))
  }
  function nextSide(all: Stage[], values: Args, sources: Record<string, string>) {
    const stage = tab === 'flow' ? all.find((x) => x.id === selected) : undefined
    const { title, trail } = hierarchy(view)
    const s = view.scope
    const full = all.some((x) => x.side === 'frontend') && all.some((x) => x.side === 'backend')
    const label = stage
      ? s.level === 'iteration'
        ? trail[1] +
          '　/　' +
          { frontend: '前端', backend: '后端', both: '双端', all: full ? '全栈需求' : '通用' }[stage.side]
        : title
      : s.level === 'personal'
        ? '应用到所有项目'
        : '当前范围 · ' + title
    const parent = view.layers.at(-1)!
    const path = ['Standard', '个人偏好', ...trail]
    const choices = view.choices
    if (!trail.length && choices.project.length === 1) path[2] = choices.project[0].title
    for (const [index, level] of [
      [3, 'iteration'],
      [4, 'ticket'],
    ] as const) {
      const scopeId = index === 3 ? s.project : s.iteration
      const rows = choices[level].filter((r) =>
        scopeId ? r.parent === scopeId : choices[level].length === 1,
      )
      if (rows.length === 1 && !path[index]) path[index] = rows[0].title
    }
    side = {
      id: Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
      revision: view.revision,
      scope: s,
      title: label,
      hierarchy: path,
      stage,
      labels: all.map(({ id, label }) => ({ id, label })),
      catalog,
      duration: String(values.roleDuration),
      customized:
        !!stage &&
        Object.keys(stageLabels).some((k) => sources['role.' + stage.id + '.' + k] === parent.label),
    }
    if (dialog.open && dialog.className === 'sheet') showDetail(dialog, side, (x) => guard(() => edit(x)))
    relay()
  }
  function draw() {
    const { values, sources } = state()
    const all = values.stages as Stage[]
    if (!all.some((x) => x.id === selected)) selected = all.find((x) => x.id === 'risk')?.id || all[0].id
    const scroll = root.querySelector('.ctabs')?.scrollLeft || 0
    root.innerHTML = header(view, tab)
    root.querySelector('.ctabs')!.scrollLeft = scroll
    const detailButton = btn('detail', svg('sliders', 16), 'inln', '阶段配置与继承详情')
    root.querySelector('.strip')!.insertAdjacentHTML('beforeend', detailButton)
    if (tab === 'flow') {
      const local = patchLayer(view.layers, draft).at(-1)!.values
      const reset = Object.keys(local).some(
        (k) => k === 'workflow' || k === 'stages' || k === 'stageOrder' || k.startsWith('role.'),
      )
      root.insertAdjacentHTML('beforeend', workflow(view, values, list, menu, reset))
      const canvas = root.querySelector<HTMLElement>('#graph')!
      canvas.dataset.graphKey = JSON.stringify(view.scope)
      renderGraph(
        canvas,
        all,
        selected,
        list,
        (id) => {
          if (selected === id) return showSheet()
          selected = id
          draw()
        },
        (rows) => {
          graph(rows)
          if (rows.every((s, n) => s.id === all[n]?.id)) {
            const fields = Object.fromEntries(
              rows.flatMap((s, n) =>
                JSON.stringify(s.deps) === JSON.stringify(all[n].deps)
                  ? []
                  : [['role.' + s.id + '.deps', s.deps]],
              ),
            )
            if (Object.keys(fields).length) update(fields)
          } else update({ stageOrder: rows.map((row) => row.id) })
        },
        say,
        (id) => guard(() => deleteStage(id)),
      )
    } else if (tab === 'prefs') root.insertAdjacentHTML('beforeend', prefsPage(view, values, menu))
    else {
      root.append(forms)
      renderForms(forms, tab, {
        values: structuredClone(values),
        sources,
        saved: view.saved,
        catalog,
        change,
        restore: (keys) => guard(() => restore(keys)),
        inheritStage: (id) => guard(() => inheritStage(id)),
        preset: (name) => guard(() => applyPreset({ preset: name })),
        removePreset: (name) => guard(() => preview('deletePreset', { name })),
        saveAs: () => guard(saveAs),
        transfer: (op, bundle) => guard(() => transfer(op, bundle)),
        discover: () => guard(discover),
        fail: say,
      })
    }
    monitorMcp()
    indicators()
    nextSide(all, values, sources)
  }
  function selectTab(next: Tab) {
    const old = tab
    tab = next
    try {
      draw()
    } catch (e) {
      tab = old
      throw e
    }
    root.querySelector('.ctab.now')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function handle(key: string, v?: string) {
    if (key === 'retry') return load()
    if (!view || pending) return
    const wasOpen = menu
    menu = false
    if (key === 'scope' && v !== undefined) {
      const target = scopeOptions(view).scopes[Number(v)]
      const picker = root.querySelector<HTMLSelectElement>('[data-pick=scope]')
      if (picker) picker.value = scopeOptions(view).selected
      if (target) return reload(target)
    }
    if (key === 'undo') return reload(view.scope)
    if (key === 'mcp-refresh' && tab === 'prefs') return mcp.refresh()
    if (key === 'mcp-switch' && tab === 'prefs') {
      if (!mcp.current.status) throw Error('请先刷新 MCP 状态')
      return preview('bridge', { enabled: !mcp.current.status.enabled })
    }
    if (key === 'save') {
      if (!dirty()) return say('当前配置没有更改')
      state()
      return preview('config', { fields: structuredClone(draft) })
    }
    if (key.startsWith('tab-') && tabList.includes(key.slice(4) as Tab)) return selectTab(key.slice(4) as Tab)
    if (key === 'prefs') return selectTab('prefs')
    if (key === 'detail') return showSheet()
    if (key === 'duration') {
      menu = !wasOpen
      draw()
      root.querySelector<HTMLElement>('.poprow.chosen')?.focus({ preventScroll: true })
      return
    }
    if (key.startsWith('duration-')) return update({ roleDuration: key.slice(9) })
    if (key === 'saveAs') return saveAs()
    if (key === 'add') return addStage()
    if (key === 'restoreFlow') {
      const original = editVersion
      return pop(
        view.scope.level === 'personal' ? '恢复默认流程？' : '恢复上级流程？',
        '<p>' +
          esc(hierarchy(view).title) +
          '</p><p>移除当前范围的工作流、阶段和阶段角色配置，重新继承流程。保留命名、模板、预设库及执行记录。保存更改后生效。</p>',
        () => {
          if (stale || original !== editVersion) throw Error('配置已变化，请重新选择')
          restore(['stages', 'workflow'])
        },
        '恢复到草稿',
      )
    }
    if (key === 'preset' && v) {
      const picker = root.querySelector<HTMLSelectElement>('[data-pick=preset]')
      if (picker) picker.value = ''
      return applyPreset({ preset: v })
    }
    if (key === 'canvas' || key === 'list') {
      list = key === 'list'
      draw()
      return
    }
    if (key === 'parent')
      return reload({ level: 'iteration', project: view.scope.project, iteration: view.scope.iteration })
    if (key === 'autoBoard') return update({ autoBoard: !state().values.autoBoard })
    if (key === 'bind') {
      if (draft.autoBoard === true) return preview('config', { fields: structuredClone(draft) })
      return preview('boardPath', { auto: true })
    }
    if (key === 'independent') {
      const all = stages(),
        on = !all.every((s) => s.independent !== false)
      return update(Object.fromEntries(all.map((s) => ['role.' + s.id + '.independent', on])))
    }
    if (key === 'keepAll') {
      const all = stages(),
        on = !all.every((s) => s.keep)
      return update(Object.fromEntries(all.map((s) => ['role.' + s.id + '.keep', on])))
    }
    if (key === 'defaults')
      return restore(
        view.scope.level === 'ticket' ? ['browser', 'replyStyle'] : ['browser', 'taskSource', 'replyStyle'],
      )
    if (key === 'sources') {
      const { sources } = state()
      return pop(
        '配置来源',
        '<pre>' +
          Object.entries({
            browser: '默认浏览器',
            taskSource: '首选任务来源',
            replyStyle: '回复风格',
            autoBoard: '自动绑定看板入口',
            roleDuration: '角色授权有效期',
            workflow: '工作流',
          })
            .map(([k, t]) => t + '　·　' + esc(sources[k]))
            .join('\n') +
          '</pre>' +
          btn('inherit', '恢复入口和授权期限的继承', 'action') +
          '<p class="subt">在角色、命名和模板页可逐项恢复。</p>',
      )
    }
    if (key === 'browser' || key === 'taskSource' || key === 'replyStyle') return update({ [key]: v })
  }
  listen(root, (key, v) => guard(() => handle(key, v)))
  dialog.addEventListener('click', (e) => {
    if ((e.target as HTMLElement)?.closest('[data-cmd=inherit]')) {
      dialog.close()
      guard(() =>
        restore(view.scope.level === 'ticket' ? ['browser', 'replyStyle'] : ['autoBoard', 'roleDuration']),
      )
    }
  })
  document.addEventListener('pointerdown', (e) => {
    if (menu && !(e.target as Element).closest('.dropdown,[data-cmd=duration]')) {
      menu = false
      root.querySelector('.dropdown')?.remove()
      root.querySelector('.picked')?.classList.remove('picked')
    }
  })
  document.addEventListener('keydown', (e) => {
    if (menu && e.key === 'Escape') {
      menu = false
      draw()
    }
  })
  orca.plugin.on('centerEdit', (x) => guard(() => edit(x)))
  orca.plugin.on('changed', ({ revision }) => {
    if (!view || pending || revision <= view.revision) return
    if (tab === 'prefs') {
      // 旧管理面板也能切换全局桥接。立即废弃先前的状态回执，保留本页编辑。
      mcp.show(false)
      monitorMcp()
    }
    if (dirty() || dialog.open) {
      stale = true
      indicators()
      return
    }
    if (visible) guard(() => load(view.scope))
  })
  window.addEventListener('focus', () => {
    if (!visible) return
    focused = true
    relay()
  })
  window.addEventListener('blur', () => {
    focused = false
  })
  document.addEventListener('visibilitychange', monitorMcp)
  window.addEventListener('pageshow', monitorMcp)
  window.addEventListener('pagehide', () => {
    mcp.show(false)
    void orca.plugin.request('centerRelay', { activate: false }).catch(() => {})
  })
  return {
    dirty: () => dirty() || pending || dialog.open,
    busy: () => pending,
    show: async (scope?: Scope) => {
      visible = focused = true
      style.media = 'all'
      if (view && dirty()) {
        monitorMcp()
        indicators()
        relay()
        return
      }
      try {
        await load(scope)
      } catch (e) {
        root.innerHTML = '<p>' + esc((e as Error).message) + '</p>' + btn('retry', '重新读取')
      }
    },
    hide: () => {
      visible = focused = false
      style.media = 'not all'
      generation++
      mcp.show(false)
      void orca.plugin.request('centerRelay', { activate: false }).catch(() => {})
    },
  }
}
