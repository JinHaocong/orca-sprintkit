/** The editor uses the same semantic colours and fonts as its Orca host. */
export const formStyle = `
.cf-root {
  --cf-bg:var(--orca-background,Canvas);
  --cf-fg:var(--orca-foreground,CanvasText);
  --cf-card:var(--orca-card,var(--cf-bg));
  --cf-line:var(--orca-border,color-mix(in srgb,var(--cf-fg) 14%,transparent));
  --cf-text:var(--orca-muted-foreground,color-mix(in srgb,var(--cf-fg) 73%,var(--cf-bg)));
  --cf-tint:var(--orca-secondary,color-mix(in srgb,var(--cf-fg) 6%,var(--cf-bg)));
  --cf-selected:var(--orca-primary,var(--cf-fg));
  --cf-radius:var(--orca-radius,10px);
  container-type:inline-size;
  color:var(--cf-fg);
  font:14px/1.5 var(--orca-font-sans,-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif);
  padding:22px 0;
  overflow-wrap:anywhere;
}
.cf-root *{box-sizing:border-box;min-width:0}
.cf-root :is(h2,h3,p,pre){margin:0}
.cf-root h2{font-size:18px;font-weight:600}
.cf-root h3{font-size:15px;font-weight:600}
.cf-root :is(button,select,input,textarea){
  font:inherit;color:var(--orca-card-foreground,var(--cf-fg));background:var(--cf-card);border:1px solid var(--orca-input,var(--cf-line));border-radius:7px;
  padding:6px 10px;line-height:20px;min-height:34px;
}
.cf-root :is(button,select){cursor:pointer}
.cf-root :is(input,textarea,select){width:100%;max-width:100%}
.cf-root textarea{resize:vertical;line-height:1.6;min-height:85px}
.cf-root select{appearance:auto}
.cf-root button{font-weight:500;white-space:normal}
.cf-root .cf-small{font-size:13px;min-height:29px;padding:3px 9px}
.cf-root .cf-delete-preset{display:inline-flex;gap:5px;align-items:center;color:color-mix(in srgb,var(--orca-destructive,var(--cf-fg)) 70%,var(--cf-fg));white-space:nowrap}
.cf-root .cf-delete-preset:not(:disabled):hover{color:color-mix(in srgb,var(--orca-destructive,var(--cf-fg)) 70%,var(--cf-fg));background:color-mix(in srgb,currentColor 9%,var(--cf-card))}
.cf-root .cf-link{background:none;border:0;color:var(--cf-text);font-size:13px;padding:3px 7px;min-height:28px}
.cf-root :is(button,select):disabled{opacity:.5;cursor:default}
.cf-root :is(button:not(:disabled),.cf-upload):hover{background:var(--orca-accent,var(--cf-tint));color:var(--orca-accent-foreground,var(--cf-fg))}
.cf-root :is(button,input,select,textarea):focus-visible,.cf-upload:focus-within{outline:2px solid var(--orca-ring,var(--cf-fg));outline-offset:2px}
.cf-root :is(input,textarea)[aria-invalid=true]{border-color:var(--orca-destructive,#bb4939)}
.cf-root .cf-alert{color:var(--orca-destructive,#bb4939);font-size:13px}
.cf-mute,.cf-root small{font-size:13px;color:var(--cf-text);font-weight:400}
.cf-stack,.cf-stack-sm,.cf-stack-xs,.cf-field{display:flex;flex-direction:column;gap:18px}
.cf-stack-sm{gap:12px}
.cf-stack-xs,.cf-field{gap:6px}
.cf-field>span{font-size:13px;font-weight:500}
.cf-row,.cf-between,.cf-check{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cf-between{justify-content:space-between}
.cf-card,.cf-choice-list,.cf-preview{border-radius:var(--cf-radius);border:1px solid var(--cf-line);background:var(--cf-card);color:var(--orca-card-foreground,var(--cf-fg));padding:18px}
.cf-grid,.cf-triple,.cf-split,.cf-editgrid,.cf-name,.cf-template-row{display:grid;gap:14px;grid-template-columns:repeat(2,minmax(0,1fr))}
.cf-triple{grid-template-columns:repeat(3,minmax(0,1fr))}
.cf-split{grid-template-columns:minmax(150px,22%) minmax(0,1fr);align-items:start;gap:18px}
.cf-editgrid{grid-template-columns:minmax(0,1.35fr) minmax(265px,1fr);align-items:start;gap:16px}
.cf-name{grid-template-columns:136px minmax(180px,1.12fr) minmax(110px,1fr) auto;align-items:center;padding:15px 0}
.cf-name+.cf-name,.cf-template-row+.cf-template-row{border-top:1px solid var(--cf-line)}
.cf-name input,.cf-code{font-family:var(--orca-font-mono,ui-monospace,monospace);font-size:13px}
.cf-template-row{grid-template-columns:minmax(120px,1fr) minmax(92px,1fr) auto;gap:9px;padding:11px 0;align-items:center}
.cf-code{white-space:pre-wrap;overflow-wrap:anywhere}
.cf-preview{position:sticky;top:0}
.cf-choice-list{padding:7px;display:flex;flex-direction:column;gap:3px}
.cf-choice-list button,.cf-tabs button{background:transparent;border:1px solid transparent;color:var(--cf-text);padding:9px 11px;text-align:left;font-weight:500}
.cf-root button[aria-pressed=true]{background:var(--cf-tint);border-color:var(--cf-line);color:var(--orca-secondary-foreground,var(--cf-fg));font-weight:600}
.cf-choice-list button[aria-pressed=true]{box-shadow:inset 3px 0 var(--cf-selected)}
.cf-tabs{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.cf-tabs button{padding:6px 12px}
.cf-root input[type=checkbox]{width:16px;height:16px;min-height:0;accent-color:var(--cf-selected);appearance:auto;cursor:pointer;margin:0;padding:0}
.cf-check{font-size:13px;cursor:pointer;gap:6px}
.cf-fields{padding:0 16px}
.cf-steps{display:flex;gap:4px;flex-wrap:wrap;align-items:center;color:var(--cf-text);font-size:13px}
.cf-step{background:var(--cf-tint);color:var(--orca-secondary-foreground,var(--cf-fg));padding:4px 8px;border-radius:6px}
.cf-upload{position:relative;cursor:pointer;border:1px solid var(--orca-input,var(--cf-line));border-radius:7px;padding:6px 10px;overflow:hidden}
.cf-upload input[type=file]{position:absolute;inset:0;opacity:0;cursor:pointer}
.cf-root table{border-spacing:0;border-collapse:collapse;width:100%;table-layout:fixed;word-break:break-word}
.cf-root :is(th,td){font-size:13px;border:1px solid var(--cf-line);text-align:left;padding:7px 10px;vertical-align:top}
.cf-root th{font-weight:550;background:var(--cf-tint);color:var(--orca-secondary-foreground,var(--cf-fg))}
.cf-root tr>*:first-child{width:34%}
.cf-root details summary{cursor:pointer;color:var(--cf-text);font-size:13px}
.cf-root details pre{margin-top:8px}
@container(max-width:830px){
  .cf-editgrid{grid-template-columns:minmax(0,1fr)}
  .cf-preview{position:static}
  .cf-name{grid-template-columns:104px minmax(0,1fr) auto}
  .cf-name>output{grid-row:2;grid-column:2/-1}
  .cf-triple{grid-template-columns:minmax(0,1fr)}
}
@container(max-width:620px){
  .cf-grid,.cf-split{grid-template-columns:minmax(0,1fr)}
  .cf-choice-list{flex-direction:row;flex-wrap:wrap}
  .cf-template-row{grid-template-columns:1fr 1fr}
  .cf-template-row>.cf-stack-xs:last-child{grid-column:1/-1;flex-direction:row;justify-content:space-between}
  .cf-name{grid-template-columns:1fr auto;gap:6px}
  .cf-name>input,.cf-name>output{grid-column:1/-1;grid-row:auto}
  .cf-name>button{grid-column:2;grid-row:1}
}
`
