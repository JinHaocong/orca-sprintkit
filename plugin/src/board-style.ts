import { icons } from './board-icons.ts'

export const style =
  icons +
  `
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#15191f;color:#dfe5ed;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif;-webkit-font-smoothing:antialiased;font-size:15px;font-weight:400}
:root{--text:#f0f3f8;--quiet:#96a2b2;--secondary:#abb6c5;--muted:#8995a7;--line:#303640;--edge:#343a46;--teal:#56e0cb;--stage:#60dfce;--blue:#7eb9ff;--orange:#ffb76e;--ok:#5cd3a5;--sidebar:#1c2027;--dark:#15191f;--primary:var(--teal)}
h1,h2,h3,p{margin:0}
b,strong{font-weight:600}
.ci{font-family:Workbench;font-style:normal;font-weight:normal;letter-spacing:normal;line-height:1;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
.spacer{flex:1}

.row,.action,.switcher,.sTitle,.topactions,.metrics,.metric,.bartext,.filters,.boardswitch,.pill,.colhead,.issueTop,.stepState,.asideTitle,.sideTools,.tags,.stage,.control,.field,.pref,.bottomrow,.sideLabel,.strip{display:flex;align-items:center}
html{color-scheme:dark}
body{min-width:0}
button,select,input,textarea{appearance:none;border:0;border-radius:0;background:transparent;color:inherit;font:inherit;letter-spacing:inherit;padding:0;min-width:0;line-height:normal}
button,select{cursor:pointer;text-align:inherit}
button:hover{filter:brightness(1.17)}
button:active{opacity:.82}
button:disabled{cursor:default;opacity:.58}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--teal);outline-offset:2px}
button.ci{line-height:1}
.asideTitle button,.sideLabel button,.sideTools button{display:flex;align-items:center}
.spacer{min-width:0}
.cut,.number,.stepsNum,.scope,.legend,.pill,.bottomrow strong{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.stepsNum,.scope,.pill,.bottomrow strong{flex-shrink:0}
.sep{border:0;border-top:1px solid #303641}
.search{margin:12px 5px 18px;display:flex;align-items:center;background:#242932;border:1px solid #353b46;border-radius:7px;color:#929ead;padding:0 9px;height:34px;font-size:13px;gap:8px}
.workspace{min-height:100dvh;padding:29px 30px 22px;display:flex;flex-direction:column;min-width:0;background:#161a20}
.sTitle{gap:13px}
.sTitle h1{font-size:31px;letter-spacing:-.65px;font-weight:640;color:var(--text);line-height:42px}
.pill{font-size:13px;line-height:22px;border-radius:7px;padding:1px 9px;color:#71dfca;background:rgba(61,203,176,.11);gap:6px}
.pill:before{content:"";height:6px;width:6px;background:currentColor;border-radius:50%}
.topactions{gap:10px}
.action{display:inline-flex;justify-content:center;height:35px;gap:7px;padding:0 13px;border:1px solid #3a424f;border-radius:7px;background:#242a33;font-weight:520;font-size:14px;color:#d9e1ed;white-space:nowrap}
.action.main{background:#5ce0ca;color:#092c2b;border:1px solid #74e8d4;font-weight:650}
.strip{color:#9caabc;gap:8px;margin:10px 0 25px;font-size:14px}
.strip .slash{color:#586171;padding:0 6px}
.strip .ci{color:#98a6b9}
.metrics{height:92px;flex-shrink:0;background:linear-gradient(106deg,#1d282e,#1e242d 56%,#1e232b);border-radius:12px;border:1px solid #333b45;margin:0 0 25px;padding:0 22px;gap:26px}
.metric{gap:14px;min-width:146px;justify-content:flex-start}
.metric .num{font-size:22px;color:#f1f5f9;line-height:30px;letter-spacing:-.6px;font-weight:600;font-variant-numeric:tabular-nums}
.metric .legend{font-size:13px;color:#adbac8;line-height:21px}
.metric i{height:36px;width:36px;border-radius:10px;color:#86b6ff;background:#26364e}
.metric.last i{background:#382d29;color:#ffc18b}
.vertical{height:42px;width:1px;background:#353d48}
.bartext{line-height:22px;font-size:14px;color:#d5dee8;gap:11px;margin-bottom:13px}
.bartext b{color:#6ee0cc;font-size:18px}
.bartext span{font-size:13px;color:#a6b3c3}
.bars{display:flex;height:7px;gap:4px}
.bars b{border-radius:2px;flex:1;background:#39424d}
.bars b.done{background:#5fdac1}
.filters{height:41px;gap:16px;color:var(--secondary);margin-bottom:16px}
.boardswitch{gap:3px;padding:3px;background:#10141a;border:1px solid #2c323b;border-radius:9px}
.switcher{gap:7px;height:29px;padding:0 14px;font-size:14px;color:#95a2b3;border-radius:6px}
.switcher.on{background:#2b323d;color:#f1f4f8;font-weight:520;box-shadow:0 1px 3px #0c0f1440}
.filters .row{gap:7px;font-size:14px}
.filters .search{width:170px;height:33px;margin:0;background:#1c2128}
.groups{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:15px;flex:1 0 auto;}
.group{min-width:0}
.colhead{gap:9px;height:37px;margin:0 3px 10px;font-size:15px;font-weight:525;color:#dae1e9}
.st{display:inline-grid;place-items:center;height:15px;width:15px;border-radius:50%;font-style:normal;font-size:11px;font-weight:750}
.st0{border:2px dashed #8996a8}
.st1{border:1.5px solid #72aafb;background:linear-gradient(90deg,#72aafb 50%,transparent 50%);box-shadow:inset 0 0 0 2px var(--dark)}
.st2{background:#ffa573;color:#3e2114}
.st3{color:#092a23;background:#5cd3a5}
.count{font-size:12px;line-height:20px;min-width:21px;background:#2a3039;color:#b8c2d1;text-align:center;border-radius:6px;font-weight:550}
.colhead>.ci{font-size:17px;color:#8996a7}
.issue{background:#21262f;border:1px solid #323944;border-radius:11px;margin-bottom:13px;padding:15px 16px 16px;height:148px;display:flex;flex-direction:column;box-shadow:0 2px 3px #080b1015}
.issue.selected{border-color:#5ddac9;background:linear-gradient(127deg,#1f3339,#1d2c33);box-shadow:0 0 0 2px #46d5bd22}
.issueTop{justify-content:space-between;line-height:21px}
.number{font:12.5px "SF Mono",Menlo,monospace;color:#98a6b9;letter-spacing:.12px}
.scope{line-height:22px;padding:0 7px;border-radius:5px;font-size:12px;font-weight:510}
.t0{color:#c4afff;background:#38304f}
.t1{color:#91c5ff;background:#253750}
.t2{color:#88d9cd;background:#203c3e}
.issue h3{font-size:16px;color:#e7ecf3;font-weight:565;margin:13px 0 auto;letter-spacing:.1px}
.stepState{gap:6px;line-height:18px;margin-bottom:11px;font-size:13px;color:#a0adbf}
.issue.selected .stepState .ci,.issue.selected .stepState>span:first-of-type{color:#5eded0}
.c2 .stepState .ci,.c2 .stepState>span:first-of-type{color:#ffae7b}
.c3 .stepState .ci,.c3 .stepState>span:first-of-type{color:var(--ok)}
.c1 .stepState .ci{color:#8cbaff}
.stepsNum{font-size:12px;font-variant-numeric:tabular-nums}
.dashes{display:flex;height:4px;gap:4px;flex-shrink:0}
.dashes b{flex:1;background:#404957;border-radius:2px}
.c1 .dashes .done{background:#769fd8}.c1.selected .dashes .done{background:#62deca}
.c2 .dashes .done{background:#ce8359}
.c3 .dashes .done{background:#4eb690}
.issue .dashes .now{background:#437e7a}
.bottomrow{margin-top:15px;border-top:1px solid #303640;padding:17px 0 3px;font-size:14px;gap:11px;color:#afbdce}
.bottomrow>.ci{color:#ffc188}
.bottomrow strong{color:#e6eaf0;margin-right:10px}
.bottomrow .row{gap:5px;color:#67dac9;font-weight:500}
.details{min-height:100dvh;background:#1e232b;border-left:1px solid var(--edge);padding:18px 20px;display:flex;flex-direction:column}
.sideTools{font-size:14px;gap:22px;border-bottom:1px solid #343a45;height:36px;align-items:flex-start;color:#9dabbc;margin-bottom:22px}
.sideTools .chosen{display:flex;align-items:start;height:36px;border-bottom:2px solid #71dcca;color:#eff3fa;font-weight:560}
.asideTitle{gap:10px;color:#99a9bd}
.details h2{margin:11px 0 14px;font-size:21px;font-weight:620;line-height:31px;color:#eef2f6}
.tags{gap:9px}
.tags button{display:flex;align-items:center;gap:6px;font-size:12.5px;color:#c4ccda;border:1px solid #38404b;background:#262c35;border-radius:6px;padding:5px 9px}
.details .sep{margin:22px 0}
.sideLabel{font-size:15px;gap:8px;font-weight:570;margin-bottom:9px;color:#e8edf5}
.sideLabel small{color:var(--muted);font-size:13px;font-weight:400}
.stage{position:relative;height:40px;gap:11px;padding:0 10px;margin:0 -3px;color:#c3ccda;font-size:14px}
.stage small{font-size:12.5px;font-weight:420;letter-spacing:.2px;color:#939fb0}
.stage:after{content:"";position:absolute;left:18px;top:29px;height:21px;width:1px;background:#385157}
.stage .mark{width:17px;height:17px;position:relative;display:inline-grid;place-items:center;border-radius:50%;color:#63d8ae;background:#224039;z-index:2}
.stage .mark .ci{font-weight:650}
.stage.running{border:1px solid #355759;background:#203a3e;color:#6de2cf;font-weight:600;border-radius:7px;padding:0 9px}
.stage.running .mark{background:transparent;color:var(--teal)}
.stage.running small{color:#60e1cb}
.stage.wait,.stage.wait small{color:#8895a6}
.stage.wait .mark{background:transparent;color:#8996aa}
.stage:last-child:after{content:none}
.stage.running:after{height:20px;top:28px;background:#425158;left:17px}
.control{height:38px;gap:12px;color:#acb8c8;font-size:13.5px}
.control>span{width:73px}
.field{height:31px;flex:1;background:#252b34;border:1px solid #38404d;color:#dce5f0;gap:7px;padding:0 9px;border-radius:6px}
.field .ci:last-child{margin-left:auto;color:#91a0b3}
.pref{color:#c4cfdd;font-size:13.5px;gap:7px;height:36px}
.toggle{display:inline-block;width:30px;height:17px;border-radius:16px;background:#52cebb;position:relative;margin-left:auto}
.toggle:before{content:"";position:absolute;background:#fff;width:13px;height:13px;right:2px;top:2px;border-radius:50%}
.details .action{margin-top:10px}
.details .action.primary{margin-top:auto;background:#243c40;color:#71e1ce;border-color:#345e5b;height:39px}

/* 保持卡片轨道宽度，条目增加后整页滚动。 */
.issue{width:100%;text-align:left;cursor:pointer}
.issueTop{gap:7px}
.issue h3{line-height:normal;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}
.issue:hover{filter:none;border-color:#6a998f}
.issue.selected:hover{border-color:var(--teal)}
.stepState{flex-shrink:0}
.filters input{width:100%;font-size:13px}
.filters input::placeholder{opacity:1;color:inherit}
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
.stage:not(.running):hover{background:#78899a20;border-radius:7px}
.stage.problem,.stage.problem small{color:var(--orange)}
.stage:last-child:after{content:none}
.details>*{flex-shrink:0}
.details h2,.tags button,.dialog,pre,.stack,.info{overflow-wrap:anywhere}
.tags{flex-wrap:wrap}
.tags button{max-width:100%}
.field{position:relative;min-width:0}
.field select{position:absolute;inset:0;width:100%;opacity:0}
.field:focus-within,.search:focus-within{outline:2px solid var(--teal)}
.toggle.off{background:#758395}
.toggle.off:before{left:2px}
.pref{width:100%}
.sideTools button{flex-shrink:0}
.details .action.primary{width:100%}
.stack{display:flex;flex-direction:column;gap:12px;min-width:0}
.stack h2{margin:0}
.stack p,.info{color:var(--secondary);font-size:13px;line-height:1.65}
.stack label{display:flex;flex-direction:column;gap:6px;font-size:14px}
.stack :is(input,textarea,select),.item{width:100%;background:#252b34;border:1px solid #38404d;color:var(--text);padding:8px 10px;border-radius:6px;font:inherit}
.item{display:flex;gap:10px;align-items:center;text-align:left;font-size:14px}
.stack .row,.line{display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;align-items:center}
.stack .action,.line .action{margin:0}
dialog{max-width:min(490px,94vw);width:100%;color:var(--text);border-radius:12px;padding:20px;border:1px solid var(--edge);background:var(--orca-popover,#1e232b)}
dialog::backdrop{background:#060a126e}
dialog h2,.stack h2{font-size:18px}
pre{white-space:pre-wrap;word-break:break-word;max-height:48vh;overflow:auto;font:13px/1.65 ui-monospace,monospace}
output{pointer-events:none;position:fixed;z-index:10;bottom:14px;left:50%;transform:translateX(-50%);width:max-content;max-width:92%;border-radius:8px;padding:10px 14px;color:var(--text);background:var(--orca-popover,#2b323d);border:1px solid var(--edge);font-size:13px;overflow-wrap:anywhere;box-shadow:0 6px 20px #0003}
output:empty,.error:empty{display:none}
.error,.warn{color:var(--orange);font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}
.empty{padding:28px 10px;text-align:center;grid-column:1/-1;color:var(--secondary);font-size:14px}
.loading{opacity:.7;pointer-events:none}
.tinted{color:var(--teal)}
.modified{background:#55797326;border-radius:7px;padding:10px;margin:8px 0;font-size:13px}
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
.light{color-scheme:light;--text:#172338;--secondary:#45566a;--quiet:#52647a;--muted:#596d83;--edge:#ced8e3;--teal:#087e71;--ok:#107353;--orange:#9b4710;--dark:#f7f9fc}
.light body,.light .workspace{background:var(--orca-background,#f7f9fc);color:var(--text)}
.light :is(.details,.issue,.metrics,.boardswitch,dialog,output){background:var(--orca-card,#fff);border-color:var(--edge);color:var(--text)}
.light :is(.control,.pref,.sideLabel small,.stage,.stage small,.number,.stepState,.bartext span,.metric .legend,.strip,.strip .ci,.sideTools,.bottomrow,.switcher){color:var(--secondary)}
.light :is(.issue h3,.details h2,.metric .num,.colhead,.bartext,.sideLabel,.sideTools .chosen,.bottomrow strong){color:var(--text)}
.light :is(.action,.tags button,.field,.search,.switcher.on,.count,.item,.stack input,.stack select,.stack textarea){background:#edf2f7;color:var(--text);border-color:var(--edge)}
.light :is(.details .action.primary,.action.main){background:#077668;border-color:#087366;color:white}
.light :is(.selected,.stage.running,.pill){background:#e4f7f4;border-color:#27ab99;color:#087365}
.light :is(.selected .stepState,.selected .stepState>span:first-of-type,.selected .stepState .ci,.stage.running small,.bottomrow .row,.bartext b,.c1 .ci){color:#067666}
.light :is(.c2 .stepState .ci,.c2 .stepState>span:first-of-type){color:#a24a13}
.light .scope.t0{background:#eee8ff;color:#6744a4}
.light .scope.t1{background:#e5efff;color:#265b99}
.light .scope.t2{background:#dcf2ec;color:#186652}
.light :is(.vertical,.dashes b:not(.done,.now),.bars b:not(.done)){background:#d6dee7}
.light :is(.sideTools,.sep,.bottomrow){border-color:var(--edge)}
.light .stage.wait .mark{color:#5b6879}
.light .field .ci:last-child{color:var(--secondary)}
dialog:has(.summary){max-width:min(650px,94vw)}
.summary{width:100%;border-collapse:collapse;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}
.summary td,.summary th{border-bottom:1px solid var(--edge);padding:10px 6px;text-align:left;vertical-align:top}
.summary th{width:28%;font-weight:550;color:var(--secondary)}
`
