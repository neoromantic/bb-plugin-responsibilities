export const SCREEN_CSS = String.raw`
.nx {
  --bg: var(--background); --fg: var(--foreground); --pri: var(--primary); --prifg: var(--primary-foreground);
  --warn: var(--warning-text); --bad: var(--destructive-text); --ok: var(--success); --sprout: var(--diff-added); --up: var(--sprout);
  --line: color-mix(in oklab, var(--fg) 15%, var(--bg)); --line2: color-mix(in oklab, var(--fg) 9%, var(--bg));
  --mut: color-mix(in oklab, var(--fg) 72%, var(--bg)); --sub: color-mix(in oklab, var(--fg) 52%, var(--bg));
  --hover: color-mix(in oklab, var(--fg) 7%, var(--bg)); --tint: color-mix(in oklab, var(--pri) 9%, var(--bg)); --sel: color-mix(in oklab, var(--pri) 17%, var(--bg));
  --s0: var(--bad); --s1: var(--warn); --s2: var(--sub); --s3: color-mix(in oklab, var(--ok) 62%, var(--bg)); --s4: var(--ok);
  font-size: 13px; line-height: 1.45; color: var(--fg);
  & *, & *::before, & *::after { box-sizing: border-box; }
  & button, & input { font: inherit; color: inherit; }
  & button { cursor: pointer; background: none; border: 0; padding: 0; text-align: left; }
  & button:disabled { opacity: .5; cursor: default; }
  & svg { display: block; flex: none; }
  & p, & h2, & h3, & h4 { margin: 0; }
  & * { scrollbar-width: thin; scrollbar-color: color-mix(in oklab, var(--fg) 22%, var(--bg)) transparent; }
  & .gl { width: 14px; height: 14px; flex: none; color: var(--sub); }
  & [role="alert"] { color: var(--bad); font-size: 12.5px; }

  & .monitor-workspace { flex: 1; min-height: 0; }
  & .monitor-grid { display: grid; grid-template-columns: clamp(185px, 24%, 290px) minmax(0, 1fr); height: 100%; }
  & .monitor-directory { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--line); background: color-mix(in oklab, var(--hover) 34%, var(--bg)); }
  & .directory-tools { padding: 18px 12px 10px; }
  & .directory-tools h3 { font-weight: 600; font-size: 15px; margin-bottom: 10px; }
  & .directory-tools h3 span, & .monitor-section span { font-size: 12px; font-weight: 400; color: var(--mut); margin-left: 5px; }
  & .directory-tools input { width: 100%; }
  & .monitor-directory nav { padding: 0 7px 12px; overflow: auto; }
  & .directory-item { display: grid; gap: 2px; padding: 7px 9px; width: 100%; border-radius: 6px; }
  & .directory-item strong { font-weight: 520; }
  & .directory-item small { color: var(--mut); font-size: 11.5px; }
  & .directory-item > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  & .directory-item:hover { background: var(--hover); }
  & .directory-item[aria-current] { background: var(--sel); box-shadow: inset 2px 0 var(--pri); }
  & .source-tree { padding: 0 7px 12px; overflow: auto; }
  & .source-section + .source-section { margin-top: 6px; }
  & .source-group, & .source-row { display: flex; width: 100%; align-items: center; gap: 7px; border-radius: 6px; cursor: pointer; }
  & .source-group { min-height: 25px; padding: 2px 9px 2px 5px; font-size: 11px; font-weight: 600; letter-spacing: .045em; text-transform: uppercase; color: var(--mut); }
  & .source-group small { margin-left: auto; font-size: 11px; font-variant-numeric: tabular-nums; }
  & .source-section[aria-expanded=true] > .source-group > svg { transform: rotate(90deg); }
  & .source-group:hover, & .source-row:hover { background: var(--hover); }
  & .source-row { min-height: 28px; padding: 3px 9px 3px 21px; text-align: left; }
  & .source-row > span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  & .source-row[aria-selected=true], & .source-group.contains-current { background: var(--sel); box-shadow: inset 2px 0 var(--pri); }
  & .source-explicit { font-size: 13px; color: var(--mut); }
  & .source-workspace { display: flex; flex-direction: column; }
  & .source-grid { flex: 1; min-height: 0; height: auto; }
  & .source-freshness { padding: 5px 12px; border-bottom: 1px solid var(--line2); color: var(--mut); font-size: 12px; }
  & .source-wait { color: var(--mut); font-size: 13px; }
  & .source-section:focus { outline: none; }
  & .source-section:focus-visible > .source-group, & .source-row:focus-visible { outline: 2px solid var(--pri); outline-offset: -2px; }
  & .source-subtitle { color: var(--mut); font-size: 12px; padding-top: 4px; }
  & .monitor-detail { padding: 23px clamp(16px, 3%, 36px) 40px; overflow: auto; min-width: 0; overflow-wrap: anywhere; }
  & .monitor-detail > * { max-width: 760px; margin-inline: auto; }
  & .monitor-detail h2 { font-size: 22px; line-height: 1.25; font-weight: 640; letter-spacing: -.025em; }
  & .task-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  & .monitor-section { font-size: 15px; font-weight: 600; margin-block: 22px 10px; }
  & .interest { padding: 14px 16px 10px; border: 1px solid var(--line); border-radius: 9px; overflow-wrap: anywhere; }
  & .interest + .interest { margin-top: 10px; }
  & .interest h4 { font-size: 14px; font-weight: 550; line-height: 1.5; }
  & .interest-facts { display: flex; flex-wrap: wrap; gap: 10px 24px; margin: 12px 0; }
  & .interest-facts dt { font-size: 11.5px; color: var(--mut); margin-bottom: 2px; }
  & .interest-facts dd { margin: 0; display: flex; flex-wrap: wrap; gap: 3px 10px; }
  & .source-facts { margin-block: 16px; }
  & .monitor-meta, & .revision-list small { color: var(--mut); font-size: 12px; }
  & .monitor-error { color: var(--bad); }
  & .monitor-link { color: var(--pri); } & .monitor-link:hover { text-decoration: underline; }
  & .monitor-link svg { display: inline-block; vertical-align: middle; }
  & .interest-more { border-top: 1px solid var(--line2); padding-top: 7px; color: var(--mut); font-size: 12px; }
  & .interest .channel-note { margin: -2px 0 10px; font-size: 12px; color: var(--mut); }
  & details.interest-more { border-bottom: 0; }
  & .interest-more summary { padding: 2px 0; width: fit-content; cursor: pointer; text-transform: none; letter-spacing: normal; color: var(--mut); }
  & .interest-more summary::after { margin-left: 5px; } & .interest-more[open] summary { margin-bottom: 8px; }
  & .interest-more .full-scope, & .revision-list p { white-space: pre-line; font-size: 13px; color: var(--fg); }
  & .interest-more .monitor-meta, & .interest-more > button { margin-top: 6px; }
  & .revision-list { padding-left: 17px; }
  & .revision-list li + li { margin-top: 10px; }
  & .source-explanation { color: var(--mut); margin-bottom: 13px; }
  & .subscriber-list { padding: 0; margin-block: 8px 18px; list-style: none; }
  & .subscriber-list li { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 7px 0; border-bottom: 1px solid var(--line2); }
  & .subscriber-list small { color: var(--mut); }
  & .seg.gv.monitor-tabs { width: 190px; margin: 0; }
  & .monitor-detail .monitor-back { display: none; }
  @container c (max-width: 600px) {
    & .monitor-grid { grid-template-columns: minmax(0, 1fr); }
    & .monitor-directory { border: 0; }
    & .monitor-grid:not(.has-selection) .monitor-detail, & .monitor-grid.has-selection .monitor-directory { display: none; }
    & .monitor-detail .monitor-back { display: inline-flex; margin-bottom: 16px; }
  }
  &.nx-tab > .btn { margin: 12px 16px; }

  /* the left panel */
  &.nx-side { display: flex; flex-direction: column; height: 100%; min-width: 0; container: nxs / inline-size; }
  & .t-top { padding: 10px 8px 6px; display: flex; gap: 6px; }
  & .search { flex: 1; min-width: 0; height: 28px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg); padding: 0 9px; outline: none; }
  & .search:focus { border-color: var(--pri); } & .search::placeholder { color: var(--sub); }
  & .ibtn { width: 28px; height: 28px; border-radius: 7px; display: grid; place-items: center; color: var(--sub); border: 1px solid transparent; flex: none; }
  & .ibtn:hover { background: var(--hover); color: var(--fg); }
  & .ibtn.on { background: var(--tint); color: var(--pri); border-color: color-mix(in oklab, var(--pri) 35%, var(--bg)); }
  & .pin { display: flex; align-items: center; gap: 8px; height: 28px; margin: 0 6px; padding: 0 8px; border-radius: 6px; width: calc(100% - 12px); color: var(--fg); }
  & .pin:hover { background: var(--hover); } & .pin.sel { background: var(--sel); box-shadow: inset 2px 0 var(--pri); }
  & .pin .cnt { margin-left: auto; }
  & .pin .extra { margin-left: auto; color: var(--sub); font-size: 12px; font-weight: 400; }
  & .pin .extra + .cnt { margin-left: 0; }
  & .cnt { background: var(--pri); color: var(--prifg); border-radius: 999px; font-size: 10.5px; font-weight: 600; padding: 0 6px; line-height: 16px; min-width: 16px; text-align: center; white-space: nowrap; }
  & .cnt.soft { background: none; color: var(--sub); font-weight: 500; padding: 0; }
  & .seg { display: flex; margin: 8px 8px 6px; padding: 2px; background: color-mix(in oklab, var(--fg) 7%, var(--bg)); border-radius: 8px; }
  & .seg button { flex: 1; text-align: center; height: 24px; border-radius: 6px; color: var(--mut); font-size: 12.5px; display: flex; gap: 6px; align-items: center; justify-content: center; white-space: nowrap; }
  & .seg button.on { background: var(--bg); color: var(--fg); font-weight: 550; box-shadow: 0 0 0 1px var(--line); }
  @container nxs (max-width: 210px) { &.nx-side > .seg { display: grid; } }
  & .list { flex: 1; overflow: auto; padding: 2px 6px 12px; }
  & .row { display: flex; align-items: center; gap: 5px; height: 26px; border-radius: 6px; padding-right: 6px; width: 100%; color: var(--fg); position: relative; }
  & .row:hover { background: var(--hover); } & .row.sel { background: var(--sel); box-shadow: inset 2px 0 var(--pri); }
  & .row .tw { width: 14px; height: 26px; display: grid; place-items: center; color: var(--sub); flex: none; border-radius: 4px; }
  & .row .tw svg { transition: transform .12s; } & .row.open .tw svg { transform: rotate(90deg); }
  & .row .ti { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  & .row.top .ti { font-weight: 600; }
  & .row.zz .ti, & .row.zz .gl { opacity: .58; }
  & .row .mk { flex: none; display: flex; align-items: center; gap: 5px; }
  & .row .spm { color: var(--warn); font-size: 11px; } & .row .multi { color: var(--sub); font-size: 10.5px; }
  & .wm { color: var(--warn); } & .wm.dim { opacity: .5; }
  & .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--bad); } & .dot.pri { background: var(--pri); }
  & .fxm { color: var(--pri); font-size: 11px; flex: none; }
  & .grp { font-size: 11px; font-weight: 600; color: var(--sub); text-transform: uppercase; letter-spacing: .05em; padding: 12px 8px 4px; display: flex; }
  & .grp span { margin-left: auto; font-weight: 400; }
  & .empty { color: var(--sub); padding: 14px 10px; font-size: 12.5px; }

  &.nx-tab { height: 100%; overflow: auto; padding: 12px; }

  /* the page: centre and card */
  &.nx-page { height: 100%; container: nxp / inline-size; position: relative; }
  & .app { display: grid; grid-template-columns: minmax(0, 1fr) 316px; height: 100%; position: relative; }
  & .app.nocard { grid-template-columns: minmax(0, 1fr); }
  & .center { display: flex; flex-direction: column; min-width: 0; min-height: 0; container: c / inline-size; }
  & .card { border-left: 1px solid var(--line); overflow: auto; min-width: 0; background: var(--bg); }
  & .cardbtn { display: none; }
  & .c-head { min-height: 46px; flex: none; border-bottom: 1px solid var(--line); display: flex; align-items: center; gap: 10px; padding: 6px 14px 6px 16px; flex-wrap: wrap; }
  & .c-head .tt { min-width: 0; flex: 1; }
  & .crumb { font-size: 11.5px; color: var(--sub); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  & .c-head h2 { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; gap: 7px; align-items: center; }
  & .btn { height: 28px; padding: 0 11px; border-radius: 7px; border: 1px solid var(--line); white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; }
  & .btn:hover:enabled { background: var(--hover); }
  & .btn.pri { background: var(--pri); color: var(--prifg); border-color: var(--pri); font-weight: 500; } & .btn.pri:hover:enabled { background: var(--pri); filter: brightness(1.07); }
  & .btn.sm { height: 24px; padding: 0 9px; font-size: 12px; } & .btn.ghost { border-color: transparent; color: var(--mut); }
  & .btn.green { border-color: color-mix(in oklab, var(--sprout) 50%, var(--bg)); color: var(--sprout); }
  & .c-body { flex: 1; overflow: auto; min-height: 0; }
  & .c-chat { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  & .col { max-width: 660px; margin: 0 auto; padding: 20px 20px 40px; }
  & .col.val { max-width: 780px; }
  & .h1 { font-size: 19px; font-weight: 650; margin: 0 0 2px; letter-spacing: -.01em; }
  & .lead { color: var(--mut); margin: 0 0 18px; }
  & .sect { font-size: 11.5px; font-weight: 600; color: var(--sub); text-transform: uppercase; letter-spacing: .05em; margin: 26px 0 9px; display: flex; gap: 8px; align-items: baseline; }
  & .sect span { font-weight: 400; text-transform: none; letter-spacing: 0; }
  & .link { color: var(--mut); text-decoration: underline; text-decoration-color: var(--line); text-underline-offset: 3px; cursor: pointer; white-space: nowrap; font-size: 12.5px; }
  & .link:hover { color: var(--fg); }
  & .link svg { display: inline-block; vertical-align: middle; }
  & .via { color: var(--sub); font-size: 12px; } & .grow { flex: 1; }
  & .hint { color: var(--mut); font-size: 12.5px; margin: 7px 0 0; }

  & .note { font-size: 12px; color: var(--sub); margin: 9px 0 0; }
  & .wait { display: flex; gap: 10px; align-items: center; padding: 9px 12px; border: 1px solid var(--line); border-radius: 9px; margin-bottom: 6px; width: 100%; }
  & .wait:hover { background: var(--hover); } & .wait .w1 { flex: 1; min-width: 0; }
  & .wait .wt { font-weight: 550; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  & .wait .ws { color: var(--sub); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } & .wait .go { color: var(--sub); }

  /* journal */
  & .jr { display: grid; grid-template-columns: 44px 1fr auto; gap: 2px 10px; padding: 10px 0; border-bottom: 1px solid var(--line2); align-items: baseline; }
  & .jr .tm { color: var(--sub); font-size: 12px; } & .jr .what { font-weight: 500; } & .jr .by { grid-column: 2; color: var(--mut); font-size: 12.5px; }
  & .jr .q { color: var(--fg); } & .jr.undone .what { text-decoration: line-through; color: var(--mut); }
  & .jr form { grid-column: 2 / 4; display: flex; gap: 8px; align-items: center; margin-top: 6px; }
  & .jr form input { flex: 1; min-width: 0; height: 28px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg); padding: 0 9px; outline: none; }
  & .jday { font-size: 12px; color: var(--sub); margin: 18px 0 0; font-weight: 600; }

  /* banners over a conversation */
  & .banner { display: flex; gap: 10px; align-items: center; border: 1px solid color-mix(in oklab, var(--sprout) 40%, var(--bg)); background: color-mix(in oklab, var(--sprout) 8%, var(--bg)); border-radius: 10px; padding: 10px 12px; margin: 0 0 10px; }
  & .banner .bt { flex: 1; min-width: 0; } & .banner b { font-weight: 600; color: var(--sprout); }
  & .banner.warn { border-color: color-mix(in oklab, var(--warn) 45%, var(--bg)); background: color-mix(in oklab, var(--warn) 8%, var(--bg)); } & .banner.warn b { color: var(--warn); }
  & .banner.wrap { flex-wrap: wrap; margin: 0; } & .banner.wrap .bt { flex: 1 1 100%; }
  & .banner.sleep { border-color: var(--line); background: var(--hover); } & .banner.sleep b { color: var(--fg); }
  & .leads { max-width: 680px; margin: 0 auto; padding: 14px 20px 4px; width: 100%; }
  & .nochat { max-width: 680px; margin: 0 auto; padding: 8px 20px; width: 100%; color: var(--sub); display: flex; gap: 10px; align-items: center; }

  /* card */
  & .k-head { padding: 14px 16px 10px; border-bottom: 1px solid var(--line2); }
  & .k-head .kt { font-size: 15px; font-weight: 650; display: flex; gap: 7px; align-items: center; line-height: 1.3; } & .k-head .gl { width: 15px; height: 15px; }
  & .k-head .ks { color: var(--sub); font-size: 12px; margin-top: 3px; display: flex; gap: 10px; flex-wrap: wrap; }
  & .k-sec { padding: 12px 16px; border-bottom: 1px solid var(--line2); }
  & .k-sec > h4 { margin: 0 0 7px; font-size: 11.5px; font-weight: 600; color: var(--sub); text-transform: uppercase; letter-spacing: .05em; display: flex; }
  & .k-sec > h4 span { margin-left: auto; font-weight: 400; text-transform: none; letter-spacing: 0; }
  & .lv { display: flex; padding: 2px; background: var(--hover); border-radius: 8px; }
  & .lv button { flex: 1; text-align: center; height: 26px; border-radius: 6px; color: var(--mut); }
  & .lv button.on { background: var(--bg); color: var(--fg); font-weight: 600; box-shadow: 0 0 0 1px var(--line); opacity: 1; }
  & .vit { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 10px; }
  & .vit div { border: 1px solid var(--line2); border-radius: 8px; padding: 6px 8px; } & .vit b { display: block; font-size: 15px; font-weight: 600; } & .vit span { font-size: 11px; color: var(--sub); }
  & .spark { display: flex; align-items: flex-end; gap: 2px; height: 36px; margin-top: 10px; }
  & .spark i { flex: 1; background: var(--pri); border-radius: 2px 2px 0 0; min-height: 2px; opacity: .85; } & .spark i.z { background: var(--line); opacity: 1; } & .spark i.f { background: none; border-bottom: 1px dotted var(--line); }
  & .axis { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--sub); margin-top: 3px; }
  & .ep { display: grid; grid-template-columns: 44px 1fr auto; gap: 8px; font-size: 12.5px; padding: 3px 0; color: var(--mut); } & .ep span:first-child, & .ep span:last-child { color: var(--sub); }
  & .tags { display: flex; flex-wrap: wrap; gap: 5px; }
  & .tag2 { display: inline-flex; gap: 5px; align-items: center; border: 1px solid var(--line); border-radius: 999px; padding: 2px 9px 2px 7px; font-size: 12.5px; } & .tag2:hover { background: var(--hover); }
  & .tag2 .gl { width: 12px; height: 12px; } & .tag2.plain { cursor: default; padding-left: 9px; }
  & .src { display: flex; gap: 8px; align-items: center; padding: 4px 0; font-size: 12.5px; } & .src small { color: var(--sub); display: block; font-size: 11.5px; word-break: break-word; }
  & .mosaic { display: flex; flex-wrap: wrap; gap: 3px; }
  & .mosaic button { width: 11px; height: 11px; border-radius: 3px; background: color-mix(in oklab, var(--fg) 22%, var(--bg)); }
  & .mosaic button:hover { outline: 2px solid var(--fg); outline-offset: 1px; }
  & .mosaic .m-ask { background: var(--pri); } & .mosaic .m-warn { background: var(--warn); } & .mosaic .m-sprout { background: var(--sprout); } & .mosaic .m-sleep { background: none; border: 1px solid var(--line); }
  & .legend { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11.5px; color: var(--sub); margin-top: 8px; }
  & .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; vertical-align: -.5px; }
  & details { border-bottom: 1px solid var(--line2); }
  & details summary { padding: 10px 16px; cursor: pointer; font-size: 11.5px; font-weight: 600; color: var(--sub); text-transform: uppercase; letter-spacing: .05em; list-style: none; display: flex; }
  & details summary::-webkit-details-marker { display: none; }
  & details summary::after { content: "+"; margin-left: auto; font-weight: 400; } & details[open] summary::after { content: "\2013"; }
  & details .tx { padding: 0 16px 12px; white-space: pre-wrap; line-height: 1.5; }
  & .pr { padding: 6px 0; border-bottom: 1px solid var(--line2); line-height: 1.45; } & .pr:last-of-type { border: 0; } & .pr small { display: block; color: var(--sub); font-size: 11.5px; margin-top: 1px; }
  & .klink { display: flex; gap: 6px; padding: 11px 16px; color: var(--mut); align-items: center; width: 100%; } & .klink:hover { color: var(--fg); }
  & .fxrow { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
  & .strow { display: flex; gap: 9px; align-items: center; } & .strow b { font-weight: 650; font-size: 15px; }
  & .rh { display: grid; grid-template-columns: 62px 1fr; gap: 8px; padding: 4px 0; font-size: 12.5px; } & .rh b { font-weight: 600; } & .rh small { display: block; color: var(--sub); font-size: 11.5px; }
  & .lev { display: grid; grid-template-columns: 104px 1fr 22px; gap: 8px; align-items: center; width: 100%; height: 26px; border-radius: 6px; padding: 0 4px; margin: 0 -4px; } & .lev:hover { background: var(--hover); }
  & .lev span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  & .lev > i { display: block; height: 6px; border-radius: 99px; background: var(--hover); overflow: hidden; } & .lev > i > i { display: block; height: 100%; background: var(--fg); border-radius: 99px; } & .lev b { font-weight: 600; text-align: right; font-size: 12px; }
  & .todo { display: flex; gap: 9px; align-items: baseline; width: calc(100% + 8px); padding: 5px 4px; margin: 0 -4px; border-radius: 6px; } & button.todo:hover { background: var(--hover); }
  & .todo b { font-weight: 600; min-width: 18px; text-align: right; } & .todo small { display: block; color: var(--sub); font-size: 11.5px; }
  & .mos2 { display: flex; flex-wrap: wrap; gap: 3px; } & .mos2 button { width: 14px; height: 14px; border-radius: 3px; border: 1px solid var(--line); }

  /* state */
  & .sb { display: inline-flex; gap: 1.5px; flex: none; vertical-align: middle; } & .sb i { width: 5px; height: 8px; border-radius: 1.5px; background: color-mix(in oklab, var(--fg) 13%, var(--bg)); }
  & .sb.none i { background: none; box-shadow: inset 0 0 0 1px var(--line); } & .sb.big i { width: 9px; height: 14px; border-radius: 2.5px; }
  & .try { display: inline-flex; border: 1px solid var(--line); border-radius: 7px; overflow: hidden; flex: none; }
  & .try button { padding: 0 9px; height: 24px; font-size: 12px; color: var(--mut); } & .try button + button { border-left: 1px solid var(--line); }
  & .try button:hover:enabled { background: var(--hover); } & .try button.on { background: var(--fg); color: var(--bg); font-weight: 550; opacity: 1; }

  /* «Жизнь целиком» */
  & .col.map { max-width: 820px; padding-top: 14px; } & .col.map.full { max-width: none; padding: 12px 14px; }
  & .seg.gv { margin: 0 0 4px; max-width: 400px; background: var(--hover); }
  & .maptop { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 8px; } & .maptop .seg.gv { flex: 0 0 300px; margin: 0 8px 0 0; }
  & .maptop .fl { font-size: 11.5px; font-weight: 600; color: var(--sub); text-transform: uppercase; letter-spacing: .05em; margin-right: 2px; }
  & .fxc { display: inline-flex; gap: 6px; align-items: baseline; border: 1px solid color-mix(in oklab, var(--pri) 55%, var(--bg)); border-radius: 999px; padding: 2px 10px; font-size: 12.5px; font-weight: 550; white-space: nowrap; }
  & .fxc small { font-weight: 400; color: var(--sub); font-size: 11.5px; } & .fxc:hover { background: var(--hover); }
  & .dgbox { position: relative; margin-bottom: 8px; }
  & .zm { position: absolute; right: 16px; bottom: 12px; display: flex; border: 1px solid var(--line); border-radius: 7px; overflow: hidden; background: var(--bg); box-shadow: 0 1px 4px color-mix(in oklab, var(--fg) 12%, transparent); }
  & .zm button { width: 26px; height: 24px; color: var(--mut); text-align: center; } & .zm button:hover { background: var(--hover); } & .zm button + button { border-left: 1px solid var(--line); }
  & .dgw { overflow: auto; border: 1px solid var(--line2); border-radius: 10px; background: radial-gradient(color-mix(in oklab, var(--fg) 10%, var(--bg)) 1px, transparent 1.2px) 0 0 / 20px 20px; cursor: grab; }
  & .dgs { position: relative; margin: 10px; } & .dg { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
  & .dge { position: absolute; inset: 0; overflow: visible; pointer-events: none; }
  & .de { fill: none; stroke: var(--sub); opacity: .34; transition: opacity .12s; } & .de.tp { stroke: var(--up); opacity: .72; } & .de.tn { stroke: var(--bad); opacity: .72; } & .de.off { opacity: .06; }
  & .df { fill: none; stroke: var(--bg); stroke-dasharray: 1.5 13; stroke-linecap: round; opacity: .95; animation: nx-flow 1.5s linear infinite; } & .df.off { display: none; }
  & .lp { font-size: 10.5px; fill: var(--sub); text-anchor: middle; paint-order: stroke; stroke: var(--bg); stroke-width: 4px; }
  & .dn { position: absolute; width: 160px; overflow: hidden; border: 1px solid color-mix(in oklab, var(--fg) 30%, var(--bg)); border-radius: 9px; background: var(--bg); padding: 6px 8px 7px; cursor: pointer; user-select: none; touch-action: none; box-shadow: 0 1px 2px color-mix(in oklab, var(--fg) 6%, transparent); text-align: left; }
  & .dn:hover { border-color: var(--pri); } & .dn.fx { box-shadow: 0 0 0 3.5px color-mix(in oklab, var(--pri) 28%, transparent); }
  & .dn.sel { border-color: var(--fg); box-shadow: 0 0 0 1.5px var(--fg); } & .dn.sel.fx { box-shadow: 0 0 0 1.5px var(--fg), 0 0 0 5px color-mix(in oklab, var(--pri) 28%, transparent); }
  & .dn.zz { border-style: dashed; border-color: color-mix(in oklab, var(--fg) 22%, var(--bg)); box-shadow: none; background: color-mix(in oklab, var(--bg) 82%, transparent); } & .dn.zz .d1 b { font-weight: 500; color: var(--mut); }
  & .dn.st { border-left: 3px solid var(--stc); padding-left: 6px; }
  & .dn.lim { border-style: dotted; border-color: color-mix(in oklab, var(--bad) 45%, var(--bg)); background: color-mix(in oklab, var(--bad) 5%, var(--bg)); } & .dn.lim .d1 b { font-weight: 550; }
  & .dn.tr { border-color: var(--pri); box-shadow: 0 0 0 2px var(--pri); }
  & .d1 { display: flex; align-items: center; gap: 5px; min-width: 0; } & .d1 .gl { width: 12px; height: 12px; }
  & .d1 b { font-weight: 620; font-size: 13px; line-height: 1.25; flex: 1; min-width: 0; letter-spacing: -.005em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  & .prs { display: flex; gap: 4px; font-size: 10px; flex: none; font-variant-numeric: tabular-nums; } & .prs i { font-style: normal; } & .prs .pd { color: var(--bad); } & .prs .pu { color: var(--up); }
  & .d2 { display: flex; align-items: center; gap: 6px; margin-top: 4px; font-size: 11.5px; color: var(--mut); white-space: nowrap; } & .d2 .ag { margin-left: auto; color: var(--sub); font-size: 10.5px; }
  & .dk { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 6px; align-items: center; }
  & .kc { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--line); border-radius: 6px; padding: 1px 6px 1px 5px; font-size: 11px; line-height: 16px; background: var(--bg); white-space: nowrap; max-width: 140px; overflow: hidden; text-overflow: ellipsis; color: var(--fg); }
  & .kc:hover { border-color: var(--pri); } & .kc.sel { border-color: var(--fg); box-shadow: 0 0 0 1px var(--fg); } & .kc.fx { box-shadow: 0 0 0 2.5px color-mix(in oklab, var(--pri) 28%, transparent); }
  & .kc > i { width: 6px; height: 6px; border-radius: 2px; border: 1px solid var(--sub); flex: none; }
  & .dk .more { font-size: 10.5px; color: var(--sub); padding-left: 2px; }
  & .shb { font-size: 9px; letter-spacing: -1px; margin-left: 2px; flex: none; } & .shb.pos { color: var(--up); } & .shb.neg { color: var(--bad); }
  & .shelf { position: absolute; left: 0; width: 520px; display: flex; flex-wrap: wrap; gap: 5px; align-items: center; font-size: 11px; color: var(--sub); } & .shelf span { flex: 1 0 100%; }
  & .selbar { display: flex; gap: 8px; align-items: center; border: 1px solid var(--line); border-radius: 10px; padding: 7px 9px 7px 12px; min-height: 42px; flex-wrap: wrap; }
  & .selbar b { font-weight: 600; } & .selbar.hint0 { color: var(--sub); border-style: dashed; justify-content: center; }
  & .selbar.two { display: block; padding: 7px 10px; } & .sb1, & .sb2 { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; } & .sb2 { margin-top: 6px; }
  & .tres { font-size: 12.5px; } & .pos { color: var(--up); } & .neg { color: var(--bad); }
  & .lg { display: flex; flex-wrap: wrap; gap: 4px 14px; justify-content: center; font-size: 11.5px; color: var(--sub); margin: 6px 0 10px; }
  & .lg span { display: inline-flex; gap: 6px; align-items: center; } & .lg b { font-weight: 400; letter-spacing: 1px; }
  & .ln { display: inline-block; width: 20px; border-top: 2px solid var(--up); } & .ln.down { border-color: var(--bad); } & .ln.z { border-color: var(--sub); }
  & .ln.w3 { border-top: 4px solid var(--mut); } & .ln.w2 { border-top: 2px solid var(--mut); } & .ln.w0 { border-top: 1.5px dashed var(--mut); }
  & .pips { display: inline-flex; gap: 2px; align-items: flex-end; height: 15px; flex: none; padding: 0 1px; }
  & .pips button { width: 5px; border-radius: 1px; background: var(--line); }
  & .pips button:nth-child(1) { height: 5px; } & .pips button:nth-child(2) { height: 9px; } & .pips button:nth-child(3) { height: 13px; }
  & .pips button.on { background: var(--fg); } & .pips.w0 button { background: none; box-shadow: inset 0 0 0 1px var(--sub); } & .pips button:hover:enabled { background: var(--pri); }
  & .lk { padding: 9px 0; border-bottom: 1px solid var(--line2); } & .lk1 { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
  & .arr { font-size: 12px; color: var(--up); white-space: nowrap; margin: 0 2px; } & .arr.neg { color: var(--bad); }
  & .lq { color: var(--mut); font-size: 12.5px; margin: 5px 0 0; }
  & .spor { border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; margin-bottom: 8px; } & .spor.open { background: var(--tint); border-color: color-mix(in oklab, var(--pri) 30%, var(--bg)); }
  & .sp-top { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; } & .vs { color: var(--sub); }
  & .sp-pr { display: flex; gap: 10px; align-items: center; margin-top: 9px; } & .sp-pr b { font-weight: 550; flex: 1; font-size: 13.5px; line-height: 1.4; } & .sp-pr.todo span { flex: 1; color: var(--mut); }
  & .sp-use { font-size: 12px; color: var(--sub); margin-top: 4px; }

  /* a value up close */
  & .subtabs { padding: 8px 20px 0; max-width: 780px; margin: 0 auto; width: 100%; } & .subtabs .seg.gv { max-width: 230px; margin: 0; }
  & .kind { font-size: 11.5px; color: var(--sub); text-transform: uppercase; letter-spacing: .05em; font-weight: 600; }
  & .words { font-size: 16px; line-height: 1.5; margin: 6px 0 8px; } & .words.none { color: var(--mut); font-size: 13px; }
  & .inrow { align-items: center; margin: 8px 0 0; }
  & .stp { border: 1px solid var(--line); border-radius: 10px; padding: 11px 13px; margin: 12px 0 4px; display: flex; flex-wrap: wrap; gap: 8px 24px; align-items: center; justify-content: space-between; } & .stl { flex: 1 1 300px; min-width: 0; }
  & .st1 { display: flex; flex-wrap: wrap; gap: 9px; align-items: center; } & .st1 b { font-weight: 650; font-size: 15px; } & .st2 { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 9px; }
  & .sth { display: block; max-width: 100%; flex: none; } & .sth path { fill: none; stroke: var(--sub); stroke-width: 1.2; } & .sth text { font-size: 9.5px; fill: var(--sub); }
  & .tie { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 0 58px; margin: 8px 0 6px; align-items: center; }
  & .th { font-size: 11.5px; font-weight: 600; color: var(--sub); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 4px; align-self: end; }
  & .tnote { align-self: start; }
  & .tcol { display: flex; flex-direction: column; gap: 5px; min-width: 0; position: relative; }
  & .ties { position: absolute; top: 0; height: 100%; width: 58px; overflow: visible; pointer-events: none; } & .tcol.l .ties { left: 100%; } & .tcol.r .ties { right: 100%; }
  & .ge { fill: none; stroke: var(--up); opacity: .75; } & .ge.neg { stroke: var(--bad); }
  & .inf { display: flex; gap: 7px; align-items: center; border: 1px solid var(--line); border-radius: 8px; padding: 0 8px 0 4px; height: 32px; background: var(--bg); } & .inf:hover { border-color: var(--pri); }
  & .inf .nm { display: flex; gap: 6px; align-items: center; flex: 1; min-width: 0; height: 100%; padding-left: 5px; font-weight: 550; } & .inf .nm span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } & .inf .nm .gl { width: 13px; height: 13px; }
  & .loop { font-size: 11px; color: var(--sub); white-space: nowrap; }
  & .hub { display: grid; place-items: center; } & .hb { border: 1.5px solid var(--fg); border-radius: 999px; padding: 9px 15px; font-weight: 650; display: flex; gap: 6px; align-items: center; background: var(--bg); max-width: 150px; }
  & .hbp { font-size: 11px; text-align: center; margin-top: 5px; color: var(--sub); } & .hbp .tn { color: var(--bad); } & .hbp .tp { color: var(--up); }
  & .nw { font-size: 10px; width: 12px; text-align: center; flex: none; } & .nw.tn { color: var(--bad); } & .nw.tp { color: var(--up); } & .nw.tz { color: var(--sub); }
  & .none2 { border: 1px dashed var(--line); border-radius: 8px; padding: 7px 10px; color: var(--sub); font-size: 12.5px; }
  & .far { font-size: 12.5px; color: var(--mut); margin: 5px 0 0; }
  & .lanes { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  & .lrow { display: grid; grid-template-columns: minmax(124px, 34%) 1fr; align-items: stretch; border-top: 1px solid var(--line2); } & .lrow:first-child { border-top: 0; }
  & .lrow.hd { font-size: 10.5px; color: var(--sub); background: var(--hover); } & .lrow.hd > div { padding: 3px 10px; display: flex; justify-content: space-between; }
  & .ln1 { padding: 6px 10px; min-width: 0; } & .lnn { display: flex; gap: 6px; align-items: center; font-weight: 550; max-width: 100%; } & .lnn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } & button.lnn:hover { color: var(--pri); }
  & .ln1 small { display: block; color: var(--sub); font-size: 11px; margin-top: 1px; }
  & .ln2 { display: grid; grid-template-columns: repeat(14, 1fr); border-left: 1px solid var(--line2); }
  & .ln2 > div { border-left: 1px dotted var(--line); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 36px; } & .ln2 > div:first-child { border-left: 0; } & .ln2 > div:last-child { background: color-mix(in oklab, var(--pri) 7%, var(--bg)); }
  & .em { font-size: 12.5px; line-height: 1; cursor: default; font-style: normal; } & .em.tg { color: var(--pri); } & .em.as { width: 8px; height: 8px; border-radius: 2px; display: block; }
  & .lgd { display: flex; flex-wrap: wrap; gap: 3px 13px; font-size: 11.5px; color: var(--sub); margin: 8px 0 4px; } & .lgd b { font-weight: 400; color: var(--fg); margin-right: 4px; } & .lgd b.tg { color: var(--pri); }
  & .ev { display: grid; grid-template-columns: 110px 12px 1fr; gap: 7px; padding: 5px 0; border-bottom: 1px solid var(--line2); font-size: 12.5px; align-items: baseline; } & .ev .tm { color: var(--sub); font-size: 12px; } & .ev b { font-weight: 550; } & .ev .em.as { align-self: center; }
  & .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 8px; }
  & .tile { border: 1px solid var(--line); border-radius: 10px; padding: 11px 12px; display: block; width: 100%; } & .tile:hover { border-color: var(--pri); }
  & .tile .tn { font-weight: 600; display: flex; gap: 6px; align-items: center; } & .tile .ts { color: var(--mut); font-size: 12.5px; margin-top: 3px; display: flex; gap: 6px; align-items: center; }
  & .bar { height: 8px; border-radius: 99px; background: var(--hover); overflow: hidden; margin: 8px 0 4px; } & .bar i { display: block; height: 100%; background: var(--pri); border-radius: 99px; min-width: 4px; }

  /* «Ритмы»: the tree with a strip of weeks per node; the marks keep their hue in both themes */
  --look: #2a6bc0; --ask: #a86e00;
  & .c-head h2 small { font-weight: 400; font-size: 12px; color: var(--mut); overflow: hidden; text-overflow: ellipsis; margin-left: 3px; }
  & .nr, & .cm, & .sn { display: none; }
  & .ry-off { padding: 9px 20px; color: var(--mut); border-bottom: 1px solid var(--line); }
  & .ry-lg { display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 9px 20px 8px; color: var(--mut); font-size: 12px; border-bottom: 1px solid var(--line); }
  & .ry-lg > div { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: center; }
  & .ry-lg > div + div { padding-left: 16px; border-left: 1px solid var(--line); }
  & .ry-lg > div > span { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
  & .chip { justify-self: start; height: 20px; line-height: 18px; padding: 0 8px; border-radius: 999px; font-size: 12px; border: 1px solid transparent; white-space: nowrap; color: var(--fg); }
  & .chip.owner { background: color-mix(in oklab, var(--fg) 12%, var(--bg)); }
  & .chip.delegated { border-color: var(--sub); }
  & .chip.none { color: var(--sub); padding: 0 4px; }
  & .chip.off { opacity: .5; }
  & .ry-tbl { padding: 2px 12px 14px; --cols: 196px 84px 400px minmax(0, 1fr) 132px; }
  & .rr { display: grid; grid-template-columns: var(--cols); align-items: center; column-gap: 12px; height: 30px; padding: 0 8px; }
  & .rr.hd { height: 34px; color: var(--sub); font-size: 11.5px; align-items: end; padding-bottom: 5px; }
  & .rr .nd { display: flex; align-items: center; gap: 5px; min-width: 0; }
  & .rr.sleep .ti, & .rr.sleep .gl { opacity: .48; }
  & .rr.sprout .ti, & .rr.sprout .gl { color: var(--sprout); }
  & .rr .last, & .rr .next { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 12.5px; font-variant-numeric: tabular-nums; }
  & .rr.hd .last, & .rr.hd .next { font-size: inherit; }
  & .rr .last em { font-style: normal; color: var(--sub); }
  & .rr .next.why, & .rr .last.none { color: var(--sub); }
  & .strip { overflow: visible; }
  & .strip text { fill: var(--sub); font-size: 11px; }
  & .strip .wk { stroke: var(--line2); } & .strip .ax { stroke: var(--line); } & .strip .ax.f { opacity: .55; }
  & .strip .now { stroke: var(--mut); }
  & .gap { fill: color-mix(in oklab, var(--fg) 7%, transparent); }
  & .tk { stroke: var(--mut); opacity: .75; } & .tk.f { opacity: .4; } & .tk.nx { stroke: var(--fg); stroke-width: 2; opacity: 1; }

  /* «Роли»: каталог, форма роли, пересмотр, история */
  & .rl-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  & .rl-page { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  & .rl-page :is(button, summary, [tabindex]):focus-visible, & .rl-tabs button:focus-visible { outline: 2px solid var(--pri); outline-offset: 2px; }
  & .rl-nav :is(button):focus-visible, & .rl-tabs button:focus-visible { outline-offset: -2px; }
  & .seg.gv.rl-tabs { width: 318px; max-width: none; margin: 0; }
  & .pin .rl-today { margin-left: auto; color: var(--mut); font-size: 12px; white-space: nowrap; }
  & .pin.sel .rl-today { color: var(--fg); }
  & .pin .rl-today + .cnt { margin-left: 0; }
  & .chip:is(.o-starter, .o-modified, .o-custom, .o-disabled, .a-create, .a-update, .a-delete, .a-disable) { display: inline-block; flex: none; }
  & .chip.o-starter { border-color: color-mix(in oklab, var(--fg) 26%, transparent); color: var(--mut); }
  & .chip.o-modified, & .chip.a-update { border-color: color-mix(in oklab, var(--pri) 45%, var(--bg)); background: var(--tint); }
  & .chip.o-custom { background: color-mix(in oklab, var(--fg) 12%, var(--bg)); }
  & .chip.o-disabled { border: 1px dashed var(--sub); color: var(--mut); }
  & .chip.a-create { border-color: color-mix(in oklab, var(--sprout) 55%, var(--bg)); background: color-mix(in oklab, var(--sprout) 10%, var(--bg)); }
  & .chip.a-delete { border-color: color-mix(in oklab, var(--bad) 55%, var(--bg)); background: color-mix(in oklab, var(--bad) 9%, var(--bg)); }
  & .chip.a-disable { border-color: color-mix(in oklab, var(--warn) 55%, var(--bg)); background: color-mix(in oklab, var(--warn) 9%, var(--bg)); }

  /* каталог: список слева, роль справа */
  & .rl-grid { grid-template-columns: clamp(240px, 36%, 380px) minmax(0, 1fr); }
  & .rl-dirhead { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 8px; margin-bottom: 10px; }
  & .rl-dirhead h3 { margin: 0; }
  & .rl-cap { margin-top: 8px; color: var(--mut); font-size: 11.5px; }
  & .rl-nav { flex: 1; min-height: 0; padding: 0 7px 12px; overflow: auto; }
  & .rl-group { display: flex; width: 100%; align-items: center; gap: 7px; min-height: 26px; margin-top: 6px; padding: 2px 9px 2px 5px; border-radius: 6px; font-size: 11px; font-weight: 600; letter-spacing: .045em; text-transform: uppercase; color: var(--mut); }
  & .rl-group:hover { background: var(--hover); }
  & .rl-group[aria-expanded="true"] > svg { transform: rotate(90deg); }
  & .rl-group small { margin-left: auto; font-size: 11px; font-weight: 400; font-variant-numeric: tabular-nums; }
  & .rl-group.contains-current { background: var(--sel); box-shadow: inset 2px 0 var(--pri); }
  & .rl-list { list-style: none; margin: 0; padding: 0; }
  & .rl-item { display: flex; align-items: flex-start; border-radius: 6px; }
  & .rl-item:hover { background: var(--hover); }
  & .rl-item.cur { background: var(--sel); box-shadow: inset 2px 0 var(--pri); }
  & .rl-open { flex: 1; min-width: 0; display: grid; gap: 2px; padding: 8px 9px; border-radius: 6px; }
  & .rl-top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; }
  & .rl-name { flex: 1 1 auto; min-width: 0; font-weight: 550; overflow-wrap: anywhere; }
  & .rl-item.off .rl-name { color: var(--mut); }
  & .rl-mid { overflow-wrap: anywhere; font-variant-ligatures: none; }
  & .rl-open > .rl-mid, & .rl-meta { color: var(--mut); font-size: 11.5px; }
  & .rl-meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; font-variant-numeric: tabular-nums; }
  & .rl-flag { font: 10.5px/16px ui-monospace, SFMono-Regular, Menlo, monospace; padding: 0 5px; border-radius: 4px; background: color-mix(in oklab, var(--fg) 9%, transparent); color: var(--fg); white-space: nowrap; }
  & .rl-item.cur :is(.rl-mid, .rl-meta, .chip) { color: var(--fg); }
  & .rl-mark { color: var(--fg); font-weight: 550; white-space: nowrap; }
  & .rl-mark::before { content: ""; display: inline-block; width: 6px; height: 6px; margin-right: 5px; border-radius: 50%; background: var(--pri); vertical-align: 1px; }
  & .rl-item > .btn { flex: none; margin: 7px 7px 0 0; }
  & .rl-norole { margin: 4px 0 2px; padding: 8px 9px 4px; border-top: 1px dashed var(--line); color: var(--mut); font-size: 11.5px; }
  & .rl-norole b { display: block; font-size: 12.5px; font-weight: 550; color: var(--fg); font-variant-numeric: tabular-nums; }
  & .rl-none { margin: 6px 2px; border: 1px dashed var(--line); border-radius: 8px; padding: 9px 10px; color: var(--mut); font-size: 12.5px; }
  & .rl-none .btn { margin-top: 8px; color: var(--fg); }

  /* роль: просмотр */
  & .rl-body h2 { overflow-wrap: anywhere; }
  & .rl-kind { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-top: 6px; color: var(--mut); font-size: 12px; }
  & .rl-desc { margin-top: 10px; text-wrap: pretty; }
  & .rl-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  & .rl-body .banner { margin: 14px 0 0; flex-wrap: wrap; }
  & .rl-body .banner .bt { flex: 1 1 220px; }
  & .rl-text { border: 1px solid var(--line); border-radius: 9px; padding: 12px 14px; white-space: pre-wrap; overflow-wrap: anywhere; font: 12.5px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; }
  & .rl-zone { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-top: 28px; padding-top: 14px; border-top: 1px solid var(--line2); }
  & .rl-zone p { flex: 1 1 220px; color: var(--mut); font-size: 12.5px; }
  & .btn.bad { color: var(--bad); border-color: color-mix(in oklab, var(--bad) 45%, var(--bg)); }
  & .btn.long { height: auto; min-height: 28px; padding-block: 5px; white-space: normal; overflow-wrap: anywhere; text-align: center; justify-content: center; }
  & .rl-confirm { flex: 1 1 100%; border: 1px solid color-mix(in oklab, var(--bad) 40%, var(--bg)); border-radius: 10px; padding: 12px 14px; background: color-mix(in oklab, var(--bad) 5%, var(--bg)); }
  & .rl-confirm b { display: block; font-weight: 600; overflow-wrap: anywhere; }
  & .rl-confirm p { flex: none; color: var(--mut); font-size: 12.5px; margin-top: 4px; }
  & .rl-confirm .rl-acts { margin-top: 10px; justify-content: flex-end; }

  /* роль: форма */
  & .rl-form { display: grid; gap: 16px; margin-top: 16px; }
  & .rl-field { display: grid; gap: 5px; min-width: 0; }
  & .rl-field > label, & .rl-legend { font-size: 12.5px; font-weight: 550; }
  & .rl-field > label small { margin-left: 6px; font-weight: 400; color: var(--mut); }
  & .rl-in, & .rl-ta { width: 100%; min-width: 0; border: 1px solid color-mix(in oklab, var(--fg) 24%, var(--bg)); border-radius: 7px; background: var(--bg); color: var(--fg); padding: 0 9px; outline: none; font: inherit; }
  & .rl-in { height: 30px; }
  & .rl-in.mono, & .rl-ta { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; }
  & .rl-ta { display: block; min-height: 260px; padding: 9px 11px; line-height: 1.55; resize: vertical; }
  & .rl-in:focus-visible, & .rl-ta:focus-visible { border-color: var(--pri); box-shadow: 0 0 0 2px color-mix(in oklab, var(--pri) 32%, transparent); }
  & .rl-in::placeholder, & .rl-ta::placeholder { color: var(--sub); }
  & .rl-in[aria-invalid="true"], & .rl-ta[aria-invalid="true"] { border-color: var(--bad); }
  & .rl-help { color: var(--mut); font-size: 12px; overflow-wrap: anywhere; }
  & :is(.rl-help, .rl-sw-row, .rl-norole, .rl-confirm, .rl-zone) code { font: 11.5px ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-ligatures: none; }
  & .rl-err { color: var(--bad); font-size: 12.5px; }
  & .rl-err:empty { display: none; }
  & .rl-more { border: 0; }
  & .rl-more > summary { padding: 0; width: fit-content; text-transform: none; letter-spacing: normal; font-size: 12.5px; font-weight: 550; color: var(--fg); }
  & .rl-more > summary::after { margin-left: 8px; }
  & .rl-more[open] > summary { margin-bottom: 12px; }
  & .rl-more > .rl-field + .rl-field { margin-top: 16px; }
  & .rl-flags { border: 1px solid var(--line); border-radius: 9px; }
  & .rl-sw-row { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 9px 12px; }
  & .rl-sw-row + .rl-sw-row { border-top: 1px solid var(--line2); }
  & .rl-sw-row > label { flex: 1; min-width: 0; cursor: pointer; }
  & .rl-sw-row b { display: block; font-weight: 550; }
  & .rl-sw-row small { display: block; color: var(--mut); font-size: 12px; }
  & .rl-sw { position: relative; flex: none; width: 32px; height: 18px; border-radius: 999px; box-shadow: inset 0 0 0 1.5px var(--sub); }
  & .rl-sw::before { content: ""; position: absolute; inset: -13px -8px; }
  & .rl-sw::after { content: ""; position: absolute; top: 4px; left: 4px; width: 10px; height: 10px; border-radius: 50%; background: var(--sub); transition: transform .12s; }
  & .rl-sw[aria-checked="true"] { background: var(--pri); box-shadow: none; }
  & .rl-sw[aria-checked="true"]::after { background: var(--prifg); transform: translateX(14px); }
  & .rl-page .rl-sw:focus-visible { outline-offset: 3px; }
  & .rl-foot { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 4px; padding: 10px 0 14px; background: var(--bg); border-top: 1px solid var(--line2); }
  & .monitor-detail.rl-editing { padding-bottom: 0; scroll-padding-bottom: 72px; }

  /* сравнение «до → после» */
  & .rl-chg { display: grid; grid-template-columns: minmax(96px, 30%) minmax(0, 1fr); gap: 6px 14px; margin: 10px 0; }
  & .rl-chg dt { color: var(--mut); font-size: 12px; }
  & .rl-chg dd { margin: 0; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; overflow-wrap: anywhere; }
  & .rl-chg del { color: var(--mut); text-decoration: line-through; }
  & .rl-chg ins { text-decoration: none; font-weight: 550; }
  & .rl-chg .to { color: var(--mut); }
  & .rl-diff { border: 1px solid var(--line); border-radius: 9px; overflow: hidden; font: 12px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; }
  & .rl-diff .dl { display: grid; grid-template-columns: 22px minmax(0, 1fr); border-left: 2px solid transparent; }
  & .rl-diff .sg { text-align: center; font-weight: 650; user-select: none; }
  & .rl-diff .tx { min-height: 1.55em; padding-right: 10px; white-space: pre-wrap; overflow-wrap: anywhere; }
  & .rl-diff .ctx { color: var(--mut); }
  & .rl-diff .add { background: color-mix(in oklab, var(--sprout) 14%, var(--bg)); border-left-color: var(--sprout); }
  & .rl-diff .del { background: color-mix(in oklab, var(--bad) 12%, var(--bg)); border-left-color: var(--bad); }
  & .rl-diff .skip { display: block; width: 100%; padding: 3px 10px 3px 24px; background: var(--hover); color: var(--mut); font: inherit; }
  & .rl-diff .skip:hover { color: var(--fg); }

  /* «Пересмотр» и «История» */
  & .col.rl-col { max-width: 760px; }
  & .rl-col > .monitor-section:first-child { margin-top: 0; }
  & .rl-col .banner { flex-wrap: wrap; } & .rl-col .banner .bt { flex: 1 1 220px; }
  & .rl-empty { border: 1px dashed var(--line); border-radius: 10px; padding: 14px 16px; }
  & .rl-empty b { display: block; font-weight: 600; }
  & .rl-empty p { margin-top: 3px; color: var(--mut); text-wrap: pretty; }
  & .rl-empty .rl-acts { margin-top: 10px; }
  & .rl-prop { border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; overflow-wrap: anywhere; scroll-margin-top: 12px; }
  & .rl-prop + .rl-prop { margin-top: 10px; }
  & .rl-prop.sel { border-color: color-mix(in oklab, var(--pri) 55%, var(--bg)); background: var(--tint); }
  & .rl-prop-h { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
  & .rl-prop-h h4 { flex: 1 1 auto; min-width: 0; font-size: 14px; font-weight: 600; }
  & .rl-prop-h time { color: var(--mut); font-size: 12px; white-space: nowrap; }
  & .rl-why { margin: 8px 0; text-wrap: pretty; }
  & .rl-basis { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin: 8px 0; }
  & .rl-basis > span { margin-right: 2px; color: var(--mut); font-size: 12px; }
  & .rl-thr { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-height: 24px; padding: 2px 9px; border: 1px solid var(--line); border-radius: 999px; font-size: 12.5px; }
  & .rl-thr > span { min-width: 0; max-width: 28ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  & .rl-thr:hover { background: var(--hover); border-color: var(--pri); }
  & .rl-prop-f { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--line2); }
  & .rl-prop-f > [role="alert"] { flex: 1 1 100%; }
  & .rl-last { margin-bottom: 10px; color: var(--mut); font-size: 12.5px; overflow-wrap: anywhere; }
  & .rl-last b { color: var(--fg); font-weight: 550; }
  & .rl-run { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
  & .rl-run .rl-field { flex: 1 1 240px; }
  & .rl-run .btn { flex: none; height: 30px; }
  & .rl-set { display: grid; gap: 16px; max-width: 460px; }
  & .rl-set h4 { margin-bottom: 6px; font-size: 12.5px; font-weight: 550; }
  & .rl-hist .jr { grid-template-columns: 44px minmax(0, 1fr) auto; overflow-wrap: anywhere; }
  & .rl-hist :is(.tm, .via, .jday) { color: var(--mut); }
  & .rl-hist .jr > .act { grid-column: 3; grid-row: 1; }
  & .rl-hist .jr .more { grid-column: 2 / 4; min-width: 0; }
  & .rl-hist .jr .more > .rl-chg:first-child { margin-top: 6px; }
  & .rl-filter { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 4px; overflow-wrap: anywhere; }

  /* подтверждение действия: всегда в разметке, наполняется после успеха */
  & .rl-toast { position: absolute; z-index: 6; left: 50%; top: 10px; pointer-events: none; transform: translateX(-50%); width: max-content; max-width: min(460px, calc(100% - 24px)); display: flex; align-items: center; gap: 12px; padding: 9px 14px; border-radius: 11px; background: var(--fg); color: var(--bg); font-size: 13px; line-height: 1.35; overflow-wrap: anywhere; box-shadow: 0 8px 28px color-mix(in oklab, #000 22%, transparent); }
  & .rl-toast:empty { opacity: 0; padding: 0; }
  & .rl-toast button { pointer-events: auto; flex: none; padding: 4px 2px; font-weight: 650; text-decoration: underline; text-underline-offset: 3px; white-space: nowrap; }
  & .rl-page .rl-toast button:focus-visible { outline-color: var(--bg); }
}
@keyframes nx-flow { from { stroke-dashoffset: 14.5; } to { stroke-dashoffset: 0; } }
@media (prefers-reduced-motion: reduce) { .nx .df { animation: none; } }
@container c (max-width: 600px) {
  .nx .tie { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .nx .hub, .nx .ties, .nx .tgap { display: none; }
  .nx .thl { order: 1; } .nx .tcol.l { order: 2; } .nx .tnote.l { order: 3; } .nx .thr { order: 4; margin-top: 12px; } .nx .tcol.r { order: 5; } .nx .tnote.r { order: 6; }
}
/* Narrow: the card slides over by its button, as BB's own right panel does. */
@container nxp (max-width: 790px) {
  .nx .app, .nx .app.nocard { grid-template-columns: minmax(0, 1fr); }
  .nx .card { position: absolute; right: 0; top: 0; bottom: 0; width: min(316px, 100%); box-shadow: -10px 0 30px color-mix(in oklab, var(--fg) 20%, transparent); z-index: 5; display: none; }
  .nx .app.cardopen .card { display: block; }
  .nx .cardbtn { display: grid; }
}
.nx .app.wide .cardbtn { display: grid; }
.dark .nx { --look: #3987e5; --ask: #fab219; }
/* «Ритмы» gives up the last look, then the next due and the long labels, then half of its weeks. */
@container c (width < 1040px) {
  .nx .ry-tbl { --cols: minmax(0, 1fr) 84px 400px 132px; }
  .nx .rr .last { display: none; }
}
@container c (width < 860px) {
  .nx .ry-tbl { --cols: minmax(0, 1fr) 58px 400px; }
  .nx .rr .next, .nx .cf { display: none; }
  .nx .cm { display: inline; }
}
@container c (width < 640px) {
  .nx .ry-tbl { --cols: minmax(0, 1fr) 58px 174px; padding: 2px 4px 10px; }
  .nx .rr { column-gap: 8px; }
  .nx .sw, .nx .wd { display: none; }
  .nx .sn { display: block; } .nx .nr { display: inline; }
  .nx .ry-off, .nx .ry-lg { padding: 8px 12px; } .nx .ry-lg { gap: 4px 12px; }
  .nx .ry-lg > div + div { padding-left: 0; border-left: 0; }
}
@media (prefers-reduced-motion: reduce) { .nx .rl-sw::after { transition: none; } }
/* «Роли» на узкой панели: вкладки под заголовком, одна колонка, крупные поля и кнопки. */
@container c (max-width: 600px) {
  .nx .seg.gv.rl-tabs { order: 3; flex: 1 1 100%; width: auto; }
  .nx .rl-grid { grid-template-columns: minmax(0, 1fr); }
  .nx .rl-in, .nx .rl-ta { font-size: 16px; }
  .nx .rl-in { height: 36px; }
  .nx .rl-chg { grid-template-columns: minmax(0, 1fr); gap: 1px 0; }
  .nx .rl-chg dd { margin-bottom: 8px; }
  .nx .rl-hist .jr { grid-template-columns: 44px minmax(0, 1fr); }
  .nx .rl-hist .jr .more { grid-column: 2; }
  .nx .rl-hist .jr > .act { grid-column: 2; grid-row: auto; justify-self: start; margin-top: 4px; }
  .nx .rl-hist .jr > .btn.act { min-height: 32px; border-color: var(--line); color: var(--fg); }
  .nx .rl-confirm .rl-acts .btn { flex: 1 1 100%; }
  .nx .rl-foot .btn, .nx .rl-prop-f .btn, .nx .rl-confirm .btn, .nx .rl-run .btn { flex: 1 1 120px; justify-content: center; min-height: 36px; }
  .nx .rl-item > .btn { height: 32px; margin-top: 5px; }
}
@container c (max-width: 420px) {
  .nx .rl-set .lv { flex-direction: column; }
  .nx .rl-set .lv button { flex: none; height: 32px; }
}
`;
