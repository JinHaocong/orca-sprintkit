import { icons } from './board-icons.ts'

export const style =
  icons +
  `
*{box-sizing:border-box}
/* 宿主在 html 上同步变量和明暗模式。侧栏向导也使用 --teal、--secondary 等别名。 */
html{color-scheme:light dark}
html.light{color-scheme:light}
html.dark{color-scheme:dark}
:root{
  --bg:var(--orca-background,Canvas);
  --text:var(--orca-foreground,CanvasText);
  --card:var(--orca-card,var(--bg));
  --card-text:var(--orca-card-foreground,var(--text));
  --popover:var(--orca-popover,var(--card));
  --popover-text:var(--orca-popover-foreground,var(--card-text));
  --control:var(--orca-secondary,color-mix(in srgb,var(--text) 8%,var(--bg)));
  --control-text:var(--orca-secondary-foreground,var(--text));
  --muted:var(--orca-muted,var(--control));
  --secondary:var(--orca-muted-foreground,color-mix(in srgb,var(--text) 68%,var(--bg)));
  --accent:var(--orca-accent,var(--control));
  --accent-text:var(--orca-accent-foreground,var(--control-text));
  --primary:var(--orca-primary,var(--text));
  --primary-text:var(--orca-primary-foreground,var(--bg));
  --edge:var(--orca-border,color-mix(in srgb,var(--text) 14%,transparent));
  --input:var(--orca-input,var(--edge));
  --ring:var(--orca-ring,var(--primary));
  --panel:color-mix(in srgb,var(--card) 74%,var(--control));
  --tint:color-mix(in srgb,var(--primary) 7%,var(--card));
  --track:color-mix(in srgb,var(--card-text) 16%,var(--card));
  --halo:color-mix(in srgb,var(--primary) 12%,transparent);
  /* 自定义主色未必适合做小字，混入相应背景的正文色。 */
  --teal:color-mix(in srgb,var(--primary) 40%,var(--text));
  --highlight:color-mix(in srgb,var(--primary) 40%,var(--card-text));
  --blue:light-dark(#265b99,#8cbaff);
  --purple:light-dark(#6744a4,#c4afff);
  --orange:light-dark(#9b4710,#ffb76e);
  --ok:light-dark(#11664e,#65c6a4);
  --shadow:rgb(0 0 0 / 8%);
  --shade:rgb(0 0 0 / 43%);
}
html,body{margin:0;padding:0;background:var(--bg);color:var(--text);font-family:var(--orca-font-sans,-apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif);-webkit-font-smoothing:antialiased;font-size:15px;font-weight:400}
h1,h2,h3,p{margin:0}
b,strong{font-weight:600}
.ci{font-family:Workbench;font-style:normal;font-weight:normal;letter-spacing:normal;line-height:1;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
.spacer{flex:1}

.row,.action,.switcher,.sTitle,.topactions,.metrics,.metric,.bartext,.filters,.boardswitch,.pill,.colhead,.issueTop,.stepState,.asideTitle,.sideTools,.tags,.stage,.control,.field,.pref,.bottomrow,.sideLabel,.strip{display:flex;align-items:center}
body{min-width:0}
button,select,input,textarea{appearance:none;border:0;border-radius:0;background:transparent;color:inherit;font:inherit;letter-spacing:inherit;padding:0;min-width:0;line-height:normal}
button,select{cursor:pointer;text-align:inherit}
option{background:var(--popover);color:var(--popover-text)}
.action:not(.main):enabled:hover,.tags button:enabled:hover,.item:enabled:hover,.switcher:enabled:hover{background:var(--accent);color:var(--accent-text)}
.action.main:enabled:hover{box-shadow:0 0 0 2px var(--halo)}
button:active{opacity:.82}
button:disabled{cursor:default;opacity:.58}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
button.ci{line-height:1}
.asideTitle button,.sideLabel button,.sideTools button{display:flex;align-items:center}
.spacer{min-width:0}
.cut,.number,.stepsNum,.scope,.legend,.pill,.bottomrow strong{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.stepsNum,.scope,.pill,.bottomrow strong{flex-shrink:0}
.sep{border:0;border-top:1px solid var(--edge)}
.search{margin:12px 5px 18px;display:flex;align-items:center;background:var(--control);border:1px solid var(--input);border-radius:7px;color:var(--control-text);padding:0 9px;height:34px;font-size:13px;gap:8px}
.workspace{min-height:100dvh;padding:29px 30px 22px;display:flex;flex-direction:column;min-width:0;background:var(--bg)}
.sTitle{gap:13px}
.sTitle h1{font-size:31px;letter-spacing:-.65px;font-weight:640;color:var(--text);line-height:42px}
.pill{font-size:13px;line-height:22px;border-radius:7px;padding:1px 9px;color:var(--highlight);background:var(--tint);gap:6px}
.pill:before{content:"";height:6px;width:6px;background:currentColor;border-radius:50%}
.topactions{gap:10px}
.action{display:inline-flex;justify-content:center;height:35px;gap:7px;padding:0 13px;border:1px solid var(--input);border-radius:7px;background:var(--card);font-weight:520;font-size:14px;color:var(--card-text);white-space:nowrap}
.action.main{background:var(--primary);color:var(--primary-text);border:1px solid var(--primary);font-weight:650}
.strip{color:var(--secondary);gap:8px;margin:10px 0 25px;font-size:14px}
.strip .slash{padding:0 6px}
.metrics{height:92px;flex-shrink:0;background:var(--card);color:var(--card-text);border-radius:12px;border:1px solid var(--edge);margin:0 0 25px;padding:0 22px;gap:26px}
.metric{gap:14px;min-width:146px;justify-content:flex-start}
.metric .num{font-size:22px;line-height:30px;letter-spacing:-.6px;font-weight:600;font-variant-numeric:tabular-nums}
.metric .legend{font-size:13px;color:var(--secondary);line-height:21px}
.metric i{height:36px;width:36px;border-radius:10px;color:var(--blue);background:color-mix(in srgb,currentColor 11%,var(--card))}
.metric.last i{color:var(--orange)}
.vertical{height:42px;width:1px;background:var(--edge)}
.bartext{line-height:22px;font-size:14px;gap:11px;margin-bottom:13px}
.bartext b{color:var(--highlight);font-size:18px}
.bartext span{font-size:13px;color:var(--secondary)}
.bars{display:flex;height:7px;gap:4px}
.bars b{border-radius:2px;flex:1;background:var(--track)}
.bars b.done{background:var(--primary)}
.filters{height:41px;gap:16px;color:var(--secondary);margin-bottom:16px}
.boardswitch{gap:3px;padding:3px;background:var(--muted);border:1px solid var(--input);border-radius:9px}
.switcher{gap:7px;height:29px;padding:0 14px;font-size:14px;color:var(--secondary);border-radius:6px}
.switcher.on{background:var(--card);color:var(--card-text);font-weight:520;box-shadow:0 1px 3px var(--shadow)}
.filters .row{gap:7px;font-size:14px}
.filters .search{width:170px;height:33px;margin:0}
.groups{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:15px;flex:1 0 auto;}
.group{min-width:0}
.colhead{gap:9px;height:37px;margin:0 3px 10px;font-size:15px;font-weight:525;color:var(--text)}
.st{display:inline-grid;place-items:center;height:15px;width:15px;border-radius:50%;font-style:normal;font-size:11px;font-weight:750}
.st0{border:2px dashed var(--secondary)}
.st1{border:1.5px solid var(--blue);background:linear-gradient(90deg,var(--blue) 50%,transparent 50%);box-shadow:inset 0 0 0 2px var(--bg)}
.st2{background:var(--orange);color:var(--bg)}
.st3{color:var(--bg);background:var(--ok)}
.count{font-size:12px;line-height:20px;min-width:21px;background:var(--control);color:var(--control-text);text-align:center;border-radius:6px;font-weight:550}
.colhead>.ci{font-size:17px;color:var(--secondary)}
.issue{background:var(--card);color:var(--card-text);border:1px solid var(--edge);border-radius:11px;margin-bottom:13px;padding:15px 16px 16px;height:148px;display:flex;flex-direction:column;box-shadow:0 2px 3px var(--shadow)}
.issue.selected{border-color:var(--primary);background:var(--tint);box-shadow:0 0 0 2px var(--halo)}
.issueTop{justify-content:space-between;line-height:21px}
.number{font:12.5px var(--orca-font-mono,"SF Mono",Menlo,monospace);color:var(--secondary);letter-spacing:.12px}
.scope{line-height:22px;padding:0 7px;border-radius:5px;font-size:12px;font-weight:510;background:color-mix(in srgb,currentColor 10%,var(--card))}
.t0{color:var(--purple)}
.t1{color:var(--blue)}
.t2{color:var(--ok)}
.issue h3{font-size:16px;font-weight:565;margin:13px 0 auto;letter-spacing:.1px}
.stepState{gap:6px;line-height:18px;margin-bottom:11px;font-size:13px;color:var(--secondary)}
.issue.selected .stepState .ci,.issue.selected .stepState>span:first-of-type{color:var(--highlight)}
.c2 .stepState .ci,.c2 .stepState>span:first-of-type{color:var(--orange)}
.c3 .stepState .ci,.c3 .stepState>span:first-of-type{color:var(--ok)}
.c1 .stepState .ci{color:var(--blue)}
.stepsNum{font-size:12px;font-variant-numeric:tabular-nums}
.dashes{display:flex;height:4px;gap:4px;flex-shrink:0}
.dashes b{flex:1;background:var(--track);border-radius:2px}
.c1 .dashes .done{background:var(--blue)}.c1.selected .dashes .done{background:var(--primary)}
.c2 .dashes .done{background:var(--orange)}
.c3 .dashes .done{background:var(--ok)}
.issue .dashes .now{background:color-mix(in srgb,var(--primary) 50%,var(--track))}
.bottomrow{margin-top:15px;border-top:1px solid var(--edge);padding:17px 0 3px;font-size:14px;gap:11px;color:var(--secondary)}
.bottomrow>.ci{color:var(--orange)}
.bottomrow strong{color:var(--text);margin-right:10px}
.bottomrow .row{gap:5px;color:var(--teal);font-weight:500}
.details{min-height:100dvh;background:var(--panel);color:var(--card-text);border-left:1px solid var(--edge);padding:18px 20px;display:flex;flex-direction:column}
.sideContext{margin-bottom:12px}
.sideContext button{display:flex;align-items:center;gap:8px;max-width:100%;min-width:0;color:var(--secondary);font-size:13px}
.sideContext strong{flex:none;color:var(--card-text);font-weight:560}
.sideContext button:hover{color:var(--teal)}
.sideTools{font-size:14px;gap:22px;border-bottom:1px solid var(--edge);height:36px;align-items:flex-start;color:var(--secondary);margin-bottom:22px}
.sideTools .chosen{display:flex;align-items:start;height:36px;border-bottom:2px solid var(--primary);color:var(--card-text);font-weight:560}
.asideTitle{gap:10px;color:var(--secondary)}
.details h2{margin:11px 0 14px;font-size:21px;font-weight:620;line-height:31px;color:var(--card-text)}
.tags{gap:9px}
.tags button{display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--card-text);border:1px solid var(--input);background:var(--card);border-radius:6px;padding:5px 9px}
.details .sep{margin:22px 0}
.sideLabel{font-size:15px;gap:8px;font-weight:570;margin-bottom:9px;color:var(--card-text)}
.sideLabel small{color:var(--secondary);font-size:13px;font-weight:400}
.stage{position:relative;height:40px;gap:11px;padding:0 10px;margin:0 -3px;color:var(--card-text);font-size:14px}
.stage small{font-size:12.5px;font-weight:420;letter-spacing:.2px;color:var(--secondary)}
.stage:after{content:"";position:absolute;left:18px;top:29px;height:21px;width:1px;background:var(--edge)}
.stage .mark{width:17px;height:17px;position:relative;display:inline-grid;place-items:center;border-radius:50%;color:var(--ok);background:color-mix(in srgb,currentColor 11%,var(--panel));z-index:2}
.stage .mark .ci{font-weight:650}
.stage.running{border:1px solid var(--primary);background:var(--tint);color:var(--highlight);font-weight:600;border-radius:7px;padding:0 9px}
.stage.running .mark{background:transparent;color:inherit}
.stage.running small,.stage.problem .mark{color:inherit}
.stage.wait{color:var(--secondary)}
.stage.wait .mark{background:transparent;color:inherit}
.stage:last-child:after{content:none}
.stage.running:after{height:20px;top:28px;left:17px}
.control{height:38px;gap:12px;color:var(--card-text);font-size:13.5px}
.control>span{width:73px}
.field{height:31px;flex:1;background:var(--card);border:1px solid var(--input);color:var(--card-text);gap:7px;padding:0 9px;border-radius:6px}
.field .ci:last-child{margin-left:auto;color:var(--secondary)}
.pref{color:var(--card-text);font-size:13.5px;gap:7px;height:36px}
.toggle{display:inline-block;width:30px;height:17px;border-radius:16px;background:var(--primary);position:relative;margin-left:auto}
.toggle:before{content:"";position:absolute;background:var(--primary-text);width:13px;height:13px;right:2px;top:2px;border-radius:50%}
.details .action{margin-top:10px}
.details .action.primary{margin-top:auto;background:var(--tint);color:var(--highlight);border-color:var(--input);height:39px}

/* 保持卡片轨道宽度，条目增加后整页滚动。 */
.issue{width:100%;text-align:left;cursor:pointer}
.issueTop{gap:7px}
.issue h3{line-height:normal;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}
.issue:hover{border-color:var(--ring)}
.issue.selected:hover{border-color:var(--primary)}
.stepState{flex-shrink:0}
.filters input{width:100%;font-size:13px}
.filters input::placeholder,.stack :is(input,textarea)::placeholder{opacity:1;color:var(--secondary)}
.strip button{display:inline-flex;align-items:center;gap:8px}
.strip button:hover,.filters .row.on,.filters .row:hover,.sideTools button:hover{color:var(--teal)}
.groups.list{display:block}
.list .group:has(.count.zero){display:none}
.list .issue,.compact .issue{height:auto;gap:8px;padding:11px 14px}
.list .issue{display:grid;grid-template-columns:minmax(140px,1fr) 1.4fr 1.4fr;align-items:center;column-gap:18px}
.list .issue h3,.compact .issue h3,.list .stepState,.compact .stepState{margin:0}
.list .dashes{grid-column:3}
.stage{width:calc(100% + 6px)}
.stage small{white-space:nowrap}
.stage:not(.running):hover{background:var(--accent);color:var(--accent-text);border-radius:7px}
.stage:not(.running):hover small{color:inherit}
.stage.problem,.stage.problem small{color:var(--orange)}
.stage:last-child:after{content:none}
.details>*{flex-shrink:0}
.details h2,.tags button,.dialog,pre,.stack,.info{overflow-wrap:anywhere}
.tags{flex-wrap:wrap}
.tags button{max-width:100%}
.field{position:relative;min-width:0}
.field select{position:absolute;inset:0;width:100%;opacity:0}
.field:focus-within,.search:focus-within{outline:2px solid var(--ring)}
.toggle.off{background:var(--secondary)}
.toggle.off:before{left:2px;background:var(--muted)}
.pref{width:100%}
.sideTools button{flex-shrink:0}
.details .action.primary{width:100%}
.stack{display:flex;flex-direction:column;gap:12px;min-width:0}
.stack h2{margin:0}
.stack p,.info{font-size:13px;line-height:1.65}
:where(.stack) p,.info{color:var(--secondary)}
.stack label{display:flex;flex-direction:column;gap:6px;font-size:14px}
.stack :is(input,textarea,select),.item{width:100%;background:var(--card);border:1px solid var(--input);color:var(--card-text);padding:8px 10px;border-radius:6px;font:inherit}
.qa-scope{border:1px solid var(--input);border-radius:6px;margin:0;max-height:12rem;min-width:0;overflow:auto;padding:8px 10px}
.qa-scope label{align-items:flex-start;flex-direction:row;gap:8px;padding:4px 0}
.qa-scope input{accent-color:var(--primary);flex:none;width:auto}
.item{display:flex;gap:10px;align-items:center;text-align:left;font-size:14px}
.stack .row,.line{display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;align-items:center}
.stack .action,.line .action{margin:0}
dialog{max-width:min(490px,94vw);width:100%;color:var(--popover-text);border-radius:12px;padding:20px;border:1px solid var(--edge);background:var(--popover)}
dialog::backdrop{background:var(--shade)}
dialog h2,.stack h2{font-size:18px}
pre{white-space:pre-wrap;word-break:break-word;max-height:48vh;overflow:auto;font:13px/1.65 var(--orca-font-mono,ui-monospace,monospace)}
output{pointer-events:none;position:fixed;z-index:10;bottom:14px;left:50%;transform:translateX(-50%);width:max-content;max-width:92%;border-radius:8px;padding:10px 14px;color:var(--popover-text);background:var(--popover);border:1px solid var(--edge);font-size:13px;overflow-wrap:anywhere;box-shadow:0 6px 20px var(--shadow)}
output:empty,.error:empty{display:none}
.error,.warn{color:var(--orange);font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}
.empty{padding:28px 10px;text-align:center;grid-column:1/-1;color:var(--secondary);font-size:14px}
.loading{opacity:.7;pointer-events:none}
.tinted{color:var(--teal)}
.modified{background:var(--tint);border-radius:7px;padding:10px;margin:8px 0;font-size:13px}
@media(max-width:950px){
.workspace{padding:20px}
.groups{grid-template-columns:repeat(2,minmax(0,1fr))}
.metrics{gap:14px;padding:0 15px}
.metric{gap:9px;min-width:0}
.sTitle h1{font-size:26px}
.list .issue{grid-template-columns:1fr 1fr}
.list .dashes{grid-column:auto}
}
@media(max-width:770px){
.sTitle,.strip,.filters,.metrics,.bartext,.bottomrow{flex-wrap:wrap}
.topactions{flex-wrap:wrap}
.metrics{height:auto;padding:14px 16px}
.metrics>.spacer{min-width:100%}
.metrics>.vertical{display:none}
.filters{height:auto;gap:10px}
.strip .slash{display:none}
.bottomrow .cut{white-space:normal;overflow-wrap:anywhere}
.workspace h1{overflow-wrap:anywhere}
}
@media(max-width:510px){
.workspace{padding:16px}
.groups{grid-template-columns:minmax(0,1fr)}
.filters .search{order:-1;width:100%}
.list .issue{display:flex}
.metrics .legend{font-size:12px}
.metrics .metric{flex-wrap:wrap}
.filters .spacer{display:none}
.sTitle{gap:8px}
.workspace .action,.switcher{padding:0 9px}
}
@media(max-width:324px){
.details{padding:14px 12px}
.sideTools{gap:clamp(8px,4vw,14px);font-size:13px}
.control{gap:6px}
.control>span{width:60px}
.stage,.stage small{font-size:12px}
.stage{gap:6px}
.action{padding:0 8px;font-size:13px}
.tags{gap:5px}
dialog{padding:12px}
}
@media(max-width:235px){
.sideTools{flex-wrap:wrap;height:auto}
.control{height:auto;align-items:stretch;flex-direction:column;margin-bottom:8px}
.field{min-height:31px}
}
dialog:has(.summary){max-width:min(650px,94vw)}
.summary{width:100%;border-collapse:collapse;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}
.summary td,.summary th{border-bottom:1px solid var(--edge);padding:10px 6px;text-align:left;vertical-align:top}
.summary th{width:28%;font-weight:550;color:var(--secondary)}
`
