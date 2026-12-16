/** Same rules in the isolated editor, embedded detail and Orca's panel. */
export const centerStyle = `
:root,:host{
 --cc-bg:var(--orca-background,Canvas);--cc-fg:var(--orca-foreground,CanvasText);--cc-edge:var(--orca-border,GrayText);
 --cc-main:var(--orca-primary,CanvasText);--cc-sub:var(--orca-muted-foreground,GrayText);
 --cc-in:var(--orca-input,var(--cc-edge));--cc-card:var(--orca-card,var(--cc-bg));
 --cc-panel:color-mix(in srgb,var(--cc-card) 74%,var(--orca-secondary,var(--cc-bg)));
 --cc-accent:var(--orca-accent,var(--cc-panel));--cc-alt:var(--orca-accent-foreground,var(--cc-fg));
 color:var(--cc-fg);font:400 15px var(--orca-font-sans,-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif);
 -webkit-font-smoothing:antialiased
}
html.light{color-scheme:light}html.dark{color-scheme:dark}
*{box-sizing:border-box}
[hidden]{display:none!important}
body,h2,p{margin:0}body{background:var(--cc-bg)}
button,textarea,input,select{font:inherit;color:inherit;min-width:0}
button{padding:0;cursor:pointer;background:none;border:0}
button:disabled{cursor:default;opacity:.5}
button:hover:not(:disabled),.picker:hover{filter:brightness(1.12);box-shadow:inset 0 0 0 30px color-mix(in srgb,var(--cc-fg) 5%,transparent)}
:focus-visible,.picker:focus-within{outline:2px solid var(--orca-ring,var(--cc-main));outline-offset:2px}
svg{display:block;flex:none}
.cfg{grid-area:2 / 3;min-width:0;padding:28px 30px 22px;display:flex;flex-direction:column}
.lineup,.inln,.ctab,.scope,.seg,.seg div,.rtitle,.npair,.nbody,.settingsrow,.sfield,.choice,.glyph,.toolblock,.icob,.ftag,.poprow,.nodeTitle,.chip,.footpath{display:flex;align-items:center}
.lineup{gap:12px}.inln{gap:7px}.space{flex:1}
.cfg svg,.details svg{stroke-width:1.65}
.cfg .title{font-size:30px;font-weight:640;line-height:42px;letter-spacing:-.4px;}
.scope{padding:0 10px;height:34px;gap:8px;border:1px solid var(--cc-edge);border-radius:7px;font-size:14px}

.scope>svg:last-child{margin-left:4px}
.scopeLabel{font-size:14px;}
.cfg .strip{height:21px;margin:8px 0 0;gap:9px}
.ctabs{display:flex;gap:32px;height:65px;align-items:flex-end;border-bottom:1px solid var(--cc-edge)}
.ctab{height:48px;gap:8px;position:relative;font-size:15px;font-weight:490;line-height:22px;flex:none}
.ctab.now{font-weight:610}
.ctab.now:after{position:absolute;bottom:-1px;height:2px;left:0;right:0;content:"";border-radius:5px}
.graph{margin-top:22px;border:1px solid var(--cc-edge);border-radius:12px;overflow:hidden;height:477px;flex:none}
.toolbar{display:flex;align-items:center;padding:0 17px;height:60px;border-bottom:1px solid var(--cc-edge);gap:14px;}
.subt{font-size:13px;font-weight:400}
.divider{width:1px;height:19px;}
.seg{padding:3px;border:1px solid var(--cc-edge);border-radius:8px;gap:1px}
.toolbar .action{height:33px;padding:0 11px;font-size:13.5px}
.glyph{width:30px;height:30px;border-radius:8px;justify-content:center;flex-shrink:0;}
.nbody{margin-top:13px;font-size:13.5px;gap:7px;}

.npair{margin-top:8px;font-size:12.5px;gap:6px}
.npair b{font-size:12.5px;font-weight:480}
.stitle{font-size:18px;font-weight:600}
.quick{margin:24px 0 14px}
.qlink{font-weight:500;font-size:14px}
.sblock{padding:0 20px;border-radius:11px;border:1px solid var(--cc-edge)}
.settingsrow{height:77px;gap:15px;position:relative}
.settingsrow+.settingsrow{border-top:1px solid var(--cc-edge)}
.settingsrow strong{font-size:15px;font-weight:540}
.settingsrow p{font-size:13.5px;margin-top:5px}
.icob{width:35px;height:35px;border:1px solid var(--cc-edge);border-radius:9px;justify-content:center;}
.sfield{min-width:196px;height:35px;border:1px solid var(--cc-edge);padding:0 11px;gap:9px;border-radius:7px;font-size:14px}
.sfield svg:last-child{margin-left:auto;}
.cfg .toggle{height:20px;width:36px}.cfg .toggle:before{width:16px;height:16px}
.toggle.off:before{right:auto;left:2px;}
.cfg .miniNote{font-size:13px;margin-top:auto}
.properties{padding:0 21px 20px}
.rtitle{height:55px;gap:10px;font-size:15px;font-weight:580;border-bottom:1px solid var(--cc-edge);}

.asidehead{margin:22px 0 0;gap:11px}
.asidehead .glyph{width:35px;height:35px;border-radius:9px;}

.asidehead h2{margin:0;font-size:20px}
.properties .sep{margin:14px 0}
.properties .sideLabel{margin-bottom:10px;font-size:15px;line-height:22px}
.properties .control{height:41px}
.properties .control>span{width:68px}
.properties .field{height:33px;font-size:13.5px}
.properties .field svg:last-child{margin-left:auto;}
.rbox{font-size:14px;line-height:23px;padding:10px 12px;border:1px solid var(--cc-edge);border-radius:7px;}
.chip{border:1px solid var(--cc-edge);border-radius:6px;font-size:13px;padding:5px 9px;gap:7px;}
.properties .pref{height:34px}
.properties .action.primary{gap:8px}
.prefhead{margin:25px 0 13px}
.morebox .settingsrow{height:78px}

.morebox .sfield{min-width:236px}

.dropdown{position:absolute;right:0;top:61px;width:236px;padding:5px;border-radius:9px;border:1px solid var(--cc-edge);z-index:9;}
.poprow{height:36px;gap:9px;font-size:14px;border-radius:5px;padding:0 10px}
.poprow.chosen{font-weight:550}
.route{display:flex;flex-direction:column;padding:3px 0 0 2px;gap:0}
.station{display:flex;align-items:center;gap:12px;position:relative;font-size:14px;height:45px;}
.station .icob{height:27px;width:27px;border-radius:7px;}
.station:not(:last-child):before{content:"";position:absolute;left:13px;top:36px;height:19px;width:1px;}

.helptext{line-height:22px;font-size:13.5px}
.shieldcard{padding:13px;border:1px solid var(--cc-edge);border-radius:8px}
.shieldcard strong{font-size:15px;}
.shieldcard p{margin-top:7px}
.cfg{min-height:100dvh}
.rbox{text-align:left;overflow-wrap:anywhere;white-space:pre-wrap;max-height:180px;overflow-y:auto}
.picker.flat{background:none;max-width:46%}
.cfg .strip #changes{color:var(--cc-sub);font-size:13px}
.innerForm{min-width:0;flex:1;margin-top:20px}
.details .control .field{min-width:0}.details .control .field span{min-width:0;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.details .field>svg:last-of-type{margin-left:auto}.chip{max-width:100%;overflow-wrap:anywhere}
.cfg>.sblock .inln{max-width:55%}
.rtitle button{padding:4px}
.cfg .strip button{font-size:13px;text-decoration:underline}
.properties .action{flex:none}
.cfg .strip{flex:none}
.cfg .strip .slash{color:var(--cc-sub)}
.cfg nav{display:flex}
.graph .toolbar .picker.flat{background:none}
.action,.strip,.field,.pref,.control,.sideLabel{display:flex;align-items:center;gap:7px}
.action,.scope,.icob,.sfield,.rbox,.field,.chip,.seg,.picker,.toolblock{background:var(--cc-card);border-color:var(--cc-in);color:color-mix(in srgb,var(--cc-fg) 82%,var(--cc-bg))}
.action{justify-content:center;height:35px;padding:0 13px;border:1px solid var(--cc-in);border-radius:7px;font-size:14px;font-weight:520;white-space:nowrap}
.action.main{background:var(--cc-main);color:var(--orca-primary-foreground,var(--cc-bg));border-color:var(--cc-main);font-weight:650}
.toggle{display:block;flex:none;width:30px;height:17px;border-radius:18px;background:var(--cc-main);position:relative;margin-left:auto}
.toggle:before{content:'';position:absolute;right:2px;top:2px;width:13px;height:13px;border-radius:50%;background:var(--orca-primary-foreground,var(--cc-bg))}
.toggle.off{background:var(--cc-sub)}
.toggle.off:before{right:auto;left:2px}
.strip,.scopeLabel,.ctab,.subt,.settingsrow p,.miniNote,.helptext,.station{color:var(--cc-sub)}
.strip{font-size:14px;overflow:auto;white-space:nowrap}.slash{margin:0 6px}
.ctab.now,.station.on{color:var(--cc-fg)}.ctab.now:after{background:var(--cc-main)}
.divider,.station:before{background:var(--cc-in)}
.ctabs{flex:none;overflow-x:auto;white-space:nowrap;scrollbar-width:thin}
.graph,.sblock{background:var(--cc-card);color:var(--orca-card-foreground,var(--cc-fg))}
.seg{background:color-mix(in srgb,var(--cc-fg) 6%,var(--cc-bg))}
.seg button{color:var(--cc-sub);height:27px;font-size:13px;gap:6px;padding:0 11px;border-radius:5px}
.seg .active{background:var(--cc-card);color:var(--cc-fg);font-weight:560;box-shadow:0 1px 3px #0001}
.picker{position:relative;cursor:pointer;display:flex;align-items:center;gap:8px;min-width:0}
.picker.scope,.picker.sfield{max-width:290px;flex-shrink:0}
.picker.sfield{min-width:196px}.morebox .picker.sfield{min-width:236px}
.picker span,.ellipsis{white-space:nowrap;text-overflow:ellipsis;overflow:hidden;max-width:100%;min-width:0}
.picker select{cursor:pointer;position:absolute;inset:0;width:100%;height:100%;opacity:0}
.picker svg:last-of-type{margin-left:auto;color:var(--cc-sub)}
.picker.flat{font-weight:570}.picker.flat svg:last-of-type{margin-left:1px}
.settingsrow .icob{flex:none}.settingsrow p{margin-bottom:0;line-height:18px}
.dropdown{background:var(--orca-popover,var(--cc-card));color:var(--orca-popover-foreground,var(--cc-fg));box-shadow:0 8px 25px #0002,0 2px 5px #0001;border-color:var(--cc-in)}
.poprow{width:100%}.poprow.chosen,.poprow:hover{background:var(--cc-accent);color:var(--cc-alt)}
.sfield.picked{border-color:var(--orca-ring);box-shadow:0 0 0 2px color-mix(in srgb,var(--orca-ring) 24%,transparent)}
.cfg .miniNote{padding-top:16px}
.mcp-card{min-width:0;container-type:inline-size}
.mcp-card .mcp-tag{border-radius:6px;padding:3px 7px;background:var(--cc-panel);color:var(--cc-sub);font-size:12px}
.mcp-card .qlink[aria-busy=true] svg{opacity:.55}
.mcp-card .mcp-info,.mcp-help{font-size:13.5px;line-height:1.6;overflow-wrap:anywhere}
.mcp-card .mcp-info{padding:14px 0;border-block:1px solid var(--cc-edge)}
.mcp-card dl{display:grid;grid-template-columns:1fr 1fr 1.3fr;gap:18px;margin:0}
.mcp-card dl>div+div{border-left:1px solid var(--cc-edge);padding-left:18px}
.mcp-card dt,.mcp-help{color:var(--cc-sub)}
.mcp-card dd{margin:4px 0 0;font-size:14px;font-weight:530}
.mcp-card .mcp-issue{margin-top:10px}
.mcp-card .mcp-draft{padding-bottom:12px;color:var(--cc-sub)}
.mcp-help{padding:14px 0 16px}
.mcp-help strong{color:var(--cc-fg);font-weight:500}
.mcp-help p+p{margin-top:3px}
@container (max-width:610px){
 .mcp-card dl{display:flex;flex-direction:column;gap:8px}
 .mcp-card dl>div{display:flex;gap:12px;align-items:baseline}
 .mcp-card dl>div+div{border:0;padding-left:0}
 .mcp-card dt{flex:none;width:84px}.mcp-card dd{margin:0}
 .mcp-card .prefhead{flex-wrap:wrap;gap:6px}
}
#graph{width:100%;height:415px}
.properties{display:flex;flex-direction:column;min-height:100dvh;background:var(--cc-panel);border-left:1px solid var(--cc-edge);overflow-wrap:anywhere}
.properties .sep{width:100%;border:0;border-top:1px solid var(--cc-edge)}
.properties h2{line-height:31px;font-weight:620}
.properties .glyph,.station.on .icob{background:color-mix(in srgb,currentColor 11%,var(--cc-card))}
.properties .shield{color:light-dark(#137458,#65c6a4)}
.properties .field{height:33px;flex:1;gap:7px;padding:0 9px;border:1px solid var(--cc-in);border-radius:6px}
.properties .sideLabel{font-weight:570}
.properties .stage-delete{display:inline-flex;flex:none;gap:5px;align-items:center;padding:2px 6px;font-size:13px;line-height:20px;border-radius:6px;font-weight:500;color:color-mix(in srgb,var(--orca-destructive,var(--cc-fg)) 70%,var(--cc-fg))}
.properties .stage-delete:hover:not(:disabled),.properties .stage-delete:focus-visible{background:color-mix(in srgb,currentColor 9%,transparent)}
.properties .control,.properties .pref{font-size:13.5px;gap:12px}
.properties .rbox{width:100%;resize:vertical;min-height:91px}
.properties .action.primary{margin-top:auto;min-height:39px}
.properties .shieldcard{background:color-mix(in srgb,var(--cc-accent) 42%,var(--cc-card))}
.noticebox{position:fixed;z-index:99;bottom:18px;left:50%;transform:translateX(-50%);background:var(--orca-popover,var(--cc-card));color:var(--orca-popover-foreground,var(--cc-fg));border:1px solid var(--cc-in);padding:12px 16px;max-width:90%;border-radius:8px;box-shadow:0 3px 12px #0002}
dialog{background:var(--orca-popover,var(--cc-card));color:var(--orca-popover-foreground,var(--cc-fg));border:1px solid var(--cc-in);padding:21px;width:min(92vw,520px);border-radius:12px;max-height:92dvh}
dialog::backdrop{background:#0006}dialog h2{font-size:18px;margin-bottom:16px}
dialog pre,dialog p{font:inherit;font-size:14px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}
dialog .buttons{display:flex;justify-content:end;gap:9px;flex-wrap:wrap;margin-top:18px}
dialog .editrow{display:flex;gap:12px;align-items:center;justify-content:space-between;font-size:14px;margin:12px 0}
.editrow input:not([type=checkbox]),.editrow select,.editrow textarea{width:64%;border:1px solid var(--cc-in);padding:8px;border-radius:6px;background:var(--cc-card)}
dialog.sheet{padding:0;width:min(94vw,360px)}dialog.sheet .properties{min-height:0}
form{margin:0}.wrap{flex-wrap:wrap}
@media(max-width:890px){.cfg{padding:18px}.ctabs{gap:19px}.ctab{font-size:14px}.bar{flex-wrap:wrap}.settingsrow{height:auto!important;min-height:76px;padding:12px 0}.scopeLabel{display:none}.settingsrow p{font-size:12px}.sblock{padding:0 13px}.toolbar{gap:8px;padding:0 10px}.toolbar .subt,.toolbar .divider{display:none}}
@media(max-width:620px){.settingsrow,.toolbar{flex-wrap:wrap}.graph{height:auto}.toolbar{height:auto;padding:10px}.toolbar .seg{margin-left:auto}.cfg .title{font-size:24px}.settingsrow>div:nth-child(2){max-width:calc(100% - 108px)}.settingsrow .sfield,.morebox .picker.sfield{width:100%;max-width:none;min-width:0}.dropdown{top:calc(100% - 10px)}.cfg .toggle{margin-left:0}.miniNote{flex-wrap:wrap}.cfg{padding:12px}.bar .divider{display:none}}
@media(max-width:330px){.properties{padding:0 11px 12px}}
`
