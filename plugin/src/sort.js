const get = (selector) => document.querySelector(selector)
const notice = get('#notice'),
  save = get('#save'),
  list = get('ol')
let rows = [],
  project,
  revision,
  confirmId,
  drag
async function request(input) {
  const answer = await window.orca.plugin.request('sprintkit', input)
  if (answer.error) throw Error(answer.error)
  return answer
}
async function load() {
  const { state } = await request({ op: 'read' })
  project = state.projects.find((p) => p.id === state.selected)
  rows = []
  draw()
  if (!project) throw Error('请先在迭代协作面板接入项目')
  const res = await request({ op: 'effective', args: { project: project.id } })
  revision = res.state.revision
  rows = res.data.values.stages
  get('#project').textContent = project.name
  draw()
}
function move(from, to) {
  if (!Number.isInteger(from) || from < 0 || from >= rows.length || to < 0 || to >= rows.length) return
  rows.splice(to, 0, rows.splice(from, 1)[0])
  draw()
}
function draw() {
  list.replaceChildren()
  confirmId = undefined
  save.textContent = '预览顺序'
  save.disabled = !rows.length
  notice.textContent = ''
  rows.forEach((row, i) => {
    const li = document.createElement('li'),
      body = document.createElement('div'),
      desc = document.createElement('small')
    li.draggable = true
    body.textContent = i + 1 + ' · ' + row.label
    desc.textContent =
      (row.enabled ? '' : '已停用 · ') +
      (row.deps.length
        ? '前置 ' + row.deps.map((id) => rows.find((x) => x.id === id)?.label).join(' / ')
        : '无前置')
    body.append(desc)
    li.append(body)
    for (const d of [-1, 1]) {
      const b = document.createElement('button')
      b.textContent = d === 1 ? '↓' : '↑'
      b.setAttribute('aria-label', row.label + (d === 1 ? '下移' : '上移'))
      b.disabled = !rows[i + d]
      b.onclick = () => move(i, i + d)
      li.append(b)
    }
    li.ondragstart = (e) => {
      drag = i
      e.dataTransfer.setData('text/plain', String(i))
    }
    li.ondragover = (e) => {
      e.preventDefault()
      li.className = 'over'
    }
    li.ondragleave = () => (li.className = '')
    li.ondrop = (e) => {
      e.preventDefault()
      move(drag, i)
      drag = undefined
    }
    li.ondragend = () => (drag = undefined)
    list.append(li)
  })
}
const run = (fn) => () => fn().catch((e) => (notice.textContent = e.message))
save.onclick = run(async () => {
  const result = await request({
    op: 'config',
    revision,
    confirm: confirmId,
    args: { project: project.id, level: 'project', fields: { stages: rows } },
  })
  if (!result.confirm) {
    await load()
    notice.textContent = '项目顺序已更新'
    return
  }
  confirmId = result.confirm
  notice.textContent = '影响该项目下未覆盖的后续阶段。' + rows.map((x) => x.label).join(' → ')
  save.textContent = '确认应用'
})
get('#refresh').onclick = run(load)
run(load)()
