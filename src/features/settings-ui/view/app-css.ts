export const KEYS = "kbd{padding:2px 7px;border-radius:var(--rx-r1);background:var(--rx-surface-3);color:var(--rx-text-strong);font:600 12px/18px var(--rx-font)}";
export default `
.rx{--card:16px;--top:0px;container:rx/inline-size;font-size:14px;line-height:20px}
#shell{display:grid;grid-template-columns:clamp(248px,14cqw,280px) minmax(0,1fr)}
.rail{position:sticky;top:0;height:100dvh;display:flex;flex-direction:column;min-width:0;padding:24px 16px 12px;background:var(--rx-surface-1)}
main{outline:none;min-width:0;width:min(100%,2100px);margin:0 auto;padding:32px 40px 72px}
main>header{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px 16px;padding-bottom:20px}
mark{background:var(--rx-warn-soft);color:inherit;border-radius:3px;box-shadow:0 0 0 1px var(--rx-warn-soft)}

#nav{display:flex;flex-direction:column;flex:1;min-height:0;overflow-y:auto;scrollbar-width:thin}
#nav>.k-btn{flex:none;justify-content:flex-start;gap:12px;height:40px;padding:0 12px;color:var(--rx-text);font-weight:500;text-align:start;outline-offset:-2px}
#nav>.k-btn[aria-current]{background:var(--rx-press);color:var(--rx-text-strong);font-weight:600}
#nav .k-ic{color:var(--rx-text-muted)}#nav [aria-current] .k-ic{color:inherit}
#nav .ct{margin-left:auto;color:var(--rx-text-muted)}
#nav-changed{margin-bottom:12px}#nav-manage{margin-top:12px}
#groups{position:sticky;top:var(--top);z-index:2;display:flex;gap:4px;margin:-8px -12px 8px;padding:8px 12px;overflow-x:auto;scrollbar-width:none;background:var(--rx-surface-0)}
#groups .k-btn{flex:none;height:36px;padding:0 14px;color:var(--rx-text-muted);font-weight:600;outline-offset:-2px}#groups .k-btn:is(:hover,[aria-current]){color:var(--rx-text-strong)}#groups .k-btn[aria-current]{background:var(--rx-press)}
#about a{color:inherit}

/* where the page starts */
#start{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:20px}
.hl{display:flex;flex-direction:column;overflow:hidden;border-radius:var(--card);background:var(--rx-surface-1)}
.hl .film{border-radius:0}.hl-top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 20px 0}.hl p{padding:4px 20px 20px;color:var(--rx-text-muted)}
.hl h2{font-size:16px;line-height:22px}.hl h2 button,.from{padding:0;border:0;background:none;color:inherit;font:inherit;text-align:start;cursor:pointer}.hl h2 button:hover{text-decoration:underline}

/* the groups */
.staged .panes:not(.no-stage){display:grid;grid-template-columns:minmax(400px,1fr) minmax(0,1.3fr);gap:20px}
.list{position:relative;display:grid;gap:16px}
#page-results{margin-bottom:16px}
.dest{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px 16px;min-height:44px;padding:6px 12px}
.dest>.k-btn{flex:none}
.grp-link{padding:6px 4px 4px}#root:not(.section) .grp-link{display:none}
.grp{padding:20px 8px 8px;border-radius:var(--card);background:var(--rx-surface-1);scroll-margin-block:calc(var(--top) + 60px) 24px}
.gh{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;padding:0 12px 12px}.gh h2,.part h2,#site-results h2{font-size:16px;line-height:22px}.gh p{grid-column:1/-1}
.from{color:var(--rx-text-muted);font-weight:500}.from::after{content:"›";padding:0 8px}.from:hover{color:var(--rx-text-strong)}
#root:not(.search,.changed) .from,#root:not(.changed) .gh .k-btn{display:none}
.row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:0 16px;min-height:44px;padding:4px 12px;border-radius:var(--rx-r2);scroll-margin-block:96px}
.staged .row.on{background:var(--rx-hover)}
.kids{padding-bottom:8px}.kids>.row{padding-left:calc(28px + var(--d,0)*16px)}.kids .lbl{font-weight:400;color:var(--rx-text)}
.name{display:flex;flex-wrap:wrap;align-items:center;min-width:0}
.lbl{color:var(--rx-text-strong);font-weight:500;margin-right:16px}
.line{flex-basis:100%;color:var(--rx-text-muted);padding-bottom:4px}
.row.off .lbl,.row.ctx .lbl{opacity:.6}
.name .k-btn{height:28px;margin:0 12px 0 -8px;padding:0 8px;color:var(--rx-text-muted);font-weight:500}.name .k-btn:hover{color:var(--rx-text-strong)}.name .k-sq{width:28px;padding:0}
.name .need{height:auto;min-height:28px;max-width:100%;padding:4px 8px;white-space:normal;text-align:start}.name .need>.k-tx{overflow:visible;text-overflow:clip}
.fold .k-ic,.rest-b .k-ic{transition:rotate var(--rx-dur-2) var(--rx-ease)}[aria-expanded=true]>.k-ic{rotate:180deg}.info[aria-expanded=true]>.k-ic{rotate:none}
.staged .info,.staged .about{display:none}
.rest-b{margin:0 0 4px 4px;color:var(--rx-text-muted)}
.ctl{display:flex;align-items:center;justify-content:flex-end;gap:8px;max-width:300px}.ctl>.k-btn{flex:none}
.t-textarea{grid-template-columns:minmax(0,1fr);padding-block:10px}.t-textarea>.ctl{display:block;max-width:none;margin-top:4px}
.range{display:grid;grid-template-columns:minmax(120px,160px) 6ch;align-items:center;gap:12px}.range .val{text-align:end;white-space:nowrap;color:var(--rx-text-muted)}
.text .warn{margin-bottom:10px;color:var(--rx-warn)}.text .k-btn{margin-top:6px}
.about{grid-column:1/-1;max-width:640px;padding:8px 0 16px}.about .film{margin-bottom:12px}

/* the stage */
.stage,.staged .panes.no-stage>.stage{display:none}.staged .panes:not(.no-stage)>.stage{display:block;position:sticky;top:calc(var(--top) + 60px);align-self:start;padding:12px;border-radius:var(--card);background:var(--rx-surface-1)}
.show{display:grid;gap:8px}
.film{position:relative;display:block;width:100%;aspect-ratio:1120/700;border-radius:var(--rx-r3);overflow:hidden;background:var(--rx-surface-2);cursor:pointer}
.film :is(video,img){position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover}
.sides{position:relative;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;padding:4px;border-radius:var(--rx-r3);background:var(--rx-surface-2)}
.sides .k-btn{position:relative;height:44px;border-radius:calc(var(--rx-r3) - 3px);background:none;box-shadow:none;color:var(--rx-text);font-size:16px}
.compare :is(.cover,.cover img,.divider){transition:translate calc(var(--rx-dur-3)*2.5) var(--rx-ease)}.compare .sides>i{transition:translate calc(var(--rx-dur-3)*2.5) var(--rx-ease),opacity var(--rx-dur-2) var(--rx-ease)}.compare.drag :is(.cover,.cover img,.divider,.sides>i){transition:none}
.cover,.divider{position:absolute;inset:0;translate:var(--at)}.cover{overflow:hidden}.cover img{translate:calc(-1*var(--at))}
.divider{pointer-events:none}.divider::before{content:"";position:absolute;inset:0 auto 0 -1px;width:2px;background:#fff}
.divider .k-ic{position:absolute;top:50%;left:0;width:40px;height:40px;margin:-20px;padding:8px;border-radius:50%;background:#fff;color:#15161a}
.film input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;appearance:none;cursor:ew-resize;touch-action:pan-y}.film input::-webkit-slider-thumb{appearance:none;width:2px;height:100%}.film input::-moz-range-thumb{width:2px;height:100%;border:0}
.film:has(input:focus-visible){outline:2px solid var(--rx-focus);outline-offset:2px}
.sides>i{position:absolute;inset:4px 50% 4px 4px;border-radius:calc(var(--rx-r3) - 3px);background:var(--rx-primary);translate:calc(100% - var(--at))}
.compare .k-btn[aria-pressed=true]{color:var(--rx-on-primary)}.compare:not(:has([aria-pressed=true])) .sides>i{opacity:0}
.hl .sides{position:absolute;left:12px;bottom:12px;padding:3px}.hl .sides .k-btn{height:30px;padding:0 12px;font-size:14px}.hl .show{position:relative}
.stage .show{width:min(100%,calc((100dvh - 440px)*1.6))}
.words{display:grid;gap:8px;max-width:76ch}.stage .words{padding:16px 12px 12px}
.lead{color:var(--rx-text);font-size:16px;line-height:24px}.words .k-ds>button{width:auto;min-height:28px;gap:6px;color:var(--rx-text-muted);font-weight:500}.words .k-ds>button:hover{color:var(--rx-text-strong)}.words .k-ds>div>div{padding:4px 0 0}.words .muted{white-space:pre-line}.notes{display:flex;flex-wrap:wrap;gap:8px}
.packs{padding:0 12px 12px}.packs[aria-busy]{min-height:240px}

/* presets & backup, Roblox's own results */
#manage{columns:3 480px;column-gap:16px}
.part{break-inside:avoid;margin-bottom:16px;padding:20px;border-radius:var(--card);background:var(--rx-surface-1)}.part h2{margin-bottom:8px}.part p{max-width:66ch}#about p+p{margin-top:8px}
.tools{display:flex;flex-wrap:wrap;gap:8px}p+.tools{margin-top:12px}
.action{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:10px 0}.action>.k-btn{flex:none}
.changes li{display:flex;gap:10px;padding:3px 0}.changes li b{flex:none;width:3ch}
#site-results h2{margin:16px 0 4px}
#site-results .k-btn{justify-content:space-between;height:44px;padding:0 12px;font-weight:500}

@container rx (max-width:850px){
  #shell{display:block}
  .rail{position:static;height:auto;padding:12px 16px}
  #nav{flex:none}#nav:not(.open){display:none}#nav.open{margin-top:12px}
  main{padding:24px 16px 56px}
}
@container rx (max-width:520px){
  .row:not(.t-toggle){grid-template-columns:minmax(0,1fr)}.row:not(.t-toggle)>.ctl{justify-content:flex-start;max-width:none;margin:4px 0 8px}
  .dest{grid-template-columns:minmax(0,1fr)}.dest>.k-btn{justify-self:start}
  .action{flex-wrap:wrap}
}
@media (max-height:840px){#nav>.k-btn{height:36px}.subs .k-btn{height:28px}}`;
