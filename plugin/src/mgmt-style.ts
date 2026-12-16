export const managementStyle = `
:host{
  --bg:var(--orca-background,Canvas); --fg:var(--orca-foreground,CanvasText);
  --card:var(--orca-card,var(--bg)); --text:var(--orca-card-foreground,var(--fg));
  --dim:var(--orca-muted-foreground,GrayText); --line:var(--orca-border,color-mix(in srgb,var(--fg) 12%,transparent));
  --fill:var(--orca-secondary,var(--card)); --sub:var(--orca-secondary-foreground,var(--fg));
  --primary:var(--orca-primary,var(--fg)); --contrast:var(--orca-primary-foreground,var(--bg));
  --focus:var(--orca-ring,var(--primary)); --radius:var(--orca-radius,10px);
  display:block;min-width:0;container-type:inline-size;
}
:host([hidden]),[hidden]{display:none!important}
*{box-sizing:border-box;min-width:0}
main{color:var(--fg);background:var(--bg);font:14px/1.55 var(--orca-font-sans,-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif);overflow-wrap:anywhere;max-width:1150px;margin:auto;padding:18px 24px 30px}
button,select,input,textarea{font:inherit;color:inherit;margin:0}
button,select{cursor:pointer}
button{border:1px solid var(--line);background:var(--card);color:var(--text);border-radius:7px;min-height:33px;padding:5px 12px;text-align:center;line-height:1.45;display:inline-flex;justify-content:center;align-items:center;gap:7px}
button:enabled:hover,button.current{background:var(--orca-accent,var(--fill));color:var(--orca-accent-foreground,var(--fg))}
button:disabled,:disabled{cursor:default;opacity:.55}
button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
button.accent.solid,button.accent.solid:enabled:hover,button.current.accent{background:var(--primary);color:var(--contrast);border-color:var(--primary);font-weight:600}
button.ghost{border-color:transparent;background:transparent;color:var(--fg)}
button.sm,.IconButton{font-size:13px;min-height:30px;padding:4px 9px}
:is(h2,h3,pre,p){margin:0}
h2{font-size:20px;line-height:1.4}h3{font-size:17px}
hr{width:100%;margin:4px 0;border:none;border-top:1px solid var(--line)}
.Stack,.Box,.EmptyState,.Callout,.List,.Tree,.body,.stack{display:flex;flex-direction:column;gap:12px}
.Stack>button,.Box>button,.body>button,.EmptyState>button{align-self:flex-start}
.Row,.tools,.tree-line,.extra{display:flex;align-items:center;gap:9px}
.wrap,.tools,.extra{flex-wrap:wrap}
.between,.tools{justify-content:space-between}
.gap-xs{gap:5px}.gap-sm{gap:9px}.gap-md{gap:16px}
.Text,.desc,.CodeView{white-space:pre-wrap;overflow-wrap:anywhere}
.Text.xs,.desc{font-size:12px}.Text.sm,.Spinner{font-size:13px}
.semibold,.list-title{font-weight:600}.medium{font-weight:500}
.muted,.desc,.Spinner{color:var(--dim)}
.warning{color:light-dark(#8a4a00,#f8bd77)}
.danger{color:var(--orca-destructive,light-dark(#ad252b,#ff9d9d))}
.Callout,.Box,.EmptyState,.guard{padding:15px 17px;border-radius:var(--radius);background:var(--fill);border:1px solid var(--line)}
.Box,.EmptyState,.guard{color:var(--sub)}
.Badge{display:inline-block;border:1px solid var(--line);background:var(--fill);border-radius:6px;padding:2px 7px;line-height:20px;font-size:12px}
label{display:flex;gap:6px;flex-direction:column;font-size:13px}
.caption{font-weight:500}
.input{width:100%;border:1px solid var(--orca-input,var(--line));border-radius:7px;font-size:14px;background:var(--card);color:var(--text);min-height:35px;padding:6px 10px;line-height:1.55}
textarea.input{resize:vertical;min-height:78px}
.Row>label:not(.Checkbox,.Switch){flex:1 1 170px}
.Switch,.Checkbox{display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;min-height:29px;cursor:pointer;gap:9px}
.Switch .caption,.Checkbox .caption{font-weight:450}
.Switch small,.Checkbox small{margin-left:4px}
.tick{flex:none;width:16px;height:16px;accent-color:var(--primary);cursor:pointer}
.Switch input{appearance:none;width:31px;height:18px;border-radius:22px;background:var(--dim);padding:3px}
.Switch input:before{content:'';display:block;background:var(--bg);width:12px;height:12px;border-radius:50%}
.Switch input:checked{background:var(--primary)}
.Switch input:checked:before{transform:translateX(13px);background:var(--contrast)}
.Collapsible,.List,.Tree{border:1px solid var(--line);background:var(--card);color:var(--text);border-radius:var(--radius);overflow:hidden}
.List,.Tree{gap:0}
.disclosure,.ListItem,.tree-select{padding:12px 14px;background:transparent;color:inherit;border:none;border-radius:0;width:100%;text-align:left;display:flex;flex-wrap:wrap;justify-content:flex-start;align-items:center;gap:7px 13px}
:is(.disclosure,.ListItem,.tree-select):focus-visible{outline-offset:-3px}
.disclosure{min-height:47px}
.disclosure:before{content:'';height:6px;width:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg)}
.disclosure[aria-expanded=true]:before{transform:rotate(45deg) translateY(-1px)}
.disclosure .list-title,.ListItem .list-title,.tree-select>span{flex:1 1 auto}
.desc:empty{display:none}
.ListItem+.ListItem,.treeitem+.treeitem,.body{border-top:1px solid var(--line)}
.body{padding:16px}
.tree-line{position:relative;gap:0;padding-left:32px}
.twist{position:absolute;left:3px;width:30px;border:0;background:transparent;padding:0;font-size:19px}
.branch{margin-left:31px;border-left:1px solid var(--line)}
.tree-select{padding-left:8px}
.CodeView{font:13px/1.55 var(--orca-font-mono,ui-monospace,monospace);padding:12px;background:var(--fill);color:var(--sub);border-radius:7px;max-height:320px;overflow:auto;user-select:text}
progress{width:100%;height:9px;accent-color:var(--primary)}
.tools{border-bottom:1px solid var(--line);padding-bottom:13px;margin-bottom:15px}
.tools summary{cursor:pointer;font-size:13px;color:var(--dim)}
.tools details[open]{flex-basis:100%}
.extra{margin-top:10px}
.guard{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}
.guard span{margin-right:auto}
@container(max-width:600px){main{padding:12px 9px 22px}.Row{flex-wrap:wrap}.body{padding:12px}.disclosure,.ListItem{padding:10px}.disclosure small{flex-basis:100%;padding-left:20px}.tools{align-items:flex-start}.tree-line{padding-left:24px}.twist{width:26px}}
`
