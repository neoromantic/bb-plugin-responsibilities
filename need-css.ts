export const NEED_CSS = String.raw`
.nx .nd-head { gap: 6px; padding: 5px 8px 5px 16px; }
.nx .nd-nav { display: flex; align-items: center; gap: 2px; flex: none; }
.nx .nd-nav .ibtn { width: 40px; height: 40px; border-radius: 10px; color: var(--mut); }
.nx .nd-count { height: 34px; padding: 0 11px 0 9px; border-radius: 9px; border: 1px solid var(--line); display: inline-flex; align-items: center; gap: 7px; font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.nx .nd-count:hover { background: var(--hover); } .nx .nd-count svg { color: var(--sub); }

.nx .nd-scroll { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; overscroll-behavior: contain; }
.nx .nd-card { flex: 1 0 auto; display: flex; flex-direction: column; width: 100%; background: var(--bg); }
.nx .nd-body { flex: 1 0 auto; padding: 14px 20px 26px; min-width: 0; overflow-wrap: anywhere; }
.nx .nd-body.in { animation: nd-in .2s ease-out; } .nx .nd-body.inb { animation: nd-inb .2s ease-out; }
@keyframes nd-in { from { opacity: 0; transform: translateX(14px); } } @keyframes nd-inb { from { opacity: 0; transform: translateX(-14px); } }

.nx .nd-rib { display: flex; gap: 3px; margin: 0 0 12px; width: 100%; padding: 6px 0; }
.nx .nd-rib i { flex: 1; height: 3px; border-radius: 2px; --c: var(--sub); background: color-mix(in oklab, var(--c) 28%, var(--bg)); }
.nx .nd-rib i.w { --c: var(--warn); } .nx .nd-rib i.t { --c: var(--pri); } .nx .nd-rib i.on { background: var(--c); } .nx .nd-rib i.more { flex: 2.4; }

.nx .nd-meta { display: flex; align-items: center; gap: 8px; min-height: 20px; }
.nx .nd-kind { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--mut); white-space: nowrap; }
.nx .nd-why { margin-left: auto; font-size: 12.5px; color: var(--sub); white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }
.nx [data-band=waits] .nd-why { color: var(--warn); font-weight: 550; }
.nx [data-band=waits] .nd-why::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.nx [data-band=today] .nd-why { color: var(--pri); }
.nx .nd-from { display: flex; align-items: center; gap: 6px; margin-top: 14px; font-size: 13px; color: var(--sub); max-width: 100%; }
.nx .nd-from span { text-align: left; overflow-wrap: anywhere; white-space: normal; min-width: 0; }
.nx .nd-from:hover { color: var(--fg); }
.nx .nd-from .o { width: 9px; height: 9px; border-radius: 50%; border: 1.3px solid currentColor; flex: none; }
.nx .nd-title { font-size: 22px; line-height: 1.22; font-weight: 660; letter-spacing: -.018em; margin: 5px 0 0; text-wrap: balance; }
.nx .nd-lead { font-size: 16px; line-height: 1.5; margin: 10px 0 0; color: color-mix(in oklab, var(--fg) 90%, var(--bg)); text-wrap: pretty; }
.nx .nd-h { font-size: 11.5px; font-weight: 600; color: var(--sub); text-transform: uppercase; letter-spacing: .05em; margin: 26px 0 10px; display: flex; gap: 8px; align-items: baseline; }
.nx .nd-h span { font-weight: 400; text-transform: none; letter-spacing: 0; }
.nx .nd-h2 { font-size: 18px; line-height: 1.25; font-weight: 650; letter-spacing: -.012em; margin: 28px 0 2px; }

.nx .nd-opts { display: grid; gap: 8px; margin-top: 18px; }
.nx .nd-opt { display: grid; grid-template-columns: 30px minmax(0, 1fr); gap: 0 12px; align-items: start; width: 100%; padding: 13px 14px; border: 1px solid var(--line); border-radius: 13px; background: var(--bg); min-height: 62px; }
.nx .nd-opt:hover:enabled { border-color: color-mix(in oklab, var(--pri) 60%, var(--bg)); }
.nx .nd-opt .k { width: 30px; height: 30px; border-radius: 9px; border: 1px solid var(--line); display: grid; place-items: center; font-weight: 650; font-size: 14px; color: var(--mut); }
.nx .nd-opt.step .k { width: 24px; height: 24px; border-radius: 7px; margin: 1px 3px; color: transparent; border-width: 1.5px; border-color: color-mix(in oklab, var(--fg) 32%, var(--bg)); }
.nx .nd-opt.step { grid-template-columns: 30px minmax(0, 1fr); min-height: 56px; }
.nx .nd-opt b { font-size: 16px; font-weight: 600; line-height: 1.3; }
.nx .nd-opt small { display: block; font-size: 14px; line-height: 1.4; color: var(--mut); margin-top: 2px; }
.nx .nd-opt[aria-checked=true] { border-color: var(--pri); box-shadow: inset 0 0 0 1px var(--pri); background: var(--tint); opacity: 1; }
.nx .nd-opt[aria-checked=true] .k { background: var(--pri); border-color: var(--pri); color: var(--prifg); }
.nx .nd-opt.radio { min-height: 56px; }
.nx .nd-opt.radio .k { width: 24px; height: 24px; border-radius: 50%; margin: 1px 3px; border-width: 1.5px; border-color: color-mix(in oklab, var(--fg) 32%, var(--bg)); }
.nx .nd-opt.radio .k::after { content: ""; width: 9px; height: 9px; border-radius: 50%; }
.nx .nd-opt.radio[aria-checked=true] .k::after { background: var(--prifg); }
.nx .nd-opt.own { min-height: 46px; padding-top: 8px; padding-bottom: 8px; align-items: center; border-style: dashed; color: var(--mut); }
.nx .nd-opt.own .k { width: 24px; height: 24px; margin: 0 3px; border: 0; color: var(--sub); }
.nx .nd-opt.own b { font-size: 15px; font-weight: 450; }
.nx .nd-opt.own[aria-checked=true] { border-style: solid; color: var(--fg); }
.nx .nd-opt.own[aria-checked=true] .k { background: none; color: var(--pri); }
.nx .nd-opt.own[aria-checked=true] b { font-size: 16px; font-weight: 600; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.nx .nd-h2 span { margin-left: 8px; font-size: 13px; font-weight: 400; letter-spacing: 0; color: var(--sub); white-space: nowrap; }
.nx .nd-h2 + .nd-opts { margin-top: 12px; }
.nx .nd-said { margin: 10px 2px 0; font-size: 13.5px; color: var(--sub); }
.nx .nd-said b { color: var(--fg); font-weight: 600; }

.nx .nd-pos { border: 1px solid var(--line); border-radius: 13px; min-width: 0; overflow-wrap: anywhere; }
.nx .nd-split { margin-top: 16px; }
.nx .nd-split .nd-h { margin: 0 0 4px; }
.nx .nd-split p { margin: 3px 0 0; }
.nx .nd-split + .nd-opts { margin-top: 10px; }
.nx .nd-pos > .nd-opt { border: none; box-shadow: none; background: none; min-height: 0; opacity: 1; }
.nx .nd-pos > .nd-opt small { color: var(--fg); }
.nx .nd-pos .nd-opt .nd-condition { margin-top: 3px; }
.nx .nd-pos.on { border-color: var(--pri); box-shadow: inset 0 0 0 1px var(--pri); background: var(--tint); }
.nx .nd-pos.off > .nd-opt { opacity: .55; }
.nx .nd-pos:has(.nd-opt:enabled:hover) { border-color: var(--pri); }
.nx .nd-effect:not(:empty) { margin: 0 14px 12px 56px; border-top: 1px dashed var(--line); padding-top: 9px; color: var(--mut); font-size: 13px; line-height: 1.4; }
.nx .nd-effect b, .nx .nd-outcome b { display: block; color: var(--fg); font-size: 14px; font-weight: 600; }
.nx .nd-effect.bad b { color: var(--bad); }
.nx .nd-effect span, .nx .nd-outcome span { display: block; margin-top: 3px; }
.nx .nd-outcome { margin-top: 16px; border-left: 2px solid var(--sprout); padding-left: 10px; font-size: 13px; line-height: 1.4; }
.nx .nd-excerpt { margin-top: 16px; }
.nx .nd-excerpt p { margin: 12px 14px; font-size: 15px; line-height: 1.4; }
.nx .nd-excerpt p + p { margin-top: -6px; }
.nx .nd-condition { display: block; color: var(--fg); font-size: 14px; line-height: 1.4; }
.nx .nd-condition::before { content: ""; display: inline-block; border-radius: 50%; width: 6px; height: 6px; margin: 0 7px 2px 0; background: var(--warn); }
.nx .nd-basis { width: 100%; min-height: 44px; display: grid; grid-template-columns: 8px minmax(0, 1fr) 15px; gap: 8px; align-items: center; padding: 10px 14px; font-size: 13.5px; line-height: 1.4; color: var(--mut); }
.nx .nd-basis:not(:first-child) { border-top: 1px solid var(--line2); }
.nx .nd-basis b { color: var(--fg); font-weight: 600; }
.nx .nd-basis i { border: 1px solid currentColor; border-radius: 50%; width: 8px; height: 8px; }
.nx .nd-basis svg { transform: rotate(90deg); }
.nx .nd-basis[aria-expanded=true] svg { transform: rotate(-90deg); }
.nx .nd-quotes { margin: 0 14px 2px 30px; font-size: 14px; line-height: 1.45; }
.nx .nd-quotes blockquote { margin: 0; padding-left: 10px; border-left: 2px solid var(--line); }
.nx .nd-quotes button { display: inline-flex; align-items: center; min-height: 44px; gap: 5px; font-size: 13px; color: var(--pri); }

.nx .nd-facts { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.nx .nd-facts li { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 10px; font-size: 15px; line-height: 1.45; }
.nx .nd-facts svg { margin-top: 3px; color: var(--sub); } .nx .nd-facts b { font-weight: 600; }
.nx .nd-facts .applied svg, .nx .nd-facts .checked svg { color: var(--sprout); } .nx .nd-facts .unchecked svg { color: var(--warn); } .nx .nd-facts .error svg { color: var(--bad); }
.nx .nd-left { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 10px; margin-top: 16px; padding: 12px 14px; border-radius: 13px; background: var(--tint); border: 1px solid color-mix(in oklab, var(--pri) 28%, var(--bg)); font-size: 15px; line-height: 1.45; }
.nx .nd-body.past .nd-lead, .nx .nd-body.past .nd-note, .nx .nd-body.past .nd-title, .nx .nd-body.past .nd-opts, .nx .nd-body.past .nd-h2, .nx .nd-body.past .nd-prov { opacity: .5; }
.nx .nd-left svg { margin-top: 3px; color: var(--pri); } .nx .nd-left b { font-weight: 600; }
.nx .nd-note { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 10px; margin-top: 18px; font-size: 14px; line-height: 1.45; color: var(--mut); }
.nx .nd-note svg { margin-top: 3px; color: var(--sub); }
.nx .nd-rev { display: flex; align-items: center; gap: 12px; margin-top: 10px; padding: 10px 10px 10px 14px; border: 1px solid var(--line); border-radius: 13px; }
.nx .nd-rev .t { flex: 1; min-width: 0; font-size: 14px; line-height: 1.4; } .nx .nd-rev b { font-weight: 600; } .nx .nd-rev small { display: block; color: var(--sub); font-size: 12.5px; }
.nx .nd-rev .btn { height: 36px; padding: 0 13px; font-size: 13.5px; border-radius: 9px; }

.nx .nd-more { border: 1px solid var(--line); border-radius: 13px; overflow: hidden; }
.nx .nd-more button { display: grid; grid-template-columns: 18px minmax(0, 1fr) 14px; gap: 12px; align-items: center; width: 100%; min-height: 52px; padding: 8px 12px 8px 14px; }
.nx .nd-more button + button { border-top: 1px solid var(--line2); }
.nx .nd-more button:hover { background: var(--hover); }
.nx .nd-more b { display: block; font-weight: 550; font-size: 15px; line-height: 1.3; }
.nx .nd-more small { display: block; color: var(--sub); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nx .nd-more svg { color: var(--sub); }
.nx .nd-prov { margin: 12px 2px 0; font-size: 12px; color: var(--sub); }

.nx .nd-state { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 10px; padding: 11px 14px; border-radius: 13px; margin: 0 0 16px; font-size: 14px; line-height: 1.45; border: 1px solid var(--line); background: var(--hover); }
.nx .nd-state svg { margin-top: 3px; color: var(--sub); } .nx .nd-state b { font-weight: 600; }
.nx .nd-state small { display: block; color: var(--mut); font-size: 13px; margin-top: 2px; }
.nx .nd-state.upd { border-color: color-mix(in oklab, var(--sprout) 40%, var(--bg)); background: color-mix(in oklab, var(--sprout) 8%, var(--bg)); } .nx .nd-state.upd svg, .nx .nd-state.upd b { color: var(--sprout); }
.nx .nd-state.bad { border-color: color-mix(in oklab, var(--bad) 45%, var(--bg)); background: color-mix(in oklab, var(--bad) 7%, var(--bg)); } .nx .nd-state.bad svg, .nx .nd-state.bad b { color: var(--bad); }
.nx .nd-state.ok svg { color: var(--sprout); }

.nx .nd-pick { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.nx .nd-chip { height: 40px; padding: 0 15px 0 12px; border-radius: 99px; border: 1px solid var(--line); display: inline-flex; gap: 8px; align-items: center; font-size: 15px; }
.nx .nd-chip i { width: 9px; height: 9px; transform: rotate(45deg); border-radius: 2px; background: var(--c, var(--sub)); flex: none; }
.nx .nd-chip i.o { transform: none; border-radius: 50%; background: none; border: 1.3px solid var(--sub); }
.nx .nd-chip[aria-pressed=true] { background: var(--fg); color: var(--bg); border-color: var(--fg); }
.nx .nd-rate { padding: 12px 0; border-bottom: 1px solid var(--line2); }
.nx .nd-rate:last-child { border-bottom: 0; }
.nx .nd-rate .n { font-weight: 600; font-size: 15px; } .nx .nd-rate .n small { display: block; font-weight: 400; color: var(--sub); font-size: 12.5px; }
.nx .nd-try { display: grid; grid-template-columns: repeat(5, 1fr); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; margin-top: 8px; }
.nx .nd-try button { height: 40px; font-size: 13.5px; color: var(--mut); text-align: center; min-width: 0; }
.nx .nd-try button + button { border-left: 1px solid var(--line); }
.nx .nd-try button.on { background: var(--fg); color: var(--bg); font-weight: 600; }
.nx .nd-try button.hint { box-shadow: inset 0 0 0 1.5px var(--warn); color: var(--fg); }

.nx .nd-acts { display: grid; gap: 4px; min-width: 0; }
.nx .nd-say { min-width: 0; margin-bottom: 4px; overflow-wrap: anywhere; }
.nx .nd-say .nd-to { margin: 2px 2px 6px; flex-wrap: wrap; row-gap: 2px; }
.nx .nd-warnl { display: flex; gap: 6px; align-items: flex-start; margin: 0 2px 8px; font-size: 12.5px; line-height: 1.4; color: var(--warn); }
.nx .nd-whom { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; }
.nx .nd-whom .nd-chip { font-size: 14px; padding: 7px 13px; line-height: 1.3; text-align: left; white-space: normal; overflow-wrap: anywhere; }
.nx .nd-box { position: relative; display: flex; align-items: flex-end; gap: 6px; min-height: 46px; padding: 4px 4px 4px 38px; border: 1px solid var(--line); border-radius: 13px; background: var(--bg); }
.nx .nd-box:focus-within { border-color: var(--pri); }
.nx .nd-box > svg { position: absolute; left: 13px; top: 15px; color: var(--sub); }
.nx .nd-box textarea { flex: 1; min-width: 0; height: 36px; max-height: min(168px, 28dvh); padding: 7px 0; border: 0; outline: none; resize: none; background: none; color: var(--fg); font: inherit; font-size: 16px; line-height: 1.4; }
.nx .nd-say.open textarea { min-height: 62px; }
.nx .nd-say:not(.open) textarea { white-space: nowrap; overflow: hidden; }
.nx .nd-send { flex: none; height: 36px; padding: 0 14px; border-radius: 10px; background: var(--pri); color: var(--prifg); font-size: 14.5px; font-weight: 600; display: inline-flex; align-items: center; gap: 7px; }
.nx .nd-send:disabled { background: var(--hover); color: var(--sub); opacity: 1; }
.nx .nd-say .nd-prov, .nx .nd-say [role=alert] { margin: 6px 2px 0; }

.nx .nd-say .nd-to b { min-width: 55%; flex: 1 1 0; color: var(--fg); }
.nx .nd-say .nd-to button { color: var(--pri); font-weight: 600; min-height: 32px; margin-left: auto; }
.nx .nd-say [role=alert] { color: var(--bad); font-size: 13px; }
.nx .nd-nav .ibtn[aria-pressed=true] { color: var(--pri); background: var(--tint); }
.nx .nd-voice { position: sticky; top: 0; z-index: 1; display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; margin-bottom: 6px; padding: 8px 8px 9px 12px; border-radius: 13px; border: 1px solid color-mix(in oklab, var(--pri) 38%, var(--bg)); background: var(--tint); }
.nx .v-top { display: flex; align-items: center; gap: 9px; font-size: 14.5px; }
.nx .v-top i { width: 9px; height: 9px; border-radius: 2px; background: var(--sub); flex: none; }
.nx :is([data-phase=listen],[data-phase=confirm]) .v-top i { border-radius: 50%; background: var(--pri); }
.nx .v-top strong { font: 650 19px/1 ui-monospace, monospace; letter-spacing: .08em; padding: 5px 8px 5px 10px; border-radius: 8px; background: var(--pri); color: var(--prifg); }
.nx .v-top button { margin-left: auto; min-height: 38px; padding: 0 12px; background: var(--bg); font-weight: 550; border: 1px solid var(--line); border-radius: 8px; }
.nx .v-line { font-size: 13.5px; line-height: 1.45; max-height: 4.35em; overflow: auto; }
.nx .nd-voice small { font-size: 12.5px; line-height: 1.4; color: var(--mut); max-height: 3em; overflow: auto; }

.nx .nd-dock { position: sticky; bottom: 0; z-index: 3; max-height: calc(100dvh - 110px); overflow-y: auto; background: var(--bg); border-top: 1px solid var(--line2); padding: 10px 16px calc(6px + var(--sab, 0px)); display: grid; grid-template-columns: minmax(0,1fr); gap: 4px; }
.nx .nd-pri { display: flex; gap: 8px; min-width: 0; }
.nx .nd-b { flex: 1; min-width: 0; height: 50px; border-radius: 13px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; font-size: 16px; font-weight: 600; border: 1px solid var(--line); white-space: nowrap; padding: 0 12px; }
.nx .nd-b:hover:enabled { background: var(--hover); }
.nx .nd-b.pri { background: var(--pri); border-color: var(--pri); color: var(--prifg); } .nx .nd-b.pri:hover:enabled { background: var(--pri); filter: brightness(1.07); }
.nx .nd-b.no { flex: 0 1 34%; font-weight: 550; }
.nx .nd-b.hold { background: var(--hover); border-style: dashed; color: var(--sub); font-weight: 500; opacity: 1; }
.nx .nd-b.danger { background: var(--bad); border-color: var(--bad); color: var(--bg); }
.nx .nd-sec { display: flex; gap: 4px; min-width: 0; }
.nx .nd-s { flex: 1; min-width: 0; height: 42px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-size: 14.5px; color: var(--mut); white-space: nowrap; padding: 0 4px; }
.nx .nd-s:hover:enabled { background: var(--hover); color: var(--fg); }
.nx .nd-dock kbd { display: none; font: 10.5px/15px ui-monospace, monospace; border: 1px solid color-mix(in oklab, currentColor 35%, transparent); border-radius: 4px; padding: 0 4px; opacity: .7; }
.nx .spin { width: 15px; height: 15px; border-radius: 50%; border: 2px solid color-mix(in oklab, currentColor 30%, transparent); border-top-color: currentColor; animation: nd-sp .8s linear infinite; }
@keyframes nd-sp { to { transform: rotate(360deg); } }
.nx .nd-nextup { display: none; }

.nx .nd-toast { position: absolute; z-index: 15; left: 12px; right: 12px; top: 55px; display: flex; align-items: center; gap: 12px; padding: 11px 14px; border-radius: 13px; background: var(--fg); color: var(--bg); font-size: 14px; line-height: 1.35; box-shadow: 0 8px 28px color-mix(in oklab, #000 22%, transparent); animation: nd-up .18s ease-out; }
.nx .nd-toast span { flex: 1; min-width: 0; } .nx .nd-toast button { font-weight: 650; text-decoration: underline; text-underline-offset: 3px; white-space: nowrap; padding: 6px 2px; }
@keyframes nd-up { from { opacity: 0; transform: translateY(8px); } }

.nx .nd-scrim { position: absolute; inset: 0; z-index: 20; background: color-mix(in oklab, #000 38%, transparent); display: flex; align-items: flex-end; justify-content: center; }
.nx .nd-sheet { width: 100%; max-height: 90%; background: var(--bg); border-radius: 20px 20px 0 0; display: flex; flex-direction: column; box-shadow: 0 -10px 40px rgba(0,0,0,.18); padding-bottom: var(--sab, 0px); animation: nd-sh .2s ease-out; min-height: 0; }
@keyframes nd-sh { from { transform: translateY(28px); opacity: .4; } }
.nx .nd-sheet .grab { width: 36px; height: 4px; border-radius: 9px; background: var(--line); margin: 8px auto 0; flex: none; }
.nx .sh-h { display: flex; align-items: center; gap: 10px; padding: 10px 10px 8px 20px; flex: none; }
.nx .sh-h h3 { font-size: 18px; font-weight: 650; flex: 1; letter-spacing: -.01em; line-height: 1.25; }
.nx .sh-h .ibtn { width: 38px; height: 38px; border-radius: 10px; }
.nx .sh-b { overflow: auto; padding: 0 16px 16px; min-height: 0; }
.nx .sh-p { color: var(--mut); font-size: 14px; line-height: 1.45; margin: 0 4px 12px; }
.nx .sh-f { display: flex; gap: 8px; padding: 10px 16px 12px; flex: none; border-top: 1px solid var(--line2); }
.nx .nd-time { display: flex; align-items: center; width: 100%; min-height: 54px; padding: 0 12px; border-radius: 11px; font-size: 16px; gap: 12px; }
.nx .nd-time:hover { background: var(--hover); } .nx .nd-time span { margin-left: auto; color: var(--sub); font-size: 14px; font-variant-numeric: tabular-nums; } .nx .nd-time svg { color: var(--sub); }
.nx .nd-ta { width: 100%; min-height: 112px; border: 1px solid var(--line); border-radius: 13px; background: var(--bg); padding: 12px 14px; font-size: 16px; line-height: 1.45; outline: none; resize: none; display: block; }
.nx .nd-ta:focus { border-color: var(--pri); } .nx .nd-ta::placeholder { color: var(--sub); }
.nx .nd-to { display: flex; align-items: center; gap: 6px; margin: 0 4px 10px; font-size: 13px; color: var(--sub); } .nx .nd-to b { color: var(--fg); font-weight: 550; }
.nx .nd-kv { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 10px 12px; font-size: 15px; line-height: 1.4; margin: 4px 4px 14px; } .nx .nd-kv dt { color: var(--sub); } .nx .nd-kv dd { margin: 0; }
.nx .nd-file { border: 1px solid var(--line); border-radius: 13px; padding: 14px 16px; font-size: 14.5px; line-height: 1.55; white-space: pre-wrap; background: color-mix(in oklab, var(--fg) 3%, var(--bg)); }
.nx .nd-tabs { display: flex; margin: 0 0 4px; padding: 2px; background: var(--hover); border-radius: 10px; }
.nx .nd-tabs button { flex: 1; text-align: center; height: 36px; border-radius: 8px; color: var(--mut); font-size: 13.5px; white-space: nowrap; }
.nx .nd-tabs button.on { background: var(--bg); color: var(--fg); font-weight: 600; box-shadow: 0 0 0 1px var(--line); } .nx .nd-tabs small { color: var(--sub); font-weight: 400; margin-left: 3px; font-size: 12.5px; }
.nx .nd-qh { display: flex; align-items: center; gap: 7px; font-size: 11.5px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--sub); margin: 16px 4px 4px; }
.nx .nd-qh i { width: 7px; height: 7px; border-radius: 50%; background: var(--sub); } .nx .nd-qh.w i { background: var(--warn); } .nx .nd-qh.t i { background: var(--pri); } .nx .nd-qh span { font-weight: 400; }
.nx .nd-q { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 12px; align-items: center; width: 100%; min-height: 56px; padding: 8px 10px; border-radius: 11px; }
.nx .nd-q:hover { background: var(--hover); } .nx .nd-q.cur { background: var(--sel); box-shadow: inset 2px 0 var(--pri); }
.nx .nd-q svg { color: var(--sub); }
.nx .nd-q b { display: block; font-weight: 550; font-size: 15px; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nx .nd-q small { display: block; color: var(--sub); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nx .nd-qe { color: var(--sub); padding: 22px 6px; font-size: 14px; }

.nx .nd-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 24px 28px calc(84px + var(--sab, 0px)); }
.nx .nd-empty .mk { width: 56px; height: 56px; border-radius: 50%; border: 1.5px solid var(--line); display: grid; place-items: center; color: var(--sub); margin-bottom: 18px; }
.nx .nd-empty h3 { font-size: 22px; font-weight: 660; letter-spacing: -.018em; }
.nx .nd-empty p { color: var(--mut); font-size: 15.5px; line-height: 1.5; max-width: 31ch; margin-top: 8px; text-wrap: balance; }
.nx .nd-empty .acts { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 22px; }
.nx .nd-empty .nd-b { flex: none; height: 46px; padding: 0 20px; font-size: 15px; }
.nx .nd-empty .tiny { font-size: 13px; color: var(--sub); margin-top: 18px; }

@container c (min-width: 640px) {
  .nx .nd-head { padding-right: 12px; } .nx .nd-nav .ibtn { width: 32px; height: 32px; border-radius: 8px; } .nx .nd-count { height: 30px; }
  .nx .nd-scroll { display: block; padding: 22px 24px 0; }
  .nx .nd-scroll::after { content: ""; display: block; height: 30px; }
  .nx .nd-card { max-width: 660px; margin: 0 auto; border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 1px 2px color-mix(in oklab, var(--fg) 5%, transparent); }
  .nx .nd-body { padding: 14px 28px 26px; }
  .nx .nd-title { font-size: 23px; } .nx .nd-lead { font-size: 15px; }
  .nx .nd-facts li, .nx .nd-left { font-size: 14px; }
  .nx .nd-opt { padding: 11px 13px; min-height: 0; } .nx .nd-opt b { font-size: 15px; } .nx .nd-opt small { font-size: 13.5px; }
  .nx .nd-opt.own { min-height: 0; padding-top: 7px; padding-bottom: 7px; } .nx .nd-opt.own b { font-size: 14px; } .nx .nd-opt.own[aria-checked=true] b { font-size: 15px; }
  .nx .nd-more button { min-height: 46px; } .nx .nd-more b { font-size: 14px; }
  .nx .nd-chip { height: 32px; font-size: 13.5px; padding: 0 12px 0 10px; }
  .nx .nd-rate { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 9px 0; } .nx .nd-rate .n { font-size: 14px; }
  .nx .nd-try { margin-top: 0; width: 340px; flex: none; } .nx .nd-try button { height: 30px; font-size: 12.5px; }
  .nx .nd-dock { gap: 8px; padding: 12px 14px; border-radius: 0 0 13px 13px; }
  .nx .nd-acts { display: flex; flex-direction: row-reverse; align-items: center; justify-content: space-between; gap: 12px; margin-left: -4px; }
  .nx .nd-box { min-height: 40px; border-radius: 10px; padding: 3px 3px 3px 34px; }
  .nx .nd-box > svg { left: 12px; top: 12px; }
  .nx .nd-box textarea { height: 32px; padding: 6px 0; font-size: 14.5px; }
  .nx .nd-say.open textarea { min-height: 52px; }
  .nx .nd-send { height: 32px; font-size: 13px; border-radius: 8px; padding: 0 12px; }
  .nx .nd-pri { flex: none; }
  .nx .nd-b { flex: none; height: 38px; min-width: 160px; font-size: 14px; border-radius: 10px; padding: 0 16px; } .nx .nd-b.no { flex: none; min-width: 0; }
  .nx .nd-sec { gap: 2px; } .nx .nd-s { flex: none; height: 32px; padding: 0 10px; font-size: 13px; border-radius: 8px; }
  .nx .nd-nextup { display: flex; gap: 8px; align-items: center; max-width: 660px; width: 100%; margin: 14px auto 0; padding: 4px 6px; color: var(--sub); font-size: 12.5px; border-radius: 8px; }
  .nx .nd-nextup:hover { color: var(--fg); } .nx .nd-nextup span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nx .nd-toast { left: 50%; right: auto; width: min(440px, calc(100% - 40px)); transform: translateX(-50%); animation: none; }
  .nx .nd-scrim { align-items: center; padding: 24px; }
  .nx .nd-sheet { max-width: 460px; max-height: 84%; border-radius: 16px; padding-bottom: 0; }
  .nx .nd-sheet .grab { display: none; } .nx .sh-h { padding-top: 14px; }
  .nx .nd-scrim.side { justify-content: flex-end; align-items: stretch; padding: 0; background: color-mix(in oklab, #000 16%, transparent); }
  .nx .nd-scrim.side .nd-sheet { max-width: 372px; max-height: none; border-radius: 0; border-left: 1px solid var(--line); animation-name: nd-sd; }
  .nx .sh-f { justify-content: flex-end; } .nx .sh-f .nd-b { flex: none; }
  .nx .nd-time { min-height: 44px; font-size: 14.5px; } .nx .nd-q { min-height: 50px; } .nx .nd-q b { font-size: 14px; }
  .nx .nd-ta { font-size: 14.5px; } .nx .nd-kv { font-size: 14px; }
  .nx .nd-empty { padding-bottom: 120px; }
  @media (pointer: fine) { .nx .nd-dock kbd { display: inline-block; } }
}
.nx .nd-nav .nd-finder { width: 34px; }
.nx .nd-finder span { display: none; }
.nx .nd-find { display: flex; gap: 9px; padding: 0 12px; align-items: center; min-height: 46px; border-radius: 12px; border: 1px solid var(--line); color: var(--sub); }
.nx .nd-find:focus-within { border-color: var(--pri); }
.nx .nd-find input { color: var(--fg); font: inherit; font-size: 16px; background: none; border: none; outline: none; flex: 1; min-width: 0; padding: 8px 0; }
.nx .nd-find + .nd-said { margin: 10px 2px 12px; font-size: 13px; line-height: 1.45; }
.nx .nd-hit { padding: 14px; font-size: 14.5px; line-height: 1.45; border: 1px solid var(--line); border-radius: 13px; }
.nx .nd-hit .nd-meta { justify-content: space-between; flex-wrap: wrap; }
.nx .nd-hit h4, .nx .nd-match b { font-size: 16px; font-weight: 600; line-height: 1.35; display: block; margin: 5px 0; }
.nx .nd-hit small, .nx .nd-match small { color: var(--mut); font-size: 13px; line-height: 1.35; display: block; }
.nx .nd-hit mark { color: var(--fg); background: var(--tint); font-weight: 600; }
.nx .nd-hit p { margin: 10px 0 0; white-space: pre-wrap; }
.nx .nd-hit .nd-more { margin-top: 12px; }
.nx .nd-hit-actions { display: flex; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
.nx .nd-hit-actions:not(:empty) { margin: 6px 0 -8px; }
.nx .nd-hit-actions button, .nx .nd-all { display: inline-flex; gap: 4px; align-items: center; min-height: 44px; color: var(--pri); font-weight: 550; font-size: 14px; }
.nx .nd-hit-actions [aria-expanded=false] svg { transform: rotate(90deg); }
.nx .nd-hit-actions [aria-expanded=true] svg { transform: rotate(-90deg); }
.nx .nd-match { display: block; width: 100%; padding: 12px 8px; border-top: 1px solid var(--line2); min-height: 56px; overflow-wrap: anywhere; }
.nx .nd-match:hover { background: var(--hover); }
@container c (min-width: 640px) {
  .nx .nd-nav .nd-finder { width: auto; height: 30px; padding: 0 10px; gap: 6px; display: inline-flex; align-items: center; font-size: 13px; color: var(--fg); border: 1px solid var(--line); margin-right: 4px; }
  .nx .nd-finder span { display: inline; }
}
@container c (max-width: 374px) {
  .nx .nd-head .tt svg, .nx .nd-count svg { display: none; }
  .nx .nd-nav { gap: 0; }
}
@keyframes nd-sd { from { transform: translateX(28px); opacity: .4; } }
@container c (max-width: 350px) {
  .nx .nd-body { padding-left: 16px; padding-right: 16px; }
  .nx .nd-title { font-size: 21px; } .nx .nd-lead { font-size: 15.5px; }
  .nx .nd-dock { padding-left: 12px; padding-right: 12px; }
  .nx .nd-b { font-size: 15px; padding: 0 8px; } .nx .nd-s { font-size: 14px; }
  .nx .nd-try button { font-size: 12.5px; }
  .nx .nd-head { padding-left: 10px; }
  .nx .nd-say.open .nd-box:has(.nd-send) { padding-left: 12px; }
  .nx .nd-say.open .nd-box:has(.nd-send) > svg { display: none; }
}
@media (prefers-reduced-motion: reduce) { .nx .nd-body, .nx .nd-sheet, .nx .nd-toast { animation: none !important; } }
.nx .nd-scrim { color: var(--fg); padding: 0; width: 100%; height: 100%; max-width: none; max-height: none; border: none; margin: 0; position: fixed; }
.nx .nd-scrim::backdrop { background: none; }
.nx .nd-scrim:not([open]) { display: none; }
.nx .nd-sheet { overflow-wrap: anywhere; --sab: env(safe-area-inset-bottom, 0px); }
.nx .nd-ta { color: var(--fg); font-family: inherit; }
.nx .nd-pane { display: flex; flex: 1; flex-direction: column; position: relative; min-height: 0; min-width: 0; }
.nx .nd-card > [role=alert] { margin: 10px 18px; overflow-wrap: anywhere; }
.nx .nd-dock { --sab: env(safe-area-inset-bottom, 0px); }
.nx .nd-toast { overflow-wrap: anywhere; pointer-events: none; }
.nx .nd-toast button { pointer-events: auto; }
.nx .nd-issue { padding: 6px 14px; color: var(--warn); font-size: 13px; }
.nx .nd-body .nd-ta { margin-top: 10px; }
.nx .nd-lead, .nx .nd-facts li, .nx .nd-opt small, .nx .nd-title { white-space: pre-line; }
.nx .nd-opts pre { margin: 6px 0 0; overflow-wrap: anywhere; white-space: pre-wrap; font-size: 13px; }
.nx .nd-chip { max-width: 100%; min-height: 40px; height: auto; text-wrap: wrap; }
.nx .nd-scrim img { display: block; max-width: 100%; margin-inline: auto; }
.nx .nd-b, .nx .nd-s { text-align: center; line-height: 1.2; }
.nx .nd-sec { flex-wrap: wrap; }
.nx .nd-sec .nd-s { flex-basis: auto; white-space: normal; }
.nx .nd-scrim .sh-h h3 { min-width: 0; }
@container c (max-width: 639px) {
  .nx .nd-tabs button { font-size: clamp(11px, 3.35cqw, 13.5px); }
  .nx .nd-head .ibtn { width: 34px; }
  .nx .nd-dock:has(.nd-box textarea:focus) .nd-acts { display: none; }
  .nx .nd-box:has(.nd-send) { flex-direction: column; align-items: stretch; gap: 2px; padding-right: 10px; }
  .nx .nd-say .nd-box:has(.nd-send) textarea { flex: none; width: 100%; min-height: 44px; }
  .nx .nd-send { align-self: flex-end; margin-right: -6px; }
  .nx .nd-count { padding-inline: 7px; gap: 5px; }
  .nx .nd-try button { font-size: clamp(10px, 3.6cqw, 13.5px); }
  .nx .nd-why { white-space: normal; text-align: right; }
}
`;
